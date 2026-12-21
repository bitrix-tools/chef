import * as path from 'node:path';
import * as fs from 'node:fs';

import { ConfigManager } from '../config-manager';
import * as bundleConfigStrategies from './strategies/index'
import { ConfigStrategy } from '../config-strategy';
import { PhpConfigParser } from './parser/php-config-parser';

const PHP_STRING_LITERAL = `(?:'(?:[^'\\\\]|\\\\.)*'|"(?:[^"\\\\]|\\\\.)*")`;

export function renderRel(rel: Array<string>): string
{
	return `${rel.map((item, i) => `${!i ? '\n' : ''}\t\t'${item}'`).join(',\n')}${rel.length ? ',\n\t' : ''}`;
}

export class PhpConfigManager extends ConfigManager<{ [key: string]: any }>
{
	constructor()
	{
		super();

		Object.values(bundleConfigStrategies).forEach((strategy: ConfigStrategy) => {
			this.registerStrategy(strategy.key, strategy);
		});
	}

	loadFromFile(configPath: string): any
	{
		const parser = new PhpConfigParser();
		const contents = fs.readFileSync(path.resolve(configPath), 'utf-8');
		const result = parser.parse(contents);

		Object.entries(result).forEach(([key, value]) => {
			this.set(key, value);
		});
	}

	async save(configPath: string, extensionName?: string): Promise<any>
	{
		if (!fs.existsSync(configPath))
		{
			fs.writeFileSync(configPath, '');
		}

		const dependencies = this.get('rel');
		const includes = this.get('includes') ?? [];

		const isMainCore = extensionName === 'main.core';
		const dependsOnMainCore = dependencies.includes('main.core') || includes.includes('main.core');

		// Add main.polyfill.core if not main.core and doesn't depend on main.core
		if (
			!isMainCore
			&& !dependsOnMainCore
			&& !dependencies.includes('main.polyfill.core')
			&& !includes.includes('main.polyfill.core')
		)
		{
			dependencies.unshift('main.polyfill.core');
		}

		// Updates dependencies list
		const relExp = /['"]rel['"] => (\[.*?\])(,?)/s;
		let configContent = fs.readFileSync(configPath, 'utf-8');
		const result = configContent.match(relExp);

		if (Array.isArray(result) && result[1])
		{
			const rel = `[${renderRel(dependencies)}]`;
			configContent = configContent.replace(result[1], rel);

			// Adjust skip_core: true only if not main.core and doesn't depend on main.core
			const skipCoreExp = /['"]skip_core['"] => (true|false)(,?)/;
			const skipCoreResult = configContent.match(skipCoreExp);
			const skipCoreValue = !isMainCore && !dependsOnMainCore;

			if (Array.isArray(skipCoreResult) && skipCoreResult[1])
			{
				configContent = configContent
					.replace(skipCoreExp, `'skip_core' => ${skipCoreValue},`);
			}
			else if (!isMainCore)
			{
				// Only add skip_core for non-main.core extensions
				configContent = configContent.replace(
					relExp,
					`'rel' => ${rel},\n\t'skip_core' => ${skipCoreValue},`,
				);
			}

			const namespace = this.get('namespace');
			if (typeof namespace === 'string')
			{
				configContent = applyNamespace(configContent, namespace);
			}

			const css = this.get('css');
			if (this.has('css') && (css === null || typeof css === 'string'))
			{
				configContent = applyCss(configContent, css);
			}

			fs.writeFileSync(configPath, configContent);
		}
	}
}

/**
 * Writes the top-level `namespace` entry next to `rel`: replaces the value of an existing entry
 * or adds the entry right before `rel` with the same indentation. Entries of nested arrays
 * (`settings` and others) are told apart by their deeper indentation and stay as they are.
 */
export function applyNamespace(configContent: string, namespace: string): string
{
	const relLine = configContent.match(/^([ \t]*)['"]rel['"] =>/m);
	if (!relLine)
	{
		return configContent;
	}

	const indent = relLine[1];
	const entry = `${indent}'namespace' => '${escapePhpString(namespace)}',`;
	const entryExp = new RegExp(`^${indent}['"]namespace['"]\\s*=>\\s*${PHP_STRING_LITERAL},?[ \\t]*$`, 'm');

	if (entryExp.test(configContent))
	{
		return configContent.replace(entryExp, () => entry);
	}

	const relIndex = relLine.index ?? 0;

	return `${configContent.slice(0, relIndex)}${entry}\n${configContent.slice(relIndex)}`;
}

/**
 * Writes the top-level `css` entry: `null` removes it, a string replaces its value or adds
 * the entry after `js` (before `rel` when there is no single-line `js`). An entry that is not
 * a single string, such as an array of files, is written by hand and stays as it is.
 */
export function applyCss(configContent: string, css: string | null): string
{
	const relLine = configContent.match(/^([ \t]*)['"]rel['"] =>/m);
	if (!relLine)
	{
		return configContent;
	}

	const indent = relLine[1];
	const entry = `${indent}'css' => '${escapePhpString(css ?? '')}',`;

	if (new RegExp(`^${indent}['"]css['"]\\s*=>`, 'm').test(configContent))
	{
		const entryExp = new RegExp(`^${indent}['"]css['"]\\s*=>\\s*(${PHP_STRING_LITERAL}),?[ \\t]*(\\r?\\n|$)`, 'm');
		const currentEntry = configContent.match(entryExp);
		if (!currentEntry || parsePhpString(currentEntry[1]) === css)
		{
			return configContent;
		}

		const lineEnd = currentEntry[2];

		return configContent.replace(entryExp, () => (css === null ? '' : `${entry}${lineEnd}`));
	}

	if (css === null)
	{
		return configContent;
	}

	const jsLine = configContent.match(new RegExp(`^${indent}['"]js['"]\\s*=>\\s*${PHP_STRING_LITERAL},[ \\t]*$`, 'm'));
	if (jsLine)
	{
		const jsLineEnd = (jsLine.index ?? 0) + jsLine[0].length;

		return `${configContent.slice(0, jsLineEnd)}\n${entry}${configContent.slice(jsLineEnd)}`;
	}

	const relIndex = relLine.index ?? 0;

	return `${configContent.slice(0, relIndex)}${entry}\n${configContent.slice(relIndex)}`;
}

function escapePhpString(value: string): string
{
	return value.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
}

function parsePhpString(literal: string): string
{
	const quote = literal[0];

	return literal.slice(1, -1).replaceAll(new RegExp(`\\\\([\\\\${quote}])`, 'g'), '$1');
}
