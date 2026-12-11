import * as path from 'node:path';

import chalk from 'chalk';
import table from 'text-table';

import { COVERAGE_METRICS } from './create-coverage-report';
import { stripAnsi } from '../../../../diagnostics/code-frame';

import type { CoverageCounter, CoverageReport, CoverageShortfall, CoverageSummary } from './create-coverage-report';

const METRIC_TITLES: Record<string, string> = {
	statements: 'Stmts',
	branches: 'Branch',
	functions: 'Funcs',
	lines: 'Lines',
};

const MAX_UNCOVERED_LINES_WIDTH = 40;

function colorize(text: string, pct: number): string
{
	if (pct >= 80)
	{
		return chalk.green(text);
	}

	return pct >= 50 ? chalk.yellow(text) : chalk.red(text);
}

function formatCounter(counter: CoverageCounter): string
{
	return counter.total === 0
		? chalk.gray('—')
		: colorize(`${counter.pct.toFixed(2)}%`, counter.pct);
}

function formatRow(name: string, summary: CoverageSummary, uncoveredLines: string): string[]
{
	const lines = uncoveredLines.length > MAX_UNCOVERED_LINES_WIDTH
		? `${uncoveredLines.slice(0, MAX_UNCOVERED_LINES_WIDTH - 1)}…`
		: uncoveredLines;

	return [
		name,
		...COVERAGE_METRICS.map((metric) => formatCounter(summary[metric])),
		chalk.gray(lines),
	];
}

export function formatShortfall(shortfall: CoverageShortfall): string
{
	return `Coverage of ${shortfall.metric} ${shortfall.actual}% is below the threshold of ${shortfall.expected}%`;
}

/**
 * Coverage table for the console: a row per source file, the total, and where the report
 * files are.
 */
export function formatCoverageReport(report: CoverageReport): string
{
	const header = ['File', ...COVERAGE_METRICS.map((metric) => METRIC_TITLES[metric]), 'Uncovered lines']
		.map((title) => chalk.bold(title));
	const rows = report.files.map((file) => formatRow(file.file, file.summary, file.uncoveredLines));
	const total = formatRow(chalk.bold('All files'), report.summary, '');

	const rendered = table([header, ...rows, total], {
		align: ['l', 'r', 'r', 'r', 'r', 'l'],
		stringLength: (text: string) => stripAnsi(text).length,
	});

	const reportFile = path.relative(process.cwd(), path.join(report.outputDirectory, 'index.html'));
	const lines = [
		chalk.bold('Coverage'),
		rendered,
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
