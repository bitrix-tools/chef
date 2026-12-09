import type { Command } from 'commander';

export type CommandRegistryEntry = {
	name: string,
	description: string,
	load: () => Promise<Command>,
};

/**
 * Top-level chef commands. Modules are loaded on demand so that `chef <command>`
 * pays only for the command it runs.
 */
export const commandRegistry: CommandRegistryEntry[] = [
	{ name: 'build', description: 'Build JS extensions for Bitrix', load: async () => (await import('./build/build-command')).buildCommand },
	{ name: 'lint', description: 'Run linting for Bitrix JS extensions', load: async () => (await import('./lint/lint-command')).lintCommand },
	{ name: 'test', description: 'Run unit and end-to-end tests for extensions', load: async () => (await import('./test/test-command')).testCommand },
	{ name: 'create', description: 'Create a new Bitrix JS extension scaffold', load: async () => (await import('./create/create-command')).createCommand },
	{ name: 'flow-to-ts', description: 'Migrate Flow-typed JS code to TypeScript in extensions', load: async () => (await import('./flow-to-ts/flow-to-ts-command')).flowToTsCommand },
	{ name: 'aliases', description: 'Regenerate path aliases for TypeScript', load: async () => (await import('./aliases/aliases-command')).aliasesCommand },
	{ name: 'init', description: 'Initialize testing and build tooling for your Bitrix project', load: async () => (await import('./init/init-command')).initCommand },
	{ name: 'typecheck', description: 'Check TypeScript types in extensions', load: async () => (await import('./typecheck/typecheck-command')).typecheckCommand },
	{ name: 'diag', description: 'Diagnose and analyze extensions across the project', load: async () => (await import('./diag/diag-command')).diagCommand },
	{ name: 'baseline', description: 'Check if a web feature is supported by current browser targets', load: async () => (await import('./baseline/baseline-command')).baselineCommand },
	{ name: 'help', description: 'Show help for a command, or "chef help agent" for the AI agent guide', load: async () => (await import('./help/help-command')).helpCommand },
];
