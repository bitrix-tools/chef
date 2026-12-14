import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { Session } from 'node:inspector/promises';

import { describe, it, beforeEach, afterEach } from 'mocha';
import { assert } from 'chai';
import * as sinon from 'sinon';

import { PackageTestRunner } from '../../src/modules/services/package-test-runner';
import { PackageBuilder } from '../../src/modules/services/package-builder';
import { UnitTestEngine } from '../../src/modules/engines/test/unit/unit-test-engine';
import { Environment } from '../../src/environment/environment';

import type { TestResult, BundleCoverage } from '../../src/modules/engines/test/test-types';

function createMockTestResult(overrides: Partial<TestResult> = {}): TestResult
{
	return {
		report: [],
		stats: {},
		consoleLogs: [],
		errors: [],
		debugCleanup: null,
		...overrides,
	};
}

function createMockPackage(options: {
	name?: string;
	packagePath?: string;
	publicPath?: string;
	targets?: string[];
	typescript?: boolean;
	inline?: string[];
	unitTests?: string[];
	e2eTests?: string[];
	e2eTestsDir?: string;
} = {})
{
	return {
		getName: () => options.name ?? 'test.package',
		getPath: () => options.packagePath ?? '/test/package',
		getPublicPath: () => options.publicPath ?? '/test/',
		getTargets: () => options.targets ?? [],
		isTypeScriptMode: () => options.typescript ?? false,
		getBundleConfig: () => ({ get: (key: string) => (key === 'inline' ? options.inline ?? [] : undefined) }),
		getUnitTests: async () => options.unitTests ?? [],
		getEndToEndTests: async () => options.e2eTests ?? [],
		getEndToEndTestsDirectoryPath: () => options.e2eTestsDir ?? '/test/package/test/e2e',
	} as any;
}

function writeFile(filePath: string, content: string): void
{
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	fs.writeFileSync(filePath, content);
}

/**
 * Builds the files into a bundle the way the unit test run does and runs it under V8
 * coverage: the same data a run in Chromium collects, without a browser.
 */
async function buildBundle(packageRoot: string, files: string[]): Promise<{ code: string; map: BundleCoverage['sourceMap'] }>
{
	const buildEngine = await PackageBuilder.getBuildEngine();

	return buildEngine.buildCode({
		code: files.map((file) => `import ${JSON.stringify(file)};`).join('\n'),
		packageRoot,
		publicPath: '/test/',
		targets: [],
		namespace: 'BX.CoverageTest',
		sourcemap: true,
	});
}

// Runs the code under V8 coverage, the way the browser does for a page.
async function runWithCoverage(code: string, url: string): Promise<unknown[]>
{
	const session = new Session();
	session.connect();
	await session.post('Profiler.enable');
	await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });

	vm.runInThisContext(code, { filename: url });

	const { result } = await session.post('Profiler.takePreciseCoverage');
	await session.post('Profiler.stopPreciseCoverage');
	session.disconnect();

	return result.find((script) => script.url === url).functions;
}

async function collectCoverage(packageRoot: string, files: string[]): Promise<BundleCoverage>
{
	const { code, map } = await buildBundle(packageRoot, files);
	const url = `coverage-test-${Date.now()}.js`;

	return { url, source: code, functions: await runWithCoverage(code, url), sourceMap: map };
}

describe('PackageTestRunner', () => {
	let sandbox: sinon.SinonSandbox;

	beforeEach(() => {
		sandbox = sinon.createSandbox();
		sandbox.stub(Environment, 'getRoot').returns('/project/root');
	});

	afterEach(() => {
		sandbox.restore();
	});

	describe('runUnitTests', () => {
		it('should pass correct options to test engine', async () => {
			const testFiles = ['test/unit/app.test.ts'];
			const mockPackage = createMockPackage({
				name: 'ui.buttons',
				packagePath: '/src/ui/buttons',
				publicPath: '/bitrix/js/ui/buttons/',
				targets: ['chrome 90'],
				typescript: true,
				inline: ['ui.icon-set.api.core'],
				unitTests: testFiles,
			});

			const expectedResult = createMockTestResult();
			const runStub = sandbox.stub(UnitTestEngine.prototype, 'run').resolves(expectedResult);

			const runner = new PackageTestRunner(mockPackage);
			const result = await runner.runUnitTests({
				browserType: 'chromium',
				headed: true,
				debug: false,
				grep: 'should work',
			});

			assert.isTrue(runStub.calledOnce);

			const options = runStub.firstCall.args[0];
			assert.equal(options.packageName, 'ui.buttons');
			assert.equal(options.packageRoot, '/src/ui/buttons');
			assert.equal(options.projectRoot, '/project/root');
			assert.equal(options.publicPath, '/bitrix/js/ui/buttons/');
			assert.deepEqual(options.targets, ['chrome 90']);
			assert.isTrue(options.typescript);
			assert.deepEqual(options.inline, ['ui.icon-set.api.core']);
			assert.deepEqual(options.testFiles, testFiles);
			assert.equal(options.browserType, 'chromium');
			assert.isTrue(options.headed);
			assert.isFalse(options.debug);
			assert.equal(options.grep, 'should work');

			assert.strictEqual(result, expectedResult);
		});

		it('should pass callbacks to test engine', async () => {
			const mockPackage = createMockPackage();
			const expectedResult = createMockTestResult();
			sandbox.stub(UnitTestEngine.prototype, 'run').resolves(expectedResult);

			const onToken = sinon.stub();
			const onStatus = sinon.stub();

			const runner = new PackageTestRunner(mockPackage);
			await runner.runUnitTests({ onToken, onStatus });

			const options = (UnitTestEngine.prototype.run as sinon.SinonStub).firstCall.args[0];
			assert.strictEqual(options.onToken, onToken);
			assert.strictEqual(options.onStatus, onStatus);
		});

		it('should use default empty args', async () => {
			const mockPackage = createMockPackage();
			sandbox.stub(UnitTestEngine.prototype, 'run').resolves(createMockTestResult());

			const runner = new PackageTestRunner(mockPackage);
			await runner.runUnitTests();

			const options = (UnitTestEngine.prototype.run as sinon.SinonStub).firstCall.args[0];
			assert.isUndefined(options.browserType);
			assert.isUndefined(options.headed);
			assert.isUndefined(options.debug);
		});
	});

	describe('coverage reports', () => {
		let tempDir: string;
		let packageRoot: string;

		beforeEach(() => {
			tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chef-coverage-'));
			packageRoot = path.join(tempDir, 'ui', 'calc');

			writeFile(path.join(packageRoot, 'src', 'math.js'), [
				'export function add(a, b)',
				'{',
				'\treturn a + b;',
				'}',
				'',
				'export function subtract(a, b)',
				'{',
				'\treturn a - b;',
				'}',
				'',
			].join('\n'));
			writeFile(path.join(packageRoot, 'src', 'untested.js'), 'export function divide(a, b)\n{\n\treturn a / b;\n}\n');
			writeFile(path.join(packageRoot, 'src', 'types.d.ts'), 'export type Value = number;\n');
			writeFile(path.join(tempDir, 'ui', 'shared', 'helper.js'), 'export function twice(value)\n{\n\treturn value * 2;\n}\n');
			writeFile(path.join(packageRoot, 'tests', 'unit', 'math.test.js'), [
				`import { add } from '../../src/math';`,
				`import { twice } from '../../../shared/helper';`,
				'globalThis.coverageTestResult = twice(add(1, 2));',
				'',
			].join('\n'));
		});

		afterEach(() => {
			fs.rmSync(tempDir, { recursive: true, force: true });
		});

		function createCoveragePackage(thresholds?: Record<string, number | boolean>)
		{
			return {
				...createMockPackage({ name: 'ui.calc', packagePath: packageRoot }),
				getSourceFiles: () => ['math.js', 'untested.js', 'types.d.ts'].map((file) => path.join(packageRoot, 'src', file)),
				getUnitTestsDirectoryPath: () => path.join(packageRoot, 'tests', 'unit'),
				getEndToEndTestsDirectoryPath: () => path.join(packageRoot, 'tests', 'e2e'),
				getPublicPath: () => '/bitrix/js/ui/calc/',
				getOutputJsPath: () => path.join(packageRoot, 'dist', 'calc.bundle.js'),
				getBundleConfig: () => ({ get: (key: string) => (key === 'tests' ? { coverage: thresholds } : undefined) }),
			} as any;
		}

		it('counts the extension source only, without tests and code from outside', async () => {
			const coverage = await collectCoverage(packageRoot, [path.join(packageRoot, 'tests', 'unit', 'math.test.js')]);
			const report = await new PackageTestRunner(createCoveragePackage()).reportUnitTestCoverage(coverage);

			assert.deepEqual(report.files.map((file) => file.file), ['src/math.js', 'src/untested.js']);
		});

		it('tells covered code from code no test ran', async () => {
			const coverage = await collectCoverage(packageRoot, [path.join(packageRoot, 'tests', 'unit', 'math.test.js')]);
			const report = await new PackageTestRunner(createCoveragePackage()).reportUnitTestCoverage(coverage);
			const math = report.files.find((file) => file.file === 'src/math.js');

			assert.deepEqual(math.summary.functions, { covered: 1, total: 2, pct: 50 });
			assert.equal(math.uncoveredLines, '6-9');
		});

		it('shows a source file no test imports as not covered', async () => {
			const coverage = await collectCoverage(packageRoot, [path.join(packageRoot, 'tests', 'unit', 'math.test.js')]);
			const report = await new PackageTestRunner(createCoveragePackage()).reportUnitTestCoverage(coverage);
			const untested = report.files.find((file) => file.file === 'src/untested.js');

			assert.equal(untested.summary.functions.covered, 0);
			assert.equal(untested.summary.lines.covered, 0);
			assert.isAbove(untested.summary.lines.total, 0);
		});

		it('writes lcov, cobertura and html reports next to the unit tests', async () => {
			const coverage = await collectCoverage(packageRoot, [path.join(packageRoot, 'tests', 'unit', 'math.test.js')]);
			const report = await new PackageTestRunner(createCoveragePackage()).reportUnitTestCoverage(coverage);

			assert.equal(report.outputDirectory, path.join(packageRoot, 'tests', 'unit', 'test-results', 'coverage'));
			for (const file of ['lcov.info', 'cobertura-coverage.xml', 'index.html'])
			{
				assert.isTrue(fs.existsSync(path.join(report.outputDirectory, file)), file);
			}

			const lcov = fs.readFileSync(path.join(report.outputDirectory, 'lcov.info'), 'utf8');
			assert.include(lcov, 'SF:src/math.js');
			assert.notInclude(lcov, 'helper.js');
		});

		it('reports the metrics below the thresholds of bundle.config', async () => {
			const coverage = await collectCoverage(packageRoot, [path.join(packageRoot, 'tests', 'unit', 'math.test.js')]);
			const runner = new PackageTestRunner(createCoveragePackage({ functions: 50, lines: 10 }));
			const report = await runner.reportUnitTestCoverage(coverage);

			assert.deepEqual(report.shortfalls.map((shortfall) => shortfall.metric), ['functions']);
			assert.equal(report.shortfalls[0].expected, 50);
			assert.isBelow(report.shortfalls[0].actual, 50);
		});

		it('with perFile, reports the files below the thresholds, a file no test imports included', async () => {
			const coverage = await collectCoverage(packageRoot, [path.join(packageRoot, 'tests', 'unit', 'math.test.js')]);
			const runner = new PackageTestRunner(createCoveragePackage({ functions: 50, perFile: true }));
			const report = await runner.reportUnitTestCoverage(coverage);

			assert.deepEqual(
				report.shortfalls.map(({ metric, file }) => `${metric} ${file ?? 'total'}`),
				['functions total', 'functions src/untested.js'],
			);
			assert.deepEqual(report.thresholds, { functions: 50 });
		});

		// The built bundle of the extension in dist/, with its source map next to it, as the
		// stand serves it to the pages of e2e tests.
		async function writeExtensionBundle(entry = path.join(packageRoot, 'tests', 'unit', 'math.test.js')): Promise<string>
		{
			const { code, map } = await buildBundle(packageRoot, [entry]);
			const distDirectory = path.join(packageRoot, 'dist');
			const bundleCode = `${code}\n//# sourceMappingURL=calc.bundle.js.map`;
			writeFile(path.join(distDirectory, 'calc.bundle.js'), bundleCode);
			writeFile(path.join(distDirectory, 'calc.bundle.js.map'), JSON.stringify({
				...map,
				sources: map.sources.map((source) => path.relative(distDirectory, path.resolve(source))),
			}));

			return bundleCode;
		}

		it('traces the bundle the e2e pages loaded back to the extension source', async () => {
			const source = await writeExtensionBundle();
			const url = 'http://stand.test/bitrix/js/ui/calc/dist/calc.bundle.js?1700000000';
			const functions = await runWithCoverage(source, url);

			const report = await new PackageTestRunner(createCoveragePackage()).reportEndToEndTestCoverage([{ url, source, functions }]);

			assert.isEmpty(report.warnings);
			assert.deepEqual(report.files.map((file) => file.file), ['src/math.js', 'src/untested.js']);
			assert.deepEqual(report.files[0].summary.functions, { covered: 1, total: 2, pct: 50 });
			assert.equal(report.outputDirectory, path.join(packageRoot, 'tests', 'e2e', 'test-results', 'coverage'));
		});

		it('warns when no e2e page loaded the bundle', async () => {
			await writeExtensionBundle();

			const report = await new PackageTestRunner(createCoveragePackage()).reportEndToEndTestCoverage([]);

			assert.lengthOf(report.warnings, 1);
			assert.include(report.warnings[0], 'No page');
			assert.equal(report.files.find((file) => file.file === 'src/math.js').summary.lines.covered, 0);
		});

		// An e2e run whose pages call subtract only, where the unit test calls add.
		async function collectEndToEndCoverage(): Promise<Array<{ url: string; source: string; functions: unknown[] }>>
		{
			const entry = path.join(packageRoot, 'tests', 'e2e', 'page.js');
			writeFile(entry, `import { subtract } from '../../src/math';\nglobalThis.coverageTestResult = subtract(3, 2);\n`);
			const source = await writeExtensionBundle(entry);
			const url = `http://stand.test/bitrix/js/ui/calc/dist/calc.bundle.js?${Date.now()}`;

			return [{ url, source, functions: await runWithCoverage(source, url) }];
		}

		it('saves the coverage of a run for a report without running the tests', async () => {
			const runner = new PackageTestRunner(createCoveragePackage());
			assert.deepEqual(runner.loadSavedCoverage(), []);

			const startedAt = Date.now();
			const coverage = await collectCoverage(packageRoot, [path.join(packageRoot, 'tests', 'unit', 'math.test.js')]);
			await runner.reportUnitTestCoverage(coverage);

			assert.isTrue(fs.existsSync(path.join(packageRoot, 'tests', 'test-results', 'coverage-data', 'unit.json')));
			const [saved, ...rest] = runner.loadSavedCoverage();
			assert.isEmpty(rest);
			assert.equal(saved.kind, 'unit');
			assert.isAtLeast(saved.measuredAt, startedAt);
			// The bundle of the tests, and the never-run bundle of the file no test imports.
			assert.lengthOf(saved.entries, 2);
			// A report may be asked for from another working directory.
			assert.isTrue(saved.entries.every((entry) => entry.sourceMap.sources.every((source) => path.isAbsolute(source))));

			const report = await runner.reportSavedCoverage(saved);
			assert.deepEqual(report.files.map((file) => file.file), ['src/math.js', 'src/untested.js']);
			assert.equal(report.files[0].uncoveredLines, '6-9');
			assert.isEmpty(report.warnings);
		});

		it('adds up unit and e2e coverage: a line either kind ran counts as covered', async () => {
			const runner = new PackageTestRunner(createCoveragePackage());
			const coverage = await collectCoverage(packageRoot, [path.join(packageRoot, 'tests', 'unit', 'math.test.js')]);
			const unitReport = await runner.reportUnitTestCoverage(coverage);
			const e2eReport = await runner.reportEndToEndTestCoverage(await collectEndToEndCoverage());

			assert.equal(unitReport.files[0].summary.functions.covered, 1);
			assert.equal(e2eReport.files[0].summary.functions.covered, 1);

			const saved = runner.loadSavedCoverage();
			assert.deepEqual(saved.map((item) => item.kind), ['unit', 'e2e']);

			const combined = await runner.reportCombinedCoverage(saved);
			const math = combined.files.find((file) => file.file === 'src/math.js');
			assert.deepEqual(math.summary.functions, { covered: 2, total: 2, pct: 100 });
			assert.equal(math.uncoveredLines, '');
			assert.equal(combined.files.find((file) => file.file === 'src/untested.js').summary.lines.covered, 0);

			assert.equal(combined.outputDirectory, path.join(packageRoot, 'tests', 'test-results', 'coverage'));
			for (const file of ['lcov.info', 'cobertura-coverage.xml', 'index.html'])
			{
				assert.isTrue(fs.existsSync(path.join(combined.outputDirectory, file)), file);
			}

			// The report of each kind stays where it was.
			assert.isTrue(fs.existsSync(path.join(unitReport.outputDirectory, 'index.html')));
		});

		it('checks the thresholds against the total when told to leave them out of a kind', async () => {
			const runner = new PackageTestRunner(createCoveragePackage({ functions: 60 }));
			const coverage = await collectCoverage(packageRoot, [path.join(packageRoot, 'tests', 'unit', 'math.test.js')]);
			const unitReport = await runner.reportUnitTestCoverage(coverage, { checksThresholds: false });
			await runner.reportEndToEndTestCoverage(await collectEndToEndCoverage(), { checksThresholds: false });

			assert.deepEqual(unitReport.thresholds, {});
			assert.isEmpty(unitReport.shortfalls);

			// add and subtract of math.js ran, divide of untested.js did not: 2 of 3.
			const combined = await runner.reportCombinedCoverage(runner.loadSavedCoverage());
			assert.deepEqual(combined.thresholds, { functions: 60 });
			assert.isEmpty(combined.shortfalls);

			const strict = await new PackageTestRunner(createCoveragePackage({ functions: 70 }))
				.reportCombinedCoverage(runner.loadSavedCoverage());
			assert.deepEqual(strict.shortfalls.map((shortfall) => shortfall.metric), ['functions']);

			// With perFile each file of the total is checked too: divide of untested.js never ran.
			const perFile = await new PackageTestRunner(createCoveragePackage({ functions: 60, perFile: true }))
				.reportCombinedCoverage(runner.loadSavedCoverage());
			assert.deepEqual(
				perFile.shortfalls.map((shortfall) => [shortfall.metric, shortfall.file]),
				[['functions', 'src/untested.js']],
			);
		});

		it('warns when the source changed after the coverage was measured', async () => {
			const runner = new PackageTestRunner(createCoveragePackage());
			const coverage = await collectCoverage(packageRoot, [path.join(packageRoot, 'tests', 'unit', 'math.test.js')]);
			await runner.reportUnitTestCoverage(coverage);
			const [saved] = runner.loadSavedCoverage();

			const later = new Date(saved.measuredAt + 60_000);
			fs.utimesSync(path.join(packageRoot, 'src', 'math.js'), later, later);

			const report = await runner.reportSavedCoverage(saved);
			assert.lengthOf(report.warnings, 1);
			assert.include(report.warnings[0], 'src/math.js');
			assert.include(report.warnings[0], 'chef test unit ui.calc --coverage');
			assert.notInclude(report.warnings[0], 'untested.js');
		});

		it('warns when a source file the coverage counted is gone', async () => {
			const runner = new PackageTestRunner(createCoveragePackage());
			const coverage = await collectCoverage(packageRoot, [path.join(packageRoot, 'tests', 'unit', 'math.test.js')]);
			await runner.reportUnitTestCoverage(coverage);
			const [saved] = runner.loadSavedCoverage();

			fs.rmSync(path.join(packageRoot, 'src', 'untested.js'));

			assert.include(runner.describeChangedSources(saved), 'src/untested.js');
		});

		it('ignores saved coverage it cannot read', () => {
			writeFile(path.join(packageRoot, 'tests', 'test-results', 'coverage-data', 'unit.json'), '{ not json');
			writeFile(path.join(packageRoot, 'tests', 'test-results', 'coverage-data', 'e2e.json'), '{"version":0}');

			assert.deepEqual(new PackageTestRunner(createCoveragePackage()).loadSavedCoverage(), []);
		});
	});
});
