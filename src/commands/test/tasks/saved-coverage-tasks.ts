import { createCoverageResult } from './append-coverage';
import { getCombinedCoverageTitle } from './combined-coverage-task';
import { CF } from '../../../diagnostics/diagnostic-codes';

import type { BasePackage } from '../../../modules/packages/base-package';
import type { Task } from '../../../modules/task/task-types';
import type { CoverageReport } from '../../../modules/engines/test/coverage/create-coverage-report';
import type { CoverageKind, SavedCoverage } from '../../../modules/engines/test/coverage/saved-coverage';

export type SavedCoverageReports = {
	kinds: Array<{ coverage: SavedCoverage; report: CoverageReport }>;
	// The total of unit and e2e coverage, when both were saved.
	combined?: CoverageReport;
};

const KIND_TITLES: Record<CoverageKind, string> = {
	unit: 'Unit tests',
	e2e: 'E2E tests',
};

export function formatMissingCoverage(name?: string): string
{
	return name
		? `No saved coverage of ${name}: run its tests with --coverage first, chef test ${name} --coverage`
		: 'No saved coverage found: run the tests with --coverage first, chef test <extension> --coverage';
}

// Local time to the minute: "2026-12-14 10:31".
function formatMeasuredAt(measuredAt: number): string
{
	const date = new Date(measuredAt);
	const pad = (value: number) => String(value).padStart(2, '0');

	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
		+ `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Whether the report of one kind checks the thresholds: when the other kind was saved
 * too, the total of both checks them, as in a run of both.
 */
function checksKindThresholds(coverages: SavedCoverage[]): boolean
{
	return coverages.length === 1;
}

/**
 * Reports on the saved coverage, as the runs that measured it reported: a report of each
 * kind, and the total when both kinds were saved.
 */
export async function reportSavedCoverage(extension: BasePackage, coverages: SavedCoverage[]): Promise<SavedCoverageReports>
{
	const kinds: SavedCoverageReports['kinds'] = [];
	for (const coverage of coverages)
	{
		const report = await extension.reportSavedTestCoverage(coverage, {
			checksThresholds: checksKindThresholds(coverages),
		});
		kinds.push({ coverage, report });
	}

	return {
		kinds,
		combined: coverages.length > 1 ? await extension.reportCombinedTestCoverage(coverages) : undefined,
	};
}

/**
 * Tasks of a report without a run: a task for the coverage of each kind, then one for
 * the total of both. An extension with no saved coverage gets a failed task saying how
 * to measure it.
 */
export function createSavedCoverageTasks(extension: BasePackage, coverages: SavedCoverage[]): Task[]
{
	if (coverages.length === 0)
	{
		return [{
			title: 'Coverage',
			run: async () => ({
				title: 'Coverage (none saved)',
				status: 'failed',
				details: [{
					type: 'error',
					code: CF.COVERAGE_DATA_NOT_FOUND,
					message: formatMissingCoverage(extension.getName()),
				}],
			}),
		}];
	}

	const tasks: Task[] = coverages.map((coverage) => {
		const title = `${KIND_TITLES[coverage.kind]} (measured ${formatMeasuredAt(coverage.measuredAt)})`;

		return {
			title,
			run: async () => createCoverageResult(title, await extension.reportSavedTestCoverage(coverage, {
				checksThresholds: checksKindThresholds(coverages),
			})),
		};
	});

	if (coverages.length > 1)
	{
		const title = getCombinedCoverageTitle(coverages);
		tasks.push({
			title,
			run: async () => createCoverageResult(title, await extension.reportCombinedTestCoverage(coverages)),
		});
	}

	return tasks;
}
