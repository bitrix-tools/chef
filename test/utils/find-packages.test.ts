import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';

import { describe, it, beforeEach, afterEach } from 'mocha';
import { assert } from 'chai';

import { findPackageEntryFiles } from '../../src/utils/package/find-packages';

async function writeFile(filePath: string, content = ''): Promise<void>
{
	await fs.mkdir(path.dirname(filePath), { recursive: true });
	await fs.writeFile(filePath, content);
}

async function linkDirectory(target: string, linkPath: string): Promise<void>
{
	await fs.mkdir(path.dirname(linkPath), { recursive: true });
	await fs.symlink(target, linkPath, 'junction');
}

async function findRelative(rootDirectory: string, startDirectory = rootDirectory): Promise<string[]>
{
	const files: string[] = [];
	await findPackageEntryFiles(startDirectory, (filePath) => {
		files.push(path.relative(rootDirectory, filePath).split(path.sep).join('/'));
	});

	return files.sort();
}

describe('findPackageEntryFiles', () => {
	let tmpDir: string;

	beforeEach(async () => {
		tmpDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'chef-find-packages-')));
	});

	afterEach(async () => {
		await fs.rm(tmpDir, { recursive: true, force: true });
	});

	it('finds every kind of entry file, including template directories that start with a dot', async () => {
		await writeFile(path.join(tmpDir, 'ui/install/js/ui/buttons/bundle.config.js'));
		await writeFile(path.join(tmpDir, 'ui/install/js/ui/buttons/icons/bundle.config.ts'));
		await writeFile(path.join(tmpDir, 'ui/install/components/bitrix/ui.form/templates/.default/script.es6.js'));
		await writeFile(path.join(tmpDir, 'ui/install/js/ui/buttons/src/index.js'));

		assert.deepEqual(await findRelative(tmpDir), [
			'ui/install/components/bitrix/ui.form/templates/.default/script.es6.js',
			'ui/install/js/ui/buttons/bundle.config.js',
			'ui/install/js/ui/buttons/icons/bundle.config.ts',
		]);
	});

	it('skips node_modules and .git directories', async () => {
		await writeFile(path.join(tmpDir, 'ui/install/js/ui/buttons/bundle.config.js'));
		await writeFile(path.join(tmpDir, 'node_modules/some-package/bundle.config.js'));
		await writeFile(path.join(tmpDir, 'ui/node_modules/some-package/script.es6.js'));
		await writeFile(path.join(tmpDir, '.git/objects/bundle.config.js'));

		assert.deepEqual(await findRelative(tmpDir), [
			'ui/install/js/ui/buttons/bundle.config.js',
		]);
	});

	it('skips a linked worktree inside the tree but keeps a submodule', async () => {
		await writeFile(path.join(tmpDir, 'ui/install/js/ui/buttons/bundle.config.js'));
		await writeFile(path.join(tmpDir, '.worktrees/feature/.git'), `gitdir: ${tmpDir}/.git/worktrees/feature\n`);
		await writeFile(path.join(tmpDir, '.worktrees/feature/ui/install/js/ui/buttons/bundle.config.js'));
		await writeFile(path.join(tmpDir, 'vendor/module/.git'), 'gitdir: ../../.git/modules/vendor/module\n');
		await writeFile(path.join(tmpDir, 'vendor/module/install/js/vendor/widget/bundle.config.js'));

		assert.deepEqual(await findRelative(tmpDir), [
			'ui/install/js/ui/buttons/bundle.config.js',
			'vendor/module/install/js/vendor/widget/bundle.config.js',
		]);
	});

	it('walks a linked worktree when the search starts in it', async () => {
		const worktree = path.join(tmpDir, '.worktrees/feature');
		await writeFile(path.join(worktree, '.git'), `gitdir: ${tmpDir}/.git/worktrees/feature\n`);
		await writeFile(path.join(worktree, 'ui/install/js/ui/buttons/bundle.config.js'));

		assert.deepEqual(await findRelative(worktree), [
			'ui/install/js/ui/buttons/bundle.config.js',
		]);
	});

	it('follows a link to a directory outside the tree once and ignores links back into it', async () => {
		const site = path.join(tmpDir, 'site');
		const shared = path.join(tmpDir, 'shared');
		await writeFile(path.join(site, 'local/js/vendor/widget/bundle.config.js'));
		await writeFile(path.join(shared, 'bitrix/js/main/core/bundle.config.js'));
		await linkDirectory(path.join(shared, 'bitrix'), path.join(site, 'bitrix'));
		await linkDirectory(path.join(shared, 'bitrix'), path.join(site, 'bitrix-copy'));
		await linkDirectory(path.join(site, 'local'), path.join(site, 'local-link'));
		await linkDirectory(path.join(shared, 'bitrix'), path.join(shared, 'bitrix/js/loop'));

		const files = await findRelative(site);

		assert.include(files, 'local/js/vendor/widget/bundle.config.js');
		assert.notInclude(files, 'local-link/js/vendor/widget/bundle.config.js');
		assert.lengthOf(files.filter((file) => file.endsWith('main/core/bundle.config.js')), 1);
	});
});
