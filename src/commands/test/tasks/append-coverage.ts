import { formatCoverageReport } from '../../../modules/engines/test/coverage/format-coverage-report';

import type { TaskResult } from '../../../modules/task/task-types';
import type { CoverageReport } from '../../../modules/engines/test/coverage/create-coverage-report';

/**
 * Appends the coverage of a run to its task result. A run below a coverage threshold
 * fails even when every test passed.
 */
export function appendCoverage(result: TaskResult, report: CoverageReport): TaskResult
{
	const isBelowThreshold = report.shortfalls.length > 0;

	return {
		...result,
		title: isBelowThreshold && result.status !== 'failed'
			? `${result.title} (coverage below threshold)`
			: result.title,
		status: isBelowThreshold ? 'failed' : result.status,
		details: [
			...(result.details ?? []),
			{ type: 'block', text: formatCoverageReport(report) },
		],
		metrics: { ...result.metrics, coverage: report },
	};
}

// Coverage was asked for, but the run had no Chromium to measure it in.
export function appendNoChromiumWarning(result: TaskResult): TaskResult
{
	const text = 'Coverage is measured in Chromium only, and this run had no Chromium. Add it with --project chromium.';

	return {
		...result,
		details: [...(result.details ?? []), { type: 'block', text, color: 'yellow' }],
	};
}

/**
 * A task of its own for a coverage report, as the total of unit and e2e coverage: fails
 * when the coverage is below a threshold.
 */
export function createCoverageResult(title: string, report: CoverageReport): TaskResult
{
	const isBelowThreshold = report.shortfalls.length > 0;

	return {
		title: isBelowThreshold ? `${title} (below threshold)` : title,
		status: isBelowThreshold ? 'failed' : 'passed',
		details: [{ type: 'block', text: formatCoverageReport(report) }],
	};
}
