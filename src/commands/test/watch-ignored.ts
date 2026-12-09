/**
 * Builds the `ignored` matcher for the `chef test --watch` watchers: source maps and
 * anything inside a `dist` directory, which build output writes and which must not
 * trigger a rerun.
 *
 * chokidar treats strings in `ignored` as exact paths, not globs, so a function is
 * used. Only the part of the path inside a watched directory is checked, so a `dist`
 * directory above the watched one (e.g. the checkout itself lives in `.../dist/...`)
 * does not silence the whole watcher. Both `/` and `\` are accepted as separators.
 */
export function createWatchIgnoredMatcher(watchedDirectories: string[]): (filePath: string) => boolean
{
	const normalizedDirectories = watchedDirectories.map((directory) => {
		return normalizeSeparators(directory).replace(/\/+$/, '');
	});

	return (filePath: string): boolean => {
		const relativeSegments = getSegmentsInsideWatchedDirectory(
			normalizeSeparators(filePath),
			normalizedDirectories,
		);

		if (relativeSegments.length === 0)
		{
			return false;
		}

		return relativeSegments.includes('dist') || relativeSegments.at(-1).endsWith('.map');
	};
}

function normalizeSeparators(filePath: string): string
{
	return filePath.replaceAll('\\', '/');
}

function getSegmentsInsideWatchedDirectory(filePath: string, watchedDirectories: string[]): string[]
{
	for (const directory of watchedDirectories)
	{
		if (filePath.startsWith(`${directory}/`))
		{
			return filePath.slice(directory.length + 1).split('/').filter(Boolean);
		}
	}

	return [];
}
