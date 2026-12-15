import * as fs from 'node:fs';
import * as path from 'node:path';

import { getModuleDirectory, getModuleTests, getModuleTestsDirectory } from './module-tests-dir';
import { E2ETestEngine } from '../../modules/engines/test/e2e/e2e-test-engine';
import { PlaywrightE2EStrategy } from '../../modules/engines/test/e2e/playwright/playwright-e2e-strategy';
import { Environment } from '../../environment/environment';
import {
	checkExtensionThresholds,
	createCoverageReport,
} from '../../modules/engines/test/coverage/create-coverage-report';
import { resolveScriptCoverage } from '../../modules/engines/test/coverage/resolve-script-coverage';
import { PackageFactoryProvider } from '../../modules/packages/providers/package-factory-provider';

import type { BasePackage } from '../../modules/packages/base-package';
import type { ScriptCoverage, TestResult } from '../../modules/engines/test/test-types';
import type {
	CoverageExtension,
	CoverageFile,
	CoverageReport,
	CoverageShortfall,
} from '../../modules/engines/test/coverage/create-coverage-report';
import type { CoverageRoot } from '../../modules/engines/test/coverage/resolve-script-coverage';
import type { ReportCoverageOptions } from '../../modules/services/package-test-runner';

const BUNDLE_CONFIG_FILES = ['bundle.config.js', 'bundle.config.ts'];

/**
 * The only thing that differs between running e2e tests for a single extension and for a
 * module's scenario suite: where the tests live and how to enumerate them. Everything
 * downstream (engine run, reporters, JSON) works against this shape and never needs to
 * know which kind of target it is — so extension and module tests share one code path.
 */
export type E2eTarget = {
	// Display name: extension name ("main.core") or module name ("crm").
	name: string;
	// Filesystem path shown to the user / put in JSON: the extension dir or the module tests dir.
	path: string;
	// Directory Playwright runs tests from.
	testsDirectory: string;
	// Absolute paths of the e2e test files (used for the "has tests" / "no test files" check).
	listTests: () => Promise<string[]>;
	// URL path prefixes of the scripts whose coverage counts (--coverage).
	coveragePaths: () => string[];
	// Report on the coverage of a run: the scripts the pages loaded.
	reportCoverage: (scripts: ScriptCoverage[], options?: ReportCoverageOptions) => Promise<CoverageReport>;
};

export function extensionTarget(extensionPackage: BasePackage): E2eTarget
{
	const testsDirectory = extensionPackage.getEndToEndTestsDirectoryPath();

	return {
		name: extensionPackage.getName(),
		path: extensionPackage.getPath(),
		testsDirectory,
		listTests: () => extensionPackage.getEndToEndTests(),
		coveragePaths: () => [extensionPackage.getPublicPath()],
		reportCoverage: (scripts, options) => extensionPackage.reportEndToEndTestCoverage(scripts, options),
	};
}

export function moduleTarget(moduleName: string): E2eTarget
{
	const testsDirectory = getModuleTestsDirectory(moduleName);

	return {
		name: moduleName,
		path: testsDirectory,
		testsDirectory,
		listTests: () => getModuleTests(moduleName),
		coveragePaths: () => [moduleCoverageRoot(moduleName).publicPath],
		reportCoverage: (scripts) => reportModuleCoverage(moduleName, testsDirectory, scripts),
	};
}

// A module's extensions are served from /bitrix/js/<module>/, a copy (or a link) of the
// module's install/js/<module>/.
function moduleCoverageRoot(moduleName: string): CoverageRoot
{
	const directory = path.join(getModuleDirectory(moduleName), 'install', 'js', moduleName);
	const packageFactory = PackageFactoryProvider.create();
	const outputByExtension = new Map<string, string | null>();

	// The output of the extension the file lies in: the closest directory with a bundle
	// config. Null when the file is in no extension.
	const findOutput = (fileDirectory: string): string | null => {
		if (!outputByExtension.has(fileDirectory))
		{
			const parent = path.dirname(fileDirectory);
			let output: string | null = null;
			if (BUNDLE_CONFIG_FILES.some((name) => fs.existsSync(path.join(fileDirectory, name))))
			{
				output = path.resolve(packageFactory.create({ path: fileDirectory }).getOutputJsPath());
			}
			else if (parent !== fileDirectory && !path.relative(directory, parent).startsWith('..'))
			{
				output = findOutput(parent);
			}

			outputByExtension.set(fileDirectory, output);
		}

		return outputByExtension.get(fileDirectory);
	};

	return {
		publicPath: `/bitrix/js/${moduleName}/`,
		directory,
		isBundle: (file) => findOutput(path.dirname(file)) === file,
	};
}

/**
 * Coverage of the module's extensions whose bundles the pages loaded. Unlike an extension
 * run, extensions no page loaded are not listed: a module has too many of them for a
 * table of zeros to say anything.
 */
async function reportModuleCoverage(moduleName: string, testsDirectory: string, scripts: ScriptCoverage[]): Promise<CoverageReport>
{
	const root = moduleCoverageRoot(moduleName);
	const { bundles, warnings } = resolveScriptCoverage(scripts, [root]);
	if (bundles.length === 0 && warnings.length === 0)
	{
		warnings.push('No page of the tests in Chromium loaded a bundle of the module');
	}

	const report = await createCoverageReport({
		title: moduleName,
		packageRoot: root.directory,
		entries: bundles,
		outputDirectory: path.join(testsDirectory, 'test-results', 'coverage'),
		warnings,
	});

	return { ...report, shortfalls: checkModuleThresholds(root.directory, report.files) };
}

/**
 * A module has no thresholds of its own: each extension of its report is checked against
 * the thresholds of its bundle.config, and one without thresholds is not checked. The
 * files are those of a report, relative to the directory of the module's extensions.
 */
export function checkModuleThresholds(directory: string, files: CoverageFile[]): CoverageShortfall[]
{
	const packageFactory = PackageFactoryProvider.create();
	const extensionByDirectory = new Map<string, CoverageExtension | null>();

	// The extension a file lies in: the closest directory with a bundle config.
	const findExtension = (fileDirectory: string): CoverageExtension | null => {
		if (!extensionByDirectory.has(fileDirectory))
		{
			const parent = path.dirname(fileDirectory);
			let extension: CoverageExtension | null = null;
			if (BUNDLE_CONFIG_FILES.some((name) => fs.existsSync(path.join(fileDirectory, name))))
			{
				const extensionPackage = packageFactory.create({ path: fileDirectory });
				extension = {
					name: extensionPackage.getName(),
					thresholds: extensionPackage.getBundleConfig().get('tests')?.coverage ?? {},
				};
			}
			else if (parent !== fileDirectory && !path.relative(directory, parent).startsWith('..'))
			{
				extension = findExtension(parent);
			}

			extensionByDirectory.set(fileDirectory, extension);
		}

		return extensionByDirectory.get(fileDirectory);
	};

	return checkExtensionThresholds(files, (file) => findExtension(path.dirname(path.join(directory, file))));
}

/**
 * Single entry point for running e2e tests, whatever the target. Extension and module
 * runs used to have their own near-identical copy of this — now both go through here, so
 * the engine, options and streaming callbacks are wired the same way for both.
 */
export async function runE2eForTarget(target: E2eTarget, args: Record<string, any> = {}): Promise<TestResult>
{
	const engine = new E2ETestEngine(new PlaywrightE2EStrategy());
	const tests = await target.listTests();

	return engine.run({
		projectRoot: Environment.getRoot() ?? process.cwd(),
		testsDirectory: target.testsDirectory,
		hasTests: tests.length > 0,
		headed: args.headed,
		debug: args.debug,
		grep: args.grep,
		project: args.project,
		file: args.file,
		captureNodeOutput: args.captureNodeOutput,
		listOnly: args.listOnly,
		runnerArgs: args.runnerArgs,
		coveragePaths: args.coverage ? target.coveragePaths() : undefined,
		video: args.video,
		onToken: args.onToken,
		onStatus: args.onStatus,
		onBegin: args.onBegin,
	});
}
