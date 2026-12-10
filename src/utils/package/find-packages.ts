import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { PassThrough, Transform } from 'node:stream';

import { PackageFactory } from '../../modules/packages/package-factory';

type FindPackageOptions = {
	startDirectory: string,
	packageFactory: PackageFactory,
	skipProtected?: boolean,
};

const PACKAGE_ENTRY_FILES = new Set([
	'bundle.config.js',
	'bundle.config.ts',
	'script.es6.js',
]);

const SKIPPED_DIRECTORIES = new Set([
	'node_modules',
	'.git',
]);

/**
 * A linked worktree holds a `.git` file pointing into `<repository>/.git/worktrees/`.
 * It is another checkout of the same code, so its packages are not the packages of this tree.
 * Submodules and nested repositories also hold `.git`, but they are not skipped.
 */
async function isLinkedWorktree(directory: string, entries: Dirent[]): Promise<boolean>
{
	const gitEntry = entries.find((entry) => entry.name === '.git');
	if (!gitEntry?.isFile())
	{
		return false;
	}

	try
	{
		const content = await fs.readFile(path.join(directory, '.git'), 'utf8');

		return /^gitdir:.*[\\/]worktrees[\\/]/m.test(content);
	}
	catch
	{
		return false;
	}
}

/**
 * Walks the tree from the start directory and reports every package entry file.
 * Directories are read in parallel, so files are reported in no particular order.
 * A symbolic link to a directory is followed unless it leads back into the walked tree.
 */
export async function findPackageEntryFiles(startDirectory: string, onFile: (filePath: string) => void): Promise<void>
{
	const rootDirectory = path.resolve(startDirectory);
	const realRootDirectory = await fs.realpath(rootDirectory).catch(() => rootDirectory);
	const linkedDirectories = new Set<string>();

	const isInsideRoot = (realPath: string): boolean => {
		return realPath === realRootDirectory || realPath.startsWith(realRootDirectory + path.sep);
	};

	const shouldFollowLink = async (linkPath: string): Promise<boolean> => {
		try
		{
			const realPath = await fs.realpath(linkPath);
			const isLinkedDirectory = (await fs.stat(realPath)).isDirectory();
			if (!isLinkedDirectory || isInsideRoot(realPath) || linkedDirectories.has(realPath))
			{
				return false;
			}

			linkedDirectories.add(realPath);

			return true;
		}
		catch
		{
			return false;
		}
	};

	const walk = async (directory: string): Promise<void> => {
		let entries: Dirent[];
		try
		{
			entries = await fs.readdir(directory, { withFileTypes: true });
		}
		catch
		{
			return;
		}

		if (directory !== rootDirectory && await isLinkedWorktree(directory, entries))
		{
			return;
		}

		const subdirectories: Promise<void>[] = [];

		for (const entry of entries)
		{
			const entryPath = path.join(directory, entry.name);

			if (PACKAGE_ENTRY_FILES.has(entry.name) && !entry.isDirectory())
			{
				onFile(entryPath);
			}
			else if (SKIPPED_DIRECTORIES.has(entry.name))
			{
				continue;
			}
			else if (entry.isDirectory())
			{
				subdirectories.push(walk(entryPath));
			}
			else if (entry.isSymbolicLink())
			{
				subdirectories.push(
					shouldFollowLink(entryPath).then((follow) => (follow ? walk(entryPath) : undefined)),
				);
			}
		}

		await Promise.all(subdirectories);
	};

	await walk(rootDirectory);
}

export function findPackages({ startDirectory, packageFactory, skipProtected = false }: FindPackageOptions): NodeJS.ReadableStream
{
	const entryFiles = new PassThrough({ objectMode: true });

	findPackageEntryFiles(startDirectory, (filePath) => entryFiles.write(filePath))
		.then(() => entryFiles.end())
		.catch((error: Error) => entryFiles.destroy(error));

	let count = 0;

	const transformStream = new Transform({
		objectMode: true,
		transform(filePath: string, encoding: BufferEncoding, callback: () => void) {
			const extensionDir = path.normalize(path.dirname(filePath));
			const normalizedStartDirectory = path.normalize(startDirectory);

			const extension = packageFactory.create({
				path: extensionDir,
			});

			// Check if we're in the extension directory
			const isInExtensionDir = normalizedStartDirectory === extensionDir ||
				normalizedStartDirectory.startsWith(extensionDir + path.sep);

			// Skip protected extensions unless we're in their directory
			if (skipProtected && extension.getBundleConfig().get('protected') && !isInExtensionDir)
			{
				callback();
				return;
			}

			count++;
			this.push({
				extension,
				count,
				explicit: isInExtensionDir,
			});

			callback();
		},
		flush(callback: () => void) {
			this.emit('done', { count });
			callback();
		},
	});

	return entryFiles.pipe(transformStream);
}
