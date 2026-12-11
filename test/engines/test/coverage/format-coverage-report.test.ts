import { describe, it } from 'mocha';
import { assert } from 'chai';

import {
	formatCoverageReport,
	formatUncoveredRanges,
} from '../../../../src/modules/engines/test/coverage/format-coverage-report';
import { sumUpCoverage } from '../../../../src/modules/engines/test/coverage/create-coverage-report';
import { stripAnsi } from '../../../../src/diagnostics/code-frame';

import type {
	CoverageFile,
	CoverageReport,
	CoverageThresholds,
} from '../../../../src/modules/engines/test/coverage/create-coverage-report';

function createFile(file: string, covered: number, uncoveredLines: string = ''): CoverageFile
{
	const counter = { covered, total: 100, pct: covered };

	return {
		file,
		summary: { statements: counter, branches: counter, functions: counter, lines: counter },
		uncoveredLines: covered === 100 ? '' : uncoveredLines,
	};
}

function createReport(files: CoverageFile[], thresholds: CoverageThresholds = {}): CoverageReport
{
	return {
		summary: sumUpCoverage(files),
		files,
		outputDirectory: 'coverage',
		thresholds,
		shortfalls: [],
		warnings: [],
	};
}

// The rows of the table without colors, the line of each row up to its first number.
function rowNames(report: CoverageReport): string[]
{
	return stripAnsi(formatCoverageReport(report))
		.split('\n')
		.filter((line) => line !== '' && !line.startsWith('─') && !line.startsWith('Coverage') && !line.startsWith('Report:'))
		.slice(1)
		.map((line) => line.replace(/\s+(\d+(\.\d)?%|—)(\s.*)?$/, '').trimEnd());
}

describe('formatUncoveredRanges', () => {
	it('shows every range that fits', () => {
		assert.equal(formatUncoveredRanges('2-4,7'), '2-4, 7');
		assert.equal(formatUncoveredRanges(''), '');
	});

	it('tells how many ranges did not fit', () => {
		const ranges = Array.from({ length: 20 }, (_, index) => `${index * 10}-${index * 10 + 5}`).join(',');

		assert.match(formatUncoveredRanges(ranges), /^0-5, 10-15, .* \+\d+$/);
		assert.isAtMost(formatUncoveredRanges(ranges).length, 45);
	});
});

describe('formatCoverageReport', () => {
	it('groups the files by directory, with the total of each directory', () => {
		const report = createReport([
			createFile('src/parser.ts', 60, '10-12'),
			createFile('src/nodes/element.ts', 40, '3'),
			createFile('src/nodes/text.ts', 90, '8'),
		]);

		assert.deepEqual(rowNames(report), [
			'src/',
			'  nodes/',
			'    element.ts',
			'    text.ts',
			'  parser.ts',
			'All files',
		]);
	});

	it('shows a directory of one file as one row, a chain of single directories as one', () => {
		const report = createReport([
			createFile('src/parser.ts', 60),
			createFile('src/lib/uri/parse-url.ts', 40),
			createFile('src/popup/manager/manager.ts', 30),
			createFile('src/popup/manager/stack.ts', 20),
		]);

		assert.deepEqual(rowNames(report), [
			'src/',
			'  lib/uri/parse-url.ts',
			'  popup/manager/',
			'    manager.ts',
			'    stack.ts',
			'  parser.ts',
			'All files',
		]);
	});

	it('folds the files and directories covered in full', () => {
		const report = createReport([
			createFile('src/compatibility/button.ts', 100),
			createFile('src/compatibility/window.ts', 100),
			createFile('src/index.ts', 100),
			createFile('src/popup.ts', 100),
			createFile('src/menu.ts', 50),
		]);

		assert.deepEqual(rowNames(report), [
			'src/',
			'  compatibility/',
			'  menu.ts',
			'  2 files covered in full',
			'All files',
		]);
	});

	it('lists the extensions of a module at the top level', () => {
		const report = createReport([
			createFile('popup/src/popup.ts', 30),
			createFile('popup/src/menu.ts', 20),
			createFile('loader/src/loader.ts', 10),
		]);

		assert.deepEqual(rowNames(report), [
			'loader/src/loader.ts',
			'popup/src/',
			'  menu.ts',
			'  popup.ts',
			'All files',
		]);
	});

	it('puts the thresholds under the total', () => {
		const report = createReport([createFile('src/a.ts', 70), createFile('src/b.ts', 90)], { lines: 85 });
		const lines = stripAnsi(formatCoverageReport(report)).split('\n');
		const threshold = lines.find((line) => line.startsWith('Threshold'));

		assert.match(threshold, /^Threshold\s+85%$/);
		assert.isFalse(stripAnsi(formatCoverageReport(createReport([createFile('src/a.ts', 70)]))).includes('Threshold'));
	});

	it('names the metrics in full, lines first', () => {
		const header = stripAnsi(formatCoverageReport(createReport([createFile('src/a.ts', 70)]))).split('\n')[1];

		assert.match(header, /^File\s+Lines\s+Branches\s+Functions\s+Statements\s+Uncovered lines$/);
	});
});
