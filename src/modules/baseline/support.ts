import {
	compareBrowserVersions,
	getReleaseOfVersionAdded,
	isAddedInVersion,
	isPreview,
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

function toRecordList(records: SupportRecord | SupportRecord[]): SupportRecord[]
{
	return Array.isArray(records) ? records : [records];
}

function hasStandardName(record: SupportRecord): boolean
{
	return !record.prefix && !record.alternative_name;
}

/**
 * Records are listed from the newest support statement to the oldest. A statement behind
 * a flag or only in a preview release says nothing about stable releases, so it is skipped.
 */
function isStatementOfStableRelease(record: SupportRecord): boolean
{
	return !record.flags && !isPreview(record.version_added);
}

/**
 * The statement that decides native support: the newest stable one under the standard name.
 * A partial implementation counts as support.
 */
function findNativeRecord(list: SupportRecord[]): SupportRecord | undefined
{
	return list.find((record) => hasStandardName(record) && isStatementOfStableRelease(record));
}

/** Records under a vendor prefix or another name, used as a fallback when prefixes are allowed. */
function findAlternativeRecords(list: SupportRecord[]): SupportRecord[]
{
	return list.filter((record) => !hasStandardName(record) && isStatementOfStableRelease(record));
}

/**
 * A statement removed in a stable release no longer holds for the newest targets: only the minimum
 * target version of each browser is known, and the targets reach the current releases.
 */
function isRemoved(record: SupportRecord): boolean
{
	const removed = record.version_removed;

	return typeof removed === 'string' && isReleased(removed);
}

function isRecordSupporting(browser: string, record: SupportRecord, version: string): boolean
{
	const added = record.version_added;
	if (typeof added !== 'string')
	{
		return added !== false;
	}

	return isAddedInVersion(browser, added, version) && !isRemoved(record);
}

function isBrowserSupported(
	browser: string,
	records: SupportRecord | SupportRecord[],
	minVersion: string,
	withPrefixes: boolean,
): boolean
{
	const list = toRecordList(records);
	const native = findNativeRecord(list);

	if (native && isRecordSupporting(browser, native, minVersion))
	{
		return true;
	}

	// Not supported natively in the target — fall back to prefixed or renamed support.
	return withPrefixes
		&& findAlternativeRecords(list).some((record) => isRecordSupporting(browser, record, minVersion));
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

		const native = findNativeRecord(toRecordList(browserSupport));
		const added = native?.version_added;
		const addedLater = typeof added === 'string'
			&& isReleased(added)
			&& !isAddedInVersion(browser, added, minVersion)
			&& !isRemoved(native);

		if (addedLater)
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

	const list = toRecordList(records);
	const native = findNativeRecord(list);

	if (native && typeof native.version_added === 'string' && isReleased(native.version_added))
	{
		return getReleaseOfVersionAdded(native.version_added);
	}

	if (list.some(hasStandardName) && withPrefixes)
	{
		for (const record of findAlternativeRecords(list))
		{
			if (typeof record.version_added === 'string' && isReleased(record.version_added))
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

		const list = toRecordList(browserSupport);
		const native = findNativeRecord(list);
		const hasNativeSupport = native
			&& isReleased(native.version_added)
			&& !isRemoved(native);
		const hasPrefixedSupport = withPrefixes && findAlternativeRecords(list).some(
			(record) => isReleased(record.version_added) && !isRemoved(record),
		);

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
