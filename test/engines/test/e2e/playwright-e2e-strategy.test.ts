import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

import { describe, it, beforeEach, afterEach } from 'mocha';
import { assert } from 'chai';

import { PlaywrightE2EStrategy } from '../../../../src/modules/engines/test/e2e/playwright/playwright-e2e-strategy';

import type { E2ETestOptions } from '../../../../src/modules/engines/test/test-types';

// These are integration tests: they spawn a real `npx playwright`. The point is that a
// failed run must surface an error to the user instead of an empty "no tests collected"
// result. The broken-config cases fail during config load, before any browser launches,
// so they stay fast and deterministic.
describe('PlaywrightE2EStrategy error surfacing', function () {
	// Integration tests spawn a real `npx playwright`; compiling a spec and launching a
	// project takes longer than Mocha's 2s default.
	this.timeout(60000);

	let tmpDir: string;
	let testsDir: string;

	// chef's own node_modules — linked into the temp project so specs that import
	// '@playwright/test' can resolve it (only needed by tests that actually compile a spec).
	const chefNodeModules = path.resolve(import.meta.dirname, '../../../../node_modules');

	beforeEach(() => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chef-e2e-'));
		testsDir = path.join(tmpDir, 'tests');
		fs.mkdirSync(testsDir, { recursive: true });
		fs.symlinkSync(chefNodeModules, path.join(tmpDir, 'node_modules'), 'dir');
	});

	afterEach(() => {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	});

	function options(): E2ETestOptions
	{
		return {
			projectRoot: tmpDir,
			testsDirectory: testsDir,
			hasTests: true,
		};
	}

	it('returns an error (not an empty result) when the config has a syntax error', async () => {
		fs.writeFileSync(path.join(tmpDir, 'playwright.config.ts'), 'export default { this is broken');

		const result = await new PlaywrightE2EStrategy().run(options());

		assert.isNotEmpty(result.errors, 'a broken config must produce an error');
		assert.isEmpty(result.report);
		// The run error must not carry a JS stack: it would point at chef's own source
		// (where the ChefError is constructed) and make the reporter's code-frame highlight
		// the wrong file. The real cause lives in the message.
		assert.isUndefined(result.errors[0].stack, 'run error must not carry a misleading stack');
	});

	it('returns an error when the config imports a missing module', async () => {
		fs.writeFileSync(
			path.join(tmpDir, 'playwright.config.ts'),
			'import missing from "./does-not-exist";\nexport default missing;',
		);

		const result = await new PlaywrightE2EStrategy().run(options());

		assert.isNotEmpty(result.errors, 'an unloadable config must produce an error');
	});

	function writeBrokenSpecs(): void
	{
		fs.writeFileSync(
			path.join(tmpDir, 'playwright.config.ts'),
			"export default { testDir: './tests', projects: [{ name: 'chromium', use: { defaultBrowserType: 'chromium' } }] };",
		);
		fs.writeFileSync(
			path.join(testsDir, 'broken.spec.ts'),
			"import { thing } from './missing-module';\nimport { test } from '@playwright/test';\ntest('x', () => { void thing; });",
		);
		fs.writeFileSync(
			path.join(testsDir, 'syntax.spec.ts'),
			"import { test } from '@playwright/test';\ntest('y', () => {\n\tconst value = ;\n});",
		);
	}

	it('reports a spec that fails to load as a failed entry and runs the other specs', async () => {
		writeBrokenSpecs();
		fs.writeFileSync(
			path.join(testsDir, 'working.spec.ts'),
			"import { test, expect } from '@playwright/test';\ntest('works', () => { expect(1).toBe(1); });",
		);

		const result = await new PlaywrightE2EStrategy().run({ ...options(), project: 'chromium' });

		assert.deepEqual(result.errors.map((error) => error.message), [], 'broken specs must not fail the whole run');
		assert.isTrue(result.report.some((token) => token.id === 'TEST_PASSED' && token.title === 'works'));

		// Each broken spec is a failed entry in a suite named after the file.
		const failed = result.report.filter((token) => token.id === 'TEST_FAILED');
		assert.deepEqual(failed.map((token) => token.suite[0]).sort(), ['broken.spec.ts', 'syntax.spec.ts']);
		assert.isTrue(failed.every((token) => token.title === 'Failed to load'));
		// The entry must carry the actual cause, not just a bare exit code.
		assert.include(failed.find((token) => token.suite[0] === 'broken.spec.ts').error.message, 'missing-module');
		assert.include(failed.find((token) => token.suite[0] === 'syntax.spec.ts').error.stack, 'syntax.spec.ts:3:');
	});

	it('reports a spec of an ES module that imports a missing package under its file name', async () => {
		// In an ES module Playwright places this error at "<anonymous>": only the message
		// names the spec ("imported from .../package.spec.ts").
		fs.writeFileSync(path.join(tmpDir, 'package.json'), '{ "type": "module" }');
		fs.writeFileSync(
			path.join(tmpDir, 'playwright.config.ts'),
			"export default { testDir: './tests', projects: [{ name: 'chromium', use: { defaultBrowserType: 'chromium' } }] };",
		);
		fs.writeFileSync(
			path.join(testsDir, 'package.spec.ts'),
			"import { parse } from 'chef-no-such-package';\nimport { test } from '@playwright/test';\ntest('x', () => { void parse; });",
		);
		fs.writeFileSync(
			path.join(testsDir, 'working.spec.ts'),
			"import { test, expect } from '@playwright/test';\ntest('works', () => { expect(1).toBe(1); });",
		);

		const result = await new PlaywrightE2EStrategy().run({ ...options(), project: 'chromium' });

		assert.deepEqual(result.errors.map((error) => error.message), []);
		assert.isTrue(result.report.some((token) => token.id === 'TEST_PASSED' && token.title === 'works'));
		const failed = result.report.filter((token) => token.id === 'TEST_FAILED');
		assert.deepEqual(failed.map((token) => token.suite[0]), ['package.spec.ts']);
		assert.include(failed[0].error.message, 'chef-no-such-package');
		assert.notInclude(failed[0].error.stack ?? '', '<anonymous>');
	});

	it('reports the broken specs without an error when no spec can load', async () => {
		writeBrokenSpecs();

		const result = await new PlaywrightE2EStrategy().run({ ...options(), project: 'chromium' });

		assert.deepEqual(result.errors.map((error) => error.message), []);
		assert.deepEqual(
			result.report.map((token) => token.id),
			['SUITE_START', 'TEST_FAILED', 'SUITE_END', 'SUITE_START', 'TEST_FAILED', 'SUITE_END'],
		);
	});

	it('keeps the load error as a run error when a file filter is set', async () => {
		writeBrokenSpecs();

		// Excluding a file would widen the user's own file filter, so the run is not retried.
		const result = await new PlaywrightE2EStrategy().run({ ...options(), project: 'chromium', file: 'broken' });

		assert.isNotEmpty(result.errors, 'a spec that cannot compile must produce an error');
		assert.include(result.errors[0].message, 'missing-module');
	});

	it('does not run Playwright at all when there are no test files', async () => {
		const result = await new PlaywrightE2EStrategy().run({ ...options(), hasTests: false });

		// hasTests:false is the legitimate empty case — no error, no report.
		assert.isEmpty(result.errors);
		assert.isEmpty(result.report);
	});

	function writePassingSpecWithLog(): void
	{
		fs.writeFileSync(
			path.join(tmpDir, 'playwright.config.ts'),
			"export default { testDir: './tests', projects: [{ name: 'chromium', use: { defaultBrowserType: 'chromium' } }] };",
		);
		fs.writeFileSync(
			path.join(testsDir, 'log.spec.ts'),
			"import { test, expect } from '@playwright/test';\n"
			+ "test('logs', async () => { console.log('CHEF_NODE_MARKER value'); expect(1).toBe(1); });",
		);
	}

	it('captures the spec Node stdout when captureNodeOutput is set', async () => {
		writePassingSpecWithLog();

		const result = await new PlaywrightE2EStrategy().run({ ...options(), project: 'chromium', captureNodeOutput: true });

		assert.isEmpty(result.errors);
		assert.isArray(result.nodeOutput);
		const messages = (result.nodeOutput ?? []).flatMap((section) => section.messages);
		assert.isTrue(
			messages.some((message) => message.includes('CHEF_NODE_MARKER')),
			'console.log from the spec must be captured',
		);
	});

	it('does not collect Node stdout when captureNodeOutput is not set', async () => {
		writePassingSpecWithLog();

		const result = await new PlaywrightE2EStrategy().run({ ...options(), project: 'chromium' });

		assert.isEmpty(result.errors);
		assert.isUndefined(result.nodeOutput, 'without the flag nodeOutput must stay unset');
	});

	it('matches a grep pattern pasted in NFD against an NFC test title (normalizes to NFC)', async () => {
		fs.writeFileSync(
			path.join(tmpDir, 'playwright.config.ts'),
			"export default { testDir: './tests', projects: [{ name: 'chromium', use: { defaultBrowserType: 'chromium' } }] };",
		);
		// Title with "й" written in NFC (the normal on-disk form).
		fs.writeFileSync(
			path.join(testsDir, 'ru.spec.ts'),
			"import { test, expect } from '@playwright/test';\n"
			+ "test('русский тест', async () => { expect(1).toBe(1); });",
		);

		// Same word decomposed to NFD, as it arrives from a macOS paste. Without the
		// strategy normalizing to NFC, this would match nothing and report zero tests.
		const grep = 'русский'.normalize('NFD');
		assert.notEqual(grep, 'русский', 'NFD form must differ byte-wise from NFC');

		const result = await new PlaywrightE2EStrategy().run({ ...options(), project: 'chromium', grep });

		assert.isEmpty(result.errors);
		const passed = result.report.filter((token) => token.id === 'TEST_PASSED');
		assert.lengthOf(passed, 1, 'the NFD pattern must match the NFC title after normalization');
	});

	it('lists tests without running them when listOnly is set', async () => {
		fs.writeFileSync(
			path.join(tmpDir, 'playwright.config.ts'),
			"export default { testDir: './tests', projects: [{ name: 'chromium', use: { defaultBrowserType: 'chromium' } }] };",
		);
		fs.writeFileSync(
			path.join(testsDir, 'list.spec.ts'),
			"import { test, expect } from '@playwright/test';\n"
			+ "test.describe('Группа', () => {\n"
			+ "  test('первый', async () => { expect(1).toBe(2); });\n"  // would FAIL if run
			+ "  test('второй', async () => { expect(1).toBe(1); });\n"
			+ '});',
		);

		const result = await new PlaywrightE2EStrategy().run({ ...options(), project: 'chromium', listOnly: true });

		assert.isEmpty(result.errors, 'listing must not error even if a test would fail when run');
		const listed = result.report.filter((token) => token.id === 'TEST_LISTED');
		assert.lengthOf(listed, 2, 'both tests are listed');
		// No run happened — the failing test is not reported as failed.
		assert.isEmpty(result.report.filter((token) => token.id === 'TEST_FAILED'));
		assert.deepEqual(listed.map((t) => t.title), ['первый', 'второй']);
		assert.deepEqual(listed[0].suite, ['Группа']);
	});

	describe('projects with default: false', () => {
		beforeEach(() => {
			fs.writeFileSync(
				path.join(tmpDir, 'playwright.config.ts'),
				"export default { testDir: './tests', projects: ["
				+ "{ name: 'chromium', use: { defaultBrowserType: 'chromium' } }, "
				+ "{ name: 'firefox', use: { defaultBrowserType: 'firefox' }, default: false }"
				+ '] };',
			);
			fs.writeFileSync(
				path.join(testsDir, 'projects.spec.ts'),
				"import { test } from '@playwright/test';\n"
				+ "test('единственный', async () => {});\n",
			);
		});

		it('skips them when no project is chosen', async () => {
			const result = await new PlaywrightE2EStrategy().run({ ...options(), listOnly: true });

			assert.isEmpty(result.errors);
			const listed = result.report.filter((token) => token.id === 'TEST_LISTED');
			assert.deepEqual(listed.map((token) => token.browser), ['Chromium']);
		});

		it('runs them when chosen explicitly', async () => {
			const result = await new PlaywrightE2EStrategy().run({ ...options(), project: 'firefox', listOnly: true });

			assert.isEmpty(result.errors);
			const listed = result.report.filter((token) => token.id === 'TEST_LISTED');
			assert.deepEqual(listed.map((token) => token.browser), ['Firefox']);
		});
	});

	describe('choosing config projects by name', () => {
		beforeEach(() => {
			fs.writeFileSync(
				path.join(testsDir, 'projects.spec.ts'),
				"import { test } from '@playwright/test';\n"
				+ "test('единственный', async () => {});\n",
			);
		});

		function writeConfig(projects: string): void
		{
			fs.writeFileSync(
				path.join(tmpDir, 'playwright.config.ts'),
				`export default { testDir: './tests'${projects ? `, projects: [${projects}]` : ''} };`,
			);
		}

		async function listBrowsers(): Promise<{ errors: Error[]; browsers: (string | undefined)[] }>
		{
			const result = await new PlaywrightE2EStrategy().run({ ...options(), listOnly: true });

			return {
				errors: result.errors,
				browsers: result.report.filter((token) => token.id === 'TEST_LISTED').map((token) => token.browser),
			};
		}

		it('runs a project whose name is not a browser name', async () => {
			writeConfig("{ name: 'Desktop Chrome', use: { defaultBrowserType: 'chromium' } }");

			const { errors, browsers } = await listBrowsers();

			assert.isEmpty(errors);
			assert.deepEqual(browsers, ['Desktop Chrome']);
		});

		it('runs every project of a browser, not only the one named after it', async () => {
			writeConfig(
				"{ name: 'chromium', use: { defaultBrowserType: 'chromium' } }, "
				+ "{ name: 'stand-data', use: { defaultBrowserType: 'chromium' } }, "
				+ "{ name: 'firefox', use: { browserName: 'firefox' } }",
			);

			const { errors, browsers } = await listBrowsers();

			assert.isEmpty(errors);
			assert.deepEqual(browsers, ['Chromium', 'Stand-data', 'Firefox']);
		});

		it('groups projects by the browser Playwright gives them, the config use included', async () => {
			// The config's browserName wins over what devices[...] set: Playwright runs the
			// "chromium" project in Firefox. The spec asserts that, without launching a browser.
			fs.writeFileSync(
				path.join(tmpDir, 'playwright.config.ts'),
				"export default { testDir: './tests', use: { browserName: 'firefox' }, projects: ["
				+ "{ name: 'chromium', use: { defaultBrowserType: 'chromium' } }, "
				+ "{ name: 'webkit', use: { browserName: 'webkit' } }"
				+ '] };',
			);
			fs.writeFileSync(
				path.join(testsDir, 'projects.spec.ts'),
				"import { test, expect } from '@playwright/test';\n"
				+ "test('браузер проекта', async ({ browserName }, testInfo) => {\n"
				+ "  expect(browserName).toBe(testInfo.project.name === 'webkit' ? 'webkit' : 'firefox');\n"
				+ '});\n',
			);

			let browsers: string[] | undefined;
			const result = await new PlaywrightE2EStrategy().run({
				...options(),
				onBegin: (info) => {
					browsers = info.browsers;
				},
			});

			assert.isEmpty(result.errors);
			assert.deepEqual(browsers, ['Firefox', 'WebKit']);
			assert.lengthOf(result.report.filter((token) => token.id === 'TEST_PASSED'), 2);
			assert.isEmpty(result.report.filter((token) => token.id === 'TEST_FAILED'));
		});

		it('runs the implicit project of a config without projects', async () => {
			writeConfig('');

			const { errors, browsers } = await listBrowsers();

			assert.isEmpty(errors);
			assert.lengthOf(browsers, 1);
		});
	});

	describe('coverage', () => {
		// No page is opened, so no browser is launched: the run goes through the coverage
		// hook, and only a Chromium context would have coverage to report.
		it('runs with coverage and has none when no Chromium context was created', async () => {
			writePassingSpecWithLog();

			const result = await new PlaywrightE2EStrategy().run({
				...options(),
				project: 'chromium',
				coveragePaths: ['/bitrix/js/ui/demo/'],
			});

			assert.isEmpty(result.errors);
			assert.lengthOf(result.report.filter((token) => token.id === 'TEST_PASSED'), 1);
			assert.isUndefined(result.scriptCoverage);
		});
	});

	describe('video', () => {
		// The spec prints the video setting Playwright gives the test: no page is opened, so
		// no browser is launched.
		function writeVideoSpec(directory: string): void
		{
			fs.mkdirSync(directory, { recursive: true });
			fs.writeFileSync(
				path.join(directory, 'video.spec.ts'),
				"import { test } from '@playwright/test';\n"
				+ "test('video', async ({ video }) => { console.log('VIDEO ' + JSON.stringify(video)); });\n",
			);
		}

		async function runVideo(extra: Partial<E2ETestOptions>): Promise<unknown>
		{
			const result = await new PlaywrightE2EStrategy().run({ ...options(), captureNodeOutput: true, ...extra });
			assert.deepEqual(result.errors.map((error) => error.message), []);
			assert.lengthOf(result.report.filter((token) => token.id === 'TEST_PASSED'), 1);

			const message = (result.nodeOutput ?? [])
				.flatMap((section) => section.messages)
				.find((line) => line.startsWith('VIDEO '));

			return JSON.parse(message.slice('VIDEO '.length));
		}

		function listVideoConfigs(directory: string): string[]
		{
			return fs.readdirSync(directory).filter((name) => name.startsWith('.playwright-video-'));
		}

		it('overrides the video of the config and of its projects', async () => {
			fs.writeFileSync(
				path.join(tmpDir, 'playwright.config.ts'),
				"export default { testDir: './tests', use: { video: 'off' }, "
				+ "projects: [{ name: 'chromium', use: { defaultBrowserType: 'chromium', video: 'on-first-retry' } }] };",
			);
			writeVideoSpec(testsDir);

			assert.equal(await runVideo({ project: 'chromium' }), 'on-first-retry', 'without a mode the config decides');
			assert.equal(await runVideo({ project: 'chromium', video: 'retain-on-failure' }), 'retain-on-failure');
			assert.isEmpty(listVideoConfigs(tmpDir), 'the video config is deleted after the run');
		});

		it("takes the project's --config and keeps the other settings of its video", async () => {
			// The config lies in a subdirectory and points to the specs relative to itself.
			const configDirectory = path.join(tmpDir, 'e2e-config');
			fs.mkdirSync(configDirectory);
			fs.writeFileSync(
				path.join(configDirectory, 'custom.config.ts'),
				"export default { testDir: '../tests', projects: [{ name: 'chromium', "
				+ "use: { defaultBrowserType: 'chromium', video: { mode: 'off', size: { width: 320, height: 240 } } } }] };",
			);
			writeVideoSpec(testsDir);

			const video = await runVideo({
				project: 'chromium',
				runnerArgs: ['--config', 'e2e-config/custom.config.ts'],
				video: 'on',
			});

			assert.deepEqual(video, { mode: 'on', size: { width: 320, height: 240 } });
			assert.isEmpty(listVideoConfigs(configDirectory));
		});

		it('sets the video without a Playwright config', async () => {
			writeVideoSpec(testsDir);

			assert.equal(await runVideo({ video: 'on' }), 'on');
			assert.isEmpty(listVideoConfigs(tmpDir));
		});
	});
});
