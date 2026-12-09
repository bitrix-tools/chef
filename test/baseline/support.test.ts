import { describe, it } from 'mocha';
import { assert } from 'chai';

import { calculateRisk, getUnsupportedBrowsers, isSupported } from '../../src/modules/baseline/support';

import type { CompatEntry, SupportRecord } from '../../src/modules/baseline/types';

function entry(support: Record<string, SupportRecord | SupportRecord[]>): CompatEntry
{
	return { __compat: { support } };
}

describe('baseline / support', () => {
	describe('version_added "preview"', () => {
		const feature = entry({ safari: { version_added: 'preview' }, chrome: { version_added: '120' } });

		it('is not supported in any released version', () => {
			assert.isFalse(isSupported(feature, { safari: '27.3' }));
			assert.deepEqual(getUnsupportedBrowsers(feature, { safari: '27.3' }), ['Safari 27.3']);
		});

		it('counts the browser as unsupported in the risk', () => {
			const risk = calculateRisk(feature, { safari: '27.3', chrome: '120' });

			assert.strictEqual(risk.risk, 'high');
			assert.strictEqual(risk.unsupportedIn, 'Safari');
		});

		it('falls back to a released prefixed version', () => {
			const prefixed = entry({
				safari: [{ version_added: 'preview' }, { version_added: '9', prefix: '-webkit-' }],
			});

			assert.isTrue(isSupported(prefixed, { safari: '16.4' }, true));
			assert.isFalse(isSupported(prefixed, { safari: '16.4' }));
		});
	});

	describe('ranged version_added "≤N"', () => {
		const feature = entry({ chrome: { version_added: '≤80' } });

		it('is supported from version N', () => {
			assert.isTrue(isSupported(feature, { chrome: '80' }));
			assert.isTrue(isSupported(feature, { chrome: '109' }));
		});

		it('is not guaranteed before version N', () => {
			assert.isFalse(isSupported(feature, { chrome: '79' }));
			assert.deepEqual(getUnsupportedBrowsers(feature, { chrome: '79' }), ['Chrome 79 (available from ≤80)']);
			assert.strictEqual(calculateRisk(feature, { chrome: '79' }).gapInfo, 'Chrome 79 → 80');
		});

		it('applies to a prefixed version', () => {
			const prefixed = entry({
				edge: [{ version_added: false }, { version_added: '≤18', prefix: '-webkit-' }],
			});

			assert.isTrue(isSupported(prefixed, { edge: '109' }, true));
		});
	});

	describe('two-digit minor versions', () => {
		const feature = entry({ safari: { version_added: '17.10' } });

		it('treats 17.10 as newer than 17.9', () => {
			assert.isFalse(isSupported(feature, { safari: '17.9' }));
			assert.deepEqual(getUnsupportedBrowsers(feature, { safari: '17.9' }), ['Safari 17.9 (available from 17.10)']);
			assert.isTrue(isSupported(feature, { safari: '18' }));
		});

		it('reports the gap', () => {
			assert.strictEqual(calculateRisk(feature, { safari: '17.9' }).gapInfo, 'Safari 17.9 → 17.10');
		});
	});

	describe('target version missing from the release list', () => {
		it('is compared by its numbers', () => {
			const feature = entry({ safari: { version_added: '18.4' } });

			assert.isTrue(isSupported(feature, { safari: '18.5' }));
			assert.isTrue(isSupported(feature, { safari: '99' }));
			assert.isFalse(isSupported(feature, { safari: '18.0' }));
		});
	});

	describe('risk', () => {
		it('keeps the gap estimate for Safari minor versions', () => {
			const feature = entry({ safari: { version_added: '17' } });
			const risk = calculateRisk(feature, { safari: '16.4' });

			assert.strictEqual(risk.risk, 'medium');
			assert.strictEqual(risk.gapInfo, 'Safari 16.4 → 17');
		});
	});
});
