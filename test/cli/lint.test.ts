import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';

import { describe, it, beforeEach, afterEach } from 'mocha';
import { assert } from 'chai';

import { runChef, sourceRepo } from './run-chef';

describe('chef lint', () => {
	let tmpRepo: string;

	beforeEach(() => {
		tmpRepo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'chef-lint-')));
		fs.cpSync(sourceRepo, tmpRepo, { recursive: true });
	});

	afterEach(() => {
		fs.rmSync(tmpRepo, { recursive: true, force: true });
	});

	it('should lint with oxlint and the Bitrix24 presets by default', async () => {
		const { exitCode, output } = await runChef(['lint', 'ui.lint-errors'], { cwd: tmpRepo });

		assert.equal(exitCode, 1);
		assert.include(output, path.join('src', 'legacy.js'));
	});

	it('should exclude files with --exclude exact path', async () => {
		const { output } = await runChef(
			['lint', 'ui.lint-errors', '--exclude', 'src/legacy.js'],
			{ cwd: tmpRepo },
		);

		assert.notInclude(output, 'legacy.js');
		assert.include(output, 'index.js');
	});

	it('should exclude files with --exclude glob pattern', async () => {
		const { exitCode, output } = await runChef(
			['lint', 'ui.lint-errors', '--exclude', 'src/*.js'],
			{ cwd: tmpRepo },
		);

		assert.equal(exitCode, 0);
		assert.notInclude(output, 'index.js');
		assert.notInclude(output, 'legacy.js');
	});

	it('should fail when oxlint cannot run', async () => {
		fs.writeFileSync(path.join(tmpRepo, 'oxlint.config.ts'), 'export default { rules: {\n');

		const { exitCode, output } = await runChef(['lint', 'ui.lint-errors'], { cwd: tmpRepo });

		assert.include(output, 'Internal Error');
		assert.equal(exitCode, 1);
	});

	it('should load a TypeScript oxlint config on a Node without type stripping', async () => {
		fs.writeFileSync(path.join(tmpRepo, 'oxlint.config.ts'), [
			"type Severity = 'off' | 'warn' | 'error';",
			"const severity: Severity = 'off';",
			'',
			"export default { rules: { 'no-unused-vars': severity } };",
			'',
		].join('\n'));

		const { exitCode, output } = await runChef(['lint', 'ui.lint-errors'], {
			cwd: tmpRepo,
			env: { NODE_OPTIONS: '--no-experimental-strip-types' },
			timeout: 60_000,
		});

		assert.notInclude(output, 'Failed to load config');
		assert.equal(exitCode, 0, output);
	});
});
