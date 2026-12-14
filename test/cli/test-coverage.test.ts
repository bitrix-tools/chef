import * as fs from 'node:fs';
import * as path from 'node:path';

import { describe, it, before, after } from 'mocha';
import { assert } from 'chai';

import { runChef, sourceRepo } from './run-chef';
import { extensionPath } from '../fixtures/index';
import { PackageBuilder } from '../../src/modules/services/package-builder';
import { saveCoverage } from '../../src/modules/engines/test/coverage/saved-coverage';

import type { CoverageKind } from '../../src/modules/engines/test/coverage/saved-coverage';

const packageRoot = extensionPath('ts-tests');
const testResultsDirectory = path.join(packageRoot, 'test', 'test-results');

// The saved coverage and the reports of each kind and of their total.
function removeTestResults(): void
{
	for (const directory of ['', 'unit', 'e2e'])
	{
		fs.rmSync(path.join(packageRoot, 'test', directory, 'test-results'), { recursive: true, force: true });
	}
}

/**
 * Saves coverage of the extension as a run with --coverage does: its source built into a
 * bundle, every byte of which ran (count 1) or none did (count 0).
 */
async function saveExtensionCoverage(kind: CoverageKind, count: number): Promise<void>
{
	const buildEngine = await PackageBuilder.getBuildEngine();
	const { code, map } = await buildEngine.buildCode({
		code: `import ${JSON.stringify(path.join(packageRoot, 'src', 'index.ts'))};`,
		packageRoot,
		publicPath: '/bitrix/js/ui/ts-tests/',
		targets: [],
		typescript: true,
		namespace: 'BX.Test.Tests',
		sourcemap: true,
	});

	saveCoverage(path.join(testResultsDirectory, 'coverage-data'), {
		kind,
		measuredAt: Date.now(),
		entries: [{
			url: `${kind}-bundle.js`,
			source: code,
			functions: [{
				functionName: '',
				isBlockCoverage: true,
				ranges: [{ startOffset: 0, endOffset: code.length, count }],
			}],
			sourceMap: { ...map, sources: map.sources.map((source) => path.resolve(source)) },
		}],
		warnings: [],
	});
}

describe('chef test coverage', () => {
	before(() => {
		removeTestResults();
	});

	it('fails with a hint when the extension has no saved coverage', async () => {
		const { exitCode, output } = await runChef(['test', 'coverage', 'ui.ts-tests'], { cwd: sourceRepo });

		assert.equal(exitCode, 1);
		assert.include(output, 'CF3012');
		assert.include(output, 'chef test ui.ts-tests --coverage');
	});

	it('reports the missing coverage as JSON', async () => {
		const { exitCode, stdout } = await runChef(['test', 'coverage', 'ui.ts-tests', '--reporter', 'json'], { cwd: sourceRepo });
		const result = JSON.parse(stdout);

		assert.equal(exitCode, 1);
		assert.equal(result.command, 'test.coverage');
		assert.isFalse(result.success);
		assert.equal(result.extensions[0].errors[0].code, 'CF3012');
	});

	describe('with saved coverage of both kinds', () => {
		before(async () => {
			// Unit tests ran all of the source, e2e tests none of it.
			await saveExtensionCoverage('unit', 1);
			await saveExtensionCoverage('e2e', 0);
		});

		after(() => {
			removeTestResults();
		});

		it('prints the table of each kind, then their total', async () => {
			const { exitCode, output } = await runChef(['test', 'coverage', 'ui.ts-tests'], { cwd: sourceRepo });

			assert.equal(exitCode, 0);
			const unit = output.indexOf('Unit tests (measured');
			const e2e = output.indexOf('E2E tests (measured');
			const total = output.indexOf('Coverage (unit + e2e)');
			assert.isAbove(unit, -1);
			assert.isAbove(e2e, unit);
			assert.isAbove(total, e2e);
			assert.match(output.slice(e2e, total), /All files\s+0%/);
			assert.match(output.slice(total), /All files\s+100%/);
			assert.include(output.slice(total), path.join('test', 'test-results', 'coverage', 'index.html'));
			assert.isTrue(fs.existsSync(path.join(testResultsDirectory, 'coverage', 'lcov.info')));
		});

		it('gives the total of both kinds in the JSON result', async () => {
			const { exitCode, stdout } = await runChef(['test', 'coverage', 'ui.ts-tests', '--reporter', 'json'], { cwd: sourceRepo });
			const [extension] = JSON.parse(stdout).extensions;

			assert.equal(exitCode, 0);
			assert.equal(extension.details.unit.coverage.summary.lines.pct, 100);
			assert.equal(extension.details.e2e.coverage.summary.lines.pct, 0);
			assert.equal(extension.details.coverage.summary.lines.pct, 100);
			assert.isString(extension.details.unit.measuredAt);
		});

		it('leaves out the extensions without saved coverage found under a path', async () => {
			const { exitCode, output } = await runChef(['test', 'coverage'], { cwd: path.join(sourceRepo, 'ui') });

			assert.equal(exitCode, 0);
			assert.include(output, 'Coverage (unit + e2e)');
			assert.notInclude(output, 'CF3012');
		});
	});
});
