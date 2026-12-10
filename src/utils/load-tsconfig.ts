import * as fs from 'node:fs';
import * as path from 'node:path';

import { getTypeScriptApi } from './typescript-api';

import type { API, ParsedCommandLine } from 'typescript/sync';

type RawTsConfig = {
	extends?: string | string[];
	compilerOptions?: {
		baseUrl?: string;
		paths?: Record<string, string[]>;
	};
};

type ChainConfig = {
	configPath: string;
	config: RawTsConfig;
};

type LoadedConfig = {
	// Every config file of the `extends` chain with its modification time when it was read
	files: Map<string, number | undefined>;
	config: Promise<ParsedCommandLine>;
};

const loadedConfigs = new Map<string, LoadedConfig>();

/**
 * A build reads the same config several times (type check, transpilation, declarations), and
 * every read is a few round trips to the compiler process with all the `paths` of the repository.
 * A config is read again when a file of its `extends` chain changes (e.g. `chef aliases` rewrote
 * the aliases config during a watch). Each caller gets its own copy, as callers may change the options.
 */
export async function loadTsConfig(configPath: string, packageRoot: string): Promise<ParsedCommandLine>
{
	const key = `${configPath}\0${packageRoot}`;
	let loaded = loadedConfigs.get(key);
	if (!loaded || hasChangedFiles(loaded))
	{
		const api = await getTypeScriptApi();
		const chain = readExtendsChain(api, configPath);

		loaded = {
			files: new Map(chain.visited.map((filePath) => [filePath, getModificationTime(filePath)])),
			config: parseTsConfig(api, configPath, packageRoot, chain.configs),
		};
		loadedConfigs.set(key, loaded);
	}

	return structuredClone(await loaded.config);
}

function getModificationTime(filePath: string): number | undefined
{
	return fs.statSync(filePath, { throwIfNoEntry: false })?.mtimeMs;
}

function hasChangedFiles(loaded: LoadedConfig): boolean
{
	for (const [filePath, modificationTime] of loaded.files)
	{
		if (getModificationTime(filePath) !== modificationTime)
		{
			return true;
		}
	}

	return false;
}

async function parseTsConfig(
	api: API,
	configPath: string,
	packageRoot: string,
	chain: ChainConfig[],
): Promise<ParsedCommandLine>
{
	const ownConfig = chain[0]?.configPath === configPath ? chain[0].config : null;
	const tsConfig = ownConfig ? { ...ownConfig } : null;
	if (tsConfig?.extends)
	{
		tsConfig.extends = resolveExtends(configPath, tsConfig.extends);
	}

	// Parsed against packageRoot, not the config directory: a root tsconfig usually
	// includes the whole repository, and chef only needs the options, not the file list.
	const config = api.parseJsonConfigFileContent(tsConfig ?? {}, { configDirectory: packageRoot });

	// Relative `paths` resolve against `baseUrl` when some config in the `extends` chain sets it,
	// otherwise against the directory of the config that declares `paths`. TypeScript 7 removed
	// `baseUrl`, so it is resolved here once and dropped from the options passed to the compiler.
	const baseUrl = findInChain(chain, (rawConfig, configDir) => {
		const value = rawConfig.compilerOptions?.baseUrl;

		return value ? path.resolve(configDir, value) : null;
	});
	const pathsDir = findInChain(chain, (rawConfig, configDir) => {
		return rawConfig.compilerOptions?.paths ? configDir : null;
	});
	const baseDir = baseUrl ?? pathsDir ?? path.dirname(configPath);

	delete (config.options as { baseUrl?: string }).baseUrl;

	config.options.paths = Object.entries(config.options.paths ?? {}).reduce((acc, [extensionName, paths]) => {
		acc[extensionName] = paths.map((filePath) => {
			return path.resolve(baseDir, filePath);
		});

		return acc;
	}, {} as Record<string, string[]>);

	return config;
}

function readRawTsConfig(api: API, configPath: string): RawTsConfig | null
{
	const { config } = api.readConfigFile(configPath);

	return (config ?? null) as RawTsConfig | null;
}

function resolveExtends(configPath: string, value: string | string[]): string[]
{
	const entries = Array.isArray(value) ? value : [value];

	return entries.map((entry) => {
		const isPathLike = entry.startsWith('.') || path.isAbsolute(entry);

		return isPathLike ? path.resolve(path.dirname(configPath), entry) : entry;
	});
}

/**
 * Reads the config and everything it extends, nearest first: the config itself overrides what it
 * extends, and a later `extends` entry overrides an earlier one. `visited` also lists the configs
 * that do not exist yet, so that a cached config is read again once they appear.
 */
function readExtendsChain(
	api: API,
	configPath: string,
	chain: { configs: ChainConfig[]; visited: string[] } = { configs: [], visited: [] },
): { configs: ChainConfig[]; visited: string[] }
{
	if (chain.visited.includes(configPath))
	{
		return chain;
	}

	chain.visited.push(configPath);
	if (!fs.existsSync(configPath))
	{
		return chain;
	}

	const config = readRawTsConfig(api, configPath);
	if (!config)
	{
		return chain;
	}

	chain.configs.push({ configPath, config });

	const parents = config.extends ? resolveExtends(configPath, config.extends) : [];
	for (const parent of parents.reverse())
	{
		readExtendsChain(api, parent, chain);
	}

	return chain;
}

function findInChain(
	chain: ChainConfig[],
	pick: (rawConfig: RawTsConfig, configDir: string) => string | null,
): string | null
{
	for (const { configPath, config } of chain)
	{
		const picked = pick(config, path.dirname(configPath));
		if (picked)
		{
			return picked;
		}
	}

	return null;
}
