import * as path from 'node:path';

import { TraceMap } from '@jridgewell/trace-mapping';

import { UnitTestStrategy } from '../unit-test-strategy';
import { PackageBuilder } from '../../../../services/package-builder';
import { ChefError } from '../../../../../diagnostics/chef-error';
import { CF } from '../../../../../diagnostics/diagnostic-codes';
import { findPlaywrightConfig } from './find-playwright-config';
import { resolveMochaWrapper } from '../../env-test-file';
import { resolvePlaywright } from './resolve-playwright';
import { mapStack } from './map-stack';
import { embedSourceMap } from './embed-source-map';
import { signalReady, waitForDebugger } from './debug-signal';
import { normalizePath } from '../../../../../utils/path/normalize';
import { escapeRegExp } from '../../../../../utils/escape-reg-exp';
import { TEST_FILE_LOADER, TEST_FILE_LOADER_SCRIPT } from './test-file-loader';
import { SAFE_REPORTER, SAFE_REPORTER_SCRIPT } from './safe-reporter';
import { createBrokenFileTokens } from '../../broken-file-tokens';

import type { SourceMap } from 'rollup';
import type { TestFileLoadError } from './test-file-loader';
import type {
	UnitTestOptions,
	BundleCoverage,
	TestResult,
	TestToken,
	ConsoleLog,
} from '../../test-types';

type TestBundle = {
	code: string;
	map: SourceMap | null;
	css: string;
	// Test files, or modules they share, that failed to build: left out of the bundle.
	brokenFiles: BrokenTestFile[];
};

type BrokenTestFile = {
	// A test file, or a module test files share, that failed to build or load (absolute
	// path); null for an error that escaped the per-file loader.
	file: string | null;
	// What happened, shown under the file: "Failed to build" or "Failed to load".
	title: string;
	error: { message: string; stack?: string };
};

type BuildFailure = {
	brokenFiles: BrokenTestFile[];
	// Test files to leave out of the bundle because of these failures.
	skippedFiles: string[];
};

export class PlaywrightUnitStrategy extends UnitTestStrategy
{
	static #bundleCache = new Map<string, Promise<TestBundle>>();

	// How long a run may go without reporting a result before it is taken as stalled. Results
	// come at least once per test, and Mocha fails a test after 10 s by default, so a long
	// silence means the page stopped running tests (an exception inside Mocha or in the
	// page's reporter) rather than a slow test: 5 min is 30 times the default and leaves
	// room for tests that raise their own timeout, while still ending the run well within
	// the time limits CI jobs and shared queues put on a command.
	static stallTimeout = 5 * 60 * 1000;

	// Run-level errors carry their full diagnostic in the message. Their JS stack would
	// point at this file — where the ChefError is constructed — which is meaningless to
	// the user and makes the reporter's code-frame highlight chef's own source. Drop it.
	static #runError(code: string, message: string): ChefError
	{
		const error = new ChefError(code, message);
		error.stack = undefined;

		return error;
	}

	static clearBundleCache(): void
	{
		PlaywrightUnitStrategy.#bundleCache.clear();
	}

	// A test file that fails to build (syntax error, unresolved import) is left out of the
	// bundle and reported on its own, so it doesn't take the other files down with it.
	async #buildTestBundle(options: UnitTestOptions): Promise<TestBundle>
	{
		const brokenFiles: BrokenTestFile[] = [];
		let files = options.file
			? options.testFiles.filter((filePath) => filePath.includes(path.basename(options.file)))
			: options.testFiles;

		while (files.length > 0)
		{
			try
			{
				const bundle = await this.#buildTestFiles(files, options);

				return { ...bundle, brokenFiles };
			}
			catch (error)
			{
				const failure = await this.#findBuildFailure(files, error, options);
				if (!failure)
				{
					throw error;
				}

				brokenFiles.push(...failure.brokenFiles);
				files = files.filter((file) => !failure.skippedFiles.includes(file));
			}
		}

		return { code: '', map: null, css: '', brokenFiles };
	}

	async #buildTestFiles(files: string[], options: UnitTestOptions): Promise<Omit<TestBundle, 'brokenFiles'>>
	{
		const sourceTestsCode = files
			.map((filePath) => `import ${JSON.stringify(filePath.replaceAll('\\', '/'))};`)
			.join('\n');

		const buildEngine = await PackageBuilder.getBuildEngine();
		const buildResult = await buildEngine.buildCode({
			code: sourceTestsCode,
			packageName: options.packageName,
			targets: options.targets,
			packageRoot: options.packageRoot,
			publicPath: options.publicPath,
			typescript: options.typescript,
			inline: options.inline,
			namespace: 'BX.TestsBundle',
			sourcemap: true,
			isolatedFiles: { files, loader: TEST_FILE_LOADER },
		});

		return {
			code: buildResult.code,
			map: buildResult.map ?? null,
			css: buildResult.css,
		};
	}

	// Finds what to blame for a failed bundle build. Returns null when it's not a test
	// file problem: every file fails on the same shared module (the extension source).
	async #findBuildFailure(files: string[], error: unknown, options: UnitTestOptions): Promise<BuildFailure | null>
	{
		// Usual case: the error is in a test file itself, and Rollup names the module.
		const culprit = files.find((file) => PlaywrightUnitStrategy.#isFailedModule(file, error));
		if (culprit)
		{
			return {
				brokenFiles: [PlaywrightUnitStrategy.#toBuildFailure(culprit, error, [], options)],
				skippedFiles: [culprit],
			};
		}

		// The error is in a module test files share (a helper, the extension source):
		// build each file alone and group the failures by the module that broke.
		const failures = new Map<string, { error: unknown; testFiles: string[] }>();
		for (const file of files)
		{
			try
			{
				await this.#buildTestFiles([file], options);
			}
			catch (fileError)
			{
				const failedModule = (fileError as { id?: string })?.id ?? file;
				const group = failures.get(failedModule) ?? { error: fileError, testFiles: [] };
				group.testFiles.push(file);
				failures.set(failedModule, group);
			}
		}

		const skippedFiles = [...failures.values()].flatMap((group) => group.testFiles);
		const isWholeBundleBroken = failures.size === 1
			&& skippedFiles.length === files.length
			&& !files.some((file) => PlaywrightUnitStrategy.#isFailedModule(file, [...failures.values()][0].error));

		if (skippedFiles.length === 0 || isWholeBundleBroken)
		{
			return null;
		}

		return {
			brokenFiles: [...failures].map(([failedModule, group]) => {
				// A test file failing on its own error needs no list of what it took down.
				const affectedFiles = group.testFiles.filter((file) => normalizePath(file) !== normalizePath(failedModule));

				return PlaywrightUnitStrategy.#toBuildFailure(failedModule, group.error, affectedFiles, options);
			}),
			skippedFiles,
		};
	}

	static #isFailedModule(file: string, error: unknown): boolean
	{
		const moduleId = (error as { id?: string })?.id;

		return Boolean(moduleId) && normalizePath(file) === normalizePath(moduleId);
	}

	// One entry per file: the first error is the one to fix, later ones may follow from it.
	static #toLoadFailures(loadErrors: TestFileLoadError[], tracer: TraceMap | null): BrokenTestFile[]
	{
		const failures = new Map<string | null, BrokenTestFile>();

		for (const { file, message, stack } of loadErrors)
		{
			if (failures.has(file))
			{
				continue;
			}

			failures.set(file, {
				file,
				title: 'Failed to load',
				error: {
					message: file ? message : `${message}\nTest files after this point were not loaded`,
					stack: stack && tracer ? mapStack(stack, tracer) : stack,
				},
			});
		}

		return [...failures.values()];
	}

	static #brokenFileName(broken: BrokenTestFile, options: UnitTestOptions): string
	{
		return broken.file ? PlaywrightUnitStrategy.#relativePath(broken.file, options) : 'test bundle';
	}

	static #relativePath(file: string, options: UnitTestOptions): string
	{
		return normalizePath(path.relative(options.packageRoot, file));
	}

	static #toBuildFailure(file: string, error: unknown, affectedFiles: string[], options: UnitTestOptions): BrokenTestFile
	{
		const { message, originalMessage, id, loc } = (error ?? {}) as {
			message?: string;
			originalMessage?: string;
			id?: string;
			loc?: { file?: string; line: number; column: number };
		};

		// Rollup keeps the text without its "[plugin x] path (10:0): " prefix in `originalMessage`.
		// An error thrown by a plugin is passed as is: Babel starts it with the module path ("path: ").
		// A trailing code frame is dropped too; both are rendered from the location below instead.
		const firstLine = String(originalMessage ?? message ?? error).split('\n')[0];
		const modulePrefix = id && originalMessage === undefined
			? new RegExp(`^\\S*${escapeRegExp(path.basename(id))}: `)
			: null;
		const reason = modulePrefix ? firstLine.replace(modulePrefix, '') : firstLine;
		const location = loc ? `${loc.file ?? id}:${loc.line}:${loc.column + 1}` : null;
		const notRun = affectedFiles
			.map((affected) => `\n  • ${PlaywrightUnitStrategy.#relativePath(affected, options)}`)
			.join('');

		return {
			file,
			title: 'Failed to build',
			error: {
				message: affectedFiles.length > 0
					? `${reason}\nTest files that import it were not run:${notRun}`
					: reason,
				stack: location ? `    at ${location}` : undefined,
			},
		};
	}

	// Only the test bundle counts: it holds the extension source and the tests, while every
	// other script on the page belongs to the test runner or to other extensions.
	static #toCoverage(
		entries: Array<{ url: string; source?: string; functions: unknown[] }>,
		bundleCode: string,
		sourceMap: SourceMap | null,
	): BundleCoverage | undefined
	{
		const bundleEntry = entries.find((entry) => entry.source === bundleCode);
		if (!bundleEntry || !sourceMap)
		{
			return undefined;
		}

		return {
			url: 'chef-test-bundle.js',
			source: bundleCode,
			functions: bundleEntry.functions,
			sourceMap,
		};
	}

	// Resolves with true once no result has arrived for `stallTimeout`, false when the run
	// ends first. A run that rejects resolves false too: awaiting it rethrows the error.
	static #waitForResult(run: Promise<unknown>, lastResultAt: () => number): Promise<boolean>
	{
		return new Promise((resolve) => {
			let timer: ReturnType<typeof setTimeout>;

			const check = () => {
				const silence = Date.now() - lastResultAt();
				if (silence >= PlaywrightUnitStrategy.stallTimeout)
				{
					resolve(true);

					return;
				}

				timer = setTimeout(check, PlaywrightUnitStrategy.stallTimeout - silence);
			};

			check();

			run.then(
				() => {
					clearTimeout(timer);
					resolve(false);
				},
				() => {
					clearTimeout(timer);
					resolve(false);
				},
			);
		});
	}

	static #stallError(report: TestToken[]): ChefError
	{
		const seconds = Math.round(PlaywrightUnitStrategy.stallTimeout / 1000);
		const last = [...report].reverse().find((token) => token.title);

		return PlaywrightUnitStrategy.#runError(
			CF.TEST_RUN_STALLED,
			`The test page reported no results for ${seconds} s and the run was stopped.\n`
			+ (last ? `It stalled after "${last.title}".\n` : '')
			+ 'Mocha stopped running tests: an exception escaped into the test runner, or a test '
			+ 'with its timeout turned off (this.timeout(0)) never ended.',
		);
	}

	#getCachedBundle(options: UnitTestOptions): Promise<TestBundle>
	{
		const cacheKey = options.packageRoot + ':' + (options.file ?? '');
		if (!PlaywrightUnitStrategy.#bundleCache.has(cacheKey))
		{
			PlaywrightUnitStrategy.#bundleCache.set(cacheKey, this.#buildTestBundle(options));
		}

		return PlaywrightUnitStrategy.#bundleCache.get(cacheKey)!;
	}

	async run(options: UnitTestOptions): Promise<TestResult>
	{
		let playwrightConfig;
		try
		{
			playwrightConfig = await findPlaywrightConfig(options.packageRoot, options.projectRoot);
		}
		catch (error)
		{
			// A config that exists but can't be loaded (syntax error, missing import) must
			// surface as a real error, not fall through to a config-less run.
			const reason = error instanceof Error ? error.message : String(error);

			return {
				report: [],
				stats: {},
				consoleLogs: [],
				errors: [PlaywrightUnitStrategy.#runError(CF.PLAYWRIGHT_ERROR, `Failed to load Playwright config: ${reason}`)],
			};
		}

		if (playwrightConfig === null)
		{
			return {
				report: [],
				stats: {},
				consoleLogs: [],
				errors: [
					PlaywrightUnitStrategy.#runError(CF.PLAYWRIGHT_CONFIG_NOT_FOUND, 'playwright.config.ts not found. Run `chef init tests` to set up the test environment.'),
				],
			};
		}

		if (!playwrightConfig.use?.baseURL)
		{
			return {
				report: [],
				stats: {},
				consoleLogs: [],
				errors: [
					PlaywrightUnitStrategy.#runError(
						CF.BASE_URL_NOT_SET,
						'baseURL is not set in playwright.config.ts. Add `use: { baseURL: \'http://your-bitrix-host\' }` '
						+ 'so chef knows where the test page lives.',
					),
				],
			};
		}

		const browserType = options.browserType ?? 'chromium';
		const onStatus = options.onStatus ?? (() => {});

		// Statuses are short per-engine stage words: the reporter shows them next to the
		// engine name in the unified status bar (e.g. "○ Chromium building").
		onStatus('starting');
		const playwright = await resolvePlaywright(options.projectRoot);
		const browserLauncher = playwright[browserType];
		if (!browserLauncher)
		{
			return {
				report: [],
				stats: {},
				consoleLogs: [],
				errors: [
					PlaywrightUnitStrategy.#runError(CF.UNKNOWN_BROWSER, `Unknown browser type: ${browserType}`),
				],
			};
		}

		const isDebug = !!options.debug;
		const cdpPort = options.cdpPort;

		let browser;
		if (cdpPort && browserType === 'chromium')
		{
			// Launch Chromium with CDP port, then connect Playwright to it.
			// We can't pass --remote-debugging-port to Playwright's launch()
			// because Playwright uses its own CDP pipe which conflicts.
			const chromiumPath = browserLauncher.executablePath();
			const { spawn } = await import('node:child_process');
			const os = await import('node:os');
			const chromiumProcess = spawn(chromiumPath, [
				`--remote-debugging-port=${cdpPort}`,
				'--no-first-run',
				'--no-default-browser-check',
				`--user-data-dir=${path.join(os.tmpdir(), `chef-debug-${Date.now()}`)}`,
			], { stdio: 'ignore' });

			// Wait for CDP port to be ready
			await new Promise<void>((resolve) => {
				const check = async () => {
					try
					{
						const response = await fetch(`http://localhost:${cdpPort}/json/version`);
						if (response.ok)
						{
							resolve();
							return;
						}
					}
					catch
					{
						// Port not ready yet
					}
					setTimeout(check, 100);
				};

				check();
			});

			browser = await browserLauncher.connectOverCDP(`http://localhost:${cdpPort}`);

			// Ensure Chromium process is killed when browser disconnects
			browser.on('disconnected', () => {
				chromiumProcess.kill();
			});
		}
		else
		{
			browser = await browserLauncher.launch({
				headless: isDebug ? false : !options.headed,
				...(isDebug ? {
					slowMo: 250,
					devtools: true,
					args: ['--auto-open-devtools-for-tabs'],
				} : {}),
			});
		}

		const context = cdpPort
			? browser.contexts()[0] ?? await browser.newContext()
			: await browser.newContext();
		const page = context.pages()[0] ?? await context.newPage();

		const report: TestToken[] = [];
		const consoleLogs: ConsoleLog[] = [];
		let tracer: TraceMap | null = null;
		let lastTokenAt = 0;

		try
		{
			onStatus('building');

			// Subscribe to page events BEFORE goto/addScriptTag to capture all messages
			page.on('console', async (message) => {
				try
				{
					const values: string[] = [];
					for (const arg of message.args())
					{
						try
						{
							const value = await arg.jsonValue();
							values.push(typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value));
						}
						catch
						{
							try
							{
								const str = await arg.evaluate((obj: unknown) => {
									if (obj === null) return 'null';
									if (obj === undefined) return 'undefined';
									if (typeof obj === 'object')
									{
										try
										{
											return JSON.stringify(obj, null, 2);
										}
										catch
										{
											return String(obj);
										}
									}
									return String(obj);
								});
								values.push(str);
							}
							catch
							{
								values.push('[unserializable]');
							}
						}
					}

					const type = message.type();
					consoleLogs.push({ type, text: values.join(' ') });
				}
				catch (err)
				{
					consoleLogs.push({ type: 'error', text: `[console capture error: ${err}]` });
				}
			});

			page.on('pageerror', (error) => {
				consoleLogs.push({ type: 'error', text: error.message });
			});

			// Expose function for browser to send tokens directly via CDP
			await page.exposeFunction('__chefSendToken', (data: string) => {
				lastTokenAt = Date.now();
				try
				{
					const token = JSON.parse(data) as TestToken;
					if (token.id === 'TEST_FAILED' && token.error?.stack && tracer)
					{
						token.error.stack = mapStack(token.error.stack, tracer);
					}
					if (!token.browser)
					{
						token.browser = browserType;
					}
					report.push(token);
					options.onToken?.(token);
				}
				catch
				{
					// Skip malformed tokens
				}
			});

			const { code: testsCodeBundle, map: sourceMap, css, brokenFiles: bundleBrokenFiles } = await this.#getCachedBundle(options);

			tracer = sourceMap ? new TraceMap(sourceMap as any) : null;

			const mochaWrapper = resolveMochaWrapper(options.packageRoot, options.projectRoot);
			const testsPageUrl = new URL(mochaWrapper, playwrightConfig.use.baseURL);
			testsPageUrl.searchParams.set('extension', options.packageName);

			onStatus('preparing');
			const response = await page.goto(testsPageUrl.toString());

			// page.goto only throws on a network error or timeout — a 404/500/302 resolves
			// fine, so without this check a missing mocha-wrapper.php or an unreachable
			// stand would silently load a wrong page and end as "no tests collected".
			if (!response || !response.ok())
			{
				const status = response ? `HTTP ${response.status()}` : 'no response';

				throw PlaywrightUnitStrategy.#runError(
					CF.TEST_PAGE_UNAVAILABLE,
					`Could not load the test page (${status}): ${testsPageUrl.toString()}\n`
					+ 'Check that the baseURL in playwright.config.ts points to a running Bitrix install '
					+ `and that ${mochaWrapper} exists there.\n`
					+ 'Set MOCHA_WRAPPER in .env.test if the runner page lives elsewhere.',
				);
			}

			// Close extra pages (about:blank) so CDP /json only shows the test page.
			// This prevents WipRemoteVmConnection from connecting to the wrong page.
			if (cdpPort)
			{
				for (const p of context.pages())
				{
					if (p !== page)
					{
						await p.close();
					}
				}
			}

			// Normalize to NFC: a pattern pasted on macOS often arrives decomposed (NFD) —
			// e.g. "й" as "и"+combining breve — while the source titles are NFC. Mocha turns
			// the string into a RegExp, which then matches nothing and silently drops every
			// test. NFC makes the pattern match the way the user sees it.
			const grep = options.grep ? options.grep.normalize('NFC') : null;
			const timeout = isDebug ? 60000 : 10000;

			// The page returned 2xx but might still be the wrong one — a login redirect, a
			// stub, or a mocha-wrapper.php that didn't emit the runner. Fail with a clear
			// reason instead of a cryptic "Cannot read properties of undefined (mocha)".
			const hasMocha = await page.evaluate(() => typeof (globalThis as any).mocha !== 'undefined');
			if (!hasMocha)
			{
				throw PlaywrightUnitStrategy.#runError(
					CF.TEST_PAGE_UNAVAILABLE,
					`The test page loaded but Mocha was not found on it: ${testsPageUrl.toString()}\n`
					+ `The page is likely not the test runner — check that ${mochaWrapper} is `
					+ 'served correctly and that the install does not redirect to an authorization page.',
				);
			}

			await page.addScriptTag({ content: SAFE_REPORTER_SCRIPT });

			await page.evaluate(({ grep, timeout, safeReporter }) => {
				// @ts-ignore
				globalThis.mocha.setup({
					ui: 'bdd',
					// @ts-ignore — ProxyReporter is provided by the test page
					reporter: globalThis[safeReporter](ProxyReporter),
					checkLeaks: true,
					globals: [
						// Vue 3 creates these globals when first mounted
						'__VUE__',
						'__VUE_DEVTOOLS_HOOK_REPLAY__',
					],
					timeout,
					inlineDiffs: true,
					color: true,
					...(grep ? { grep } : {}),
				});
			}, { grep, timeout, safeReporter: SAFE_REPORTER });

			onStatus('running');

			const codeWithSourceMap = sourceMap && cdpPort
				? embedSourceMap(testsCodeBundle, sourceMap)
				: testsCodeBundle;

			if (cdpPort)
			{
				// Wait for external debugger to connect BEFORE injecting test scripts.
				// This ensures the debugger receives scriptParsed events and can bind breakpoints.
				signalReady(cdpPort);
				await waitForDebugger();
			}

			if (css)
			{
				await page.addStyleTag({ content: css });
			}

			await page.addScriptTag({ content: TEST_FILE_LOADER_SCRIPT });

			// Started right before the bundle is injected: the test page's own scripts are of
			// no interest. The bundle is an inline script without a URL, hence anonymous ones.
			const collectsCoverage = Boolean(options.coverage) && browserType === 'chromium' && !options.listOnly;
			if (collectsCoverage)
			{
				await page.coverage.startJSCoverage({ reportAnonymousScripts: true, resetOnNavigation: false });
			}

			// Inject test scripts (after debugger is connected when cdpPort is set). Empty when
			// every selected file failed to build: there is nothing to inject.
			if (codeWithSourceMap)
			{
				await page.addScriptTag({
					content: codeWithSourceMap,
				});
			}

			const loadErrors: TestFileLoadError[] = await page.evaluate(() => (globalThis as any).__chefTestFiles.finish());
			const brokenFiles = [
				...bundleBrokenFiles,
				...PlaywrightUnitStrategy.#toLoadFailures(loadErrors, tracer),
			];

			type TestStats = Promise<{ stats: any }>;

			// --list: the bundle is injected (so describe/it have populated mocha.suite), but
			// instead of running we walk the suite tree and emit TEST_LISTED for each test.
			if (options.listOnly)
			{
				if (brokenFiles.length > 0)
				{
					await browser.close();

					return {
						report: [],
						stats: {},
						consoleLogs,
						errors: brokenFiles.map((broken) => {
							const error = new Error(`${PlaywrightUnitStrategy.#brokenFileName(broken, options)}: ${broken.title}: ${broken.error.message}`);
							error.stack = broken.error.stack;

							return error;
						}),
					};
				}

				const listed = await page.evaluate(() => {
					// Iterative DFS on purpose: a named nested function would make the bundler
					// inject a `__name(...)` helper into the serialized page.evaluate body,
					// which is undefined in the browser and throws "__name is not defined".
					// @ts-ignore — mocha is provided by the test page
					const root = globalThis.mocha.suite;
					const stack: Array<{ suite: any; path: string[] }> = [{ suite: root, path: [] }];
					const tests: Array<{ title: string; suite: string[]; pending: boolean }> = [];

					while (stack.length > 0)
					{
						const { suite, path } = stack.pop()!;
						const here = suite.title ? [...path, suite.title] : path;

						for (const test of suite.tests ?? [])
						{
							tests.push({ title: test.title, suite: here, pending: Boolean(test.pending) });
						}
						// Push children in reverse so they pop in source order.
						const children = suite.suites ?? [];
						for (let index = children.length - 1; index >= 0; index--)
						{
							stack.push({ suite: children[index], path: here });
						}
					}

					return tests;
				});

				for (const test of listed)
				{
					const token: TestToken = { id: 'TEST_LISTED', title: test.title, suite: test.suite, pending: test.pending, browser: browserType };
					report.push(token);
					options.onToken?.(token);
				}

				if (!isDebug && !cdpPort)
				{
					await browser.close();
				}

				return { report, stats: {}, consoleLogs, errors: [] };
			}

			lastTokenAt = Date.now();
			const run = page.evaluate((): TestStats => {
				return new Promise((resolve) => {
					// @ts-ignore
					globalThis.mocha.run(() => {
						// @ts-ignore
						resolve({ stats: globalThis.mocha.stats });
					});
				});
			});

			// A debugger paused on a breakpoint is silent too, so a debug run is never cut short.
			const stalled = isDebug || cdpPort
				? null
				: await PlaywrightUnitStrategy.#waitForResult(run, () => lastTokenAt);

			if (stalled)
			{
				run.catch(() => {});
				await browser.close();

				return {
					report,
					stats: {},
					consoleLogs,
					errors: [PlaywrightUnitStrategy.#stallError(report)],
				};
			}

			const { stats } = await run;

			const coverage = collectsCoverage
				? PlaywrightUnitStrategy.#toCoverage(await page.coverage.stopJSCoverage(), codeWithSourceMap, sourceMap)
				: undefined;

			// Tokens arrive via exposeFunction (CDP) — already received by this point

			// A broken file is reported as a failed entry under its name: it shows up among the
			// failures and fails the run, while the other files run as usual. Reported after the
			// run, so in a long list it ends up next to the summary rather than at the top.
			for (const broken of brokenFiles)
			{
				const name = PlaywrightUnitStrategy.#brokenFileName(broken, options);
				for (const token of createBrokenFileTokens(name, broken.title, broken.error, browserType))
				{
					report.push(token);
					options.onToken?.(token);
				}
			}

			const keepOpen = isDebug || !!cdpPort;

			if (!keepOpen)
			{
				await browser.close();
			}

			const debugCleanup = keepOpen
				? async () => {
					// Keep the Node.js event loop alive while waiting
					const keepAlive = setInterval(() => {}, 30_000);

					await new Promise<void>((resolve) => {
						const cleanup = async () => {
							clearInterval(keepAlive);
							resolve();
						};

						browser.on('disconnected', cleanup);
						page.on('close', cleanup);
						process.on('SIGINT', async () => {
							await browser.close();
						});
					});
				}
				: null;

			return {
				report,
				stats,
				consoleLogs,
				errors: [],
				debugCleanup,
				coverage,
			};
		}
		catch (error)
		{
			await browser.close().catch(() => {});

			return {
				report: [],
				stats: {},
				consoleLogs: [],
				errors: [error instanceof Error ? error : new Error(String(error))],
			};
		}
	}

}
