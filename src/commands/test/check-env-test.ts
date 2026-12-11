import * as fs from 'node:fs';

import chalk from 'chalk';

import { Environment } from '../../environment/environment';
import { TASK_STATUS_ICON } from '../../modules/task/icons';
import { findEnvTestFile, readEnvTestFile } from '../../modules/engines/test/env-test-file';

const DEFAULT_BASE_URL = 'http://localhost';

let baseUrlWarningShown = false;
let credentialsWarningShown = false;

/**
 * Prints a warning before the tests run, when it can still save a run: indented as the
 * list of tests that follows it. `stopSpinner` clears the line of the task spinner first.
 */
export function printWarning(text: string, stopSpinner: () => void): void
{
	const [first, ...rest] = text.split('\n');

	stopSpinner();
	console.log([
		`   ${chalk.yellow(TASK_STATUS_ICON.warning)} ${first}`,
		...rest.map((line) => `     ${line}`),
		'',
	].join('\n'));
}

function findEnvTestPath(packageRoot: string): string | null
{
	return findEnvTestFile(packageRoot, Environment.getRoot());
}

/**
 * What to set in .env.test when the tests would run against the default base URL; once per
 * run, null otherwise.
 */
export function getBaseUrlWarning(baseURL: string | undefined, packageRoot: string): string | null
{
	if (baseUrlWarningShown)
	{
		return null;
	}

	if (baseURL && baseURL !== DEFAULT_BASE_URL)
	{
		return null;
	}

	const envTestPath = findEnvTestPath(packageRoot);
	if (!envTestPath)
	{
		return null;
	}

	baseUrlWarningShown = true;

	const lines = fs.existsSync(envTestPath)
		? [`${chalk.bold('BASE_URL')} is not set in ${chalk.bold('.env.test')}: the tests run against ${chalk.cyan(DEFAULT_BASE_URL)}.`]
		: [`${chalk.bold('.env.test')} is not found next to playwright.config.ts: the tests run against ${chalk.cyan(DEFAULT_BASE_URL)}.`];
	lines.push(`Set the URL of your local Bitrix in ${chalk.bold('.env.test')}:`);
	lines.push(chalk.dim('  BASE_URL=http://your-local-bitrix.test'));

	return lines.join('\n');
}

/**
 * What to set in .env.test when the auth fixture has no credentials; once per run, null
 * otherwise.
 */
export function getCredentialsWarning(packageRoot: string): string | null
{
	if (credentialsWarningShown)
	{
		return null;
	}

	const envTestPath = findEnvTestPath(packageRoot);
	if (!envTestPath || !fs.existsSync(envTestPath))
	{
		return null;
	}

	const vars = readEnvTestFile(envTestPath);
	if (vars.LOGIN && vars.PASSWORD)
	{
		return null;
	}

	const missing: string[] = [];
	if (!vars.LOGIN)
	{
		missing.push('LOGIN');
	}
	if (!vars.PASSWORD)
	{
		missing.push('PASSWORD');
	}

	credentialsWarningShown = true;

	return [
		`${chalk.bold(missing.join(' and '))} not set in ${chalk.bold('.env.test')}: e2e tests that use the auth fixture cannot log in.`,
		`Add them to ${chalk.bold('.env.test')}:`,
		chalk.dim('  LOGIN=admin'),
		chalk.dim('  PASSWORD=your-password'),
	].join('\n');
}
