import { describe, it } from 'mocha';
import { assert } from 'chai';

import {
	formatCoverageReport,
	formatShortfall,
	formatUncoveredRanges,
} from '../../../../src/modules/engines/test/coverage/format-coverage-report';
import { sumUpCoverage } from '../../../../src/modules/engines/test/coverage/create-coverage-report';
import { stripAnsi } from '../../../../src/diagnostics/code-frame';

import type {
	CoverageFile,
	CoverageReport,
	CoverageShortfall,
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

function createReport(
	files: CoverageFile[],
	thresholds: CoverageThresholds = {},
	shortfalls: CoverageShortfall[] = [],
): CoverageReport
{
	return {
		summary: sumUpCoverage(files),
		files,
		outputDirectory: 'coverage',
		thresholds,
		shortfalls,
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
		assert.isAtMost(formatUncoveredRanges(ranges).length, 35);
	});
});

describe('formatCoverageReport', () => {
	it('lists the files by path', () => {
		const report = createReport([
			createFile('src/parser.ts', 60, '10-12'),
			createFile('src/nodes/text.ts', 90, '8'),
			createFile('src/nodes/element.ts', 40, '3'),
		]);

		assert.deepEqual(rowNames(report), [
			'src/nodes/element.ts',
			'src/nodes/text.ts',
			'src/parser.ts',
			'All files',
		]);
	});

	it('folds the files covered in full into one row', () => {
		const report = createReport([
			createFile('src/compatibility/button.ts', 100),
			createFile('src/compatibility/window.ts', 100),
			createFile('src/index.ts', 100),
			createFile('src/menu.ts', 50),
		]);

		assert.deepEqual(rowNames(report), [
			'src/menu.ts',
			'3 files covered in full',
			'All files',
		]);
	});

	it('keeps a single file covered in full as a row', () => {
		const report = createReport([createFile('src/index.ts', 100), createFile('src/menu.ts', 50)]);

		assert.deepEqual(rowNames(report), ['src/index.ts', 'src/menu.ts', 'All files']);
	});

	it('groups the files of a module by extension, with the total of each', () => {
		const report = createReport([
			createFile('popup/src/popup.ts', 30),
			createFile('popup/src/menu.ts', 20),
			createFile('loader/src/loader.ts', 10),
			createFile('core/src/dom.ts', 100),
			createFile('core/src/type.ts', 100),
			createFile('bbcode/parser/src/parser.ts', 50),
			createFile('bbcode/parser/src/nodes/node.ts', 40),
		]);

		assert.deepEqual(rowNames(report), [
			'bbcode/parser/',
			'  src/nodes/node.ts',
			'  src/parser.ts',
			'core/',
			'loader/src/loader.ts',
			'popup/',
			'  src/menu.ts',
			'  src/popup.ts',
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

describe('shortfalls under the coverage table', () => {
	// The lines after the report path, without colors.
	function shortfallLines(report: CoverageReport): string[]
	{
		const lines = stripAnsi(formatCoverageReport(report)).split('\n');

		return lines.slice(lines.findIndex((line) => line.startsWith('Report:')) + 1);
	}

	it('names the file and the extension of a shortfall', () => {
		assert.equal(
			formatShortfall({ metric: 'lines', actual: 40, expected: 80 }),
			'Coverage of lines 40% is below the threshold of 80%',
		);
		assert.equal(
			formatShortfall({ metric: 'lines', actual: 0, expected: 80, file: 'src/a.ts' }),
			'Coverage of lines in src/a.ts 0% is below the threshold of 80%',
		);
		assert.equal(
			formatShortfall({ metric: 'lines', actual: 40, expected: 80, extension: 'ui.popup' }),
			'Coverage of lines in ui.popup 40% is below the threshold of 80%',
		);
	});

	it('lists the files below a threshold with the metrics each lacks, lines first', () => {
		const files = [createFile('src/a.ts', 0), createFile('src/b.ts', 75), createFile('src/c.ts', 100)];
		const report = createReport(files, { lines: 80 }, [
			{ metric: 'functions', actual: 0, expected: 70, file: 'src/a.ts' },
			{ metric: 'lines', actual: 0, expected: 80, file: 'src/a.ts' },
			{ metric: 'lines', actual: 75, expected: 80, file: 'src/b.ts' },
		]);

		assert.deepEqual(shortfallLines(report), [
			'2 files below the coverage threshold:',
			'  src/a.ts  lines 0% < 80%, functions 0% < 70%',
			'  src/b.ts  lines 75% < 80%',
		]);
	});

	it('puts the shortfall of the total before the files', () => {
		const report = createReport([createFile('src/a.ts', 0)], { lines: 80 }, [
			{ metric: 'lines', actual: 0, expected: 80 },
			{ metric: 'lines', actual: 0, expected: 80, file: 'src/a.ts' },
		]);

		assert.deepEqual(shortfallLines(report), [
			'Coverage of lines 0% is below the threshold of 80%',
			'1 file below the coverage threshold:',
			'  src/a.ts  lines 0% < 80%',
		]);
	});

	it('lists a few files, then how many more there are', () => {
		const names = Array.from({ length: 8 }, (_, index) => `src/file-${index}.ts`);
		const report = createReport(names.map((name) => createFile(name, 0)), { lines: 80 }, names.map((file) => {
			return { metric: 'lines', actual: 0, expected: 80, file };
		}));
		const lines = shortfallLines(report);

		assert.equal(lines[0], '8 files below the coverage threshold:');
		assert.lengthOf(lines, 7);
		assert.equal(lines.at(-1), '  … 3 more');
	});

	it('names the extension in a module report', () => {
		const files = [createFile('popup/src/popup.ts', 40), createFile('bbcode/parser/src/parser.ts', 0)];
		const report = createReport(files, {}, [
			{ metric: 'lines', actual: 40, expected: 80, extension: 'ui.popup' },
			{ metric: 'lines', actual: 0, expected: 80, extension: 'ui.bbcode.parser' },
			{
				metric: 'lines',
				actual: 0,
				expected: 80,
				file: 'bbcode/parser/src/parser.ts',
				extension: 'ui.bbcode.parser',
			},
		]);

		assert.deepEqual(shortfallLines(report), [
			'Coverage of lines in ui.popup 40% is below the threshold of 80%',
			'Coverage of lines in ui.bbcode.parser 0% is below the threshold of 80%',
			'1 file of ui.bbcode.parser below the coverage threshold:',
			'  bbcode/parser/src/parser.ts  lines 0% < 80%',
		]);
	});
});
