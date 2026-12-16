import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';

import { describe, it, before, after } from 'mocha';
import { assert } from 'chai';
import { chromium } from 'playwright';

import { PlaywrightUnitStrategy } from '../../../../../src/modules/engines/test/unit/playwright/playwright-unit-strategy';
import { CF } from '../../../../../src/diagnostics/diagnostic-codes';
import { fixturesPath } from '../../../../fixtures';

import type { TestResult, TestToken, UnitTestOptions } from '../../../../../src/modules/engines/test/test-types';

const nodeModules = path.resolve(import.meta.dirname, '../../../../../node_modules');

// The runner page with Mocha and Chai, the way a Bitrix install serves it.
const pageFiles: Record<string, string> = {
	'/mocha-wrapper.html': path.join(fixturesPath, 'unit-runner', 'mocha-wrapper.html'),
	'/vendor/mocha.js': path.join(nodeModules, 'mocha', 'mocha.js'),
	'/vendor/chai.js': path.join(nodeModules, 'chai', 'index.js'),
};

function serve(): Promise<http.Server>
{
	const server = http.createServer((request, response) => {
		const file = pageFiles[new URL(request.url ?? '/', 'http://localhost').pathname];
		if (!file)
		{
			response.writeHead(404).end();

			return;
		}

		response.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html' : 'text/javascript' });
		response.end(fs.readFileSync(file));
	});

	return new Promise((resolve) => {
		server.listen(0, '127.0.0.1', () => resolve(server));
	});
}

// An extension with one test file, next to a Playwright config that points at the server.
function createPackage(root: string, port: number, testCode: string): UnitTestOptions
{
	fs.mkdirSync(path.join(root, 'test'), { recursive: true });
	fs.writeFileSync(path.join(root, 'playwright.config.js'), `export default { use: { baseURL: 'http://127.0.0.1:${port}' } };`);
	fs.writeFileSync(path.join(root, '.env.test'), 'MOCHA_WRAPPER=/mocha-wrapper.html\n');
	fs.writeFileSync(path.join(root, 'test', 'values.test.js'), testCode);

	return {
		packageName: 'test.unserializable',
		packageRoot: root,
		projectRoot: root,
		publicPath: '/',
		targets: [],
		typescript: false,
		testFiles: [path.join(root, 'test', 'values.test.js')],
	};
}

function failure(result: TestResult, title: string): TestToken
{
	const token = result.report.find((reported) => reported.id === 'TEST_FAILED' && reported.title === title);
	assert.exists(token, `"${title}" is reported as failed`);

	return token;
}

// A real browser run: the hang lived in the page, between Mocha and the page's reporter.
// Skipped where the browser Playwright needs is not installed.
describe('PlaywrightUnitStrategy with values JSON cannot carry', function () {
	this.timeout(60_000);

	let server: http.Server;
	let tmpDir: string;

	before(async function () {
		try
		{
			await (await chromium.launch()).close();
		}
		catch
		{
			this.skip();
		}

		server = await serve();
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chef-unserializable-'));
	});

	after(() => {
		server?.close();
		if (tmpDir)
		{
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
		PlaywrightUnitStrategy.clearBundleCache();
	});

	describe('a failed assertion', () => {
		let result: TestResult;

		before(async () => {
			const options = createPackage(path.join(tmpDir, 'assertions'), (server.address() as AddressInfo).port, `
				describe('values', () => {
					it('window', () => {
						assert.strictEqual(document.body, window);
					});

					it('DOM node', () => {
						const section = document.createElement('section');
						section.id = 'details';
						assert.strictEqual(section, 1);
					});

					it('circular object', () => {
						const circular = { name: 'loop' };
						circular.self = circular;
						assert.strictEqual(circular, 1);
					});

					it('function', () => {
						assert.strictEqual(function handler() {}, 1);
					});

					it('class instance', () => {
						// Constructor functions rather than classes: the bundle targets ES5, and
						// the class helpers Babel adds come from the Bitrix page, not this one.
						function Stack()
						{
							this.components = [];
						}

						function Component(stack)
						{
							this.element = document.createElement('div');
							this.stack = stack;
							stack.components.push(this);
						}

						assert.strictEqual(new Component(new Stack()), null);
					});

					it('after them', () => {});
				});
			`);

			result = await new PlaywrightUnitStrategy().run(options);
		});

		it('ends the run without errors', () => {
			assert.deepEqual(result.errors, []);
		});

		it('reports window as a failure', () => {
			const token = failure(result, 'window');

			assert.equal(token.actual, '<body></body>');
			assert.equal(token.expected, '[object Window]');
		});

		it('reports a DOM node as a failure', () => {
			assert.equal(failure(result, 'DOM node').actual, '<section id="details"></section>');
		});

		it('reports a circular object as a failure', () => {
			assert.deepEqual(failure(result, 'circular object').actual, { name: 'loop', self: '[Circular]' });
		});

		it('reports a function as a failure', () => {
			assert.equal(failure(result, 'function').actual, '[Function: handler]');
		});

		it('reports a class instance with a node and back-references as a failure', () => {
			assert.deepEqual(failure(result, 'class instance').actual, { element: '<div></div>', stack: { components: ['[Circular]'] } });
		});

		it('runs the tests after them', () => {
			assert.isTrue(result.report.some((token) => token.id === 'TEST_PASSED' && token.title === 'after them'));
		});
	});

	describe('a run that stops reporting', () => {
		const stallTimeout = PlaywrightUnitStrategy.stallTimeout;

		after(() => {
			PlaywrightUnitStrategy.stallTimeout = stallTimeout;
		});

		it('is stopped with TEST_RUN_STALLED', async () => {
			PlaywrightUnitStrategy.stallTimeout = 1000;
			const options = createPackage(path.join(tmpDir, 'stall'), (server.address() as AddressInfo).port, `
				describe('values', () => {
					it('passes', () => {});

					it('never ends', function () {
						this.timeout(0);

						return new Promise(() => {});
					});
				});
			`);

			const result = await new PlaywrightUnitStrategy().run(options);

			assert.lengthOf(result.errors, 1);
			assert.equal((result.errors[0] as any).code, CF.TEST_RUN_STALLED);
			assert.include(result.errors[0].message, 'It stalled after "passes"');
			assert.isTrue(result.report.some((token) => token.id === 'TEST_PASSED' && token.title === 'passes'));
		});
	});
});
