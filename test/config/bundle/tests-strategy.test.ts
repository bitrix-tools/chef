import { describe, it } from 'mocha';
import { assert } from 'chai';

import { testsStrategy } from '../../../src/modules/config/bundle/strategies/tests-strategy';

describe('testsStrategy', () => {
	it('accepts coverage thresholds', () => {
		assert.isTrue(testsStrategy.validate({ coverage: { lines: 80, branches: 70, functions: 0, statements: 100 } }));
	});

	it('accepts tests without coverage', () => {
		assert.isTrue(testsStrategy.validate({ localization: { languageId: 'ru' } }));
	});

	it('rejects an unknown metric', () => {
		assert.include(String(testsStrategy.validate({ coverage: { bytes: 80 } })), 'Unknown metric');
	});

	it('rejects a threshold that is not a percent', () => {
		assert.include(String(testsStrategy.validate({ coverage: { lines: 120 } })), 'tests.coverage.lines');
		assert.include(String(testsStrategy.validate({ coverage: { lines: '80' } })), 'tests.coverage.lines');
	});

	it('accepts perFile', () => {
		assert.isTrue(testsStrategy.validate({ coverage: { lines: 80, perFile: true } }));
		assert.isTrue(testsStrategy.validate({ coverage: { lines: 80, perFile: false } }));
	});

	it('rejects perFile that is not a boolean', () => {
		const result = testsStrategy.validate({ coverage: { lines: 80, perFile: 'yes' } });

		assert.include(String(result), 'tests.coverage.perFile');
	});

	it('rejects coverage that is not an object', () => {
		assert.include(String(testsStrategy.validate({ coverage: 80 })), 'tests.coverage');
	});

	it('keeps coverage thresholds when preparing the value', () => {
		const prepared = testsStrategy.prepare({ coverage: { lines: 80 } });

		assert.deepEqual(prepared.coverage, { lines: 80 });
		assert.equal(prepared.localization.languageId, 'en');
	});
});
