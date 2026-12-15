import { describe, it } from 'mocha';
import { assert } from 'chai';

import { runChef, sourceRepo } from './run-chef';

// The cases that need no browser: the option is checked before any test runs.
describe('chef test --video', () => {
	it('rejects an unknown mode', async () => {
		const { exitCode, output } = await runChef(['test', 'e2e', 'ui.ts-tests', '--video', 'always'], { cwd: sourceRepo });

		assert.equal(exitCode, 1);
		assert.include(output, 'Unknown --video mode "always"');
		assert.include(output, 'retain-on-failure');
	});

	it('names the extension a bare --video took as its mode', async () => {
		const { exitCode, output } = await runChef(['test', 'e2e', '--video', 'ui.ts-tests'], { cwd: sourceRepo });

		assert.equal(exitCode, 1);
		assert.include(output, 'Unknown --video mode "ui.ts-tests"');
		assert.include(output, 'put it after the extensions');
	});

	it('rejects an unknown mode as JSON with --reporter json', async () => {
		const { exitCode, stdout } = await runChef(
			['test', 'e2e', 'ui.ts-tests', '--video=always', '--reporter', 'json'],
			{ cwd: sourceRepo },
		);
		const result = JSON.parse(stdout);

		assert.equal(exitCode, 2);
		assert.isFalse(result.success);
		assert.equal(result.error.code, 'CF2001');
		assert.include(result.error.message, 'Unknown --video mode "always"');
	});

	it('rejects --video for unit tests', async () => {
		const { exitCode, output } = await runChef(['test', 'unit', 'ui.ts-tests', '--video'], { cwd: sourceRepo });

		assert.equal(exitCode, 1);
		assert.include(output, '--video applies to e2e tests only');
	});

	it('rejects an unknown mode for module tests', async () => {
		const { exitCode, output } = await runChef(['test', 'module', 'crm', '--video=always'], { cwd: sourceRepo });

		assert.equal(exitCode, 1);
		assert.include(output, 'Unknown --video mode "always"');
	});

	it('runs a module without tests with a valid mode', async () => {
		const { exitCode, output } = await runChef(['test', 'module', 'crm', '--video', 'on'], { cwd: sourceRepo });

		assert.equal(exitCode, 0);
		assert.include(output, 'no test files');
	});
});
