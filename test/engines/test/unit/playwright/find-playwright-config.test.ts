import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

import { describe, it, beforeEach, afterEach } from 'mocha';
import { assert } from 'chai';

import { findPlaywrightConfig, getBrowsersFromConfig, getDefaultProjectsByBrowser } from '../../../../../src/modules/engines/test/unit/playwright/find-playwright-config';

describe('findPlaywrightConfig', () => {
	let tmpDir: string;

	beforeEach(() => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chef-test-'));
	});

	afterEach(() => {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	});

	it('should return null when no config exists', async () => {
		const packageDir = path.join(tmpDir, 'package');
		fs.mkdirSync(packageDir, { recursive: true });

		const result = await findPlaywrightConfig(packageDir, tmpDir);

		assert.isNull(result);
	});

	it('should find playwright.config.ts in project root', async () => {
		const packageDir = path.join(tmpDir, 'src', 'ui', 'buttons');
		fs.mkdirSync(packageDir, { recursive: true });

		fs.writeFileSync(
			path.join(tmpDir, 'playwright.config.ts'),
			'export default { use: { baseURL: "http://localhost:3000" } };',
		);

		const result = await findPlaywrightConfig(packageDir, tmpDir);

		assert.isNotNull(result);
		assert.equal(result?.use?.baseURL, 'http://localhost:3000');
	});

	it('should find playwright.config.js as fallback', async () => {
		const packageDir = path.join(tmpDir, 'package');
		fs.mkdirSync(packageDir, { recursive: true });

		fs.writeFileSync(
			path.join(tmpDir, 'playwright.config.js'),
			'module.exports = { use: { baseURL: "http://localhost:4000" } };',
		);

		const result = await findPlaywrightConfig(packageDir, tmpDir);

		assert.isNotNull(result);
		assert.equal(result?.use?.baseURL, 'http://localhost:4000');
	});

	it('should prefer .ts over .js when both exist', async () => {
		fs.writeFileSync(
			path.join(tmpDir, 'playwright.config.ts'),
			'export default { use: { baseURL: "http://ts" } };',
		);
		fs.writeFileSync(
			path.join(tmpDir, 'playwright.config.js'),
			'module.exports = { use: { baseURL: "http://js" } };',
		);

		const result = await findPlaywrightConfig(tmpDir, tmpDir);

		assert.isNotNull(result);
		assert.equal(result?.use?.baseURL, 'http://ts');
	});

	it('should throw (not return null) when the config exists but fails to load', async () => {
		const configPath = path.join(tmpDir, 'playwright.config.js');
		// A syntax error must surface as an error, not be swallowed into a config-less run.
		fs.writeFileSync(configPath, 'module.exports = { this is broken');

		let thrown: Error | null = null;
		try
		{
			await findPlaywrightConfig(tmpDir, tmpDir);
		}
		catch (error)
		{
			thrown = error as Error;
		}

		assert.isNotNull(thrown, 'a broken config should throw');
		assert.include(thrown!.message, configPath, 'error message should name the config path');
	});
});

describe('getBrowsersFromConfig', () => {
	it('should return every browser when the config has no projects', () => {
		assert.deepEqual(getBrowsersFromConfig(null), ['chromium', 'firefox', 'webkit']);
		assert.deepEqual(getBrowsersFromConfig({}), ['chromium', 'firefox', 'webkit']);
	});

	it('should take browsers from project names and defaultBrowserType', () => {
		const browsers = getBrowsersFromConfig({
			projects: [
				{ name: 'chromium' },
				{ name: 'Desktop Safari', use: { defaultBrowserType: 'webkit' } },
			],
		});

		assert.deepEqual(browsers, ['chromium', 'webkit']);
	});

	it('should prefer browserName over defaultBrowserType and the project name', () => {
		const browsers = getBrowsersFromConfig({
			projects: [
				{ name: 'chromium', use: { defaultBrowserType: 'webkit', browserName: 'firefox' } },
			],
		});

		assert.deepEqual(browsers, ['firefox']);
	});

	it('should lay the project use over the config use, as Playwright does', () => {
		const browsers = getBrowsersFromConfig({
			use: { browserName: 'firefox' },
			projects: [
				// The config's browserName wins over what devices[...] set and over the name.
				{ name: 'chromium', use: { defaultBrowserType: 'chromium' } },
				{ name: 'Safari', use: { browserName: 'webkit' } },
			],
		});

		assert.deepEqual(browsers, ['firefox', 'webkit']);
	});

	it('should take the config defaultBrowserType only when the project sets no browser', () => {
		const browsers = getBrowsersFromConfig({
			use: { defaultBrowserType: 'webkit' },
			projects: [
				{ name: 'firefox' },
				{ name: 'Desktop Chrome', use: { defaultBrowserType: 'chromium' } },
			],
		});

		assert.deepEqual(browsers, ['webkit', 'chromium']);
	});

	it('should take the browser of the config use when the config has no projects', () => {
		assert.deepEqual(getBrowsersFromConfig({ use: { browserName: 'firefox' } }), ['firefox']);
		assert.deepEqual(getBrowsersFromConfig({ use: { baseURL: 'http://localhost' } }), ['chromium', 'firefox', 'webkit']);
	});

	it('should skip projects with default: false', () => {
		const browsers = getBrowsersFromConfig({
			projects: [
				{ name: 'chromium' },
				{ name: 'firefox', default: false },
				{ name: 'Desktop Safari', use: { defaultBrowserType: 'webkit' }, default: false },
			],
		});

		assert.deepEqual(browsers, ['chromium']);
	});

	it('should keep projects with default: true', () => {
		const browsers = getBrowsersFromConfig({
			projects: [
				{ name: 'chromium', default: true },
				{ name: 'firefox' },
			],
		});

		assert.deepEqual(browsers, ['chromium', 'firefox']);
	});

	it('should keep a browser that a default project uses next to a disabled one', () => {
		const browsers = getBrowsersFromConfig({
			projects: [
				{ name: 'chromium' },
				{ name: 'slow', use: { defaultBrowserType: 'chromium' }, default: false },
			],
		});

		assert.deepEqual(browsers, ['chromium']);
	});

	it('should return no browsers when every project has default: false', () => {
		const browsers = getBrowsersFromConfig({
			projects: [
				{ name: 'chromium', default: false },
				{ name: 'firefox', default: false },
			],
		});

		assert.deepEqual(browsers, []);
	});
});

describe('getDefaultProjectsByBrowser', () => {
	it('should group project names by the browser they run in, in config order', () => {
		const groups = getDefaultProjectsByBrowser({
			projects: [
				{ name: 'Desktop Chrome', use: { defaultBrowserType: 'chromium' } },
				{ name: 'firefox' },
				{ name: 'Mobile Chrome', use: { defaultBrowserType: 'chromium' } },
				{ name: 'Safari', use: { browserName: 'webkit' } },
			],
		});

		assert.deepEqual(groups, [
			{ browser: 'chromium', projects: ['Desktop Chrome', 'Mobile Chrome'] },
			{ browser: 'firefox', projects: ['firefox'] },
			{ browser: 'webkit', projects: ['Safari'] },
		]);
	});

	it('should group by the browser of the config use laid under the project use', () => {
		const groups = getDefaultProjectsByBrowser({
			use: { browserName: 'firefox' },
			projects: [
				{ name: 'chromium', use: { defaultBrowserType: 'chromium' } },
				{ name: 'webkit', use: { browserName: 'webkit' } },
			],
		});

		assert.deepEqual(groups, [
			{ browser: 'firefox', projects: ['chromium'] },
			{ browser: 'webkit', projects: ['webkit'] },
		]);
	});

	it('should put a project without browser settings into Chromium, as Playwright runs it', () => {
		const groups = getDefaultProjectsByBrowser({
			projects: [
				{ name: 'setup' },
				{ name: 'firefox' },
			],
		});

		assert.deepEqual(groups, [
			{ browser: 'chromium', projects: ['setup'] },
			{ browser: 'firefox', projects: ['firefox'] },
		]);
	});

	it('should skip projects with default: false', () => {
		const groups = getDefaultProjectsByBrowser({
			projects: [
				{ name: 'chromium' },
				{ name: 'slow', use: { defaultBrowserType: 'chromium' }, default: false },
				{ name: 'firefox', default: false },
			],
		});

		assert.deepEqual(groups, [{ browser: 'chromium', projects: ['chromium'] }]);
	});

	it('should return no groups when the projects cannot be chosen by name', () => {
		assert.deepEqual(getDefaultProjectsByBrowser({}), []);
		assert.deepEqual(getDefaultProjectsByBrowser({ projects: [{ name: 'chromium' }, { use: {} }] }), []);
		assert.deepEqual(getDefaultProjectsByBrowser({ projects: [{ name: 'chromium', default: false }] }), []);
	});
});
