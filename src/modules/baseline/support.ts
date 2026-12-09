import {
	compareBrowserVersions,
	getReleaseOfVersionAdded,
	isAddedInVersion,
	isReleased,
	measureVersionGap,
} from './browser-version';

import type { BrowserVersions, CompatEntry, RiskInfo, SupportRecord } from './types';

const browserLabels: Record<string, string> = {
	chrome: 'Chrome',
	edge: 'Edge',
	firefox: 'Firefox',
	safari: 'Safari',
};

// Version gap multipliers: normalizes version numbers to comparable units.
// Chrome/Edge/Firefox release ~12 major versions per year.
// Safari releases ~1 major version per year, so gap of 1 ≈ gap of 12 in Chrome.
const versionGapMultiplier: Record<string, number> = {
	chrome: 1,
	edge: 1,
	firefox: 1,
	safari: 12,
};

function isBrowserSupported(
	browser: string,
	records: SupportRecord | SupportRecord[],
	minVersion: string,
	withPrefixes: boolean,
): boolean
{
	const list = Array.isArray(records) ? records : [records];
	const standard = list.find((r) => !r.prefix);

	if (standard)
	{
		const added = standard.version_added;
		const supportedNatively = typeof added === 'string'
			? isAddedInVersion(browser, added, minVersion)
			: added !== false;

		if (supportedNatively)
		{
			return true;
		}

		// Not supported natively in the target — fall through to prefixed fallback check.
	}

	if (withPrefixes)
	{
		for (const record of list)
		{
			if (!record.prefix)
			{
				continue;
			}

			if (record.version_added === true)
			{
				return true;
			}

			if (typeof record.version_added === 'string' && isAddedInVersion(browser, record.version_added, minVersion))
			{
				return true;
			}
		}
	}

	return false;
}

export function isSupported(entry: CompatEntry | undefined, targetMins: BrowserVersions, withPrefixes = false): boolean
{
	if (!entry?.__compat?.support)
	{
		return true;
	}

	const support = entry.__compat.support;

	for (const [browser, minVersion] of Object.entries(targetMins))
	{
		const browserSupport = support[browser];
		if (!browserSupport)
		{
			continue;
		}

		if (!isBrowserSupported(browser, browserSupport, minVersion, withPrefixes))
		{
			return false;
		}
	}

	return true;
}

export function getUnsupportedBrowsers(entry: CompatEntry | undefined, targetMins: BrowserVersions, withPrefixes = false): string[]
{
	if (!entry?.__compat?.support)
	{
		return [];
	}

	const support = entry.__compat.support;
	const unsupported: string[] = [];

	for (const [browser, minVersion] of Object.entries(targetMins))
	{
		const browserSupport = support[browser];
		if (!browserSupport)
		{
			continue;
		}

		if (isBrowserSupported(browser, browserSupport, minVersion, withPrefixes))
		{
			continue;
		}

		const list = Array.isArray(browserSupport) ? browserSupport : [browserSupport];
		const standard = list.find((r) => !r.prefix);
		const added = standard?.version_added;

		if (typeof added === 'string' && isReleased(added) && !isAddedInVersion(browser, added, minVersion))
		{
			unsupported.push(`${browserLabels[browser]} ${minVersion} (available from ${added})`);
		}
		else
		{
			unsupported.push(`${browserLabels[browser]} ${minVersion}`);
		}
	}

	return unsupported;
}

function getRequiredVersion(entry: CompatEntry, browser: string, withPrefixes: boolean): string | null
{
	const records = entry.__compat?.support?.[browser];
	if (!records)
	{
		return null;
	}

	const list = Array.isArray(records) ? records : [records];
	const standard = list.find((r) => !r.prefix);

	if (standard && typeof standard.version_added === 'string' && isReleased(standard.version_added))
	{
		return getReleaseOfVersionAdded(standard.version_added);
	}

	if (standard && !isReleased(standard.version_added) && withPrefixes)
	{
		for (const record of list)
		{
			if (record.prefix && typeof record.version_added === 'string' && isReleased(record.version_added))
			{
				return getReleaseOfVersionAdded(record.version_added);
			}
		}
	}

	return null;
}

export function calculateRisk(entry: CompatEntry | undefined, targetMins: BrowserVersions, withPrefixes = false): RiskInfo
{
	if (!entry?.__compat?.support)
	{
		return { risk: 'low' };
	}

	const support = entry.__compat.support;
	const unsupportedBrowsers: string[] = [];
	let maxNormalizedGap = 0;
	let maxGapBrowser = '';
	let maxGapMin = '';
	let maxGapRequired = '';

	for (const [browser, minVersion] of Object.entries(targetMins))
	{
		const browserSupport = support[browser];
		if (!browserSupport)
		{
			continue;
		}

		const list = Array.isArray(browserSupport) ? browserSupport : [browserSupport];
		const standard = list.find((r) => !r.prefix);
		const hasNativeSupport = standard && isReleased(standard.version_added);
		const hasPrefixedSupport = withPrefixes && list.some((r) => r.prefix && isReleased(r.version_added));

		if (!hasNativeSupport && !hasPrefixedSupport)
		{
			unsupportedBrowsers.push(browserLabels[browser] ?? browser);
			continue;
		}

		const requiredVersion = getRequiredVersion(entry, browser, withPrefixes);
		if (requiredVersion !== null && compareBrowserVersions(browser, requiredVersion, minVersion) > 0)
		{
			const rawGap = measureVersionGap(minVersion, requiredVersion);
			const gap = rawGap * (versionGapMultiplier[browser] ?? 1);
			if (gap > maxNormalizedGap)
			{
				maxNormalizedGap = gap;
				maxGapBrowser = browserLabels[browser] ?? browser;
				maxGapMin = minVersion;
				maxGapRequired = requiredVersion;
			}
		}
	}

	const unsupportedIn = unsupportedBrowsers.length > 0
		? unsupportedBrowsers.join(', ')
		: undefined;

	const gapInfo = maxGapRequired !== ''
		? `${maxGapBrowser} ${maxGapMin} → ${maxGapRequired}`
		: undefined;

	if (unsupportedBrowsers.length > 0)
	{
		return { risk: 'high', unsupportedIn, gapInfo };
	}

	if (maxNormalizedGap > 12)
	{
		return { risk: 'high', gapInfo };
	}

	if (maxNormalizedGap > 4)
	{
		return { risk: 'medium', gapInfo };
	}

	return { risk: 'low', gapInfo };
}
