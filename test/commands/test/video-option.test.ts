import { describe, it } from 'mocha';
import { assert } from 'chai';

import { findVideoOptionError } from '../../../src/commands/test/video-option';

describe('findVideoOptionError', () => {
	it('accepts a run without --video', () => {
		assert.isNull(findVideoOptionError(undefined));
		assert.isNull(findVideoOptionError(undefined, 'unit'));
	});

	it('accepts the Playwright video modes for e2e and for a run of both kinds', () => {
		assert.isNull(findVideoOptionError('retain-on-failure', 'e2e'));
		assert.isNull(findVideoOptionError('on'));
		assert.isNull(findVideoOptionError('off', 'e2e'));
	});

	it('rejects an unknown mode', () => {
		assert.include(findVideoOptionError('always', 'e2e'), 'Unknown --video mode "always"');
	});

	it('rejects --video for unit tests', () => {
		assert.include(findVideoOptionError('retain-on-failure', 'unit'), 'e2e tests only');
	});
});
