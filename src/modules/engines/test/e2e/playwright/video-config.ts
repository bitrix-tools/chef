import * as fs from 'node:fs';
import * as path from 'node:path';

import type { VideoMode } from '@playwright/test';

export const VIDEO_MODES: VideoMode[] = [
	'off',
	'on',
	'retain-on-failure',
	'on-first-retry',
	'on-all-retries',
	'retain-on-first-failure',
	'retain-on-failure-and-retries',
];

// A bare --video keeps the videos of failed tests only.
export const DEFAULT_VIDEO_MODE: VideoMode = 'retain-on-failure';

// The config files Playwright looks for in a directory, in its order.
const CONFIG_FILE_NAMES = ['.ts', '.js', '.mts', '.mjs', '.cts', '.cjs'].map((extension) => `playwright.config${extension}`);

export function isVideoMode(value: unknown): value is VideoMode
{
	return (VIDEO_MODES as unknown[]).includes(value);
}

export type VideoConfig = {
	// The runner arguments to run Playwright with: the video config in place of the project's --config.
	runnerArgs: string[];
	// Deletes the video config file.
	remove: () => void;
};

/**
 * Playwright has no command-line option for video, and the `use` of a project overrides the
 * `use` of the config. So the video mode goes into a config of chef's own that imports the
 * project's config and sets `video` in its `use` and in the `use` of every project.
 *
 * Playwright resolves the paths of a config (testDir, outputDir, globalSetup, webServer…)
 * from the directory of the config file, so the file is written next to the project's config
 * (into the project root without one) and deleted after the run.
 */
export function createVideoConfig(mode: VideoMode, projectRoot: string, runnerArgs: string[]): VideoConfig
{
	const { configPath, otherArgs } = takeConfigArgument(runnerArgs);
	// Playwright resolves --config from its working directory, which is the project root.
	const location = path.resolve(projectRoot, configPath ?? '.');
	if (!fs.existsSync(location))
	{
		// Playwright reports the missing config itself.
		return { runnerArgs, remove: () => {} };
	}

	const baseConfigFile = fs.statSync(location).isDirectory() ? findConfigFile(location) : location;
	const directory = baseConfigFile ? path.dirname(baseConfigFile) : location;
	const file = path.join(directory, `.playwright-video-${process.pid}-${Date.now()}.config.ts`);
	fs.writeFileSync(file, createConfigSource(mode, baseConfigFile));

	const remove = (): void => {
		process.removeListener('SIGINT', removeOnSignal);
		process.removeListener('SIGTERM', removeOnSignal);
		fs.rmSync(file, { force: true });
	};

	// Ctrl+C ends chef without running `finally` blocks: delete the file, then let the
	// signal end chef as it would have.
	function removeOnSignal(signal: NodeJS.Signals): void
	{
		remove();
		process.kill(process.pid, signal);
	}

	process.on('SIGINT', removeOnSignal);
	process.on('SIGTERM', removeOnSignal);

	return { runnerArgs: [...otherArgs, `--config=${file}`], remove };
}

function findConfigFile(directory: string): string | null
{
	const name = CONFIG_FILE_NAMES.find((fileName) => fs.existsSync(path.join(directory, fileName)));

	return name ? path.join(directory, name) : null;
}

// The --config / -c the user passed to Playwright, and the other runner arguments.
function takeConfigArgument(runnerArgs: string[]): { configPath?: string; otherArgs: string[] }
{
	let configPath: string | undefined;
	const otherArgs: string[] = [];

	for (let index = 0; index < runnerArgs.length; index++)
	{
		const argument = runnerArgs[index];
		if (argument.startsWith('--config='))
		{
			configPath = argument.slice('--config='.length);
		}
		else if ((argument === '--config' || argument === '-c') && index + 1 < runnerArgs.length)
		{
			configPath = runnerArgs[index + 1];
			index++;
		}
		else
		{
			otherArgs.push(argument);
		}
	}

	return { configPath, otherArgs };
}

function createConfigSource(mode: VideoMode, baseConfigFile: string | null): string
{
	const importLine = baseConfigFile
		? `import config from ${JSON.stringify(`./${path.basename(baseConfigFile)}`)};`
		: 'const config = {};';

	return `// Written by chef test --video for the run and deleted after it.
${importLine}

const mode = ${JSON.stringify(mode)};

// A video set as an object keeps its other settings (size, fps).
function withVideo(use) {
	const video = use?.video;

	return { ...use, video: video && typeof video === 'object' ? { ...video, mode } : mode };
}

export default {
	...config,
	use: withVideo(config.use),
	...(Array.isArray(config.projects)
		? { projects: config.projects.map((project) => ({ ...project, use: withVideo(project.use) })) }
		: {}),
};
`;
}
