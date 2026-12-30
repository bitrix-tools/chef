import path from 'node:path';
import fs from 'node:fs';

import fg from 'fast-glob';

import { ChefConfigManager } from '../config/project/chef-config-manager';
import { validateBuildOptions } from '../config/project/chef-config-validator';
import { DeclarationEmitter } from '../engines/build/declaration-emitter';
import type { DeclarationDiagnostic } from '../engines/build/declaration/declaration-bundler';
import { Environment } from '../../environment/environment';
import { FileFinder } from '../../utils/file-finder';
import { loadTsConfig } from '../../utils/load-tsconfig';
import { emitDeclarationStrategy } from '../config/bundle/strategies/emit-declaration-strategy';
import { findReExports } from '../../utils/ast/find-re-exports';
import { findImportLocation } from '../../utils/ast/find-import-location';
import { findCircularDependencies } from '../../utils/package/find-circular-dependencies';
import { PackageResolver, findExtensionPath } from '../packages/package-resolver';
import { PhpConfigManager } from '../config/php/php-config-manager';
import { CF } from '../../diagnostics/diagnostic-codes';
import type { BasePackage } from '../packages/base-package';
import type { BuildEngine } from '../engines/build/build-engine';
import type { BuildOptions, BuildResult, BuildDiagnostic, BundleFileInfo } from '../engines/build/build-types';

export class PackageBuilder
{
	readonly #package: BasePackage;

	constructor(extensionPackage: BasePackage)
	{
		this.#package = extensionPackage;
	}

	async build(options: { force?: boolean } = {}): Promise<BuildResult>
	{
		const buildEngine = await PackageBuilder.getBuildEngine();
		const resolvedTargets = this.#package.resolveTargets();
		const buildOptions = this.#getBuildOptions(resolvedTargets.targets);

		const validation = options.force
			? null
			: await this.#validateBuildOptions(buildOptions, resolvedTargets.deniedOverrides);
		if (validation && 'denied' in validation)
		{
			return validation.denied;
		}

		const buildResult = await buildEngine.build(buildOptions);

		if (buildResult.errors.length === 0 && buildOptions.emitDeclaration?.enabled && buildOptions.typescript)
		{
			const declarationDiagnostics = await this.#emitDeclaration(buildOptions);
			// Declaration emit issues (e.g. inlined sibling shapes) only affect the .d.ts —
			// the JS bundle is already produced. Surface them as warnings so the build does
			// not fail and the user sees what to fix to get a clean .d.ts.
			for (const diagnostic of declarationDiagnostics)
			{
				buildResult.warnings.push({
					code: diagnostic.code > 0 ? `TS${diagnostic.code}` : 'CHEF_DTS',
					message: diagnostic.message,
					details: diagnostic.details,
					loc: diagnostic.file && diagnostic.line !== null && diagnostic.column !== null
						? { file: diagnostic.file, line: diagnostic.line, column: diagnostic.column }
						: undefined,
				});
			}
		}

		if (validation && 'warnings' in validation)
		{
			buildResult.warnings.push(...validation.warnings.map((message) => ({ message })));
		}

		if (buildResult.errors.length === 0)
		{
			// Diagnostics only — failures here must not affect the produced JS bundle.
			try
			{
				const reExportWarnings = await this.#detectRiskyReExports();
				buildResult.warnings.push(...reExportWarnings);
			}
			catch
			{
				// Swallow: re-export diagnostics are best-effort.
			}

			try
			{
				const circularWarnings = await this.#detectCircularDependencies();
				buildResult.warnings.push(...circularWarnings);
			}
			catch
			{
				// Swallow: circular-deps diagnostics are best-effort.
			}

			try
			{
				buildResult.warnings.push(...PackageBuilder.#detectDuplicatedInlines(buildResult));
			}
			catch
			{
				// Swallow: inline diagnostics are best-effort.
			}
		}

		// Only touch config.php when the build succeeded. A failed build returns
		// `dependencies: []` because rollup either never ran (type-check error) or aborted —
		// writing that empty list into rel would let PhpConfigManager.save() apply the
		// `main.polyfill.core` fallback, silently corrupting the manifest while the existing
		// bundle on disk still imports the real dependencies.
		if (buildResult.errors.length === 0)
		{
			const phpConfig = this.#package.getPhpConfig();

			// Filter out dependencies that are already included in the bundle
			const includes = new Set<string>(phpConfig.get('includes') ?? []);
			const dependencies = buildResult.dependencies.filter(dep => !includes.has(dep));

			phpConfig.set('rel', dependencies);

			// The server reads the namespace from config.php instead of parsing bundle.config on every hit.
			// An extension without a namespace gets an empty one, as the server reports it for such
			// extensions, not the `window` default of the build.
			const bundleConfig = this.#package.getBundleConfig();
			phpConfig.set('namespace', bundleConfig.has('namespace') ? bundleConfig.get('namespace') : '');

			const css = this.#resolveCssEntry(phpConfig.get('css'), buildResult.bundles ?? []);
			if (css !== undefined)
			{
				phpConfig.set('css', css);
			}

			if (this.#package.shouldUpdatePhpConfig())
			{
				phpConfig.save(this.#package.getPhpConfigFilePath(), this.#package.getName());
			}
		}

		return buildResult;
	}

	/**
	 * The server loads the file named in `css` of config.php, so a path to the bundle's own
	 * CSS follows the build: the entry is added when the bundle has styles and removed when it
	 * has none. Returns `null` to remove the entry and `undefined` to leave it as it is: an entry
	 * that names another file or several files is written by hand.
	 */
	#resolveCssEntry(currentEntry: unknown, bundles: BundleFileInfo[]): string | null | undefined
	{
		const outputCssPath = this.#package.getOutputCssPath();
		const relativePath = path.relative(this.#package.getPath(), outputCssPath).split(path.sep).join('/');

		const isEmpty = currentEntry === undefined || currentEntry === null || currentEntry === '';
		const isOwnOutput = typeof currentEntry === 'string'
			&& (
				path.posix.normalize(currentEntry) === relativePath
				|| currentEntry === path.posix.join(this.#package.getPublicPath(), relativePath)
			);

		if (!isEmpty && !isOwnOutput)
		{
			return undefined;
		}

		const hasStyles = bundles.some((bundle) => bundle.fileName === path.basename(outputCssPath));
		if (!hasStyles)
		{
			return null;
		}

		return isOwnOutput ? currentEntry as string : `./${relativePath}`;
	}

	async generate(overrides: Partial<BuildOptions> = {}): Promise<BuildResult>
	{
		const buildEngine = await PackageBuilder.getBuildEngine();
		const resolvedTargets = this.#package.resolveTargets();
		const buildOptions: BuildOptions = { ...this.#getBuildOptions(resolvedTargets.targets), ...overrides };

		const validation = await this.#validateBuildOptions(buildOptions, resolvedTargets.deniedOverrides);
		if (validation && 'denied' in validation)
		{
			return validation.denied;
		}

		const buildResult = await buildEngine.generate(buildOptions);

		if (validation && 'warnings' in validation)
		{
			buildResult.warnings.push(...validation.warnings.map((message) => ({ message })));
		}

		return buildResult;
	}

	#getBuildOptions(targets: string[]): BuildOptions
	{
		const bundleConfig = this.#package.getBundleConfig();
		const chefConfig = ChefConfigManager.getInstance().getConfig();
		const defaults = chefConfig.defaults;
		const enforce = chefConfig.enforce;

		const production = bundleConfig.get('production');

		return {
			input: this.#package.getInputPath(),
			output: {
				js: this.#package.getOutputJsPath(),
				css: this.#package.getOutputCssPath(),
			},
			packageRoot: this.#package.getPath(),
			publicPath: this.#package.getPublicPath(),
			targets,
			namespace: bundleConfig.get('namespace'),
			packageName: this.#package.getName(),
			typescript: this.#package.isTypeScriptMode(),
			vue: this.#hasVueFiles(),
			concat: bundleConfig.get('concat'),
			cssImages: bundleConfig.get('cssImages'),
			resolveFiles: bundleConfig.get('resolveFilesImport'),
			minify: bundleConfig.get('minification'),
			sourceMaps: enforce?.sourceMaps
				?? (bundleConfig.has('sourceMaps')
					? bundleConfig.get('sourceMaps')
					: (defaults?.sourceMaps ?? true)),
			standalone: bundleConfig.get('standalone').enabled,
			standaloneRemap: bundleConfig.get('standalone').remap,
			standaloneExposeNamespaces: bundleConfig.get('standalone').exposeNamespaces,
			inline: bundleConfig.get('inline'),
			resolve: bundleConfig.get('resolveNodeModules'),
			babel: enforce?.babel ?? bundleConfig.get('babel'),
			transformClasses: bundleConfig.get('transformClasses'),
			treeshake: bundleConfig.get('treeshake'),
			customPlugins: [...(bundleConfig.get("plugins") ?? []), ...(defaults?.plugins ?? [])],
			production,
			emitDeclaration: emitDeclarationStrategy.prepare(
				enforce?.emitDeclaration
					?? (bundleConfig.has('emitDeclaration')
						? bundleConfig.get('emitDeclaration')
						: (defaults?.emitDeclaration ?? true)),
			),
			safeNamespaces: bundleConfig.get('safeNamespaces'),
			banner: bundleConfig.get('banner'),
			baseline: enforce?.baseline
				?? (bundleConfig.has('baseline')
					? bundleConfig.get('baseline')
					: (defaults?.baseline ?? bundleConfig.get('baseline'))),
		};
	}

	async #validateBuildOptions(
		buildOptions: BuildOptions,
		deniedTargetOverrides: string[],
	): Promise<{ denied: BuildResult } | { warnings: string[] } | null>
	{
		const chefConfig = ChefConfigManager.getInstance().getConfig();
		const issues = await validateBuildOptions(buildOptions, chefConfig, { deniedTargetOverrides });

		if (issues.length === 0)
		{
			return null;
		}

		const errors = issues.filter((i) => i.severity === 'error');
		const warnings = issues.filter((i) => i.severity === 'warning');

		if (errors.length > 0)
		{
			return {
				denied: {
					dependencies: [],
					bundles: [],
					warnings: warnings.map((w) => ({ code: w.code, message: w.message })),
					errors: errors.map((e) => ({ code: e.code, message: e.message })),
					standalone: buildOptions.standalone ?? false,
				},
			};
		}

		return { warnings: warnings.map((w) => w.message) };
	}

	async #emitDeclaration(options: BuildOptions): Promise<DeclarationDiagnostic[]>
	{
		const outputPath = options.output.js.replace(/\.js$/, '.d.ts');
		const emitter = new DeclarationEmitter();

		const tsConfigPath = FileFinder.findUpFile({
			fileName: 'tsconfig.json',
			fromDir: path.dirname(options.input),
			rootDir: Environment.getRoot() ?? undefined,
		});

		let compilerOptions: import('typescript/sync').CompilerOptions | undefined;
		if (typeof tsConfigPath === 'string' && tsConfigPath.length > 0)
		{
			const tsConfig = await loadTsConfig(tsConfigPath, options.packageRoot);
			compilerOptions = tsConfig.options;
		}

		const extensionName = options.packageName ?? this.#package.getName();
		const mode = options.emitDeclaration?.mode ?? 'ambient';

		return emitter.emit({
			packageRoot: options.packageRoot,
			input: options.input,
			namespace: options.namespace,
			outputPath,
			extensionName,
			mode,
			moduleName: extensionName,
			compilerOptions,
		});
	}

	#hasVueFiles(): boolean
	{
		return fg.sync('src/**/*.vue', { cwd: this.#package.getPath() }).length > 0;
	}

	/**
	 * Surface re-exports of symbols from sibling extensions that share this package's namespace.
	 * In IIFE bundles these would historically produce a self-referential live-binding getter and
	 * crash at runtime; `output.externalLiveBindings: false` now compiles them to plain assignments,
	 * which is safe but still indicates an architectural smell — the consumer ends up "shadowing"
	 * names that already exist in the source extension under the same global namespace.
	 */
	async #detectRiskyReExports(): Promise<BuildDiagnostic[]>
	{
		const ownNamespace = this.#package.getBundleConfig().get('namespace') ?? '';
		const dependencies = await this.#package.getDependencies();

		const knownExtensions = new Set<string>(dependencies.map((d) => d.name));
		knownExtensions.add(this.#package.getName());

		const entries = await findReExports(this.#package, knownExtensions);
		if (entries.length === 0)
		{
			return [];
		}

		const ownName = this.#package.getName();
		const packageRoot = this.#package.getPath();
		const warnings: BuildDiagnostic[] = [];

		for (const entry of entries)
		{
			const isSelfReference = entry.source === ownName;
			const sourceNamespace = isSelfReference
				? ownNamespace
				: PackageResolver.resolve(entry.source)?.getBundleConfig().get('namespace') ?? '';

			const sameNamespace = Boolean(ownNamespace) && sourceNamespace === ownNamespace;
			if (!isSelfReference && !sameNamespace)
			{
				continue;
			}

			const symbolList = entry.symbols.join(', ');
			const kind = isSelfReference ? 'self-reference' : 'shared namespace';
			const headline = entry.wildcard
				? `wildcard re-export from "${entry.source}" — ${kind}`
				: `re-export of ${symbolList} from "${entry.source}" — ${kind}`;

			const details = [
				`The current extension and "${entry.source}" share the namespace ${ownNamespace || '(none)'}.`,
				`Re-exporting from the same namespace shadows names that already exist on the global`,
				`object. Build no longer crashes at runtime (live bindings are compiled to assignments),`,
				`but the indirection is unnecessary — consumers can import directly from "${entry.source}".`,
			].join('\n');

			warnings.push({
				code: CF.RE_EXPORT_SHADOWING,
				message: headline,
				details,
				loc: { file: path.join(packageRoot, entry.file), line: entry.line, column: 1 },
			});
		}

		return warnings;
	}

	/**
	 * Surface inlined extensions that the page still loads through `rel` of an external
	 * dependency: their code then runs twice — once from this bundle and once on its own.
	 */
	static #detectDuplicatedInlines(buildResult: BuildResult): BuildDiagnostic[]
	{
		const inlined = new Set(buildResult.inlined ?? []);
		if (inlined.size === 0)
		{
			return [];
		}

		const details = [
			'The inlined code and the extension loaded by the dependency are two separate copies:',
			'classes from one copy fail `instanceof` checks against the other, and module-level',
			'state (registries, event subscriptions, caches) is not shared. Either remove the',
			'extension from `inline`, or make sure no external dependency loads it.',
		].join('\n');

		const warnings: BuildDiagnostic[] = [];
		const visited = new Set<string>();
		const queue: string[][] = buildResult.dependencies.map((name) => [name]);

		// Breadth-first, so every inlined extension is reported with its shortest chain.
		while (queue.length > 0)
		{
			const chain = queue.shift();
			const name = chain.at(-1);
			if (visited.has(name))
			{
				continue;
			}

			visited.add(name);

			if (inlined.has(name))
			{
				warnings.push({
					code: CF.INLINE_DUPLICATED,
					message: `"${name}" is inlined, but is also loaded through ${chain.join(' → ')}`,
					details,
				});

				continue;
			}

			for (const dependency of PackageBuilder.#readRel(name))
			{
				queue.push([...chain, dependency]);
			}
		}

		return warnings;
	}

	static #readRel(extensionName: string): string[]
	{
		const extensionPath = findExtensionPath(extensionName);
		if (!extensionPath)
		{
			return [];
		}

		const configPhpPath = path.join(extensionPath, 'config.php');
		if (!fs.existsSync(configPhpPath))
		{
			return [];
		}

		const phpConfig = new PhpConfigManager();
		phpConfig.loadFromFile(configPhpPath);

		return phpConfig.get('rel') ?? [];
	}

	/**
	 * Surface direct circular dependencies declared in `config.php rel` (A → A self-dep,
	 * A → B → A mutual). Longer chains are not reported — they indicate tight coupling but
	 * rarely break at load time, so we leave them to `chef diag circular-deps`.
	 */
	async #detectCircularDependencies(): Promise<BuildDiagnostic[]>
	{
		const cycles = await findCircularDependencies({ target: this.#package });
		if (cycles.length === 0)
		{
			return [];
		}

		const details = [
			'Mutual dependencies cause load-order issues — one extension may initialise before',
			'the other is ready. To break the cycle:',
			'  • extract the shared code into a third extension, or',
			'  • invert one direction with event-based / late binding, or',
			'  • defer the import via `Runtime.loadExtension(\'partner.name\')` so the dependency',
			'    is fetched lazily at the moment of use instead of at module load time.',
		].join('\n');

		// Try to locate the offending import in JS sources of this package.
		// The cycle is declared in config.php (`rel`), but the actionable spot for the developer
		// is usually `import ... from 'partner'`. If the dependency exists only in config.php
		// without a matching JS import, leave the diagnostic without `loc`.
		const warnings: BuildDiagnostic[] = [];
		for (const cycle of cycles)
		{
			const partner = cycle[1];
			const location = await findImportLocation(this.#package, partner);

			warnings.push({
				code: CF.CIRCULAR_DEPENDENCY,
				message: `Circular dependency between extensions: ${cycle.join(' → ')}`,
				details,
				loc: location ?? undefined,
			});
		}

		return warnings;
	}

	static #buildEngine: Promise<BuildEngine> | null = null;

	static getBuildEngine(): Promise<BuildEngine>
	{
		if (!PackageBuilder.#buildEngine)
		{
			PackageBuilder.#buildEngine = (async () => {
				const [
					{ BuildEngine },
					{ RollupBuildStrategy },
				] = await Promise.all([
					import('../engines/build/build-engine'),
					import('../engines/build/rollup/rollup-strategy'),
				]);

				return new BuildEngine(new RollupBuildStrategy());
			})();
		}

		return PackageBuilder.#buildEngine;
	}
}
