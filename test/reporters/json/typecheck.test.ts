import { describe, it, beforeEach } from 'mocha';
import { assert } from 'chai';

import { typecheck } from '../../../src/reporters/json/typecheck';
import { PackageResolver } from '../../../src/modules/packages/package-resolver';
import { CF } from '../../../src/diagnostics/diagnostic-codes';

import { sourceRepo } from '../../fixtures/index';

describe('chef.typecheck', () => {
	beforeEach(() => {
		PackageResolver.clearCache();
	});

	it('returns ChefResult with required fields', async () => {
		const r = await typecheck({ cwd: sourceRepo, extension: 'definitely.nope' });

		assert.equal(r.command, 'typecheck');
		assert.containsAllKeys(r, ['success', 'command', 'extensions', 'summary']);
		assert.containsAllKeys(r.summary, ['total', 'passed', 'failed', 'durationMs', 'errorCount', 'warningCount', 'skippedCount']);
	});

	it('marks JS extensions as skipped', async () => {
		const r = await typecheck({ cwd: sourceRepo, extension: 'ui.buttons' });

		assert.isTrue(r.success);
		assert.equal(r.summary.skippedCount, 1);
		const ext = r.extensions[0];
		assert.isTrue(ext.details.skipped);
		assert.isString(ext.details.skipReason);
	});

	it('checks the extension tests with tests: true', async () => {
		const r = await typecheck({ cwd: sourceRepo, extension: 'ui.ts-tests-error', tests: true });

		assert.isFalse(r.success);
		const files = r.extensions[0].errors.map((error) => error.file);
		assert.isTrue(files.some((file) => file?.endsWith('tests/unit/sum.unit.ts')));
	});

	it('checks only the extension tests with testsOnly: true', async () => {
		const r = await typecheck({ cwd: sourceRepo, extension: 'ui.ts-tests-only', testsOnly: true });

		assert.isFalse(r.success);
		const files = r.extensions[0].errors.map((error) => error.file);
		assert.isNotEmpty(files);
		assert.isTrue(files.every((file) => file?.endsWith('tests/unit/sum.unit.ts')));
	});

	it('leaves the extension tests out by default', async () => {
		const r = await typecheck({ cwd: sourceRepo, extension: 'ui.ts-tests-error' });

		assert.isTrue(r.success);
	});

	it('returns fatal error for invalid cwd', async () => {
		const r = await typecheck({ cwd: '/nope', extension: 'whatever' });

		assert.isFalse(r.success);
		assert.equal(r.error!.code, CF.INVALID_CWD);
	});

	it('does not throw', async () => {
		await typecheck({ cwd: '/nope' });
		await typecheck({ cwd: sourceRepo, extension: 'x.y' });
		await typecheck({ cwd: sourceRepo, extension: 'a', path: 'b' });
	});
});
