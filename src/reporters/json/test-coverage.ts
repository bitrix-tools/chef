import { CF } from '../../diagnostics/diagnostic-codes';

import { buildMeta } from './meta';
import { initializeEnvironment } from './initialize-environment';
import { toErrorPayload } from './to-error-payload';
import { resolveTargets, type TargetSelector } from './resolve-targets';
import { collectShortfalls } from './test';
import { formatMissingCoverage, reportSavedCoverage } from '../../commands/test/tasks/saved-coverage-tasks';

import type { BasePackage } from '../../modules/packages/base-package';
import type { CoverageReport } from '../../modules/engines/test/coverage/create-coverage-report';
import type {
	JsonErrorPayload,
	JsonExtensionResult,
	JsonInputOptions,
	JsonNotFoundEntry,
	JsonOperationResult,
} from './types';

export type TestCoverageOptions = JsonInputOptions & TargetSelector;

export type SavedKindCoverage = {
	// When the tests measured it, ISO 8601.
	measuredAt: string,
	coverage: CoverageReport,
};

export type TestCoverageDetails = {
	unit?: SavedKindCoverage,
	e2e?: SavedKindCoverage,
	// The total of unit and e2e coverage, when both were saved.
	coverage?: CoverageReport,
};

export type TestCoverageExtensionResult = JsonExtensionResult<TestCoverageDetails>;

export type TestCoverageJsonResult = JsonOperationResult<TestCoverageDetails>;

const COMMAND = 'test.coverage';

/**
 * Coverage reports from the coverage the last test runs with --coverage saved, without
 * running the tests. An extension named exactly with no saved coverage fails; one found
 * by a pattern or under a path is left out.
 */
export async function testCoverage(options: TestCoverageOptions = {}): Promise<TestCoverageJsonResult>
{
	const startedAt = Date.now();
	const cwd = options.cwd ?? process.cwd();

	const envError = initializeEnvironment(cwd);
	if (envError)
	{
		return createResult(cwd, startedAt, [], [], envError);
	}

	const extensions: TestCoverageExtensionResult[] = [];
	let notFound: JsonNotFoundEntry[] = [];

	try
	{
		const targets = await resolveTargets(options);
		if (targets.error)
		{
			return createResult(cwd, startedAt, [], [], targets.error);
		}

		notFound = targets.notFound;
		const names = options.extension === undefined ? [] : [options.extension].flat();
		const explicitNames = new Set(names.filter((name) => !name.includes('*')));

		for (const extensionPackage of targets.found)
		{
			const result = await reportOne(extensionPackage, explicitNames.has(extensionPackage.getName()));
			if (result)
			{
				extensions.push(result);
			}
		}
	}
	catch (error)
	{
		return createResult(cwd, startedAt, [], [], toErrorPayload(error, CF.PACKAGE_READ_ERROR));
	}

	if (extensions.length === 0 && notFound.length === 0)
	{
		return createResult(cwd, startedAt, [], [], {
			code: CF.COVERAGE_DATA_NOT_FOUND,
			message: formatMissingCoverage(),
		});
	}

	return createResult(cwd, startedAt, extensions, notFound);
}

async function reportOne(extensionPackage: BasePackage, explicit: boolean): Promise<TestCoverageExtensionResult | null>
{
	const taskStart = Date.now();
	const coverages = await extensionPackage.loadSavedTestCoverage();
	const result: TestCoverageExtensionResult = {
		name: extensionPackage.getName(),
		path: extensionPackage.getPath(),
		success: true,
		durationMs: 0,
		details: {},
		errors: [],
		warnings: [],
	};

	if (coverages.length === 0)
	{
		if (!explicit)
		{
			return null;
		}

		result.success = false;
		result.errors.push({ code: CF.COVERAGE_DATA_NOT_FOUND, message: formatMissingCoverage(extensionPackage.getName()) });
		result.durationMs = Date.now() - taskStart;

		return result;
	}

	const reports = await reportSavedCoverage(extensionPackage, coverages);
	for (const { coverage, report } of reports.kinds)
	{
		result.details[coverage.kind] = { measuredAt: new Date(coverage.measuredAt).toISOString(), coverage: report };
		const changedSources = await extensionPackage.describeChangedTestSources(coverage);
		if (changedSources)
		{
			result.warnings.push({ code: CF.COVERAGE_DATA_OUTDATED, message: changedSources });
		}
	}

	if (reports.combined)
	{
		result.details.coverage = reports.combined;
	}

	const errors: JsonErrorPayload[] = [
		...collectShortfalls(result.details.unit?.coverage),
		...collectShortfalls(result.details.e2e?.coverage),
		...collectShortfalls(reports.combined),
	];
	result.errors.push(...errors);
	result.success = errors.length === 0;
	result.durationMs = Date.now() - taskStart;

	return result;
}

function createResult(
	cwd: string,
	startedAt: number,
	extensions: TestCoverageExtensionResult[],
	notFound: JsonNotFoundEntry[],
	error?: JsonErrorPayload,
): TestCoverageJsonResult
{
	const passed = extensions.filter((extension) => extension.success).length;
	const result: TestCoverageJsonResult = {
		...buildMeta(cwd),
		success: !error && notFound.length === 0 && passed === extensions.length,
		command: COMMAND,
		extensions,
		notFound,
		summary: {
			total: extensions.length,
			passed,
			failed: extensions.length - passed,
			durationMs: Date.now() - startedAt,
			errorCount: extensions.reduce((sum, extension) => sum + extension.errors.length, 0),
			warningCount: extensions.reduce((sum, extension) => sum + extension.warnings.length, 0),
		},
	};

	if (error)
	{
		result.error = error;
	}

	return result;
}
