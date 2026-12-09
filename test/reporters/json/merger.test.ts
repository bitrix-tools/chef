import { describe, it } from 'mocha';
import { assert } from 'chai';

import { createMerger } from '../../../src/reporters/json/test';

import type { TestToken } from '../../../src/modules/engines/test/test-types';

function mergeTokens(report: TestToken[])
{
	const merger = createMerger();
	merger.absorb({ report, stats: {}, consoleLogs: [], errors: [] });

	return merger.finish(0, []);
}

describe('JSON test merger', () => {
	it('keeps the skip reason of a skipped test per browser', () => {
		const details = mergeTokens([
			{ id: 'TEST_PENDING', title: 'later', suite: ['S'], browser: 'Chromium', skipReason: 'not in Chromium' },
			{ id: 'TEST_PASSED', title: 'later', suite: ['S'], browser: 'Firefox', duration: 3 },
		]);

		assert.lengthOf(details.tests, 1);
		assert.deepEqual(details.tests[0].results.Chromium, { status: 'skipped', skipReason: 'not in Chromium' });
		assert.notProperty(details.tests[0].results.Firefox, 'skipReason');
	});

	it('marks a listed test that will be skipped and keeps its reason', () => {
		const details = mergeTokens([
			{ id: 'TEST_LISTED', title: 'later', suite: ['S'], browser: 'Chromium', pending: true, skipReason: 'not on CI' },
			{ id: 'TEST_LISTED', title: 'bare', suite: ['S'], browser: 'Chromium', pending: true },
			{ id: 'TEST_LISTED', title: 'runs', suite: ['S'], browser: 'Chromium' },
		]);

		const [later, bare, runs] = details.tests;
		assert.equal(later.status, 'listed');
		assert.deepEqual(later.results.Chromium, { status: 'listed', skipped: true, skipReason: 'not on CI' });
		assert.deepEqual(bare.results.Chromium, { status: 'listed', skipped: true });
		assert.deepEqual(runs.results.Chromium, { status: 'listed' });
	});

	it('leaves the skip reason out when none was given', () => {
		const details = mergeTokens([
			{ id: 'TEST_PENDING', title: 'later', suite: ['S'], browser: 'Chromium' },
		]);

		assert.equal(details.skipped, 1);
		assert.deepEqual(details.tests[0].results.Chromium, { status: 'skipped' });
	});
});
