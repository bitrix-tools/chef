import path from 'node:path';

import browserslist from 'browserslist';

import { ChefConfigManager } from '../config/project/chef-config-manager';
import { parseDenyOption } from '../config/project/chef-config';
import { Environment } from '../../environment/environment';
import { ChefError } from '../../diagnostics/chef-error';
import { CF } from '../../diagnostics/diagnostic-codes';

const DEFAULT_TARGETS = 'baseline widely available';

export interface ResolveTargetsOptions
{
	packagePath: string;
	bundleTargets?: string | string[];
}

/**
 * A browserslist query together with a human-readable name of the place it came from.
 */
interface TargetsQuery
{
	query: string | string[];
	source: string;
}

export interface ResolvedTargets
{
	targets: string[];
	/**
	 * Own targets of the extension that were ignored because `deny.targets`
	 * is enabled in chef.config. Empty when the rule is disabled.
	 */
	deniedOverrides: string[];
}

/**
 * Resolves browser targets of an extension.
 *
 * Priority: `enforce.targets` → own targets of the extension (bundle.config,
 * browserslist config up the tree, BROWSERSLIST env) → `defaults.targets` →
 * `baseline widely available`.
 *
 * With `deny.targets` own targets are skipped: only the browserslist config of
 * the project root is taken into account.
 */
export function resolveTargets(options: ResolveTargetsOptions): ResolvedTargets
{
	const config = ChefConfigManager.getInstance().getConfig();
	const denied = parseDenyOption(config.deny?.targets).enabled;

	return readBrowserslistConfig(options.packagePath, () => {
		const deniedOverrides = denied ? findOwnTargets(options) : [];

		const targetsQuery = fromChefConfig(config.enforce?.targets, 'chef.config (enforce.targets)')
			?? (denied ? loadProjectTargets() : loadOwnTargets(options))
			?? fromChefConfig(config.defaults?.targets, 'chef.config (defaults.targets)')
			?? { query: DEFAULT_TARGETS, source: 'default targets' };

		return {
			targets: queryBrowsers(targetsQuery),
			deniedOverrides,
		};
	});
}

function fromChefConfig(query: string | string[] | undefined, source: string): TargetsQuery | undefined
{
	return (query === undefined || query === null) ? undefined : { query, source };
}

function loadOwnTargets(options: ResolveTargetsOptions): TargetsQuery | undefined
{
	if (hasQuery(options.bundleTargets))
	{
		return { query: options.bundleTargets, source: 'bundle.config (targets)' };
	}

	const fileTargets = browserslist.loadConfig({ path: options.packagePath });

	return hasQuery(fileTargets)
		? { query: fileTargets, source: describeOwnConfigSource(options.packagePath) }
		: undefined;
}

/**
 * Mirrors the lookup order of `browserslist.loadConfig`.
 */
function describeOwnConfigSource(packagePath: string): string
{
	if (process.env.BROWSERSLIST)
	{
		return 'BROWSERSLIST environment variable';
	}

	if (process.env.BROWSERSLIST_CONFIG)
	{
		return `${process.env.BROWSERSLIST_CONFIG} (BROWSERSLIST_CONFIG environment variable)`;
	}

	return toDisplayPath(browserslist.findConfigFile(packagePath), packagePath);
}

function loadProjectTargets(): TargetsQuery | undefined
{
	const root = Environment.getRoot();
	if (!root)
	{
		return undefined;
	}

	// Read the file directly: `loadConfig` would prefer the BROWSERSLIST env variable.
	const sections = browserslist.findConfig(root);
	const environment = process.env.BROWSERSLIST_ENV ?? process.env.NODE_ENV ?? 'production';
	const targets = sections?.[environment] ?? sections?.defaults;

	return hasQuery(targets)
		? { query: targets, source: toDisplayPath(browserslist.findConfigFile(root), root) }
		: undefined;
}

function findOwnTargets(options: ResolveTargetsOptions): string[]
{
	const overrides: string[] = [];

	if (hasQuery(options.bundleTargets))
	{
		overrides.push('targets in bundle.config');
	}

	const configFile = browserslist.findConfigFile(options.packagePath);
	if (configFile && isInsideProject(path.dirname(configFile)))
	{
		overrides.push(toDisplayPath(configFile, options.packagePath));
	}

	for (const variable of ['BROWSERSLIST', 'BROWSERSLIST_CONFIG'])
	{
		if (process.env[variable])
		{
			overrides.push(`${variable} environment variable`);
		}
	}

	return overrides;
}

/**
 * Browserslist throws on a misnamed config file (`.browserlistrc`), on two configs
 * in one directory and on a malformed config.
 */
function readBrowserslistConfig<T>(packagePath: string, read: () => T): T
{
	try
	{
		return read();
	}
	catch (error)
	{
		if (!isBrowserslistError(error))
		{
			throw error;
		}

		const location = path.relative(Environment.getRoot() ?? packagePath, packagePath);
		const subject = location === '' ? 'the browserslist config' : `the browserslist config of ${location}`;

		throw createTargetsError(`Cannot read ${subject}: ${error.message}`);
	}
}

function queryBrowsers(targetsQuery: TargetsQuery): string[]
{
	try
	{
		return browserslist(targetsQuery.query);
	}
	catch (error)
	{
		if (!isBrowserslistError(error))
		{
			throw error;
		}

		throw createTargetsError(`Invalid browser targets in ${targetsQuery.source}: ${error.message}`);
	}
}

function createTargetsError(message: string): ChefError
{
	const error = new ChefError(CF.INVALID_TARGETS, message);
	// The stack points at chef's own source and would be rendered as a code frame.
	error.stack = undefined;

	return error;
}

/**
 * `BrowserslistError` shares the prototype of `Error`, so `instanceof` cannot tell it apart.
 */
function isBrowserslistError(error: unknown): error is Error
{
	return error instanceof Error && (error as { browserslist?: unknown }).browserslist === true;
}

/**
 * A browserslist config below the project root belongs to an extension,
 * the one in the root (or above it) belongs to the project.
 */
function isInsideProject(directory: string): boolean
{
	const root = Environment.getRoot();
	if (!root)
	{
		return true;
	}

	const relative = path.relative(root, directory);

	return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function toDisplayPath(file: string, fallbackBase: string): string
{
	return path.relative(Environment.getRoot() ?? fallbackBase, file);
}

function hasQuery(value: unknown): value is string | string[]
{
	return (typeof value === 'string' && value.length > 0)
		|| (Array.isArray(value) && value.length > 0);
}
