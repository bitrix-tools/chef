import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { execFileSync } from 'node:child_process';

import { describe, it, beforeEach, afterEach } from 'mocha';
import { assert } from 'chai';

const HOOK_PATH = path.resolve(import.meta.dirname, '../../../../src/modules/engines/test/e2e/playwright/coverage-hook.cjs');

// The hook runs inside the Playwright processes. Here it gets a stand-in for the
// project's playwright-core: the test drives the instrumentation listener the hook adds
// with browser contexts and pages of its own, so no browser is launched.
const FAKE_PLAYWRIGHT_CORE = `
const listeners = [];
module.exports = { _instrumentation: { addListener: (listener) => listeners.push(listener) }, listeners };
`;

const DRIVER = `
const { listeners } = require('playwright-core');

function createPage(entries)
{
	return {
		isClosed: () => false,
		coverage: { startJSCoverage: async () => {}, stopJSCoverage: async () => entries },
	};
}

function createContext(browserName)
{
	const handlers = [];
	return {
		browser: () => ({ browserType: () => ({ name: () => browserName }) }),
		pages: () => [],
		on: (event, handler) => handlers.push(handler),
		openPage: (page) => handlers.forEach((handler) => handler(page)),
	};
}

(async () => {
	console.log(JSON.stringify({ listeners: listeners.length }));
	for (const listener of listeners)
	{
		for (const [browserName, entries] of JSON.parse(process.argv[2]))
		{
			const context = createContext(browserName);
			await listener.runAfterCreateBrowserContext(context);
			context.openPage(createPage(entries));
			await listener.runBeforeCloseBrowserContext(context);
		}
	}
})();
`;

describe('coverage-hook', () => {
	let tmpDir: string;
	let coverageDir: string;

	beforeEach(() => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chef-coverage-hook-'));
		coverageDir = path.join(tmpDir, 'coverage');
		fs.mkdirSync(coverageDir);

		const modulesDir = path.join(tmpDir, 'node_modules');
		fs.mkdirSync(path.join(modulesDir, 'playwright'), { recursive: true });
		fs.writeFileSync(path.join(modulesDir, 'playwright', 'package.json'), '{"name":"playwright"}');
		fs.mkdirSync(path.join(modulesDir, 'playwright-core'));
		fs.writeFileSync(path.join(modulesDir, 'playwright-core', 'package.json'), '{"name":"playwright-core"}');
		fs.writeFileSync(path.join(modulesDir, 'playwright-core', 'index.js'), FAKE_PLAYWRIGHT_CORE);
		// Pages are opened in the test workers, which run a script of the playwright package.
		fs.writeFileSync(path.join(modulesDir, 'playwright', 'worker.cjs'), DRIVER);
		fs.writeFileSync(path.join(tmpDir, 'script.cjs'), DRIVER);
	});

	afterEach(() => {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	});

	function run(
		contexts: Array<[string, unknown[]]>,
		env: Record<string, string>,
		script: string = path.join('node_modules', 'playwright', 'worker.cjs'),
	): { listeners: number }
	{
		const output = execFileSync(process.execPath, ['--require', HOOK_PATH, script, JSON.stringify(contexts)], {
			cwd: tmpDir,
			env: { ...process.env, NODE_OPTIONS: '', ...env },
			encoding: 'utf8',
		});

		return JSON.parse(output);
	}

	function readCoverageFiles(): unknown[][]
	{
		return fs.readdirSync(coverageDir)
			.filter((file) => file.endsWith('.json'))
			.map((file) => JSON.parse(fs.readFileSync(path.join(coverageDir, file), 'utf8')));
	}

	const coverageEnv = (): Record<string, string> => ({
		CHEF_COVERAGE_DIRECTORY: coverageDir,
		CHEF_COVERAGE_PATHS: JSON.stringify(['/bitrix/js/ui/demo/']),
	});

	it('writes the coverage of the scripts under the given paths for a Chromium context', () => {
		run([['chromium', [
			{ url: 'http://stand.test/bitrix/js/ui/demo/dist/demo.bundle.js?v=1', source: 'demo();', functions: [{ functionName: '' }] },
			{ url: 'http://stand.test/bitrix/js/ui/other/dist/other.bundle.js', source: 'other();', functions: [] },
			{ url: '', source: 'inline();', functions: [] },
		]]], coverageEnv());

		assert.isTrue(fs.existsSync(path.join(coverageDir, 'chromium')), 'a Chromium context is marked');
		assert.deepEqual(readCoverageFiles(), [[
			{ url: 'http://stand.test/bitrix/js/ui/demo/dist/demo.bundle.js?v=1', source: 'demo();', functions: [{ functionName: '' }] },
		]]);
	});

	it('measures nothing in other browsers', () => {
		run([['firefox', [
			{ url: 'http://stand.test/bitrix/js/ui/demo/dist/demo.bundle.js', source: 'demo();', functions: [] },
		]]], coverageEnv());

		assert.deepEqual(fs.readdirSync(coverageDir), []);
	});

	it('writes no file for a context that loaded none of the scripts', () => {
		run([['chromium', [
			{ url: 'http://stand.test/bitrix/js/ui/other/dist/other.bundle.js', source: 'other();', functions: [] },
		]]], coverageEnv());

		assert.deepEqual(fs.readdirSync(coverageDir), ['chromium']);
	});

	it('stays out of a process that is not a Playwright one', () => {
		const { listeners } = run([], coverageEnv(), 'script.cjs');

		assert.equal(listeners, 0);
	});

	it('stays out of a process without the coverage directory', () => {
		const { listeners } = run([], {});

		assert.equal(listeners, 0);
	});
});
