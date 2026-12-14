import { createCoverageResult } from './append-coverage';

import type { BasePackage } from '../../../modules/packages/base-package';
import type { Task } from '../../../modules/task/task-types';
import type { SavedCoverage } from '../../../modules/engines/test/coverage/saved-coverage';

/**
 * Whether a run adds up the coverage of unit and e2e tests: both kinds run under
 * --coverage and the extension has tests of both. The thresholds of bundle.config are
 * then checked against the total instead of each kind.
 */
export async function combinesCoverage(
	extension: BasePackage,
	args: Record<string, any>,
	type?: 'unit' | 'e2e',
): Promise<boolean>
{
	// A debug run of unit tests measures no coverage, a listing runs no tests.
	if (!args.coverage || args.list || args.debug || type !== undefined)
	{
		return false;
	}

	const [hasUnitTests, hasEndToEndTests] = await Promise.all([
		extension.hasUnitTests(),
		extension.hasEndToEndTests(),
	]);

	return hasUnitTests && hasEndToEndTests;
}

export function getCombinedCoverageTitle(coverages: SavedCoverage[]): string
{
	return coverages.length > 1 ? 'Coverage (unit + e2e)' : `Coverage (${coverages[0].kind} only)`;
}

/**
 * The total of the unit and e2e coverage measured since the run started, after the
 * tasks of both kinds. When one kind measured none (no test matched --grep, say), the
 * total is that of the other: the thresholds are still checked.
 */
export function createCombinedCoverageTask(extension: BasePackage, measuredSince: number): Task
{
	return {
		title: 'Coverage (unit + e2e)',
		run: async () => {
			const coverages = (await extension.loadSavedTestCoverage())
				.filter((coverage) => coverage.measuredAt >= measuredSince);
			if (coverages.length === 0)
			{
				return { title: 'Coverage (unit + e2e, none measured)', status: 'skipped' };
			}

			return createCoverageResult(
				getCombinedCoverageTitle(coverages),
				await extension.reportCombinedTestCoverage(coverages),
			);
		},
	};
}
