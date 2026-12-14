import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { Session } from 'node:inspector/promises';

import { describe, it, beforeEach, afterEach } from 'mocha';
import { assert } from 'chai';

import { PackageTestRunner } from '../../../../src/modules/services/package-test-runner';
import { PackageBuilder } from '../../../../src/modules/services/package-builder';

import type { CoverageReport } from '../../../../src/modules/engines/test/coverage/create-coverage-report';

type Language = {
	label: string;
	extension: string;
	typescript: boolean;
	// Type annotations of the source, empty in plain JavaScript.
	header: string;
	parameter: string;
	returns: string;
};

const LANGUAGES: Language[] = [
	{ label: 'JavaScript', extension: 'js', typescript: false, header: '', parameter: '', returns: '' },
	{ label: 'JavaScript with Flow', extension: 'js', typescript: false, header: '// @flow', parameter: ': string', returns: ': string' },
	{ label: 'TypeScript', extension: 'ts', typescript: true, header: '', parameter: ': string', returns: ': string' },
];

const FULL_COVERAGE = { statements: 100, branches: 100, functions: 100, lines: 100 };

/**
 * A source where the tests run only the expected case: the guard branches and the debug
 * function are left out by the comments, every other line runs.
 */
function createSource(language: Language, withComments: boolean): string
{
	const lines = [
		language.header,
		`export function describeKind(kind${language.parameter})${language.returns}`,
		'{',
		'\tswitch (kind)',
		'\t{',
		"\t\tcase 'first':",
		"\t\t\treturn 'First';",
		'\t\t/* v8 ignore next 2 */',
		'\t\tdefault:',
		'\t\t\tthrow new Error(`Unknown kind: ${kind}`);',
		'\t}',
		'}',
		'',
		'/* v8 ignore start */',
		`export function debugKind(kind${language.parameter})${language.returns}`,
		'{',
		'\treturn `Kind: ${kind}`;',
		'}',
		'/* v8 ignore stop */',
		'',
		`export function checkKind(kind${language.parameter})${language.returns}`,
		'{',
		'\t// v8 ignore next',
		"\tif (kind === '') throw new Error('Empty kind');",
		'\treturn kind;',
		'}',
		'',
	];

	return lines.filter((line) => withComments || !line.includes('v8 ignore')).join('\n');
}

function writeFile(filePath: string, content: string): void
{
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	fs.writeFileSync(filePath, content);
}

// Runs the scripts one after another under V8 coverage, the way the browser does for a
// page, and returns the coverage of the first one.
async function runWithCoverage(code: string, url: string, afterCode = ''): Promise<unknown[]>
{
	const session = new Session();
	session.connect();
	await session.post('Profiler.enable');
	await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });

	vm.runInThisContext(code, { filename: url });
	vm.runInThisContext(afterCode);

	const { result } = await session.post('Profiler.takePreciseCoverage');
	await session.post('Profiler.stopPreciseCoverage');
	session.disconnect();

	return result.find((script) => script.url === url).functions;
}

function assertFullCoverage(report: CoverageReport, sourceFile: string): void
{
	const file = report.files.find((item) => item.file === sourceFile);

	assert.equal(file.uncoveredLines, '');
	assert.deepEqual(file.summary.functions, { covered: 2, total: 2, pct: 100 });
	assert.deepEqual(
		Object.values(report.summary).map((counter) => counter.pct),
		[100, 100, 100, 100],
	);
	assert.isEmpty(report.shortfalls);
}

describe('v8 ignore comments in coverage', function ()
{
	// Each case builds a bundle, the first one with a cold bundler.
	this.timeout(60000);

	let tempDir: string;
	let packageRoot: string;

	beforeEach(() => {
		tempDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'chef-v8-ignore-')));
		packageRoot = path.join(tempDir, 'ui', 'kind');
		// The extension build looks for it to compile TypeScript.
		writeFile(path.join(tempDir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2022' } }));
	});

	afterEach(() => {
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	function createPackage(language: Language)
	{
		return {
			getName: () => 'ui.kind',
			getPath: () => packageRoot,
			getPublicPath: () => '/bitrix/js/ui/kind/',
			getOutputJsPath: () => path.join(packageRoot, 'dist', 'kind.bundle.js'),
			getSourceFiles: () => [path.join(packageRoot, 'src', `kind.${language.extension}`)],
			getUnitTestsDirectoryPath: () => path.join(packageRoot, 'tests', 'unit'),
			getEndToEndTestsDirectoryPath: () => path.join(packageRoot, 'tests', 'e2e'),
			getTargets: () => [],
			isTypeScriptMode: () => language.typescript,
			getBundleConfig: () => ({ get: (key: string) => (key === 'tests' ? { coverage: FULL_COVERAGE } : undefined) }),
		} as any;
	}

	// Builds a unit test of the source the way the unit test run does and runs it.
	async function reportUnitTestCoverage(language: Language, withComments: boolean): Promise<CoverageReport>
	{
		writeFile(path.join(packageRoot, 'src', `kind.${language.extension}`), createSource(language, withComments));
		const testFile = path.join(packageRoot, 'tests', 'unit', `kind.test.${language.extension}`);
		writeFile(testFile, [
			"import { describeKind, checkKind } from '../../src/kind';",
			"describeKind('first');",
			"checkKind('first');",
			'',
		].join('\n'));

		const buildEngine = await PackageBuilder.getBuildEngine();
		const { code, map } = await buildEngine.buildCode({
			code: `import ${JSON.stringify(testFile)};`,
			packageRoot,
			publicPath: '/bitrix/js/ui/kind/',
			targets: [],
			namespace: 'BX.KindTest',
			typescript: language.typescript,
			sourcemap: true,
		});
		const url = `v8-ignore-unit-${Date.now()}.js`;
		const coverage = { url, source: code, functions: await runWithCoverage(code, url), sourceMap: map };

		return new PackageTestRunner(createPackage(language)).reportUnitTestCoverage(coverage);
	}

	// Builds the extension bundle with its source map, as the stand serves it, and runs it on
	// a page that calls the extension.
	async function reportEndToEndTestCoverage(language: Language): Promise<CoverageReport>
	{
		const input = path.join(packageRoot, 'src', `kind.${language.extension}`);
		writeFile(input, createSource(language, true));

		const extensionPackage = createPackage(language);
		const buildEngine = await PackageBuilder.getBuildEngine();
		const result = await buildEngine.build({
			input,
			output: {
				js: extensionPackage.getOutputJsPath(),
				css: path.join(packageRoot, 'dist', 'kind.bundle.css'),
			},
			packageRoot,
			publicPath: '/bitrix/js/ui/kind/',
			targets: [],
			namespace: 'BX.UI.Kind',
			typescript: language.typescript,
			sourceMaps: true,
		});
		assert.isEmpty(result.errors);

		const source = fs.readFileSync(extensionPackage.getOutputJsPath(), 'utf8');
		const url = 'http://stand.test/bitrix/js/ui/kind/dist/kind.bundle.js?1700000000';
		const functions = await runWithCoverage(source, url, "BX.UI.Kind.describeKind('first'); BX.UI.Kind.checkKind('first');");

		return new PackageTestRunner(extensionPackage).reportEndToEndTestCoverage([{ url, source, functions }]);
	}

	for (const language of LANGUAGES)
	{
		const sourceFile = `src/kind.${language.extension}`;

		it(`leaves code under the comments out of unit test coverage in ${language.label}`, async () => {
			assertFullCoverage(await reportUnitTestCoverage(language, true), sourceFile);
		});

		it(`leaves code under the comments out of e2e test coverage in ${language.label}`, async () => {
			const report = await reportEndToEndTestCoverage(language);

			assert.isEmpty(report.warnings);
			assertFullCoverage(report, sourceFile);
		});
	}

	it('counts the same code as not covered without the comments', async () => {
		const report = await reportUnitTestCoverage(LANGUAGES[0], false);
		const file = report.files.find((item) => item.file === 'src/kind.js');

		assert.equal(file.uncoveredLines, '8-9,13-16,20');
		assert.deepEqual(file.summary.functions, { covered: 2, total: 3, pct: 66.66 });
		assert.sameMembers(report.shortfalls.map((shortfall) => shortfall.metric), ['statements', 'branches', 'functions', 'lines']);
	});
});
