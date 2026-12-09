import { normalizePath, normalizeMessagePaths } from './normalize';
import { escapeRegExp } from '../escape-reg-exp';

/**
 * Makes the paths in a message relative to the extension: "ui/install/js/ui/buttons/src/a.js" becomes "src/a.js"
 * when the extension lies at `relativeRoot` from the working directory. Only paths that start with the extension
 * path are shortened, so an absolute path or a longer path ending with it stays whole.
 */
export function shortenExtensionPaths(message: string, relativeRoot: string): string
{
	const normalizedMessage = normalizeMessagePaths(message);
	if (!relativeRoot)
	{
		return normalizedMessage;
	}

	const root = normalizePath(relativeRoot);
	const prefix = root.endsWith('/') ? root : `${root}/`;
	// The extension path must not continue a path name or a directory that comes before it.
	const pathStart = new RegExp(`(?<![\\p{L}\\p{N}_.~@/-])${escapeRegExp(prefix)}`, 'gu');

	return normalizedMessage.replace(pathStart, '');
}
