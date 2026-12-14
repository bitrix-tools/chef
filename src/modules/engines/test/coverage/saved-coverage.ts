import * as fs from 'node:fs';
import * as path from 'node:path';

import { isOwnSource } from './create-coverage-report';
import { normalizePath } from '../../../../utils/path/normalize';

import type { BundleCoverage } from '../test-types';

export type CoverageKind = 'unit' | 'e2e';

/**
 * The coverage a test run collected, as the report is built from it: V8 coverage of the
 * bundles with their source maps, the never-run bundle of the files no test imports
 * included. Saved after each run with --coverage, so that unit and e2e coverage can be
 * added up and a report built again without running the tests.
 */
export type SavedCoverage = {
	kind: CoverageKind;
	// When the coverage was measured, in milliseconds since the epoch.
	measuredAt: number;
	entries: BundleCoverage[];
	// Code left out of the report and why, as the run reported it.
	warnings: string[];
};

// Bumped when the shape of the file changes: a file of another version is not read.
const FORMAT_VERSION = 1;

export const COVERAGE_KINDS: CoverageKind[] = ['unit', 'e2e'];

function getCoverageFile(directory: string, kind: CoverageKind): string
{
	return path.join(directory, `${kind}.json`);
}

export function saveCoverage(directory: string, coverage: SavedCoverage): void
{
	fs.mkdirSync(directory, { recursive: true });
	fs.writeFileSync(getCoverageFile(directory, coverage.kind), JSON.stringify({ version: FORMAT_VERSION, ...coverage }));
}

/**
 * The coverage of the last run of this kind, or null when there was none, or its file
 * can't be read.
 */
export function loadCoverage(directory: string, kind: CoverageKind): SavedCoverage | null
{
	const file = getCoverageFile(directory, kind);
	if (!fs.existsSync(file))
	{
		return null;
	}

	try
	{
		const { version, ...coverage } = JSON.parse(fs.readFileSync(file, 'utf8'));

		return version === FORMAT_VERSION && coverage.kind === kind && Array.isArray(coverage.entries)
			? coverage as SavedCoverage
			: null;
	}
	catch
	{
		return null;
	}
}

/**
 * The extension's own source files changed since the coverage was measured, relative to
 * the extension root: files edited or added after it, and files it counted that are gone.
 * Coverage of changed files may point at the wrong lines.
 */
export function findChangedSources(coverage: SavedCoverage, packageRoot: string, sourceFiles: string[]): string[]
{
	const changed = new Set<string>();
	const toRelative = (file: string) => normalizePath(path.relative(packageRoot, file));

	for (const file of sourceFiles)
	{
		const modifiedAt = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
		if (!file.endsWith('.d.ts') && isOwnSource(toRelative(file)) && modifiedAt > coverage.measuredAt)
		{
			changed.add(toRelative(file));
		}
	}

	// The bundler gives real paths: an extension reached through a symbolic link is
	// compared by its real path too.
	const realRoot = fs.existsSync(packageRoot) ? fs.realpathSync(packageRoot) : packageRoot;
	for (const source of coverage.entries.flatMap((entry) => entry.sourceMap.sources))
	{
		const relative = normalizePath(path.relative(realRoot, path.resolve(source)));
		if (isOwnSource(relative) && !fs.existsSync(path.resolve(source)))
		{
			changed.add(relative);
		}
	}

	return [...changed].sort((left, right) => left.localeCompare(right));
}
