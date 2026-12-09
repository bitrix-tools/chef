import { describe, it, before, after } from 'mocha';
import { assert } from 'chai';

import { loadBcd } from '../../src/modules/baseline/bcd-index';
import {
	compareBrowserVersions,
	getReleaseOfVersionAdded,
	isAddedInVersion,
	isReleased,
	measureVersionGap,
	normalizeBrowserVersion,
} from '../../src/modules/baseline/browser-version';
import { resolveTargetMins } from '../../src/modules/baseline/targets';

describe('baseline / browser versions', () => {
	describe('compareBrowserVersions', () => {
		it('orders known releases', () => {
			assert.isBelow(compareBrowserVersions('safari', '16.4', '17'), 0);
			assert.isBelow(compareBrowserVersions('safari', '17', '17.1'), 0);
			assert.isAbove(compareBrowserVersions('chrome', '121', '109'), 0);
			assert.strictEqual(compareBrowserVersions('firefox', '115', '115'), 0);
		});

		it('puts a two-digit minor version after a one-digit one', () => {
			assert.isAbove(compareBrowserVersions('safari', '17.10', '17.9'), 0);
			assert.isAbove(compareBrowserVersions('safari', '17.10', '17.6'), 0);
			assert.isBelow(compareBrowserVersions('safari', '17.10', '18'), 0);
		});

		it('compares versions missing from the release list by their numbers', () => {
			assert.strictEqual(compareBrowserVersions('safari', '18.0', '18'), 0);
			assert.isAbove(compareBrowserVersions('safari', '99', '18.4'), 0);
			assert.isBelow(compareBrowserVersions('chrome', '109', '9999'), 0);
		});

		describe('with a release out of numeric order', () => {
			const releases = () => loadBcd().browsers.safari.releases;

			before(() => {
				releases()['0.5'] = { index: Number.MAX_SAFE_INTEGER };
			});

			after(() => {
				delete releases()['0.5'];
			});

			it('follows the release index', () => {
				assert.isAbove(compareBrowserVersions('safari', '0.5', '18'), 0);
			});
		});
	});

	describe('normalizeBrowserVersion', () => {
		it('maps another spelling of a release to its key', () => {
			assert.strictEqual(normalizeBrowserVersion('safari', '18.0'), '18');
			assert.strictEqual(normalizeBrowserVersion('safari', '16.4'), '16.4');
		});

		it('keeps a version the data does not know yet', () => {
			assert.strictEqual(normalizeBrowserVersion('safari', '99.5'), '99.5');
		});
	});

	describe('version_added', () => {
		it('takes a ranged version "≤N" as release N', () => {
			assert.strictEqual(getReleaseOfVersionAdded('≤80'), '80');
			assert.isTrue(isAddedInVersion('chrome', '≤80', '80'));
			assert.isTrue(isAddedInVersion('chrome', '≤80', '109'));
			assert.isFalse(isAddedInVersion('chrome', '≤80', '79'));
		});

		it('never treats "preview" as available in a release', () => {
			assert.isNull(getReleaseOfVersionAdded('preview'));
			assert.isFalse(isReleased('preview'));
			assert.isFalse(isAddedInVersion('safari', 'preview', '9999'));
		});

		it('handles a two-digit minor version', () => {
			assert.isFalse(isAddedInVersion('safari', '17.10', '17.9'));
			assert.isTrue(isAddedInVersion('safari', '17.9', '17.10'));
		});

		it('treats false as not released and true as released', () => {
			assert.isFalse(isReleased(false));
			assert.isTrue(isReleased(true));
			assert.isTrue(isReleased('17'));
		});
	});

	describe('measureVersionGap', () => {
		it('counts minor versions as tenths of a major version', () => {
			assert.closeTo(measureVersionGap('16.4', '17'), 0.6, 1e-9);
			assert.closeTo(measureVersionGap('109', '121'), 12, 1e-9);
			assert.closeTo(measureVersionGap('17.9', '17.10'), 0.1, 1e-9);
		});
	});

	describe('resolveTargetMins', () => {
		it('takes the oldest version of each browser', () => {
			assert.deepEqual(resolveTargetMins(['chrome 121', 'chrome 109', 'safari 17', 'safari 16.4']), {
				chrome: '109',
				safari: '16.4',
			});
		});

		it('orders a two-digit minor version after a one-digit one', () => {
			assert.deepEqual(resolveTargetMins(['safari 17.10', 'safari 17.9']), { safari: '17.9' });
		});

		it('takes the lower bound of a version range', () => {
			assert.deepEqual(resolveTargetMins(['safari 15.4', 'safari 15.2-15.3']), { safari: '15.2' });
		});

		it('uses the release key for another spelling of a release', () => {
			assert.deepEqual(resolveTargetMins(['safari 18.0']), { safari: '18' });
		});

		it('keeps a version the data does not know yet', () => {
			assert.deepEqual(resolveTargetMins(['safari 99.5']), { safari: '99.5' });
		});

		it('drops non-numeric versions and untracked browsers', () => {
			assert.deepEqual(resolveTargetMins(['safari TP', 'ios_saf 16.4-16.6', 'samsung 25']), {});
		});
	});
});
