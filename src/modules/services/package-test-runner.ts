import * as fs from 'node:fs';
import * as path from 'node:path';

import { UnitTestEngine } from '../engines/test/unit/unit-test-engine';
import { PlaywrightUnitStrategy } from '../engines/test/unit/playwright/playwright-unit-strategy';
import { PackageBuilder } from './package-builder';
import { createCoverageReport, isOwnSource } from '../engines/test/coverage/create-coverage-report';
import { resolveScriptCoverage } from '../engines/test/coverage/resolve-script-coverage';
import {
	COVERAGE_KINDS,
	findChangedSources,
	loadCoverage,
	saveCoverage,
} from '../engines/test/coverage/saved-coverage';
import { Environment } from '../../environment/environment';
import { normalizePath } from '../../utils/path/normalize';

import type { BasePackage } from '../packages/base-package';
import type { TestResult, BundleCoverage, ScriptCoverage } from '../engines/test/test-types';
import type { CoverageRoot } from '../engines/test/coverage/resolve-script-coverage';
import type { CoverageReport } from '../engines/test/coverage/create-coverage-report';
import type { CoverageKind, SavedCoverage } from '../engines/test/coverage/saved-coverage';

export type ReportCoverageOptions = {
	// False when the thresholds of bundle.config are checked against another report, the
	// total of unit and e2e coverage: the report then has no thresholds. True by default.
	checksThresholds?: boolean;
};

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
	async reportUnitTestCoverage(coverage: BundleCoverage, options: ReportCoverageOptions = {}): Promise<CoverageReport>
	{
		return this.#reportRunCoverage('unit', [coverage], [], options);
	}

	/**
	 * Report on the coverage an e2e run collected: the extension's bundle as the pages
	 * loaded it, traced back to the source by the bundle's source map.
	 */
	async reportEndToEndTestCoverage(scripts: ScriptCoverage[], options: ReportCoverageOptions = {}): Promise<CoverageReport>
	{
		const { bundles, warnings } = resolveScriptCoverage(scripts, [this.#coverageRoot()]);
		if (bundles.length === 0 && warnings.length === 0)
		{
			warnings.push('No page of the tests in Chromium loaded the bundle of the extension');
		}

		return this.#reportRunCoverage('e2e', bundles, warnings, options);
	}

	/**
	 * The coverage the last runs with --coverage saved, unit first: the kinds that have none
	 * are left out.
	 */
	loadSavedCoverage(): SavedCoverage[]
	{
		return COVERAGE_KINDS
			.map((kind) => loadCoverage(this.#coverageDataDirectory(), kind))
			.filter(Boolean);
	}

	/**
	 * Report on the coverage a past run saved, as the run reported it, with a warning when
	 * the source changed after it.
	 */
	async reportSavedCoverage(coverage: SavedCoverage, options: ReportCoverageOptions = {}): Promise<CoverageReport>
	{
		const changedSources = this.describeChangedSources(coverage);
		const warnings = changedSources ? [...coverage.warnings, changedSources] : coverage.warnings;

		return this.#createReport(coverage.entries, warnings, this.#reportDirectory(coverage.kind), options);
	}

	/**
	 * A warning that the source changed after the coverage was measured, so its lines may
	 * not match; null when it did not.
	 */
	describeChangedSources(coverage: SavedCoverage): string | null
	{
		const changed = findChangedSources(coverage, this.#package.getPath(), this.#package.getSourceFiles());
		if (changed.length === 0)
		{
			return null;
		}

		const shown = changed.slice(0, 3).join(', ');
		const more = changed.length > 3 ? ` +${changed.length - 3}` : '';
		const command = `chef test ${coverage.kind} ${this.#package.getName()} --coverage`;

		return `Source changed after the coverage was measured (${shown}${more}): lines may not match, run ${command}`;
	}

	/**
	 * The total of unit and e2e coverage: a line either kind of tests ran counts as
	 * covered. Checked against the thresholds of bundle.config; report files go to
	 * `<tests>/test-results/coverage/`.
	 */
	async reportCombinedCoverage(coverages: SavedCoverage[]): Promise<CoverageReport>
	{
		return this.#createReport(
			coverages.flatMap((coverage) => coverage.entries),
			[],
			path.join(this.#testsRootDirectory(), 'test-results', 'coverage'),
		);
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

	// The directory with the unit and e2e tests: `test/` or `tests/` of the extension.
	#testsRootDirectory(): string
	{
		const directory = ['test', 'tests']
			.map((name) => path.join(this.#package.getPath(), name))
			.find((candidate) => fs.existsSync(candidate));

		return directory ?? path.join(this.#package.getPath(), 'test');
	}

	// Out of the reach of Playwright, which empties the test-results of e2e tests on each
	// run, and of the reports, whose directories are emptied on each report.
	#coverageDataDirectory(): string
	{
		return path.join(this.#testsRootDirectory(), 'test-results', 'coverage-data');
	}

	#reportDirectory(kind: CoverageKind): string
	{
		const testsDirectory = kind === 'unit'
			? this.#package.getUnitTestsDirectoryPath()
			: this.#package.getEndToEndTestsDirectoryPath();

		return path.join(testsDirectory, 'test-results', 'coverage');
	}

	async #reportRunCoverage(
		kind: CoverageKind,
		bundles: BundleCoverage[],
		warnings: string[],
		options: ReportCoverageOptions,
	): Promise<CoverageReport>
	{
		const untested = await this.#buildUntestedSources(bundles);
		const entries = untested ? [...bundles, untested] : bundles;

		const reportWarnings = [...warnings];
		try
		{
			// Source paths come relative to the working directory: a report without a run may
			// be asked for from another one.
			const savedEntries = entries.map((entry) => ({
				...entry,
				sourceMap: { ...entry.sourceMap, sources: entry.sourceMap.sources.map((source) => path.resolve(source)) },
			}));
			saveCoverage(this.#coverageDataDirectory(), { kind, measuredAt: Date.now(), entries: savedEntries, warnings });
		}
		catch (error)
		{
			reportWarnings.push(`The coverage could not be saved for a later report: ${error.message}`);
		}

		return this.#createReport(entries, reportWarnings, this.#reportDirectory(kind), options);
	}

	async #createReport(
		entries: BundleCoverage[],
		warnings: string[],
		outputDirectory: string,
		options: ReportCoverageOptions = {},
	): Promise<CoverageReport>
	{
		return createCoverageReport({
			title: this.#package.getName(),
			packageRoot: this.#package.getPath(),
			entries,
			outputDirectory,
			thresholds: options.checksThresholds === false ? {} : this.#package.getBundleConfig().get('tests')?.coverage,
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
