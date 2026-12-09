import { loadBcd } from './bcd-index';

const RANGED_VERSION_PREFIX = '≤';
const PREVIEW_VERSION = 'preview';

function getReleases(browser: string): Record<string, { index?: number }>
{
	return loadBcd().browsers?.[browser]?.releases ?? {};
}

function parseVersionSegments(version: string): number[]
{
	return version.split('.').map((segment) => Number.parseInt(segment, 10) || 0);
}

/**
 * Compares dotted version numbers segment by segment, so that 17.10 is newer than 17.9
 * and 18.0 equals 18.
 */
function compareVersionNumbers(left: string, right: string): number
{
	const leftSegments = parseVersionSegments(left);
	const rightSegments = parseVersionSegments(right);
	const length = Math.max(leftSegments.length, rightSegments.length);

	for (let position = 0; position < length; position++)
	{
		const difference = (leftSegments[position] ?? 0) - (rightSegments[position] ?? 0);
		if (difference !== 0)
		{
			return difference;
		}
	}

	return 0;
}

/**
 * Compares two release versions of a browser: negative when `left` is older,
 * positive when it is newer, zero when they are the same release.
 *
 * Releases known to browser-compat-data are ordered by their `index`. A version
 * missing from the release list (a browserslist version newer than the data,
 * or a spelling like "18.0" for the release "18") is compared by its numbers.
 */
export function compareBrowserVersions(browser: string, left: string, right: string): number
{
	const releases = getReleases(browser);
	const leftIndex = releases[left]?.index;
	const rightIndex = releases[right]?.index;

	if (leftIndex !== undefined && rightIndex !== undefined)
	{
		return leftIndex - rightIndex;
	}

	return compareVersionNumbers(left, right);
}

/**
 * Returns the release key of browser-compat-data for a version written another way
 * ("18.0" → "18"), or the version itself when no release matches it.
 */
export function normalizeBrowserVersion(browser: string, version: string): string
{
	const releases = getReleases(browser);
	if (Object.hasOwn(releases, version))
	{
		return version;
	}

	const release = Object.keys(releases).find((key) => compareVersionNumbers(key, version) === 0);

	return release ?? version;
}

/**
 * Returns the release in which a feature became available according to `version_added`:
 * "≤N" (added in N or earlier) is taken as N, "preview" (not in any stable release yet) gives null.
 */
export function getReleaseOfVersionAdded(versionAdded: string): string | null
{
	if (versionAdded === PREVIEW_VERSION)
	{
		return null;
	}

	if (versionAdded.startsWith(RANGED_VERSION_PREFIX))
	{
		return versionAdded.slice(RANGED_VERSION_PREFIX.length);
	}

	return versionAdded;
}

/**
 * Checks whether a version of browser-compat-data means a preview release, not yet a stable one.
 */
export function isPreview(version: string | boolean | undefined): boolean
{
	return version === PREVIEW_VERSION;
}

/**
 * Checks whether `version_added` points to a stable release: `false` and "preview" do not.
 */
export function isReleased(versionAdded: string | boolean | undefined): boolean
{
	return versionAdded !== false && !isPreview(versionAdded);
}

/**
 * Checks whether a feature with the given `version_added` string is available in the target version.
 */
export function isAddedInVersion(browser: string, versionAdded: string, targetVersion: string): boolean
{
	const release = getReleaseOfVersionAdded(versionAdded);
	if (release === null)
	{
		return false;
	}

	return compareBrowserVersions(browser, release, targetVersion) <= 0;
}

/**
 * Approximate distance between two versions in major versions: minor versions count as tenths.
 * Only used to estimate how far a target is behind a feature, never to order versions.
 */
export function measureVersionGap(from: string, to: string): number
{
	const [fromMajor = 0, fromMinor = 0] = parseVersionSegments(from);
	const [toMajor = 0, toMinor = 0] = parseVersionSegments(to);

	return (toMajor - fromMajor) + (toMinor - fromMinor) / 10;
}
