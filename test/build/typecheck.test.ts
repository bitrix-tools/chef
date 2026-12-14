import * as path from 'node:path';

import { describe, it } from 'mocha';
import { assert } from 'chai';

import { checkTypes } from '../../src/modules/engines/build/rollup/plugins/typescript';

const fixturesPath = path.resolve(import.meta.dirname, '../fixtures/source-repo/ui/install/js/ui');

describe('checkTypes', () => {
	it('should return no errors for valid TypeScript', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-extension');

		const result = await checkTypes({ packageRoot: extensionPath });

		assert.isEmpty(result.errors);
	});

	it('should return CF1001 for type errors', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-type-error');

		const result = await checkTypes({ packageRoot: extensionPath });

		assert.isNotEmpty(result.errors);
		assert.equal(result.errors[0].code, 'CF1001');
		assert.include(result.errors[0].message, 'TS2322');
	});

	it('should put every chained message on its own line, indented by its depth', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-message-chain');

		const result = await checkTypes({ packageRoot: extensionPath });

		assert.lengthOf(result.errors, 1);
		assert.equal(
			result.errors[0].message,
			[
				"TS2322 Type '(value: { id: string; }) => void' is not assignable to type '(value: { id: number; }) => void'.",
				"  Types of parameters 'value' and 'value' are incompatible.",
				"    Type '{ id: number; }' is not assignable to type '{ id: string; }'.",
				"      Types of property 'id' are incompatible.",
				"        Type 'number' is not assignable to type 'string'.",
			].join('\n'),
		);
	});

	it('should filter errors by file', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-multi-file');

		const result = await checkTypes({
			packageRoot: extensionPath,
			files: [path.join(extensionPath, 'src/valid.ts')],
		});

		assert.isEmpty(result.errors);
	});

	it('should report errors for specified file only', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-multi-file');

		const result = await checkTypes({
			packageRoot: extensionPath,
			files: [path.join(extensionPath, 'src/index.ts')],
		});

		assert.isNotEmpty(result.errors);
		assert.equal(result.errors[0].code, 'CF1001');
	});

	it('should return no errors when src directory is missing', async () => {
		const extensionPath = path.join(fixturesPath, 'basic-extension');

		const result = await checkTypes({ packageRoot: extensionPath });

		assert.isEmpty(result.errors);
	});

	it('should exclude files from type checking', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-multi-file');

		const result = await checkTypes({
			packageRoot: extensionPath,
			exclude: [path.join(extensionPath, 'src/index.ts')],
		});

		assert.isEmpty(result.errors);
	});

	it('should exclude files by glob pattern', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-multi-file');

		const result = await checkTypes({
			packageRoot: extensionPath,
			exclude: [path.join(extensionPath, 'src/ind*.ts')],
		});

		assert.isEmpty(result.errors);
	});

	it('should ignore value use of BX when a declaration makes it a type-only namespace', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-type-only-namespace');

		const result = await checkTypes({
			packageRoot: extensionPath,
			files: [path.join(extensionPath, 'src/index.ts')],
		});

		assert.isEmpty(result.errors);
	});

	it('should report value use of other type-only namespaces', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-type-only-namespace');

		const result = await checkTypes({
			packageRoot: extensionPath,
			files: [path.join(extensionPath, 'src/other.ts')],
		});

		assert.lengthOf(result.errors, 1);
		assert.include(result.errors[0].message, 'TS2708');
	});

	it('should ignore BX read from window, self and globalThis when nothing declares its value', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-type-only-namespace');

		const result = await checkTypes({
			packageRoot: extensionPath,
			files: [path.join(extensionPath, 'src/global-object.ts')],
		});

		assert.isEmpty(result.errors);
	});

	it('should report other names read from window and globalThis', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-type-only-namespace');

		const result = await checkTypes({
			packageRoot: extensionPath,
			files: [path.join(extensionPath, 'src/other-global-object.ts')],
		});

		assert.sameMembers(result.errors.map((error) => error.message.slice(0, 7)), ['TS7017 ', 'TS2339 ']);
	});

	it('should pass compilerOptions through', async () => {
		const extensionPath = path.join(fixturesPath, 'ts-extension');

		const result = await checkTypes({
			packageRoot: extensionPath,
			compilerOptions: {
				lib: ['lib.esnext.d.ts', 'lib.dom.d.ts'],
			},
		});

		assert.isEmpty(result.errors);
	});
	describe('tests', () => {
		const testErrors = (errors: Awaited<ReturnType<typeof checkTypes>>['errors'], root: string) => {
			// Forward slashes on any system, so the paths compare alike on Windows.
			const toRelative = (file: string) => path.relative(root, file).split(path.sep).join('/');
			return errors.map((error) => `${toRelative(error.loc!.file)}:${error.loc!.line} ${error.message.slice(0, 6)}`);
		};

		it('should not check tests by default', async () => {
			const extensionPath = path.join(fixturesPath, 'ts-tests-error');

			const result = await checkTypes({ packageRoot: extensionPath });

			assert.isEmpty(result.errors);
		});

		it('should give unit tests the globals of the test page and e2e tests the Node types', async () => {
			const extensionPath = path.join(fixturesPath, 'ts-tests');

			const result = await checkTypes({ packageRoot: extensionPath, includeTests: true });

			assert.isEmpty(result.errors);
		});

		it('should report type errors and unused @ts-expect-error in tests', async () => {
			const extensionPath = path.join(fixturesPath, 'ts-tests-error');

			const result = await checkTypes({ packageRoot: extensionPath, includeTests: true });

			assert.includeMembers(testErrors(result.errors, extensionPath), [
				'tests/unit/sum.unit.ts:5 TS2322',
				'tests/unit/sum.unit.ts:7 TS2578',
			]);
		});

		it('should keep the Node types out of unit tests and the unit test globals out of e2e tests', async () => {
			const extensionPath = path.join(fixturesPath, 'ts-tests-error');

			const result = await checkTypes({ packageRoot: extensionPath, includeTests: true });

			assert.includeMembers(testErrors(result.errors, extensionPath), [
				'tests/unit/sum.unit.ts:10 TS2591',
				'tests/e2e/page.spec.ts:1 TS2593',
			]);
		});

		it('should check a test file named in files without includeTests', async () => {
			const extensionPath = path.join(fixturesPath, 'ts-tests-error');

			const result = await checkTypes({
				packageRoot: extensionPath,
				files: [path.join(extensionPath, 'tests/e2e/page.spec.ts')],
			});

			assert.deepEqual(testErrors(result.errors, extensionPath), ['tests/e2e/page.spec.ts:1 TS2593']);
		});

		it('should exclude test files', async () => {
			const extensionPath = path.join(fixturesPath, 'ts-tests-error');

			const result = await checkTypes({
				packageRoot: extensionPath,
				includeTests: true,
				exclude: [path.join(extensionPath, 'tests/unit/**')],
			});

			assert.deepEqual(testErrors(result.errors, extensionPath), ['tests/e2e/page.spec.ts:1 TS2593']);
		});

		it('should check the sources and the tests with includeTests', async () => {
			const extensionPath = path.join(fixturesPath, 'ts-tests-only');

			const result = await checkTypes({ packageRoot: extensionPath, includeTests: true });

			assert.sameMembers(testErrors(result.errors, extensionPath), [
				'src/index.ts:3 TS2322',
				'tests/unit/sum.unit.ts:5 TS2322',
			]);
		});

		it('should check only the tests with testsOnly', async () => {
			const extensionPath = path.join(fixturesPath, 'ts-tests-only');

			const result = await checkTypes({ packageRoot: extensionPath, testsOnly: true });

			assert.deepEqual(testErrors(result.errors, extensionPath), ['tests/unit/sum.unit.ts:5 TS2322']);
		});

		it('should check only the named test files with testsOnly and files', async () => {
			const extensionPath = path.join(fixturesPath, 'ts-tests-error');

			const result = await checkTypes({
				packageRoot: extensionPath,
				testsOnly: true,
				files: [path.join(extensionPath, 'tests/e2e/page.spec.ts')],
			});

			assert.deepEqual(testErrors(result.errors, extensionPath), ['tests/e2e/page.spec.ts:1 TS2593']);
		});
	});
});
