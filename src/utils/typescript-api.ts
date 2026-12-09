import type { API } from 'typescript/sync';

let apiPromise: Promise<API> | null = null;

/**
 * TypeScript 7 runs the compiler as a separate native process that the API talks to over IPC.
 * The process is spawned on first use and shared by the whole chef run, so files it has
 * already parsed (lib.d.ts, dependencies of the previous extension) are reused.
 */
export function getTypeScriptApi(): Promise<API>
{
	apiPromise ??= import('typescript/sync').then(({ API }) => {
		return new API({ cwd: process.cwd() });
	});

	return apiPromise;
}
