import { compareBrowserVersions, normalizeBrowserVersion } from './browser-version';

import type { BrowserVersions } from './types';

const nameMap: Record<string, keyof BrowserVersions> = {
	chrome: 'chrome',
	edge: 'edge',
	firefox: 'firefox',
	safari: 'safari',
};

/**
 * Parses browserslist-style target strings (e.g. ["chrome 109", "safari 15.2-15.3"])
 * into a minimum-version map. A version range counts from its lower bound.
 * Targets for unrecognized browsers and non-numeric versions ("safari TP") are dropped.
 */
export function resolveTargetMins(targets: string[]): BrowserVersions
{
	const mins: BrowserVersions = {};

	for (const target of targets)
	{
		const match = target.match(/^([a-z_]+)\s+([\d.]+)(?:-[\d.]+)?$/);
		if (!match)
		{
			continue;
		}

		const [, name, versionStr] = match;
		const browser = nameMap[name];
		if (!browser)
		{
			continue;
		}

		const version = normalizeBrowserVersion(browser, versionStr);
		if (mins[browser] === undefined || compareBrowserVersions(browser, version, mins[browser]) < 0)
		{
			mins[browser] = version;
		}
	}

	return mins;
}
