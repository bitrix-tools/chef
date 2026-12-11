import * as fs from 'node:fs';
import * as path from 'node:path';

import { normalizePath } from '../../../../utils/path/normalize';

import type { BundleCoverage } from '../test-types';

export const COVERAGE_METRICS = ['statements', 'branches', 'functions', 'lines'] as const;

export type CoverageMetric = typeof COVERAGE_METRICS[number];

export type CoverageCounter = {
	covered: number;
	total: number;
	// Percent of covered items, 100 when there is nothing to cover.
	pct: number;
};

export type CoverageSummary = Record<CoverageMetric, CoverageCounter>;

export type CoverageFile = {
	// Path relative to the extension root, with forward slashes.
	file: string;
	summary: CoverageSummary;
	// Lines not run or run in part, as ranges: "11-13,23".
	uncoveredLines: string;
};

// Minimum percent per metric; a metric left out is not checked.
export type CoverageThresholds = Partial<Record<CoverageMetric, number>>;

export type CoverageShortfall = {
	metric: CoverageMetric;
	actual: number;
	expected: number;
};

export type CoverageReport = {
	summary: CoverageSummary;
	files: CoverageFile[];
	// Directory the report files went to: lcov.info, cobertura-coverage.xml, index.html.
	outputDirectory: string;
	// Thresholds of bundle.config the summary was checked against; empty when none is set.
	thresholds: CoverageThresholds;
	// Metrics below their threshold; empty when every threshold is met or none is set.
	shortfalls: CoverageShortfall[];
	// Code left out of the report and why, e.g. a bundle the stand serves in another build.
	warnings: string[];
};

export type CreateCoverageReportOptions = {
	title: string;
	packageRoot: string;
	// Coverage of the scripts that ran: the test bundle, and a never-run bundle of the
	// source files no test imports, so that they count as uncovered instead of missing.
	entries: BundleCoverage[];
	outputDirectory: string;
	thresholds?: CoverageThresholds;
	warnings?: string[];
};

// Code outside these directories of the extension counts: the tests themselves and
// build output do not.
const EXCLUDED_DIRECTORIES = new Set(['test', 'tests', 'dist', 'node_modules']);

/**
 * Whether a source of the bundle is the extension's own code. Paths come relative to the
 * extension root, or to the directory of a module's extensions; a path leading out of it
 * belongs to another extension or a helper shared between several. Tests, build output
 * and dependencies are left out at any depth: in a module they lie inside each extension.
 */
export function isOwnSource(relativePath: string): boolean
{
	const normalized = normalizePath(relativePath);
	if (normalized.startsWith('../') || path.isAbsolute(normalized) || /^[a-z]:\//i.test(normalized))
	{
		return false;
	}

	return !normalized.split('/').slice(0, -1).some((segment) => EXCLUDED_DIRECTORIES.has(segment));
}

export async function createCoverageReport(options: CreateCoverageReportOptions): Promise<CoverageReport>
{
	// Loaded on demand: a run without --coverage should not pay for it.
	const { CoverageReport: MonocartReport } = await import('monocart-coverage-reports');

	// The bundler gives real paths: an extension reached through a symbolic link must be
	// compared by its real path too.
	const packageRoot = fs.existsSync(options.packageRoot) ? fs.realpathSync(options.packageRoot) : options.packageRoot;
	const entries = options.entries.map((entry) => ({
		...entry,
		// Not a real address: the source paths are made absolute, so nothing resolves against it.
		url: `file:///${entry.url.replace(/^\/+/, '')}`,
		sourceMap: {
			...entry.sourceMap,
			sources: entry.sourceMap.sources.map((source) => path.resolve(source)),
		},
	}));

	// The filter gets paths relative to the extension root with a leading "../" dropped, so a
	// helper from a sibling directory can't be told from the extension's own file there:
	// the extension's own files are picked out from the absolute paths instead.
	const toOwnSources = (sources: string[]) => {
		return sources
			.map((source) => normalizePath(path.relative(packageRoot, source)))
			.filter((source) => isOwnSource(source));
	};
	const ownSources = new Set(entries.flatMap((entry) => toOwnSources(entry.sourceMap.sources)));

	const report = new MonocartReport({
		name: `${options.title} coverage`,
		outputDir: options.outputDirectory,
		baseDir: packageRoot,
		reports: ['v8', 'lcovonly', 'cobertura'],
		sourceFilter: (sourcePath: string) => ownSources.has(normalizePath(sourcePath)),
		logging: 'error',
	});

	// A bundle with none of the extension's code (a file of types only builds to nothing)
	// would be reported as a file of its own.
	await report.add(entries.filter((entry) => toOwnSources(entry.sourceMap.sources).length > 0));

	const results = await report.generate();
	const files = (results?.files ?? [])
		.map((file) => ({
			file: normalizePath(file.sourcePath),
			summary: toSummary(file.summary),
			uncoveredLines: formatUncoveredLines(file.data?.lines ?? {}),
		}))
		.sort((left, right) => left.file.localeCompare(right.file));

	const summary = sumUpCoverage(files);

	return {
		summary,
		files,
		outputDirectory: options.outputDirectory,
		thresholds: options.thresholds ?? {},
		shortfalls: findShortfalls(summary, options.thresholds ?? {}),
		warnings: options.warnings ?? [],
	};
}

function toSummary(summary: Partial<Record<CoverageMetric, { covered: number; total: number }>>): CoverageSummary
{
	return Object.fromEntries(COVERAGE_METRICS.map((metric) => {
		const { covered = 0, total = 0 } = summary[metric] ?? {};

		return [metric, toCounter(covered, total)];
	})) as CoverageSummary;
}

function toCounter(covered: number, total: number): CoverageCounter
{
	// Rounded down: 79.99% must not read as 80% and pass a threshold of 80.
	const pct = total === 0 ? 100 : Math.floor((covered / total) * 10000) / 100;

	return { covered, total, pct };
}

// The summary of several files together, e.g. of a directory.
export function sumUpCoverage(files: CoverageFile[]): CoverageSummary
{
	return Object.fromEntries(COVERAGE_METRICS.map((metric) => {
		const covered = files.reduce((sum, file) => sum + file.summary[metric].covered, 0);
		const total = files.reduce((sum, file) => sum + file.summary[metric].total, 0);

		return [metric, toCounter(covered, total)];
	})) as CoverageSummary;
}

export function findShortfalls(summary: CoverageSummary, thresholds: CoverageThresholds): CoverageShortfall[]
{
	return COVERAGE_METRICS
		.filter((metric) => typeof thresholds[metric] === 'number' && summary[metric].pct < thresholds[metric])
		.map((metric) => ({ metric, actual: summary[metric].pct, expected: thresholds[metric] }));
}

/**
 * Line hits come keyed by line number: 0 for a line that never ran, a string for one that
 * ran in part (a branch on it did not). Both are listed, joined into ranges.
 */
export function formatUncoveredLines(lines: Record<string, number | string>): string
{
	const uncovered = Object.entries(lines)
		.filter(([, hits]) => hits === 0 || typeof hits === 'string')
		.map(([line]) => Number(line))
		.sort((left, right) => left - right);

	const ranges: string[] = [];
	let start = 0;

	for (let index = 0; index < uncovered.length; index++)
	{
		if (uncovered[index + 1] === uncovered[index] + 1)
		{
			continue;
		}

		ranges.push(start === index ? String(uncovered[start]) : `${uncovered[start]}-${uncovered[index]}`);
		start = index + 1;
	}

	return ranges.join(',');
}
