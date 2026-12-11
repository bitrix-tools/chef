import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

import { describe, it, beforeEach, afterEach } from 'mocha';
import { assert } from 'chai';

import { resolveScriptCoverage } from '../../../../src/modules/engines/test/coverage/resolve-script-coverage';

import type { CoverageRoot } from '../../../../src/modules/engines/test/coverage/resolve-script-coverage';

describe('resolveScriptCoverage', () => {
	let extensionDir: string;
	let bundleFile: string;
	let root: CoverageRoot;

	const bundleCode = 'this.BX = {};\n//# sourceMappingURL=demo.bundle.js.map';
	const functions = [{ functionName: '', isBlockCoverage: true, ranges: [] }];

	beforeEach(() => {
		extensionDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'chef-resolve-coverage-')));
		bundleFile = path.join(extensionDir, 'dist', 'demo.bundle.js');
		fs.mkdirSync(path.dirname(bundleFile));
		fs.writeFileSync(bundleFile, bundleCode);
		fs.writeFileSync(`${bundleFile}.map`, JSON.stringify({
			version: 3,
			sources: ['../src/demo.js'],
			names: [],
			mappings: 'AAAA',
		}));
		root = {
			publicPath: '/bitrix/js/ui/demo/',
			directory: extensionDir,
			isBundle: (file) => file === bundleFile,
		};
	});

	afterEach(() => {
		fs.rmSync(extensionDir, { recursive: true, force: true });
	});

	it('traces a script the stand serves to the bundle in the repository and its source map', () => {
		const { bundles, warnings } = resolveScriptCoverage([{
			url: 'https://stand.test/bitrix/js/ui/demo/dist/demo.bundle.js?1700000000',
			source: bundleCode,
			functions,
		}], [root]);

		assert.isEmpty(warnings);
		assert.lengthOf(bundles, 1);
		assert.equal(bundles[0].source, bundleCode);
		assert.deepEqual(bundles[0].functions, functions);
		assert.deepEqual(bundles[0].sourceMap.sources, [path.join(extensionDir, 'src', 'demo.js')]);
	});

	it('leaves out scripts that are not bundles of the extension', () => {
		const { bundles, warnings } = resolveScriptCoverage([
			{ url: 'https://stand.test/bitrix/js/ui/other/dist/other.bundle.js', source: 'other', functions },
			{ url: 'https://stand.test/bitrix/js/ui/demo/legacy.js', source: 'legacy', functions },
			{ url: 'not a url', source: 'inline', functions },
		], [root]);

		assert.isEmpty(bundles);
		assert.isEmpty(warnings);
	});

	it('warns about a bundle the stand serves in another build', () => {
		const { bundles, warnings } = resolveScriptCoverage([{
			url: 'https://stand.test/bitrix/js/ui/demo/dist/demo.bundle.js',
			source: 'this.BX = { stale: true };',
			functions,
		}], [root]);

		assert.isEmpty(bundles);
		assert.lengthOf(warnings, 1);
		assert.include(warnings[0], 'another build');
	});

	it('warns about a bundle without a source map', () => {
		fs.writeFileSync(bundleFile, 'this.BX = {};');

		const { bundles, warnings } = resolveScriptCoverage([{
			url: 'https://stand.test/bitrix/js/ui/demo/dist/demo.bundle.js',
			source: 'this.BX = {};',
			functions,
		}], [root]);

		assert.isEmpty(bundles);
		assert.lengthOf(warnings, 1);
		assert.include(warnings[0], 'no source map');
	});

	it('warns once about a bundle loaded by several pages', () => {
		const script = { url: 'https://stand.test/bitrix/js/ui/demo/dist/demo.bundle.js', source: 'stale', functions };

		const { warnings } = resolveScriptCoverage([script, script], [root]);

		assert.lengthOf(warnings, 1);
	});
});
