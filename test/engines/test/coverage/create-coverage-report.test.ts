import { describe, it } from 'mocha';
import { assert } from 'chai';

import {
	findShortfalls,
	formatUncoveredLines,
	isOwnSource,
} from '../../../../src/modules/engines/test/coverage/create-coverage-report';

import type { CoverageSummary } from '../../../../src/modules/engines/test/coverage/create-coverage-report';

function createSummary(pct: number): CoverageSummary
{
	const counter = { covered: pct, total: 100, pct };

	return { statements: counter, branches: counter, functions: counter, lines: counter };
}

describe('isOwnSource', () => {
	it('counts the extension source', () => {
		assert.isTrue(isOwnSource('src/parser.ts'));
		assert.isTrue(isOwnSource('script.es6.js'));
	});

	it('leaves out tests, build output and dependencies', () => {
		assert.isFalse(isOwnSource('test/unit/parser.test.ts'));
		assert.isFalse(isOwnSource('tests/unit/parser.test.ts'));
		assert.isFalse(isOwnSource('dist/parser.bundle.js'));
		assert.isFalse(isOwnSource('node_modules/lib/index.js'));
	});

	it('leaves out tests and build output of an extension within a module', () => {
		assert.isTrue(isOwnSource('popup/src/popup.ts'));
		assert.isFalse(isOwnSource('fixfontsize/dist/fixfontsize.bundle.js'));
		assert.isFalse(isOwnSource('popup/tests/unit/popup.test.ts'));
	});

	it('leaves out code from outside the extension', () => {
		assert.isFalse(isOwnSource('../shared/src/get-by-index.js'));
		assert.isFalse(isOwnSource('/home/user/other/src/index.js'));
		assert.isFalse(isOwnSource('C:/projects/other/src/index.js'));
	});
});

describe('formatUncoveredLines', () => {
	it('joins neighbouring lines into ranges', () => {
		assert.equal(formatUncoveredLines({ 1: 1, 2: 0, 3: 0, 4: 0, 5: 1, 7: 0 }), '2-4,7');
	});

	it('lists a line that ran in part', () => {
		assert.equal(formatUncoveredLines({ 10: '1/2', 11: 3, 12: 0 }), '10,12');
	});

	it('is empty when every line ran', () => {
		assert.equal(formatUncoveredLines({ 1: 1, 2: 5 }), '');
	});
});

describe('findShortfalls', () => {
	it('reports a metric below its threshold', () => {
		const shortfalls = findShortfalls(createSummary(79.99), { lines: 80 });

		assert.deepEqual(shortfalls, [{ metric: 'lines', actual: 79.99, expected: 80 }]);
	});

	it('passes a metric equal to its threshold', () => {
		assert.deepEqual(findShortfalls(createSummary(80), { lines: 80, branches: 80 }), []);
	});

	it('checks only the metrics with a threshold', () => {
		assert.deepEqual(findShortfalls(createSummary(10), {}), []);
	});
});
