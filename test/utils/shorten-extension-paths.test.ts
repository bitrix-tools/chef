import { describe, it } from 'mocha';
import { assert } from 'chai';

import { shortenExtensionPaths } from '../../src/utils/path/shorten-extension-paths';

describe('shortenExtensionPaths', () => {
	const relativeRoot = 'ui/install/js/ui/buttons';

	it('should shorten a path at the start of the message', () => {
		assert.equal(
			shortenExtensionPaths('ui/install/js/ui/buttons/src/a.js: text', relativeRoot),
			'src/a.js: text',
		);
	});

	it('should shorten every path after a space, a quote or a bracket', () => {
		assert.equal(
			shortenExtensionPaths(
				'"x" is not exported by "ui/install/js/ui/buttons/src/b.js", imported by (ui/install/js/ui/buttons/src/a.js)',
				relativeRoot,
			),
			'"x" is not exported by "src/b.js", imported by (src/a.js)',
		);
	});

	it('should keep absolute paths whole', () => {
		const message = "JS file not found: '/repo/ui/install/js/ui/buttons/src/a.js'";

		assert.equal(shortenExtensionPaths(message, relativeRoot), message);
	});

	it('should keep a path whose directory only ends with the extension path', () => {
		const message = 'from vendor/ui/install/js/ui/buttons/src/a.js and myui/install/js/ui/buttons/src/b.js';

		assert.equal(shortenExtensionPaths(message, relativeRoot), message);
	});

	it('should shorten Windows paths', () => {
		assert.equal(
			shortenExtensionPaths('ui\\install\\js\\ui\\buttons\\src\\a.js: text', 'ui\\install\\js\\ui\\buttons'),
			'src/a.js: text',
		);
	});

	it('should shorten paths above the working directory', () => {
		assert.equal(
			shortenExtensionPaths('../ui/install/js/ui/buttons/src/a.js: text', '../ui/install/js/ui/buttons'),
			'src/a.js: text',
		);
	});

	it('should only normalize separators when the extension is the working directory', () => {
		assert.equal(shortenExtensionPaths('src\\a.js: text', ''), 'src/a.js: text');
	});
});
