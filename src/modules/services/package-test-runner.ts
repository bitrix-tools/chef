import * as fs from 'node:fs';
import * as path from 'node:path';

import { UnitTestEngine } from '../engines/test/unit/unit-test-engine';
import { PlaywrightUnitStrategy } from '../engines/test/unit/playwright/playwright-unit-strategy';
import { PackageBuilder } from './package-builder';
import { createCoverageReport, isOwnSource } from '../engines/test/coverage/create-coverage-report';
import { resolveScriptCoverage } from '../engines/test/coverage/resolve-script-coverage';
import { Environment } from '../../environment/environment';
import { normalizePath } from '../../utils/path/normalize';

import type { BasePackage } from '../packages/base-package';
import type { TestResult, BundleCoverage, ScriptCoverage } from '../engines/test/test-types';
import type { CoverageRoot } from '../engines/test/coverage/resolve-script-coverage';
import type { CoverageReport } from '../engines/test/coverage/create-coverage-report';

export class PackageTestRunner
{
	readonly #package: BasePackage;

	constructor(extensionPackage: BasePackage)
	{
		this.#package = extensionPackage;
	}

	async runUnitTests(args: Record<string, any> = {}): Promise<TestResult>
	{
		const engine = new UnitTestEngine(new PlaywrightUnitStrategy());

		return engine.run({
			packageName: this.#package.getName(),
			packageRoot: this.#package.getPath(),
			projectRoot: Environment.getRoot(),
			publicPath: this.#package.getPublicPath(),
			targets: this.#package.getTargets(),
			typescript: this.#package.isTypeScriptMode(),
			inline: this.#package.getBundleConfig().get('inline'),
			testFiles: await this.#package.getUnitTests(),
			browserType: args.browserType,
			headed: args.headed,
			debug: args.debug,
			grep: args.grep,
			file: args.file,
			cdpPort: args.cdpPort,
			listOnly: args.listOnly,
			coverage: args.coverage,
			onToken: args.onToken,
			onStatus: args.onStatus,
		});
	}

	/**
	 * Report on the coverage a unit test run collected: a summary for the console and
	 * report files (lcov, cobertura, html) next to the unit tests.
	 */
	async reportUnitTestCoverage(coverage: BundleCoverage): Promise<CoverageReport>
	{
		return this.#reportCoverage([coverage], [], this.#package.getUnitTestsDirectoryPath());
	}

	/**
	 * Report on the coverage an e2e run collected: the extension's bundle as the pages
	 * loaded it, traced back to the source by the bundle's source map.
	 */
	async reportEndToEndTestCoverage(scripts: ScriptCoverage[]): Promise<CoverageReport>
	{
		const { bundles, warnings } = resolveScriptCoverage(scripts, [this.#coverageRoot()]);
		if (bundles.length === 0 && warnings.length === 0)
		{
			warnings.push('No page of the tests in Chromium loaded the bundle of the extension');
		}

		return this.#reportCoverage(bundles, warnings, this.#package.getEndToEndTestsDirectoryPath());
	}

	// Where the extension's bundle is served from, for e2e coverage.
	#coverageRoot(): CoverageRoot
	{
		return {
			publicPath: this.#package.getPublicPath(),
			directory: this.#package.getPath(),
			isBundle: (file) => file === path.resolve(this.#package.getOutputJsPath()),
		};
	}

	async #reportCoverage(bundles: BundleCoverage[], warnings: string[], testsDirectory: string): Promise<CoverageReport>
	{
		const untested = await this.#buildUntestedSources(bundles);

		return createCoverageReport({
			title: this.#package.getName(),
			packageRoot: this.#package.getPath(),
			entries: untested ? [...bundles, untested] : bundles,
			outputDirectory: path.join(testsDirectory, 'test-results', 'coverage'),
			thresholds: this.#package.getBundleConfig().get('tests')?.coverage,
			warnings,
		});
	}

	/**
	 * A source file no test runs is absent from the bundles, and a report built from them
	 * alone would leave it out instead of showing it as not covered. Those files are built
	 * into a bundle of their own that never runs: all of its code counts as uncovered. A
	 * file that fails to build is left out of the report, not the run.
	 */
	async #buildUntestedSources(bundles: BundleCoverage[]): Promise<BundleCoverage | null>
	{
		const packageRoot = this.#package.getPath();
		// The bundler gives real paths, the package may be reached through a symbolic link.
		const bundledFiles = new Set(bundles
			.flatMap((bundle) => bundle.sourceMap.sources)
			.map((source) => normalizePath(path.resolve(source))));
		const untestedFiles = this.#package.getSourceFiles().filter((file) => {
			return !file.endsWith('.d.ts')
				&& isOwnSource(path.relative(packageRoot, file))
				&& !bundledFiles.has(normalizePath(fs.realpathSync(file)));
		});

		if (untestedFiles.length === 0)
		{
			return null;
		}

		try
		{
			const buildEngine = await PackageBuilder.getBuildEngine();
			const result = await buildEngine.buildCode({
				code: untestedFiles.map((file) => `import ${JSON.stringify(normalizePath(file))};`).join('\n'),
				packageName: this.#package.getName(),
				packageRoot,
				publicPath: this.#package.getPublicPath(),
				targets: this.#package.getTargets(),
				typescript: this.#package.isTypeScriptMode(),
				inline: this.#package.getBundleConfig().get('inline'),
				namespace: 'BX.UntestedSources',
				sourcemap: true,
			});

			if (!result.map)
			{
				return null;
			}

			return {
				url: 'chef-untested-sources.js',
				source: result.code,
				functions: [{
					functionName: '',
					isBlockCoverage: true,
					ranges: [{ startOffset: 0, endOffset: result.code.length, count: 0 }],
				}],
				sourceMap: result.map,
			};
		}
		catch
		{
			return null;
		}
	}
}
