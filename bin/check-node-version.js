// Runs before tsx is loaded, so it has to stay plain JavaScript without dependencies.

// The lowest Node.js that can start chef at all: bin/chef loads tsx through require() of an ES module.
export const MINIMUM_NODE_VERSION = '22.12.0';

/**
 * @param {string} version
 * @returns {number[] | null}
 */
function parseVersion(version)
{
	const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());

	return match ? match.slice(1, 4).map(Number) : null;
}

/**
 * @param {number[]} left
 * @param {number[]} right
 * @returns {number}
 */
function compareVersions(left, right)
{
	for (let index = 0; index < 3; index++)
	{
		if (left[index] !== right[index])
		{
			return left[index] - right[index];
		}
	}

	return 0;
}

/**
 * Supports the forms used in the engines field of chef: `^X.Y.Z` and `>=X.Y.Z` joined by `||`.
 *
 * @param {number[]} version
 * @param {string} range
 * @returns {boolean | null} null when the range has another form
 */
function satisfiesRange(version, range)
{
	const comparators = range.split('||').map((comparator) => comparator.trim());

	let satisfies = false;
	for (const comparator of comparators)
	{
		const match = /^(\^|>=)\s*(\S+)$/.exec(comparator);
		const bound = match ? parseVersion(match[2]) : null;
		if (bound === null)
		{
			return null;
		}

		const isAtLeastBound = compareVersions(version, bound) >= 0;
		if (match[1] === '^' ? isAtLeastBound && version[0] === bound[0] : isAtLeastBound)
		{
			satisfies = true;
		}
	}

	return satisfies;
}

/**
 * @param {{ version: string, engines: string | undefined }} options
 * @returns {{ status: 'ok' | 'warning' | 'error', message?: string }}
 */
export function checkNodeVersion({ version, engines })
{
	const current = parseVersion(version);
	if (current === null)
	{
		return { status: 'ok' };
	}

	const supported = engines ? ` Supported versions: ${engines}.` : '';

	if (compareVersions(current, parseVersion(MINIMUM_NODE_VERSION)) < 0)
	{
		return {
			status: 'error',
			message: `[CF5006] chef needs Node.js ${MINIMUM_NODE_VERSION} or newer, but runs on ${version}.${supported} Update Node.js.`,
		};
	}

	if (engines && satisfiesRange(current, engines) === false)
	{
		return {
			status: 'warning',
			message: `[CF5006] Node.js ${version} is not supported by chef and it may fail.${supported} Update Node.js.`,
		};
	}

	return { status: 'ok' };
}
