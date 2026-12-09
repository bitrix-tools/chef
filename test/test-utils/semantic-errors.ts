import { getTypeScriptApi } from '../../src/utils/typescript-api';

/**
 * Semantic errors of a strict program built from `rootFiles`. Used to check that a generated
 * .d.ts type-checks for its consumers.
 */
export async function getSemanticErrors(rootFiles: string[]): Promise<string[]>
{
	const api = await getTypeScriptApi();
	const { ModuleKind, flattenDiagnosticMessage } = await import('typescript/sync');
	const { ScriptTarget } = await import('typescript/ast');

	const program = api.createProgram(rootFiles, {
		strict: true,
		noEmit: true,
		skipLibCheck: true,
		target: ScriptTarget.ESNext,
		module: ModuleKind.ESNext,
	});

	try
	{
		return program.getSemanticDiagnostics().map((diagnostic) => flattenDiagnosticMessage(diagnostic, '\n'));
	}
	finally
	{
		program.dispose();
	}
}
