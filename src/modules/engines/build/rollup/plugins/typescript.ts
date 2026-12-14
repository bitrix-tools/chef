import path from 'node:path';
import fs from 'node:fs';

import { createFilter } from '@rollup/pluginutils';
import { flattenDiagnosticMessage } from 'typescript/sync';

import type { Plugin, TransformPluginContext } from 'rollup';
import type { CompilerOptions, Diagnostic, Program, RawCompilerOptions } from 'typescript/sync';
import type { BuildDiagnostic } from '../../build-types';

import { CF } from '../../../../../diagnostics/diagnostic-codes';
import { createPathFilter } from '../../../../../utils/create-path-filter';
import { normalizePath } from '../../../../../utils/path/normalize';
import { getTypeScriptApi } from '../../../../../utils/typescript-api';

export interface TypeScriptPluginOptions
{
	packageRoot: string;
	compilerOptions: CompilerOptions;
	include?: string[];
	exclude?: string[];
}

export interface TypeCheckOptions
{
	packageRoot: string;
	compilerOptions?: CompilerOptions;
	files?: string[];
	exclude?: string[];
	ignoreCodes?: number[];
	/**
	 * Also check the TypeScript files of the extension tests (`test/`, `tests/`). The build
	 * leaves them out: tests are bundled separately and their types are only checked on request.
	 */
	includeTests?: boolean;
	/** Check only the TypeScript files of the extension tests and leave the sources out. */
	testsOnly?: boolean;
}

export interface TypeCheckResult
{
	errors: BuildDiagnostic[];
}

const tsExtensions = ['.ts', '.tsx', '.mts', '.cts'];

/**
 * TypeScript transpileModule outputs 4-space indentation by default.
 * Normalize to 2-space so the tab-indent plugin converts correctly (2 spaces → 1 tab).
 */
function isDirectory(filePath: string): boolean
{
	try
	{
		return fs.statSync(filePath).isDirectory();
	}
	catch
	{
		return false;
	}
}

function normalizeIndent(code: string): string
{
	return code.replace(/^( {4})+/gm, (match) => {
		return '  '.repeat(match.length / 4);
	});
}

export async function checkTypes(options: TypeCheckOptions): Promise<TypeCheckResult>
{
	const { packageRoot, compilerOptions = {} } = options;

	const sourceDir = path.join(packageRoot, 'src');
	if (!fs.existsSync(sourceDir))
	{
		return { errors: [] };
	}

	// The bundle's own .d.ts sits next to the output .js in the package root, so
	// collectDeclarationFiles would feed the previous build's output back into the
	// program. For a namespaced package that declaration says `declare namespace BX.Main`,
	// which turns BX from an unknown global (TS2304, deliberately ignored below) into a
	// known type with a single member — and every other BX.* use in untouched sources
	// starts failing with TS2339. Each successful build would then break the next one.
	const emittedDeclarations = collectEmittedDeclarationPaths(options.exclude);
	const declarationFiles = collectDeclarationFiles(packageRoot).filter((filePath) => {
		return !emittedDeclarations.has(normalizePath(filePath));
	});
	const rootNames = [
		...collectSourceFiles(sourceDir, tsExtensions),
		...declarationFiles,
	];
	if (rootNames.length === 0)
	{
		return { errors: [] };
	}

	const api = await getTypeScriptApi();
	const { DiagnosticCategory, ModuleKind, ModuleResolutionKind } = await import('typescript/sync');
	const { ScriptTarget } = await import('typescript/ast');

	const typeCheckCompilerOptions: RawCompilerOptions = {
		// TS 6+ reports side-effect imports it cannot resolve (TS2882). Bitrix extensions import
		// CSS-only extensions this way (`import 'ui.forms'`) and leave them to the bundler.
		noUncheckedSideEffectImports: false,
		...compilerOptions,
		target: ScriptTarget.ESNext,
		module: ModuleKind.ESNext,
		moduleResolution: ModuleResolutionKind.Bundler,
		allowJs: true,
		checkJs: false,
		strict: true,
		noEmit: true,
		skipLibCheck: true,
		declaration: false,
		declarationMap: false,
	};

	const excludePatterns = options.exclude?.map((f) => path.resolve(f)) ?? [];
	const isExcluded = createPathFilter(excludePatterns);
	const packageRootPosix = normalizePath(packageRoot);

	const filterFiles = options.files?.map((f) => normalizePath(path.resolve(f)));
	const isNamedTestFile = (fileName: string) => isTestFile(packageRoot, path.resolve(fileName));
	const namesOnlyTestFiles = options.files?.length > 0 && options.files.every(isNamedTestFile);
	// A test file named in `files` is checked even without `includeTests`: nothing else would.
	const includeTests = options.includeTests || options.testsOnly || options.files?.some(isNamedTestFile);
	// The sources' program is the slowest part of the check: it is not built when no source
	// file could be reported anyway.
	const checkSources = !options.testsOnly && !namesOnlyTestFiles;

	const diagnostics: Diagnostic[] = [];

	if (checkSources)
	{
		const program = api.createProgram(rootNames, typeCheckCompilerOptions);

		try
		{
			const sourceFiles = program.getSourceFileNames().filter((fileName) => {
				const fileNamePosix = normalizePath(fileName);
				return fileNamePosix.startsWith(packageRootPosix)
					&& !fileNamePosix.includes('/node_modules/')
					&& !isExcluded(fileName);
			});

			// Only the extension's own files are asked for diagnostics. Dependencies written in Flow
			// are parsed as `.js` and produce syntax errors that must not leak into the result.
			diagnostics.push(...collectDiagnostics(program, sourceFiles));
		}
		finally
		{
			program.dispose();
		}
	}

	if (includeTests)
	{
		// Unit tests run in the browser and e2e tests in Node, each with globals of its own,
		// so every kind gets a program of its own: Node types must not leak into browser code.
		for (const testKind of collectTestFiles(packageRoot))
		{
			const testFiles = testKind.files.filter((fileName) => !isExcluded(fileName));
			if (testFiles.length === 0)
			{
				continue;
			}

			// The globals are declared in a file that exists only for the compiler. It lies in the
			// test directory, so the types it refers to resolve from the project's node_modules.
			const { createFileSystemLayer } = await import('typescript/fs');
			const snapshot = api.createSnapshot({
				fileSystem: createFileSystemLayer([[testKind.globalsPath, testKind.globals]]),
				createPrograms: [{
					rootFiles: [testKind.globalsPath, ...testFiles, ...declarationFiles],
					compilerOptions: { ...typeCheckCompilerOptions, ...testKind.compilerOptions },
				}],
			});

			try
			{
				diagnostics.push(...collectDiagnostics(snapshot.operation.createdPrograms[0], testFiles));
			}
			finally
			{
				snapshot.dispose();
			}
		}
	}

	// TS2304: Cannot find name — expected for global variables from external Bitrix extensions (e.g. BX)
	const ignoredCodes = new Set([2304, ...(options.ignoreCodes ?? [])]);

	const errors = diagnostics.filter((d) => {
		if (d.category !== DiagnosticCategory.Error || ignoredCodes.has(d.code) || isUntypedBitrixGlobal(d))
		{
			return false;
		}

		if (filterFiles && d.fileName)
		{
			const fileNamePosix = normalizePath(d.fileName);
			return filterFiles.some((f) => fileNamePosix === f);
		}

		return true;
	});

	if (errors.length === 0)
	{
		return { errors: [] };
	}

	return {
		errors: diagnosticsToErrors(errors),
	};
}

export default async function typescriptPlugin(options: TypeScriptPluginOptions): Promise<Plugin>
{
	const api = await getTypeScriptApi();
	const { DiagnosticCategory, ModuleKind, ModuleResolutionKind } = await import('typescript/sync');
	const { ScriptTarget } = await import('typescript/ast');

	const {
		packageRoot,
		compilerOptions,
		include,
		exclude = [
			`${normalizePath(packageRoot)}/dist/**`,
			`${normalizePath(packageRoot)}/test/**`,
		],
	} = options;

	const filter = createFilter(include, exclude);

	// Every transpile call sends its options to the compiler process. `paths` and `types` do not
	// affect a single-file transpile, and `paths` holds every alias of the project (thousands of
	// entries in a large repository), so they are left out.
	const { paths, types, ...transpileBaseOptions } = compilerOptions;
	const transpileCompilerOptions: RawCompilerOptions = {
		...transpileBaseOptions,
		target: ScriptTarget.ESNext,
		module: ModuleKind.ESNext,
		moduleResolution: ModuleResolutionKind.Bundler,
		allowJs: true,
		checkJs: false,
		strict: true,
		noEmit: false,
		declaration: false,
		declarationMap: false,
		sourceMap: true,
		inlineSources: true,
		outDir: path.join(packageRoot, 'dist'),
		rootDir: packageRoot,
	};

	return {
		name: 'bitrix-typescript',

		resolveId(source, importer)
		{
			if (!importer)
			{
				return null;
			}

			// Bare specifiers (`main.core`, `react`) are handled elsewhere (npm-remap, node-resolve,
			// external dependency markers). We only deal with relative paths here.
			if (!source.startsWith('.'))
			{
				return null;
			}

			const importerDir = path.dirname(importer);
			const resolved = path.resolve(importerDir, source);
			const hasTrailingSlash = source.endsWith('/') || source.endsWith('\\');

			// Already a fully qualified file path with extension — let other plugins handle it
			// (e.g. resolving `.js` → `.ts` is a separate concern we don't implement yet).
			if (!hasTrailingSlash && path.extname(source))
			{
				return null;
			}

			// 1) ./lib   → ./lib.ts | ./lib.tsx | ./lib.mts | ./lib.cts
			if (!hasTrailingSlash)
			{
				for (const ext of tsExtensions)
				{
					const candidate = resolved + ext;
					if (fs.existsSync(candidate))
					{
						return candidate;
					}
				}
			}

			// 2) ./lib   → ./lib/index.ts | …   (only if `./lib` is an actual directory)
			//    ./lib/  → ./lib/index.ts | …   (trailing slash forces directory lookup)
			if (hasTrailingSlash || isDirectory(resolved))
			{
				for (const ext of tsExtensions)
				{
					const candidate = path.join(resolved, `index${ext}`);
					if (fs.existsSync(candidate))
					{
						return candidate;
					}
				}
			}

			return null;
		},

		transform(code, id)
		{
			if (/\.vue\?.*&lang\.ts/.test(id))
			{
				const result = api.transpileModule(code, {
					compilerOptions: transpileCompilerOptions,
					fileName: id,
					reportDiagnostics: true,
				});
				reportSyntaxError(this, result.diagnostics, DiagnosticCategory.Error);

				return {
					code: normalizeIndent(result.outputText),
					map: result.sourceMapText ? JSON.parse(result.sourceMapText) : undefined,
				};
			}

			const normalizedId = path.normalize(id);

			if (!filter(normalizedId))
			{
				return null;
			}

			if (!/\.[cm]?tsx?$/.test(normalizedId) || /\.d\.[cm]?ts$/.test(normalizedId))
			{
				return null;
			}

			const result = api.transpileModule(code, {
				compilerOptions: transpileCompilerOptions,
				fileName: normalizedId,
				reportDiagnostics: true,
			});
			reportSyntaxError(this, result.diagnostics, DiagnosticCategory.Error);

			return {
				code: normalizeIndent(result.outputText),
				map: result.sourceMapText ? JSON.parse(result.sourceMapText) : undefined,
			};
		},
	};
}

// A transpile still emits code for a file with a syntax error. Left to Babel, that code fails
// with a position in the transpiled output, not in the source the user wrote.
function reportSyntaxError(
	context: TransformPluginContext,
	diagnostics: readonly Diagnostic[] | undefined,
	errorCategory: Diagnostic['category'],
): void
{
	const syntaxError = diagnostics?.find((diagnostic) => diagnostic.category === errorCategory && diagnostic.startPosition);
	if (!syntaxError)
	{
		return;
	}

	const { line, character } = syntaxError.startPosition;
	context.error(
		{ message: `TS${syntaxError.code} ${flattenDiagnosticMessage(syntaxError, '\n')}`, pluginCode: CF.SYNTAX_ERROR },
		{ line: line + 1, column: character },
	);
}

function collectSourceFiles(directory: string, extensions: string[]): string[]
{
	const files: string[] = [];

	for (const entry of fs.readdirSync(directory, { withFileTypes: true }))
	{
		const fullPath = path.join(directory, entry.name);

		if (entry.isDirectory())
		{
			files.push(...collectSourceFiles(fullPath, extensions));
		}
		else if (extensions.some((ext) => entry.name.endsWith(ext)))
		{
			files.push(fullPath);
		}
	}

	return files;
}

/**
 * The declaration a build emits for its own bundle, derived from the output paths the
 * caller already excludes from diagnostics. DeclarationEmitter writes it by swapping the
 * output .js extension for .d.ts, so mirror that rule here.
 */
function collectEmittedDeclarationPaths(exclude?: string[]): Set<string>
{
	const paths = new Set<string>();

	for (const filePath of exclude ?? [])
	{
		if (filePath.endsWith('.js'))
		{
			paths.add(normalizePath(path.resolve(filePath.replace(/\.js$/, '.d.ts'))));
		}
	}

	return paths;
}

const declarationSkipDirs = new Set(['src', 'dist', 'node_modules', 'test']);

const testDirectoryNames = ['test', 'tests'];

/**
 * What the unit test page provides: Mocha's describe/it, chai's assert and expect, and sinon
 * (see mocha-wrapper.php). Imports of `mocha`, `chai` and `sinon` in tests resolve to the same
 * globals at run time. Sinon's types declare the `sinon` global themselves.
 */
const unitTestGlobals = [
	'/// <reference types="mocha" />',
	'/// <reference types="sinon" />',
	'import * as chai from \'chai\';',
	'declare global {',
	'\tvar assert: typeof chai.assert;',
	'\tvar expect: typeof chai.expect;',
	'}',
].join('\n');

/** E2E tests are run by Playwright in Node. */
const endToEndTestGlobals = '/// <reference types="node" />\n';

type TestFiles = {
	files: string[];
	globals: string;
	globalsPath: string;
	compilerOptions?: RawCompilerOptions;
};

/**
 * The TypeScript files of the extension tests, split by where they run: `<test dir>/e2e/`
 * holds e2e tests, the rest of the test directory holds unit tests and their helpers.
 */
function collectTestFiles(packageRoot: string): TestFiles[]
{
	const testKinds: TestFiles[] = [];

	for (const directoryName of testDirectoryNames)
	{
		const testDir = path.join(packageRoot, directoryName);
		if (!isDirectory(testDir))
		{
			continue;
		}

		const endToEndDir = path.join(testDir, 'e2e');
		const files = collectSourceFiles(testDir, tsExtensions);
		const isEndToEnd = (fileName: string) => fileName.startsWith(endToEndDir + path.sep);

		testKinds.push(
			{
				files: files.filter((fileName) => !isEndToEnd(fileName)),
				globals: unitTestGlobals,
				globalsPath: path.join(testDir, '.chef-unit-test-globals.d.ts'),
				// The page has `sinon` as a global, and the tests use it without an import.
				compilerOptions: { allowUmdGlobalAccess: true },
			},
			{
				files: files.filter((fileName) => isEndToEnd(fileName)),
				globals: endToEndTestGlobals,
				globalsPath: path.join(endToEndDir, '.chef-e2e-test-globals.d.ts'),
			},
		);
	}

	return testKinds;
}

function isTestFile(packageRoot: string, fileName: string): boolean
{
	const relativePath = path.relative(packageRoot, fileName);
	return testDirectoryNames.some((directoryName) => relativePath.startsWith(directoryName + path.sep));
}

function collectDiagnostics(program: Program, fileNames: string[]): Diagnostic[]
{
	const diagnostics: Diagnostic[] = [];
	for (const fileName of fileNames)
	{
		diagnostics.push(
			...program.getSyntacticDiagnostics(fileName),
			...program.getSemanticDiagnostics(fileName),
		);
	}

	return diagnostics;
}

function collectDeclarationFiles(directory: string): string[]
{
	const files: string[] = [];

	for (const entry of fs.readdirSync(directory, { withFileTypes: true }))
	{
		const fullPath = path.join(directory, entry.name);

		if (entry.isDirectory())
		{
			if (!declarationSkipDirs.has(entry.name))
			{
				files.push(...collectDeclarationFiles(fullPath));
			}
		}
		else if (entry.name.endsWith('.d.ts'))
		{
			files.push(fullPath);
		}
	}

	return files;
}

/**
 * The TS2304 case for BX in other forms. TypeScript 5 took the BX value from JS sources, where
 * an assignment like `BX.PullClient = PullClient` declared the global; TypeScript 7 no longer does.
 * So when BX is a type-only namespace (some declaration adds types under
 * `declare global { namespace BX }`) or is not declared at all, its value uses report:
 * - TS2708 for `BX.ready()`: "Cannot use namespace 'BX' as a value";
 * - TS2339 for `window.BX`: "Property 'BX' does not exist on type 'Window & typeof globalThis'";
 * - TS7017 for `globalThis.BX`: "Element implicitly has an 'any' type because type
 *   'typeof globalThis' has no index signature".
 */
function isUntypedBitrixGlobal(diagnostic: Diagnostic): boolean
{
	if (diagnostic.code === 2708)
	{
		return diagnostic.text.includes('\'BX\'');
	}

	if (diagnostic.code === 2339 || diagnostic.code === 7017)
	{
		return isGlobalObjectMember(diagnostic, 'BX');
	}

	return false;
}

/**
 * Whether the diagnostic points at `window.<name>`, `self.<name>` or `globalThis.<name>`.
 * The TS7017 message does not name the member, so the source under the diagnostic is checked.
 * `pos` and `end` are UTF-8 byte offsets, while `startPosition` and `endPosition` are UTF-16
 * columns of the source lines, so the latter are the ones to slice JS strings with.
 */
function isGlobalObjectMember(diagnostic: Diagnostic, name: string): boolean
{
	const { startPosition, endPosition } = diagnostic;
	if (!startPosition || !endPosition || startPosition.line !== endPosition.line)
	{
		return false;
	}

	const sourceLine = diagnostic.sourceLines?.find((line) => line.line === startPosition.line);
	if (!sourceLine)
	{
		return false;
	}

	const member = sourceLine.text.slice(startPosition.character, endPosition.character);
	const object = sourceLine.text.slice(0, startPosition.character);

	return member === name && /\b(?:window|self|globalThis)\??\.$/.test(object);
}

function diagnosticsToErrors(diagnostics: Diagnostic[]): BuildDiagnostic[]
{
	return diagnostics.map((diagnostic) => {
		const message = `TS${diagnostic.code} ${flattenDiagnosticMessage(diagnostic, '\n')}`;

		if (!diagnostic.fileName || !diagnostic.startPosition)
		{
			return { code: CF.TS_TYPE_ERROR, message };
		}

		const { line, character } = diagnostic.startPosition;

		return {
			code: CF.TS_TYPE_ERROR,
			message,
			loc: {
				file: diagnostic.fileName,
				line: line + 1,
				column: character + 1,
			},
		};
	});
}
