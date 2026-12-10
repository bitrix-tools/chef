import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';

import { describe, it, beforeEach, afterEach } from 'mocha';
import { assert } from 'chai';

import { loadTsConfig } from '../../src/utils/load-tsconfig';

async function writeJson(filePath: string, content: unknown): Promise<void>
{
	await fs.mkdir(path.dirname(filePath), { recursive: true });
	await fs.writeFile(filePath, JSON.stringify(content, null, 4));
}

describe('loadTsConfig', () => {
	let tmpDir: string;
	let packageRoot: string;

	beforeEach(async () => {
		tmpDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'chef-tsconfig-')));
		packageRoot = path.join(tmpDir, 'ui', 'install', 'js', 'ui', 'buttons');
		await fs.mkdir(packageRoot, { recursive: true });
	});

	afterEach(async () => {
		await fs.rm(tmpDir, { recursive: true });
	});

	it('should resolve paths against the aliases file when there is no baseUrl', async () => {
		await writeJson(path.join(tmpDir, 'aliases.tsconfig.json'), {
			compilerOptions: {
				paths: { 'main.core': ['./main/install/js/main/core/src/core.ts'] },
			},
		});
		await writeJson(path.join(tmpDir, 'tsconfig.json'), { extends: './aliases.tsconfig.json' });

		const config = await loadTsConfig(path.join(tmpDir, 'tsconfig.json'), packageRoot);

		assert.deepEqual(config.options.paths, {
			'main.core': [path.join(tmpDir, 'main/install/js/main/core/src/core.ts')],
		});
	});

	it('should resolve paths against the aliases file when loaded from a nested tsconfig', async () => {
		await writeJson(path.join(tmpDir, 'aliases.tsconfig.json'), {
			compilerOptions: {
				paths: { 'main.core': ['./main/install/js/main/core/src/core.ts'] },
			},
		});
		await writeJson(path.join(tmpDir, 'tsconfig.json'), { extends: './aliases.tsconfig.json' });
		await writeJson(path.join(packageRoot, 'tsconfig.json'), { extends: '../../../../../tsconfig.json' });

		const config = await loadTsConfig(path.join(packageRoot, 'tsconfig.json'), packageRoot);

		assert.deepEqual(config.options.paths, {
			'main.core': [path.join(tmpDir, 'main/install/js/main/core/src/core.ts')],
		});
	});

	it('should resolve paths against baseUrl and drop it from the options', async () => {
		await writeJson(path.join(tmpDir, 'aliases.tsconfig.json'), {
			compilerOptions: {
				baseUrl: './main',
				paths: { 'main.core': ['./install/js/main/core/src/core.ts'] },
			},
		});
		await writeJson(path.join(tmpDir, 'tsconfig.json'), { extends: './aliases.tsconfig.json' });

		const config = await loadTsConfig(path.join(tmpDir, 'tsconfig.json'), packageRoot);

		assert.deepEqual(config.options.paths, {
			'main.core': [path.join(tmpDir, 'main/install/js/main/core/src/core.ts')],
		});
		assert.notProperty(config.options, 'baseUrl');
	});
	it('should give every caller its own copy of a config read before', async () => {
		const configPath = path.join(tmpDir, 'tsconfig.json');
		await writeJson(configPath, { compilerOptions: { strict: true } });

		const first = await loadTsConfig(configPath, packageRoot);
		first.options.strict = false;
		const second = await loadTsConfig(configPath, packageRoot);

		assert.isTrue(second.options.strict);
	});

	it('should read a config again after it changes', async () => {
		const configPath = path.join(tmpDir, 'tsconfig.json');
		await writeJson(configPath, { compilerOptions: { strict: true } });
		await loadTsConfig(configPath, packageRoot);

		await writeJson(configPath, { compilerOptions: { strict: false } });
		const later = new Date(Date.now() + 5000);
		await fs.utimes(configPath, later, later);

		const config = await loadTsConfig(configPath, packageRoot);

		assert.isFalse(config.options.strict);
	});
	it('should read a config again after a config it extends changes', async () => {
		const aliasesPath = path.join(tmpDir, 'aliases.tsconfig.json');
		const configPath = path.join(tmpDir, 'tsconfig.json');
		await writeJson(aliasesPath, { compilerOptions: { paths: { 'ui.buttons': ['./ui/install/js/ui/buttons/src/buttons.ts'] } } });
		await writeJson(configPath, { extends: './aliases.tsconfig.json' });
		await loadTsConfig(configPath, packageRoot);

		// `chef aliases` adds a new extension while a watch keeps the config cached
		await writeJson(aliasesPath, {
			compilerOptions: {
				paths: {
					'ui.buttons': ['./ui/install/js/ui/buttons/src/buttons.ts'],
					'ui.new': ['./ui/install/js/ui/new/src/new.ts'],
				},
			},
		});
		const later = new Date(Date.now() + 5000);
		await fs.utimes(aliasesPath, later, later);

		const config = await loadTsConfig(configPath, packageRoot);

		assert.deepEqual(Object.keys(config.options.paths ?? {}), ['ui.buttons', 'ui.new']);
	});

	it('should read a config again once a config it extends appears', async () => {
		const configPath = path.join(tmpDir, 'tsconfig.json');
		await writeJson(configPath, { extends: './aliases.tsconfig.json' });
		const before = await loadTsConfig(configPath, packageRoot);

		await writeJson(path.join(tmpDir, 'aliases.tsconfig.json'), {
			compilerOptions: { paths: { 'ui.buttons': ['./ui/install/js/ui/buttons/src/buttons.ts'] } },
		});

		const after = await loadTsConfig(configPath, packageRoot);

		assert.deepEqual(before.options.paths, {});
		assert.deepEqual(after.options.paths, {
			'ui.buttons': [path.join(tmpDir, 'ui/install/js/ui/buttons/src/buttons.ts')],
		});
	});
});
