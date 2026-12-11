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

const MAX_UNCOVERED_LINES_WIDTH = 40;
const INDENT = '  ';

type Directory = {
	name: string;
	directories: Map<string, Directory>;
	files: CoverageFile[];
};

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

function buildTree(files: CoverageFile[]): Directory
{
	const root: Directory = { name: '', directories: new Map(), files: [] };
	for (const file of files)
	{
		let directory = root;
		for (const segment of file.file.split('/').slice(0, -1))
		{
			if (!directory.directories.has(segment))
			{
				directory.directories.set(segment, { name: segment, directories: new Map(), files: [] });
			}

			directory = directory.directories.get(segment);
		}

		directory.files.push(file);
	}

	return root;
}

function collectFiles(directory: Directory): CoverageFile[]
{
	return [...directory.directories.values()].flatMap(collectFiles).concat(directory.files);
}

// A directory holding nothing but one directory reads as one: "src/popup/".
function joinSingleDirectories(directory: Directory): { name: string; directory: Directory }
{
	let name = `${directory.name}/`;
	let current = directory;
	while (current.files.length === 0 && current.directories.size === 1)
	{
		current = [...current.directories.values()][0];
		name += `${current.name}/`;
	}

	return { name, directory: current };
}

function sortByName<T>(items: T[], getName: (item: T) => string): T[]
{
	return [...items].sort((left, right) => getName(left).localeCompare(getName(right)));
}

/**
 * The rows of a directory: its directories first, each with the total of the files in it,
 * then its files. A directory covered in full is one row, and so are the files covered in
 * full together: the table shows where coverage is missing.
 */
function renderDirectory(directory: Directory, depth: number, rows: string[][]): void
{
	const indent = INDENT.repeat(depth);

	for (const child of sortByName([...directory.directories.values()], (item) => item.name))
	{
		const { name, directory: joined } = joinSingleDirectories(child);
		const files = collectFiles(joined);

		// A directory of one file: the file under its path, the total of one file says no more.
		if (files.length === 1)
		{
			const [file] = files;
			rows.push(formatRow(`${indent}${name}${path.posix.basename(file.file)}`, file.summary, file.uncoveredLines));
			continue;
		}

		const summary = sumUpCoverage(files);
		rows.push(formatRow(`${indent}${chalk.bold(name)}`, summary));
		if (!isFullyCovered(summary))
		{
			renderDirectory(joined, depth + 1, rows);
		}
	}

	const files = sortByName(directory.files, (file) => file.file);
	const coveredFiles = files.filter((file) => isFullyCovered(file.summary));
	const collapsesCovered = coveredFiles.length > 1;

	for (const file of files)
	{
		if (!collapsesCovered || !coveredFiles.includes(file))
		{
			rows.push(formatRow(`${indent}${path.posix.basename(file.file)}`, file.summary, file.uncoveredLines));
		}
	}

	if (collapsesCovered)
	{
		rows.push([chalk.gray(`${indent}${coveredFiles.length} files covered in full`), '', '', '', '', '']);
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
	return `Coverage of ${shortfall.metric} ${shortfall.actual}% is below the threshold of ${shortfall.expected}%`;
}

/**
 * Coverage table for the console: the source files by directory with the total of each,
 * the total of all files and the thresholds, then where the report files are.
 */
export function formatCoverageReport(report: CoverageReport): string
{
	const header = ['File', ...COLUMNS.map(({ title }) => title), 'Uncovered lines'].map((title) => chalk.bold(title));
	const body: string[][] = [];
	const root = buildTree(report.files);

	// Everything in one directory, as "src/" of an extension: its total is the total of all
	// files, so it is a heading only.
	if (root.files.length === 0 && root.directories.size === 1)
	{
		const { name, directory } = joinSingleDirectories([...root.directories.values()][0]);
		body.push([chalk.bold(name), '', '', '', '', '']);
		renderDirectory(directory, 1, body);
	}
	else
	{
		renderDirectory(root, 0, body);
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

	for (const shortfall of report.shortfalls)
	{
		lines.push(chalk.red(formatShortfall(shortfall)));
	}

	return lines.join('\n');
}
