import * as path from 'node:path';

import chalk from 'chalk';
import table from 'text-table';

import { sumUpCoverage } from './create-coverage-report';
import { stripAnsi } from '../../../../diagnostics/code-frame';

import type {
	CoverageCounter,
	CoverageFile,
	CoverageMetric,
	CoverageReport,
	CoverageShortfall,
	CoverageSummary,
} from './create-coverage-report';

// Lines first: the metric people read first; statements last, they mostly follow lines.
const COLUMNS: Array<{ metric: CoverageMetric; title: string }> = [
	{ metric: 'lines', title: 'Lines' },
	{ metric: 'branches', title: 'Branches' },
	{ metric: 'functions', title: 'Functions' },
	{ metric: 'statements', title: 'Statements' },
];

const MAX_UNCOVERED_LINES_WIDTH = 30;
// Files below a threshold listed by name; past them, only how many more there are.
const MAX_SHORT_FILES = 5;
const INDENT = '  ';

function colorize(text: string, pct: number): string
{
	if (pct >= 80)
	{
		return chalk.green(text);
	}

	return pct >= 50 ? chalk.yellow(text) : chalk.red(text);
}

// Rounded down to tenths, as the totals are to hundredths: never shows more than there is.
function formatPercent(pct: number): string
{
	if (pct === 0 || pct === 100)
	{
		return `${pct}%`;
	}

	return `${(Math.floor(pct * 10) / 10).toFixed(1)}%`;
}

function formatCounter(counter: CoverageCounter): string
{
	return counter.total === 0
		? chalk.gray('—')
		: colorize(formatPercent(counter.pct), counter.pct);
}

/**
 * As many line ranges as fit, and how many more there are: "30-32, 34, 36-39 +12".
 */
export function formatUncoveredRanges(uncoveredLines: string): string
{
	const ranges = uncoveredLines === '' ? [] : uncoveredLines.split(',');
	const shown: string[] = [];
	for (const range of ranges)
	{
		if (shown.length > 0 && [...shown, range].join(', ').length > MAX_UNCOVERED_LINES_WIDTH)
		{
			break;
		}

		shown.push(range);
	}

	const hidden = ranges.length - shown.length;

	return hidden > 0 ? `${shown.join(', ')} +${hidden}` : shown.join(', ');
}

function formatRow(name: string, summary: CoverageSummary, uncoveredLines: string = ''): string[]
{
	return [
		name,
		...COLUMNS.map(({ metric }) => formatCounter(summary[metric])),
		chalk.gray(formatUncoveredRanges(uncoveredLines)),
	];
}

function isFullyCovered(summary: CoverageSummary): boolean
{
	return COLUMNS.every(({ metric }) => summary[metric].covered === summary[metric].total);
}

// The extension a file belongs to, in a module report: the path before its "src/".
// In a report of one extension every file has the same one.
function getExtensionPath(file: string): string
{
	const index = file.startsWith('src/') ? 0 : file.indexOf('/src/') + 1;

	return file.slice(0, index);
}

// The directory dimmed, the file name as is: the eye finds the file.
function formatFileName(file: string, indent: string): string
{
	const directory = path.posix.dirname(file);

	return directory === '.'
		? `${indent}${file}`
		: `${indent}${chalk.gray(`${directory}/`)}${path.posix.basename(file)}`;
}

/**
 * The files not covered in full, by path, then one row for the files covered in full:
 * the table shows where coverage is missing.
 */
function renderFiles(files: CoverageFile[], indent: string, rows: string[][]): void
{
	const sorted = [...files].sort((left, right) => left.file.localeCompare(right.file));
	const coveredFiles = sorted.filter((file) => isFullyCovered(file.summary));
	const collapsesCovered = coveredFiles.length > 1;

	for (const file of sorted)
	{
		if (!collapsesCovered || !coveredFiles.includes(file))
		{
			rows.push(formatRow(formatFileName(file.file, indent), file.summary, file.uncoveredLines));
		}
	}

	if (collapsesCovered)
	{
		rows.push([chalk.gray(`${indent}${coveredFiles.length} files covered in full`), '', '', '', '', '']);
	}
}

/**
 * A module report: each extension with the total of its files, and its files under it
 * unless it is covered in full.
 */
function renderExtensions(files: CoverageFile[], rows: string[][]): void
{
	const extensions = new Map<string, CoverageFile[]>();
	for (const file of files)
	{
		const extensionPath = getExtensionPath(file.file);
		extensions.set(extensionPath, [...(extensions.get(extensionPath) ?? []), file]);
	}

	for (const extensionPath of [...extensions.keys()].sort((left, right) => left.localeCompare(right)))
	{
		const extensionFiles = extensions.get(extensionPath);

		// One file: its row says all the total would.
		if (extensionFiles.length === 1)
		{
			const [file] = extensionFiles;
			rows.push(formatRow(formatFileName(file.file, ''), file.summary, file.uncoveredLines));
			continue;
		}

		const summary = sumUpCoverage(extensionFiles);
		rows.push(formatRow(chalk.bold(extensionPath), summary));
		if (!isFullyCovered(summary))
		{
			renderFiles(
				extensionFiles.map((file) => ({ ...file, file: file.file.slice(extensionPath.length) })),
				INDENT,
				rows,
			);
		}
	}
}

function formatThresholds(report: CoverageReport): string[] | null
{
	if (Object.keys(report.thresholds).length === 0)
	{
		return null;
	}

	return [
		chalk.gray('Threshold'),
		...COLUMNS.map(({ metric }) => {
			const threshold = report.thresholds[metric];
			if (typeof threshold !== 'number')
			{
				return '';
			}

			const text = `${threshold}%`;

			return report.summary[metric].pct < threshold ? chalk.red(text) : chalk.green(text);
		}),
		'',
	];
}

export function formatShortfall(shortfall: CoverageShortfall): string
{
	const subject = shortfall.file ?? shortfall.extension;
	const metric = subject ? `${shortfall.metric} in ${subject}` : shortfall.metric;

	return `Coverage of ${metric} ${shortfall.actual}% is below the threshold of ${shortfall.expected}%`;
}

/**
 * Shortfalls under the table: those of a total one per line, the files below a threshold
 * listed after them, each with the metrics it lacks; past a few files, only how many
 * more there are. In a module report, extension by extension.
 */
function formatShortfalls(shortfalls: CoverageShortfall[]): string[]
{
	const extensions = new Map<string, CoverageShortfall[]>();
	for (const shortfall of shortfalls)
	{
		const extension = shortfall.extension ?? '';
		extensions.set(extension, [...(extensions.get(extension) ?? []), shortfall]);
	}

	const lines: string[] = [];
	for (const [extension, extensionShortfalls] of extensions)
	{
		const files = new Map<string, CoverageShortfall[]>();
		for (const shortfall of extensionShortfalls)
		{
			if (shortfall.file === undefined)
			{
				lines.push(chalk.red(formatShortfall(shortfall)));
				continue;
			}

			files.set(shortfall.file, [...(files.get(shortfall.file) ?? []), shortfall]);
		}

		if (files.size === 0)
		{
			continue;
		}

		const count = files.size === 1 ? '1 file' : `${files.size} files`;
		const owner = extension === '' ? '' : ` of ${extension}`;
		lines.push(chalk.red(`${count}${owner} below the coverage threshold:`));

		const rows = [...files].slice(0, MAX_SHORT_FILES).map(([file, fileShortfalls]) => [
			formatFileName(file, INDENT),
			COLUMNS
				.flatMap(({ metric }) => fileShortfalls.filter((shortfall) => shortfall.metric === metric))
				.map(({ metric, actual, expected }) => `${metric} ${actual}% < ${expected}%`)
				.join(', '),
		]);
		lines.push(...table(rows, { stringLength: (text: string) => stripAnsi(text).length }).split('\n'));

		if (files.size > MAX_SHORT_FILES)
		{
			lines.push(chalk.gray(`${INDENT}… ${files.size - MAX_SHORT_FILES} more`));
		}
	}

	return lines;
}

/**
 * Coverage table for the console: the files coverage is missing in (by extension, with
 * the total of each, in a module report), the total of all files and the thresholds,
 * then where the report files are.
 */
export function formatCoverageReport(report: CoverageReport): string
{
	const header = ['File', ...COLUMNS.map(({ title }) => title), 'Uncovered lines'].map((title) => chalk.bold(title));
	const body: string[][] = [];
	const isModuleReport = new Set(report.files.map((file) => getExtensionPath(file.file))).size > 1;
	if (isModuleReport)
	{
		renderExtensions(report.files, body);
	}
	else
	{
		renderFiles(report.files, '', body);
	}

	const footer = [formatRow(chalk.bold('All files'), report.summary)];
	const thresholds = formatThresholds(report);
	if (thresholds)
	{
		footer.push(thresholds);
	}

	const rendered = table([header, ...body, ...footer], {
		align: ['l', 'r', 'r', 'r', 'r', 'l'],
		stringLength: (text: string) => stripAnsi(text).length,
	}).split('\n').map((line) => line.trimEnd());

	const width = Math.max(...rendered.map((line) => stripAnsi(line).length));
	const rule = chalk.gray('─'.repeat(width));
	const reportFile = path.relative(process.cwd(), path.join(report.outputDirectory, 'index.html'));

	const lines = [
		chalk.bold('Coverage'),
		rendered[0],
		rule,
		...rendered.slice(1, 1 + body.length),
		rule,
		...rendered.slice(1 + body.length),
		'',
		chalk.gray(`Report: ${reportFile}`),
	];

	for (const warning of report.warnings)
	{
		lines.push(chalk.yellow(warning));
	}

	lines.push(...formatShortfalls(report.shortfalls));

	return lines.join('\n');
}
