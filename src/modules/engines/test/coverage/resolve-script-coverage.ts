import * as fs from 'node:fs';
import * as path from 'node:path';

import { normalizePath } from '../../../../utils/path/normalize';

import type { BundleCoverage, ScriptCoverage } from '../test-types';

/**
 * Where scripts are served from and where they lie in the repository: an extension's
 * public path (`/bitrix/js/ui/buttons/`) and its directory.
 */
export type CoverageRoot = {
	publicPath: string;
	directory: string;
	// Whether a file under the directory is a bundle chef builds: only those count. Not
	// every script there is one: a nested extension is served from inside the path of its
	// parent, and old scripts lie next to bundles.
	isBundle: (file: string) => boolean;
};

export type ResolvedScriptCoverage = {
	bundles: BundleCoverage[];
	// Scripts left out of the report and why: no bundle in the repository, no source map,
	// or the stand serves a bundle other than the one in the repository.
	warnings: string[];
};

const SOURCE_MAPPING_URL = /\/\/# sourceMappingURL=(\S+)\s*$/;

/**
 * Traces the scripts the pages loaded back to the bundles in the repository and their
 * source maps. A bundle is used only when the stand serves exactly the file in the
 * repository: a map of another build would point at the wrong lines.
 */
export function resolveScriptCoverage(scripts: ScriptCoverage[], roots: CoverageRoot[]): ResolvedScriptCoverage
{
	const bundles: BundleCoverage[] = [];
	const warnings = new Set<string>();
	const bundleFiles = new Map<string, { code: string; sourceMap: BundleCoverage['sourceMap'] } | null>();

	for (const script of scripts)
	{
		const file = findBundleFile(script.url, roots);
		if (!file)
		{
			continue;
		}

		if (!bundleFiles.has(file))
		{
			bundleFiles.set(file, readBundle(file, warnings));
		}

		const bundle = bundleFiles.get(file);
		if (!bundle)
		{
			continue;
		}

		if (bundle.code !== script.source)
		{
			warnings.add(`${displayPath(file)}: the stand serves another build of this bundle, rebuild or update the stand`);
			continue;
		}

		bundles.push({
			url: normalizePath(file),
			source: script.source,
			functions: script.functions,
			sourceMap: bundle.sourceMap,
		});
	}

	return { bundles, warnings: [...warnings] };
}

function displayPath(file: string): string
{
	return normalizePath(path.relative(process.cwd(), file));
}

function findBundleFile(url: string, roots: CoverageRoot[]): string | null
{
	let pathname: string;
	try
	{
		pathname = decodeURIComponent(new URL(url).pathname);
	}
	catch
	{
		return null;
	}

	const root = roots.find(({ publicPath }) => pathname.startsWith(publicPath));
	if (!root)
	{
		return null;
	}

	const file = path.join(root.directory, ...pathname.slice(root.publicPath.length).split('/'));

	return root.isBundle(file) ? file : null;
}

function readBundle(file: string, warnings: Set<string>): { code: string; sourceMap: BundleCoverage['sourceMap'] } | null
{
	if (!fs.existsSync(file))
	{
		warnings.add(`${displayPath(file)}: the stand serves a bundle that is not in the repository`);

		return null;
	}

	const code = fs.readFileSync(file, 'utf8');
	const reference = SOURCE_MAPPING_URL.exec(code)?.[1];
	const mapFile = reference && !reference.startsWith('data:')
		? path.resolve(path.dirname(file), reference)
		: null;

	if (!mapFile || !fs.existsSync(mapFile))
	{
		warnings.add(`${displayPath(file)}: the bundle has no source map, enable sourceMaps in bundle.config`);

		return null;
	}

	const sourceMap = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
	const sourceRoot = path.resolve(path.dirname(mapFile), sourceMap.sourceRoot ?? '');

	return {
		code,
		sourceMap: {
			...sourceMap,
			sourceRoot: undefined,
			// Absolute paths: the report resolves them against the working directory.
			sources: sourceMap.sources.map((source: string) => path.resolve(sourceRoot, source)),
		},
	};
}
