import * as path from 'node:path';

import { describe, it } from 'mocha';
import { assert } from 'chai';

import { buildTask } from '../../../src/commands/build/tasks/build-task';
import { normalizePath } from '../../../src/utils/path/normalize';

import type { BasePackage } from '../../../src/modules/packages/base-package';
import type { BuildDiagnostic } from '../../../src/modules/engines/build/build-types';
import type { TaskError } from '../../../src/modules/task/task-types';

// The extension lies below the working directory, as when chef runs from the repository root.
const extensionRoot = path.join(process.cwd(), 'ui', 'install', 'js', 'ui', 'buttons');

async function buildMessages(warnings: BuildDiagnostic[]): Promise<string[]>
{
	const extension = {
		getPath: () => extensionRoot,
		build: async () => ({ errors: [], warnings, bundles: [], dependencies: [] }),
	} as unknown as BasePackage;

	const result = await buildTask(extension, {}).run(() => {});

	return (result.details as TaskError[]).map((detail) => detail.message);
}

describe('buildTask', () => {
	it('should shorten the relative paths of the extension files', async () => {
		const [message] = await buildMessages([
			{ code: 'CF1007', message: '"nope" is not exported by "ui/install/js/ui/buttons/src/b.js"' },
		]);

		assert.equal(message, '"nope" is not exported by "src/b.js"');
	});

	it('should keep absolute paths whole', async () => {
		const absolutePath = normalizePath(path.join(extensionRoot, 'src', 'missing.js'));
		const [message] = await buildMessages([
			{ code: 'CF1014', message: `JS file not found: '${absolutePath}'` },
		]);

		assert.equal(message, `JS file not found: '${absolutePath}'`);
	});

	it('should keep a path that only ends with the path of the extension', async () => {
		const [message] = await buildMessages([
			{ code: 'CF1099', message: 'Copied from vendor/ui/install/js/ui/buttons/src/a.js' },
		]);

		assert.equal(message, 'Copied from vendor/ui/install/js/ui/buttons/src/a.js');
	});
});
