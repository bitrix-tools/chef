import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { describe, it } from 'mocha';
import { assert } from 'chai';

import {
	checkCoverageThresholds,
	checkExtensionThresholds,
	findShortfalls,
	formatUncoveredLines,
	isOwnSource,
	writeForwardSlashes,
} from '../../../../src/modules/engines/test/coverage/create-coverage-report';

import type {
	CoverageFile,
	CoverageSummary,
} from '../../../../src/modules/engines/test/coverage/create-coverage-report';

function createSummary(pct: number): CoverageSummary
{
	const counter = { covered: pct, total: 100, pct };

	return { statements: counter, branches: counter, functions: counter, lines: counter };
}

function createFile(file: string, pct: number): CoverageFile
{
	return { file, summary: createSummary(pct), uncoveredLines: '' };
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

describe('checkCoverageThresholds', () => {
	const files = [createFile('src/a.ts', 100), createFile('src/b.ts', 90), createFile('src/untested.ts', 0)];

	it('checks the total of the files only, by default', () => {
		assert.deepEqual(checkCoverageThresholds(files, { lines: 60 }), []);
	});

	it('with perFile, checks each file as well', () => {
		const shortfalls = checkCoverageThresholds(files, { lines: 60, branches: 95, perFile: true });

		assert.deepEqual(shortfalls, [
			{ metric: 'branches', actual: 63.33, expected: 95 },
			{ metric: 'branches', actual: 90, expected: 95, file: 'src/b.ts' },
			{ metric: 'branches', actual: 0, expected: 95, file: 'src/untested.ts' },
			{ metric: 'lines', actual: 0, expected: 60, file: 'src/untested.ts' },
		]);
	});

	it('checks nothing without thresholds, perFile or not', () => {
		assert.deepEqual(checkCoverageThresholds(files, { perFile: true }), []);
	});
});

describe('checkExtensionThresholds', () => {
	const files = [
		createFile('bbcode/parser/src/parser.ts', 90),
		createFile('bbcode/parser/src/untested.ts', 0),
		createFile('popup/src/popup.ts', 40),
		createFile('loose.js', 0),
	];
	const extensions = {
		'bbcode/parser/': { name: 'ui.bbcode.parser', thresholds: { lines: 80, perFile: true } },
		'popup/': { name: 'ui.popup', thresholds: {} },
	};
	const getExtension = (file: string) => {
		return Object.entries(extensions).find(([directory]) => file.startsWith(directory))?.[1] ?? null;
	};

	it('checks each extension against its own thresholds, naming it', () => {
		assert.deepEqual(checkExtensionThresholds(files, getExtension), [
			{ metric: 'lines', actual: 45, expected: 80, extension: 'ui.bbcode.parser' },
			{
				metric: 'lines',
				actual: 0,
				expected: 80,
				file: 'bbcode/parser/src/untested.ts',
				extension: 'ui.bbcode.parser',
			},
		]);
	});
});

describe('writeForwardSlashes', () => {
	it('turns the paths of the files in lcov and cobertura to forward slashes', () => {
		const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'chef-coverage-paths-'));
		fs.writeFileSync(path.join(directory, 'lcov.info'), 'TN:\nSF:src\\nodes\\node.ts\nFN:1,add\nend_of_record\n');
		fs.writeFileSync(
			path.join(directory, 'cobertura-coverage.xml'),
			'<source>C:\\work\\ext</source><class name="node.ts" filename="src\\nodes\\node.ts">',
		);

		writeForwardSlashes(directory);

		assert.equal(fs.readFileSync(path.join(directory, 'lcov.info'), 'utf8'), 'TN:\nSF:src/nodes/node.ts\nFN:1,add\nend_of_record\n');
		assert.equal(
			fs.readFileSync(path.join(directory, 'cobertura-coverage.xml'), 'utf8'),
			'<source>C:\\work\\ext</source><class name="node.ts" filename="src/nodes/node.ts">',
		);
		fs.rmSync(directory, { recursive: true, force: true });
	});
});
