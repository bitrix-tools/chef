import chalk from 'chalk';
import { Command, InvalidArgumentError, Option } from 'commander';
import { SequentialQueue } from '../../utils/sequential-queue';

import { preparePath } from '../../utils/cli/prepare-path';
import { routeRunnerArgs } from '../../utils/cli/runner-args';
import { PackageFactoryProvider } from '../../modules/packages/providers/package-factory-provider';
import { PackageResolver } from '../../modules/packages/package-resolver';
import { findPackages } from '../../utils/package/find-packages';
import { createShutdown } from '../../utils/create-shutdown';
import { TaskRunner } from '../../modules/task/task-runner';
import { runUnitTestsTask } from './tasks/run-unit-tests-task';
import { runEndToEndTestsTask } from './tasks/run-e2e-tests-task';
import { runModuleTestsTask } from './tasks/run-module-tests-task';
import { combinesCoverage, createCombinedCoverageTask, getCombinedCoverageTitle } from './tasks/combined-coverage-task';
import { createSavedCoverageTasks, formatMissingCoverage } from './tasks/saved-coverage-tasks';
import { detectCurrentModule, getModuleTestsDirectory } from './module-tests-dir';
import { extensionTarget, moduleTarget, runE2eForTarget } from './e2e-target';
import { TeamcityReporter } from '../../modules/engines/test/teamcity-reporter';
import { findPlaywrightConfig, getBrowsersFromConfig } from '../../modules/engines/test/unit/playwright/find-playwright-config';
import { PlaywrightUnitStrategy } from '../../modules/engines/test/unit/playwright/playwright-unit-strategy';
import { Environment } from '../../environment/environment';
import { formatInternalError } from '../../diagnostics/format-error';
import { CF } from '../../diagnostics/diagnostic-codes';
import { printSummary, printTaskErrors } from '../../shared/print-summary';
import { isValidConsoleValue, consoleTargetValues } from './console-target';
import { createWatchIgnoredMatcher } from './watch-ignored';
import { formatCoverageReport } from '../../modules/engines/test/coverage/format-coverage-report';
import { DEFAULT_VIDEO_MODE, VIDEO_MODES } from '../../modules/engines/test/e2e/playwright/video-config';
import { findVideoOptionError } from './video-option';

function parseConsoleOption(value: string): string
{
	if (!isValidConsoleValue(value))
	{
		throw new InvalidArgumentError(`Unknown --console target "${value}". Use one of: ${consoleTargetValues()}.`);
	}

	return value;
}
import { test as testJson, testModules as testModulesJson, type TestOptions } from '../../reporters/json/test';
import { emitJson } from '../../reporters/json/emit';
import { testCoverage as testCoverageJson } from '../../reporters/json/test-coverage';
import { createReporterOption } from '../../shared/options/reporter-option';

import type { BasePackage } from '../../modules/packages/base-package';
import type { Task, TaskGroupResult } from '../../modules/task/task-types';
import type { BrowserType, TestToken, BundleCoverage } from '../../modules/engines/test/test-types';
import type { FSWatcher } from 'chokidar';
import type { CoverageReport } from '../../modules/engines/test/coverage/create-coverage-report';

type RunTestsOptions = {
	extensions: string[];
	args: Record<string, any>;
	type?: 'unit' | 'e2e';
};

function createExtensionsStream(extensions: string[], args: Record<string, any>): NodeJS.ReadableStream
{
	if (extensions.length > 0)
	{
		return PackageResolver.resolveStream(extensions);
	}

	const packageFactory = PackageFactoryProvider.create();
	return findPackages({
		startDirectory: args.path,
		packageFactory,
	});
}

async function hasTestsForType(extension: BasePackage, type?: 'unit' | 'e2e'): Promise<boolean>
{
	if (type === 'unit')
	{
		return extension.hasUnitTests();
	}

	if (type === 'e2e')
	{
		return extension.hasEndToEndTests();
	}

	const [unit, e2e] = await Promise.all([
		extension.hasUnitTests(),
		extension.hasEndToEndTests(),
	]);

	return unit || e2e;
}

function runTestsTeamcity({ extensions, args, type }: RunTestsOptions): void
{
	const queue = new SequentialQueue();
	const extensionsStream = createExtensionsStream(extensions, args);
	const reporter = new TeamcityReporter();
	let hasNotFound = false;
	let hasErrors = false;

	extensionsStream
		.on('not-found', ({ message }: { message: string }) => {
			hasNotFound = true;
			console.log('');
			console.log(message);
		})
		.on('data', async ({ extension, explicit }: { extension: BasePackage; explicit: boolean }) => {
			if (!explicit && !(await hasTestsForType(extension, type)))
			{
				return;
			}

			await queue.add(async () => {
				const startedAt = Date.now();
				const combined = await combinesCoverage(extension, args, type);

				if (type !== 'e2e')
				{
					const browsers: BrowserType[] = await (async () => {
						if (args.project)
						{
							const projects: string[] = Array.isArray(args.project) ? args.project : [args.project];
							return projects.filter((p): p is BrowserType => p === 'chromium' || p === 'firefox' || p === 'webkit');
						}

						const config = await findPlaywrightConfig(extension.getPath(), Environment.getRoot());
						return getBrowsersFromConfig(config);
					})();

					const browserLabels: Record<string, string> = {
						chromium: 'Chromium',
						firefox: 'Firefox',
						webkit: 'WebKit',
					};

					let coverage: BundleCoverage | undefined;
					const browserPromises = browsers.map(async (browserType) => {
						const label = browserLabels[browserType] ?? browserType;

						const result = await extension.runUnitTests({
							...args,
							browserType,
							onToken: (token) => reporter.handleToken(token, label),
						});

						if (result.errors.length > 0)
						{
							hasErrors = true;
						}

						coverage ??= result.coverage;

						if (result.debugCleanup)
						{
							await result.debugCleanup();
						}
					});

					await Promise.all(browserPromises);

					const unitCoverageOptions = { checksThresholds: !combined };
					if (coverage && printTeamcityCoverage(await extension.reportUnitTestCoverage(coverage, unitCoverageOptions)))
					{
						hasErrors = true;
					}
				}

				if (type !== 'unit')
				{
					const target = extensionTarget(extension);
					const result = await runE2eForTarget(target, {
						...args,
						onToken: (token, browser) => reporter.handleToken(token, browser),
					});

					if (result.errors.length > 0)
					{
						hasErrors = true;
					}

					const scripts = result.scriptCoverage;
					if (scripts && printTeamcityCoverage(await target.reportCoverage(scripts, { checksThresholds: !combined })))
					{
						hasErrors = true;
					}
				}

				if (combined)
				{
					const coverages = (await extension.loadSavedTestCoverage())
						.filter((coverage) => coverage.measuredAt >= startedAt);
					if (coverages.length > 0)
					{
						const report = await extension.reportCombinedTestCoverage(coverages);
						console.log('');
						console.log(getCombinedCoverageTitle(coverages));
						console.log(formatCoverageReport(report));
						if (report.shortfalls.length > 0)
						{
							hasErrors = true;
						}
					}
				}
			});
		})
		.on('done', async () => {
			await queue.onIdle();

			const { failed } = reporter.finish();
			if (failed > 0 || hasErrors || hasNotFound)
			{
				process.exitCode = 1;
			}

			await new Promise<void>((resolve) => {
				process.stdout.write('', () => resolve());
			});
		})
		.on('error', (err: Error) => {
			console.log(formatInternalError({ code: CF.PACKAGE_READ_ERROR, message: err.message, stack: err.stack }));
			process.exit(1);
		});
}

/**
 * TeamCity output carries the coverage table as plain text after the test messages.
 * Returns whether the coverage fell below a threshold.
 */
function printTeamcityCoverage(report: CoverageReport): boolean
{
	console.log('');
	console.log(formatCoverageReport(report));

	return report.shortfalls.length > 0;
}

async function createTestTasks(extension: BasePackage, args: Record<string, any>, type?: 'unit' | 'e2e'): Promise<Task[]>
{
	const startedAt = Date.now();
	const taskArgs = { ...args, combinesCoverage: await combinesCoverage(extension, args, type) };

	return [
		...(type !== 'e2e' ? [runUnitTestsTask(extension, taskArgs)] : []),
		...(type !== 'unit' ? [runEndToEndTestsTask(extension, taskArgs)] : []),
		...(taskArgs.combinesCoverage ? [createCombinedCoverageTask(extension, startedAt)] : []),
	];
}

/**
 * --list summary: one block with a line per test kind (Unit / E2E), totals summed across
 * every listed extension. Unit and E2E are separate tasks with separate reporters, so the
 * per-kind counts arrive via each task's metrics.listing and are merged here into one block.
 */
function printListingSummary(testResults: TaskGroupResult[]): void
{
	printTaskErrors(testResults);

	const totals = {
		unit: { total: 0, runnable: 0, skipped: 0 },
		e2e: { total: 0, runnable: 0, skipped: 0 },
	};

	for (const group of testResults)
	{
		for (const result of group.results)
		{
			const listing = result.metrics?.listing;
			if (!listing)
			{
				continue;
			}
			const bucket = totals[listing.kind];
			bucket.total += listing.total;
			bucket.runnable += listing.runnable;
			bucket.skipped += listing.skipped;
		}
	}

	const formatLine = (label: string, counts: { total: number; runnable: number; skipped: number }): string => {
		const parts = [chalk.bold(`${counts.total} ${counts.total === 1 ? 'test' : 'tests'}`)];
		parts.push(chalk.green(`${counts.runnable} runnable`));
		if (counts.skipped > 0)
		{
			parts.push(chalk.yellow(`${counts.skipped} skipped`));
		}

		return `  ${chalk.bold(label.padEnd(6))}${parts.join(chalk.gray(' · '))}`;
	};

	const lines: string[] = [];
	if (totals.unit.total > 0)
	{
		lines.push(formatLine('Unit', totals.unit));
	}
	if (totals.e2e.total > 0)
	{
		lines.push(formatLine('E2E', totals.e2e));
	}

	if (lines.length === 0)
	{
		return;
	}

	console.log('');
	console.log(`  ${chalk.bold('Summary')}`);
	console.log(lines.join('\n'));
	console.log('');
}

/**
 * Run options the JSON layer takes from the command line. Shared by extension and module
 * runs so a new option cannot reach one of them and silently miss the other.
 */
function toJsonTestOptions(args: Record<string, any>): TestOptions
{
	return {
		headed: args.headed,
		debug: args.debug,
		grep: args.grep,
		project: args.project,
		listOnly: args.list,
		runnerArgs: args.runnerArgs,
		coverage: args.coverage,
		video: args.video,
	};
}

/**
 * JSON output must stay parseable even when the options themselves are rejected, so the
 * refusal is reported as a JSON result rather than a line of text.
 */
async function denyJsonOption(message: string): Promise<never>
{
	await emitJson({
		success: false,
		command: 'test',
		error: { code: CF.OPTION_DENIED, message },
		extensions: [],
		notFound: [],
		summary: {
			total: 0, passed: 0, failed: 0, durationMs: 0,
			errorCount: 1, warningCount: 0,
			tests: { total: 0, passed: 0, failed: 0, skipped: 0 },
		},
	});
	process.exit(2);
}

/**
 * A rejected option: a JSON result with --reporter json, a line of text otherwise.
 */
async function rejectOption(message: string, args: Record<string, any>): Promise<never>
{
	if (args.reporter === 'json')
	{
		await denyJsonOption(message);
	}

	console.log('');
	console.log(chalk.yellow(message));
	process.exit(1);
}

/**
 * TeamCity messages describe a test run: there is no way to report tests that were only
 * listed, and running them instead (what happened before) is the opposite of --list.
 */
function reportTeamcityListing(args: Record<string, any>): boolean
{
	if (!args.list || args.reporter !== 'teamcity')
	{
		return false;
	}

	console.log('');
	console.log(chalk.yellow('--list cannot be combined with --reporter teamcity.'));

	return true;
}

async function runTestsJson({ extensions, args, type }: RunTestsOptions): Promise<void>
{
	if (args.watch)
	{
		await denyJsonOption('--watch is not supported with --reporter json');
	}

	const result = await testJson({
		...toJsonTestOptions(args),
		extension: extensions.length > 0 ? extensions : undefined,
		path: extensions.length > 0 ? undefined : args.path,
		kind: type ?? 'all',
		file: args.file,
	});
	await emitJson(result);
	process.exit(result.success ? 0 : 1);
}

function runTests({ extensions, args, type }: RunTestsOptions): void
{
	const videoError = findVideoOptionError(args.video, type);
	if (videoError)
	{
		void rejectOption(videoError, args);
		return;
	}

	if (reportUnquotedGrep(extensions, args))
	{
		process.exit(1);
	}

	if (args.list && args.watch)
	{
		console.log('');
		console.log(chalk.yellow('--list cannot be combined with --watch.'));
		process.exit(1);
	}

	if (reportTeamcityListing(args))
	{
		process.exit(1);
	}

	if (args.reporter === 'json')
	{
		void runTestsJson({ extensions, args, type });
		return;
	}

	if (args.reporter === 'teamcity')
	{
		return runTestsTeamcity({ extensions, args, type });
	}

	const queue = new SequentialQueue();
	const extensionsStream = createExtensionsStream(extensions, args);

	const testResults: TaskGroupResult[] = [];
	const startTime = Date.now();
	const watchers: Array<FSWatcher> = [];
	let hasNotFound = false;

	extensionsStream
		.on('not-found', ({ message }: { message: string }) => {
			hasNotFound = true;
			console.log('');
			console.log(message);
		})
		.on('data', async ({ extension, explicit }: { extension: BasePackage; explicit: boolean }) => {
			if (!explicit && !(await hasTestsForType(extension, type)))
			{
				return;
			}

			await queue.add(async () => {
				const result = await TaskRunner.run({
					title: extension.getName(),
					tasks: await createTestTasks(extension, args, type),
					showSummary: false,
					suppressErrorDetails: true,
				});
				testResults.push(result);
			});

			if (args.watch)
			{
				await queue.add(async () => {
					const name = extension.getName();
					const chokidar = await import('chokidar');
					const watchDirs = [
						extension.getSourceDirectoryPath(),
						...(type !== 'e2e' ? [extension.getUnitTestsDirectoryPath()] : []),
						...(type !== 'unit' ? [extension.getEndToEndTestsDirectoryPath()] : []),
					];
					const watcher = chokidar.watch(watchDirs, {
						ignoreInitial: true,
						ignored: createWatchIgnoredMatcher(watchDirs),
					});

					watchers.push(watcher);

					let running = false;
					let pendingRerun = false;
					let debounceTimer: ReturnType<typeof setTimeout> | null = null;

					const rerun = async () => {
						running = true;
						PlaywrightUnitStrategy.clearBundleCache();
						const freshTasks = await createTestTasks(extension, args, type);
						await TaskRunner.run({
							title: name,
							tasks: freshTasks,
							showSummary: false,
							suppressErrorDetails: true,
						});
						running = false;

						if (pendingRerun)
						{
							pendingRerun = false;
							rerun();
						}
					};

					watcher.on('change', () => {
						if (debounceTimer)
						{
							clearTimeout(debounceTimer);
						}

						debounceTimer = setTimeout(() => {
							debounceTimer = null;

							if (running)
							{
								pendingRerun = true;
								return;
							}

							rerun();
						}, 300);
					});
				});
			}
		})
		.on('done', async ({ count }) => {
			await queue.onIdle();

			if (args.watch)
			{
				if (count === 1)
				{
					console.log(`\n${chalk.green('✔')} Watcher started`);
				}
				else
				{
					console.log(`\n${chalk.green('✔')} Watcher started for ${count} extensions`);
				}
			}
			else
			{
				if (args.list)
				{
					printListingSummary(testResults);
				}
				else
				{
					printSummary(testResults, startTime, { isTestRun: true });
				}

				const hasFailed = testResults.some((result) => result.failed > 0);
				process.exit(hasFailed || hasNotFound ? 1 : 0);
			}
		})
		.on('error', (err: Error) => {
			console.log(formatInternalError({ code: CF.PACKAGE_READ_ERROR, message: err.message, stack: err.stack }));
			process.exit(1);
		});

	if (args.watch)
	{
		const shutdown = createShutdown(async () => {
			console.log('\nWatcher stopped...');

			for await (const watcher of watchers)
			{
				await watcher.close();
			}

			await queue.onIdle();

			console.log('Goodbye!');
		});

		process.on('SIGINT', shutdown);
		process.on('SIGTERM', shutdown);
		if (process.platform !== 'win32')
		{
			process.on('SIGTSTP', shutdown);
		}
	}
}

/**
 * The Playwright options worth surfacing in `--help`. Not the full runner CLI — every
 * option chef does not claim reaches Playwright anyway — just the ones people actually
 * reach for, so they are discoverable without a trip to the Playwright docs.
 */
const PLAYWRIGHT_HELP = `
Playwright options (e2e tests, forwarded to the runner):
  -u, --update-snapshots     Update reference screenshots and snapshots
  --repeat-each <N>          Run each test N times (hunting flaky tests)
  --retries <N>              Retry a failing test up to N times
  --workers <N>              Number of parallel workers (1 to run serially)
  --timeout <ms>             Per-test timeout, 0 for unlimited
  --max-failures <N>         Stop the run after N failures
  --trace <mode>             Collect a trace: on, off, retain-on-failure, …
  --last-failed              Re-run only the tests that failed last time
  --only-changed [ref]       Run only tests changed since ref
  --ignore-snapshots         Skip screenshot and snapshot comparisons
  --forbid-only              Fail if a test.only was left in the code
  --shard <current/all>      Run one shard of the suite, e.g. 3/5

Any other Playwright option is forwarded as well — see
https://playwright.dev/docs/test-cli
`;

const commonOptions = (cmd: Command, forwardsToRunner = true) => cmd
	.option('-w, --watch', 'Watch files and rerun tests on changes')
	.option('-p, --path [path]', 'Search for extensions and tests starting from this directory', preparePath, process.cwd())
	.option('--headed', 'Run browser tests in headed mode')
	.option('--debug', 'Run tests in debug mode (slower, more logs)')
	.option('--grep <pattern>', 'Run only tests that match the given pattern')
	.option('--project <projects...>', 'Run tests in the specified Playwright projects')
	.addOption(createReporterOption(['default', 'json', 'teamcity']))
	.option('--console [target]', 'Print test output: browser (in-page console), node (test process stdout), or all. Bare --console means browser.', parseConsoleOption)
	.option('--cdp-port <port>', 'Launch browser with Chrome DevTools Protocol on this port', parseInt)
	.option('--list', 'List the tests that would run, without running them')
	.option('--coverage', 'Measure code coverage of the source by the tests (Chromium)')
	.addOption(new Option('--video [mode]', `Record videos of e2e tests in a Playwright video mode: ${VIDEO_MODES.join(', ')}. A bare --video keeps the videos of failed tests`)
		.preset(DEFAULT_VIDEO_MODE))
	.addHelpText('after', forwardsToRunner ? PLAYWRIGHT_HELP : '');

function resolveModules(rawModules: string[]): { modules: string[]; file?: string }
{
	const { extensions: moduleArgs, file } = splitExtensionsAndFile(rawModules);

	// No module given → use the one the cwd belongs to.
	if (moduleArgs.length === 0)
	{
		const current = detectCurrentModule();
		if (!current)
		{
			console.log('');
			console.log('Specify a module: chef test module <module...> (or run inside a module directory).');
			process.exit(1);
		}

		return { modules: [current], file };
	}

	return { modules: moduleArgs, file };
}

function runModuleTestsTeamcity(modules: string[], args: Record<string, any>): void
{
	const reporter = new TeamcityReporter();

	void (async () => {
		let hasErrors = false;

		for (const moduleName of modules)
		{
			const target = moduleTarget(moduleName);
			// eslint-disable-next-line no-await-in-loop
			const result = await runE2eForTarget(target, {
				...args,
				onToken: (token: TestToken, browser?: string) => reporter.handleToken(token, browser),
			});

			if (result.errors.length > 0)
			{
				hasErrors = true;
			}

			// eslint-disable-next-line no-await-in-loop
			if (result.scriptCoverage && printTeamcityCoverage(await target.reportCoverage(result.scriptCoverage)))
			{
				hasErrors = true;
			}
		}

		const { failed } = reporter.finish();
		if (failed > 0 || hasErrors)
		{
			process.exitCode = 1;
		}

		await new Promise<void>((resolve) => {
			process.stdout.write('', () => resolve());
		});
	})();
}

async function runModuleTests(rawModules: string[], args: Record<string, any>): Promise<void>
{
	const videoError = findVideoOptionError(args.video);
	if (videoError)
	{
		await rejectOption(videoError, args);
	}

	// JSON must always emit parseable output, so resolve modules here (without the
	// text-printing / exit that resolveModules does) and let the JSON layer report an
	// unresolved target as a valid result.
	if (args.reporter === 'json')
	{
		if (args.watch)
		{
			await denyJsonOption('--watch is not supported with --reporter json');
		}

		const { extensions: jsonModules, file: jsonFile } = splitExtensionsAndFile(rawModules);
		if (reportUnquotedGrep(jsonModules, args))
		{
			process.exit(1);
		}

		const result = await testModulesJson(jsonModules, {
			...toJsonTestOptions(args),
			file: jsonFile,
		});
		await emitJson(result);
		process.exit(result.success ? 0 : 1);
	}

	const { modules, file } = resolveModules(rawModules);
	const moduleArgs = { ...args, file };

	if (reportUnquotedGrep(modules, args) || reportTeamcityListing(args))
	{
		process.exit(1);
	}

	if (args.reporter === 'teamcity')
	{
		return runModuleTestsTeamcity(modules, moduleArgs);
	}

	const runModule = async (moduleName: string): Promise<TaskGroupResult> => TaskRunner.run({
		title: moduleName,
		tasks: [runModuleTestsTask(moduleName, moduleArgs)],
		showSummary: false,
		suppressErrorDetails: true,
	});

	if (args.watch)
	{
		await runModuleTestsWatch(modules, runModule);
		return;
	}

	const testResults: TaskGroupResult[] = [];
	const startTime = Date.now();

	for (const moduleName of modules)
	{
		// eslint-disable-next-line no-await-in-loop
		testResults.push(await runModule(moduleName));
	}

	if (args.list)
	{
		printListingSummary(testResults);
	}
	else
	{
		printSummary(testResults, startTime, { isTestRun: true, unitLabel: 'Modules' });
	}

	const hasFailed = testResults.some((result) => result.failed > 0);
	process.exit(hasFailed ? 1 : 0);
}

async function runModuleTestsWatch(
	modules: string[],
	runModule: (moduleName: string) => Promise<TaskGroupResult>,
): Promise<void>
{
	const chokidar = await import('chokidar');
	const watchers: FSWatcher[] = [];

	for (const moduleName of modules)
	{
		// eslint-disable-next-line no-await-in-loop
		await runModule(moduleName);

		const testsDirectory = getModuleTestsDirectory(moduleName);
		const watcher = chokidar.watch(testsDirectory, {
			ignoreInitial: true,
			ignored: createWatchIgnoredMatcher([testsDirectory]),
		});
		watchers.push(watcher);

		let running = false;
		let pendingRerun = false;
		let debounceTimer: ReturnType<typeof setTimeout> | null = null;

		const rerun = async (): Promise<void> => {
			running = true;
			await runModule(moduleName);
			running = false;

			if (pendingRerun)
			{
				pendingRerun = false;
				void rerun();
			}
		};

		watcher.on('change', () => {
			if (debounceTimer)
			{
				clearTimeout(debounceTimer);
			}

			debounceTimer = setTimeout(() => {
				debounceTimer = null;

				if (running)
				{
					pendingRerun = true;
					return;
				}

				void rerun();
			}, 300);
		});
	}

	console.log(modules.length === 1
		? `\n${chalk.green('✔')} Watcher started`
		: `\n${chalk.green('✔')} Watcher started for ${modules.length} modules`);

	const shutdown = createShutdown(async () => {
		console.log('\nWatcher stopped...');
		for await (const watcher of watchers)
		{
			await watcher.close();
		}
		console.log('Goodbye!');
	});

	process.on('SIGINT', shutdown);
	process.on('SIGTERM', shutdown);
	if (process.platform !== 'win32')
	{
		process.on('SIGTSTP', shutdown);
	}
}

export const testCommand = new Command('test');

/**
 * Options routed to Playwright by the parse override below, read back by the action
 * handlers. Routing has to happen before Commander parses (it would reject the options as
 * unknown), and Commander gives an action handler no way to see what was removed — hence
 * the hand-off through a module-level value. One command runs per process, so a single
 * slot is enough.
 */
let pendingRunnerArgs: string[] = [];

function takeRunnerArgs(): string[]
{
	return pendingRunnerArgs;
}

/**
 * chef owns the options that shape its own run and forwards the rest to Playwright, so
 * `chef test e2e ui.buttons --update-snapshots` works without chef re-declaring the whole
 * runner CLI. The split must happen before Commander sees the arguments, so parseAsync is
 * wrapped rather than an option or hook added.
 */
const parseTestCommand = testCommand.parseAsync.bind(testCommand);
testCommand.parseAsync = (argv?: readonly string[], options?: Parameters<Command['parseAsync']>[1]) => {
	if (argv)
	{
		const { chefArgs, runnerArgs } = routeRunnerArgs([...argv]);
		pendingRunnerArgs = runnerArgs;

		return parseTestCommand(chefArgs, options);
	}

	return parseTestCommand(argv, options);
};

testCommand
	.description('Run unit and end-to-end tests for extensions')
	.argument('[extensions...]', 'Extensions to test (e.g. main.core ui.buttons)');

commonOptions(testCommand)
	.action((extensions: string[], _opts, command: Command): void => {
		runTests({ extensions, args: { ...command.optsWithGlobals(), runnerArgs: takeRunnerArgs() } });
	});

function splitExtensionsAndFile(args: string[]): { extensions: string[]; file?: string }
{
	if (args.length === 0)
	{
		return { extensions: [] };
	}

	const last = args[args.length - 1];
	const isFile = /\.(test|spec)\.(ts|js)$/.test(last) || /\.(test|spec)$/.test(last);
	if (isFile)
	{
		return { extensions: args.slice(0, -1), file: last };
	}

	return { extensions: args };
}

// Extension names are dotted/hyphenated slugs (main.core, ui.icon-set.solid, *). An
// argument with spaces or non-latin letters is almost never an extension — it's usually a
// word from a `--grep` phrase that lost its quotes, so the shell split it into positional
// args. Detecting this is a hard input error: continuing would both spam "Extension <word>
// not found" and run a truncated grep, so the caller aborts on a true return.
const EXTENSION_NAME_PATTERN = /^[a-z0-9.*_-]+$/i;

export function reportUnquotedGrep(extensions: string[], args: Record<string, any>): boolean
{
	if (!args.grep || extensions.length === 0)
	{
		return false;
	}

	const stray = extensions.filter((name) => !EXTENSION_NAME_PATTERN.test(name));
	if (stray.length === 0)
	{
		return false;
	}

	const phrase = [args.grep, ...stray].join(' ');
	console.log('');
	console.log(chalk.yellow(
		`These look like words of a --grep phrase, not extensions: ${stray.map((s) => chalk.bold(s)).join(', ')}`,
	));
	console.log(chalk.yellow(`Quote a pattern that contains spaces: ${chalk.bold(`--grep '${phrase}'`)}`));

	return true;
}

const unitCommand = new Command('unit')
	.description('Run only unit tests')
	.argument('[args...]', 'Extensions to test and optionally a test file (e.g. main.core ui.buttons dom.test.ts)');

commonOptions(unitCommand, false)
	.action(async (rawArgs: string[], _opts, command: Command): Promise<void> => {
		const args = command.optsWithGlobals();
		const runnerArgs = takeRunnerArgs();
		if (runnerArgs.length > 0)
		{
			// Unit tests run in-browser under chef's own harness, not the Playwright CLI —
			// there is no runner process to forward these to, and silently dropping them
			// would repeat exactly the bug this routing was added to fix.
			if (args.reporter === 'json')
			{
				await denyJsonOption(
					`Unknown option for unit tests: ${runnerArgs.join(' ')}. Playwright runner options apply to e2e tests only.`,
				);
			}

			console.log('');
			console.log(chalk.yellow(`Unknown option for unit tests: ${chalk.bold(runnerArgs.join(' '))}`));
			console.log(chalk.yellow('Playwright runner options apply to e2e tests only (chef test e2e).'));
			process.exit(1);
		}

		const { extensions, file } = splitExtensionsAndFile(rawArgs);
		runTests({ extensions, args: { ...args, file }, type: 'unit' });
	});

const e2eCommand = new Command('e2e')
	.description('Run only e2e tests')
	.argument('[args...]', 'Extensions to test and optionally a test file (e.g. main.core ui.buttons button.spec.ts)');

commonOptions(e2eCommand)
	.action((rawArgs: string[], _opts, command: Command): void => {
		const args = command.optsWithGlobals();
		const { extensions, file } = splitExtensionsAndFile(rawArgs);
		runTests({ extensions, args: { ...args, file, runnerArgs: takeRunnerArgs() }, type: 'e2e' });
	});

const moduleCommand = new Command('module')
	.description('Run module-level scenario e2e tests from <module>/tests/chef/e2e')
	.argument('[modules...]', 'Modules to test (e.g. crm sale); defaults to the current module');

commonOptions(moduleCommand)
	.action((rawArgs: string[], _opts, command: Command): void => {
		const args = command.optsWithGlobals();
		runModuleTests(rawArgs, { ...args, runnerArgs: takeRunnerArgs() });
	});

/**
 * A report from the coverage the last runs with --coverage saved, without running the
 * tests: the table of each kind saved, the total of unit and e2e, the thresholds and the
 * report files, as after the runs.
 */
async function reportCoverage(extensions: string[], args: Record<string, any>): Promise<void>
{
	if (args.reporter === 'json')
	{
		const result = await testCoverageJson({
			extension: extensions.length > 0 ? extensions : undefined,
			path: extensions.length > 0 ? undefined : args.path,
		});
		await emitJson(result);
		process.exit(result.success ? 0 : 1);
	}

	const queue = new SequentialQueue();
	const results: TaskGroupResult[] = [];
	const startTime = Date.now();
	let hasNotFound = false;

	createExtensionsStream(extensions, args)
		.on('not-found', ({ message }: { message: string }) => {
			hasNotFound = true;
			console.log('');
			console.log(message);
		})
		.on('data', ({ extension, explicit }: { extension: BasePackage; explicit: boolean }) => {
			// Queued at once: the end of the stream waits for the queue only.
			void queue.add(async () => {
				const coverages = await extension.loadSavedTestCoverage();
				if (coverages.length === 0 && !explicit)
				{
					return;
				}

				results.push(await TaskRunner.run({
					title: extension.getName(),
					tasks: createSavedCoverageTasks(extension, coverages),
					showSummary: false,
				}));
			});
		})
		.on('done', async () => {
			await queue.onIdle();

			if (results.length === 0 && !hasNotFound)
			{
				console.log('');
				console.log(chalk.yellow(formatMissingCoverage()));
				process.exit(1);
			}

			printSummary(results, startTime);
			process.exit(hasNotFound || results.some((result) => result.failed > 0) ? 1 : 0);
		})
		.on('error', (err: Error) => {
			console.log(formatInternalError({ code: CF.PACKAGE_READ_ERROR, message: err.message, stack: err.stack }));
			process.exit(1);
		});
}

const coverageCommand = new Command('coverage')
	.description('Report the coverage saved by the last test runs with --coverage, without running the tests')
	.argument('[extensions...]', 'Extensions to report on (e.g. main.core ui.buttons)')
	.option('-p, --path [path]', 'Search for extensions with saved coverage starting from this directory', preparePath, process.cwd())
	.addOption(createReporterOption(['default', 'json']))
	.action(async (extensions: string[], _opts, command: Command): Promise<void> => {
		const args = command.optsWithGlobals();
		const runnerArgs = takeRunnerArgs();
		if (runnerArgs.length > 0)
		{
			const message = `Unknown option for the coverage report: ${runnerArgs.join(' ')}`;
			if (args.reporter === 'json')
			{
				await denyJsonOption(message);
			}

			console.log('');
			console.log(chalk.yellow(message));
			process.exit(1);
		}

		await reportCoverage(extensions, args);
	});

testCommand
	.addCommand(unitCommand)
	.addCommand(e2eCommand)
	.addCommand(moduleCommand)
	.addCommand(coverageCommand);
