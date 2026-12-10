import { pathToFileURL } from 'node:url';

import { tsImport } from 'tsx/esm/api';

import { FileFinder } from '../../../../../utils/file-finder';

import type { PlaywrightTestConfig } from '@playwright/test';
import type { BrowserType } from '../../test-types';

const KNOWN_BROWSERS: Record<string, BrowserType> = {
	chromium: 'chromium',
	firefox: 'firefox',
	webkit: 'webkit',
};

const DEFAULT_BROWSERS: BrowserType[] = ['chromium', 'firefox', 'webkit'];

function findPlaywrightConfigPath(packageRoot: string, projectRoot: string): string | null
{
	const tsVersion = FileFinder.findUpFile({
		fileName: 'playwright.config.ts',
		fromDir: packageRoot,
		rootDir: projectRoot,
	});

	if (tsVersion)
	{
		return tsVersion;
	}

	return FileFinder.findUpFile({
		fileName: 'playwright.config.js',
		fromDir: packageRoot,
		rootDir: projectRoot,
	});
}

export async function findPlaywrightConfig(packageRoot: string, projectRoot: string): Promise<PlaywrightTestConfig | null>
{
	const configPath = findPlaywrightConfigPath(packageRoot, projectRoot);
	if (configPath === null)
	{
		return null;
	}

	let configModule;
	try
	{
		configModule = await tsImport(pathToFileURL(configPath).href, import.meta.url);
	}
	catch (error)
	{
		// A config that exists but can't be loaded (syntax error, missing import) must not
		// be reported as "no config" — that would silently fall through to a config-less run.
		// Rethrow with the path so the caller can surface a meaningful error to the user.
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(`${configPath}: ${reason}`);
	}

	return (
		configModule.default.default
		|| configModule.default
		|| configModule
		|| null
	);
}

type PlaywrightProject = NonNullable<PlaywrightTestConfig['projects']>[number];

export type BrowserProjects = {
	browser: BrowserType;
	projects: string[];
};

// Playwright runs a project with no browser settings in Chromium.
const PLAYWRIGHT_DEFAULT_BROWSER: BrowserType = 'chromium';

// As in Playwright, the project's `use` is laid over the config's `use`, and `browserName`
// wins over `defaultBrowserType` (what devices[...] set). A project named after a browser,
// with neither set, runs in that browser. Without a project: the browser of the implicit
// project Playwright makes for a config with no projects.
function getProjectBrowser(config: PlaywrightTestConfig, project?: PlaywrightProject): BrowserType | undefined
{
	const browserName = project?.use?.browserName
		?? config.use?.browserName
		?? project?.use?.defaultBrowserType
		?? config.use?.defaultBrowserType
		?? project?.name;

	return KNOWN_BROWSERS[browserName ?? ''];
}

// A project with `default: false` runs only when chosen by --project. An explicit choice
// never reaches here: callers take it from --project themselves.
function getDefaultProjects(config: PlaywrightTestConfig): PlaywrightProject[]
{
	return (config.projects ?? []).filter((project) => project.default !== false);
}

export function getBrowsersFromConfig(config: PlaywrightTestConfig | null): BrowserType[]
{
	if (!config)
	{
		return DEFAULT_BROWSERS;
	}

	if (!config.projects?.length)
	{
		const browser = getProjectBrowser(config);

		return browser ? [browser] : DEFAULT_BROWSERS;
	}

	const defaultProjects = getDefaultProjects(config);
	if (defaultProjects.length === 0)
	{
		return [];
	}

	const browsers = new Set<BrowserType>();

	for (const project of defaultProjects)
	{
		const browser = getProjectBrowser(config, project);
		if (browser)
		{
			browsers.add(browser);
		}
	}

	return browsers.size > 0 ? [...browsers] : DEFAULT_BROWSERS;
}

/**
 * The config's default projects by name, grouped by the browser each one runs in, in config
 * order. Empty when the projects cannot be chosen by name — the config has no projects, or a
 * project has no name — and when every project has `default: false`: Playwright, run without
 * --project, then picks the projects itself.
 */
export function getDefaultProjectsByBrowser(config: PlaywrightTestConfig): BrowserProjects[]
{
	const defaultProjects = getDefaultProjects(config);
	if (defaultProjects.some((project) => !project.name))
	{
		return [];
	}

	const groups = new Map<BrowserType, string[]>();

	for (const project of defaultProjects)
	{
		const browser = getProjectBrowser(config, project) ?? PLAYWRIGHT_DEFAULT_BROWSER;
		const projects = groups.get(browser) ?? [];
		projects.push(project.name as string);
		groups.set(browser, projects);
	}

	return [...groups].map(([browser, projects]) => ({ browser, projects }));
}
