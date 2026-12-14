import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { describe, it, beforeEach, afterEach } from 'mocha';
import { assert } from 'chai';
import * as sinon from 'sinon';

import {
	checkModuleThresholds,
	extensionTarget,
	moduleTarget,
	runE2eForTarget,
} from '../../../src/commands/test/e2e-target';
import { E2ETestEngine } from '../../../src/modules/engines/test/e2e/e2e-test-engine';
import { Environment } from '../../../src/environment/environment';

import type { TestResult } from '../../../src/modules/engines/test/test-types';
import type { CoverageFile } from '../../../src/modules/engines/test/coverage/create-coverage-report';

function emptyResult(): TestResult
{
	return { report: [], stats: {}, consoleLogs: [], errors: [] };
}

describe('E2eTarget', () => {
	describe('extensionTarget', () => {
		it('reflects the package name, path and e2e tests dir', async () => {
			const pkg = {
				getName: () => 'ui.buttons',
				getPath: () => '/src/ui/buttons',
				getEndToEndTestsDirectoryPath: () => '/src/ui/buttons/test/e2e',
				getEndToEndTests: async () => ['a.spec.ts'],
			} as any;

			const target = extensionTarget(pkg);

			assert.equal(target.name, 'ui.buttons');
			assert.equal(target.path, '/src/ui/buttons');
			assert.equal(target.testsDirectory, '/src/ui/buttons/test/e2e');
			assert.deepEqual(await target.listTests(), ['a.spec.ts']);
		});
	});

	describe('moduleTarget', () => {
		it('uses the module tests dir as both path and tests dir', () => {
			const target = moduleTarget('crm');

			assert.equal(target.name, 'crm');
			// path and testsDirectory both point at <...>/crm/tests/chef/e2e
			assert.match(target.path, /crm[/\\]tests[/\\]chef[/\\]e2e$/);
			assert.equal(target.path, target.testsDirectory);
		});
	});

	describe('runE2eForTarget', () => {
		let sandbox: sinon.SinonSandbox;

		beforeEach(() => {
			sandbox = sinon.createSandbox();
		});

		afterEach(() => {
			sandbox.restore();
		});

		function fakeTarget(tests: string[])
		{
			return {
				name: 't',
				path: '/p',
				testsDirectory: '/p/tests',
				listTests: async () => tests,
			};
		}

		it('passes the target tests dir and hasTests into the engine (same path for any target)', async () => {
			const runStub = sandbox.stub(E2ETestEngine.prototype, 'run').resolves(emptyResult());

			await runE2eForTarget(fakeTarget(['x.spec.ts']), { headed: true, project: 'chromium' });

			assert.isTrue(runStub.calledOnce);
			const options = runStub.firstCall.args[0];
			assert.equal(options.testsDirectory, '/p/tests');
			assert.isTrue(options.hasTests);
			assert.isTrue(options.headed);
			assert.equal(options.project, 'chromium');
		});

		it('sets hasTests to false when the target has no tests', async () => {
			const runStub = sandbox.stub(E2ETestEngine.prototype, 'run').resolves(emptyResult());

			await runE2eForTarget(fakeTarget([]));

			assert.isFalse(runStub.firstCall.args[0].hasTests);
		});

		it('forwards the streaming callbacks', async () => {
			const runStub = sandbox.stub(E2ETestEngine.prototype, 'run').resolves(emptyResult());
			const onBegin = sinon.stub();

			await runE2eForTarget(fakeTarget(['x']), { onBegin });

			assert.strictEqual(runStub.firstCall.args[0].onBegin, onBegin);
		});
	});

	describe('checkModuleThresholds', () => {
		let tempDir: string;
		let extensionsDirectory: string;

		function writeBundleConfig(extension: string, tests: object | null): void
		{
			const directory = path.join(extensionsDirectory, extension);
			fs.mkdirSync(path.join(directory, 'src'), { recursive: true });
			const config = { input: 'src/index.ts', output: 'dist/index.bundle.js', ...(tests ? { tests } : {}) };
			fs.writeFileSync(path.join(directory, 'bundle.config.js'), `module.exports = ${JSON.stringify(config)};`);
		}

		function createFile(file: string, pct: number): CoverageFile
		{
			const counter = { covered: pct, total: 100, pct };

			return {
				file,
				summary: { statements: counter, branches: counter, functions: counter, lines: counter },
				uncoveredLines: '',
			};
		}

		beforeEach(() => {
			tempDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'chef-module-thresholds-')));
			for (const indicator of ['main', 'ui', 'crm'])
			{
				fs.mkdirSync(path.join(tempDir, indicator));
			}

			extensionsDirectory = path.join(tempDir, 'mymod', 'install', 'js', 'mymod');
			writeBundleConfig('parser', { coverage: { lines: 80, perFile: true } });
			writeBundleConfig('popup', { coverage: { lines: 30 } });
			writeBundleConfig('plain', null);
			Environment.setContext(tempDir);
		});

		afterEach(() => {
			Environment.setContext(process.cwd());
			fs.rmSync(tempDir, { recursive: true, force: true });
		});

		it('checks each extension against the thresholds of its bundle.config', () => {
			const shortfalls = checkModuleThresholds(extensionsDirectory, [
				createFile('parser/src/parser.ts', 90),
				createFile('parser/src/nested/untested.ts', 0),
				createFile('popup/src/popup.ts', 40),
				createFile('plain/src/plain.ts', 0),
			]);

			assert.deepEqual(shortfalls, [
				{ metric: 'lines', actual: 45, expected: 80, extension: 'mymod.parser' },
				{
					metric: 'lines',
					actual: 0,
					expected: 80,
					file: 'parser/src/nested/untested.ts',
					extension: 'mymod.parser',
				},
			]);
		});

		it('finds nothing when the extensions meet their thresholds', () => {
			const shortfalls = checkModuleThresholds(extensionsDirectory, [
				createFile('parser/src/parser.ts', 90),
				createFile('popup/src/popup.ts', 30),
			]);

			assert.deepEqual(shortfalls, []);
		});
	});
});
