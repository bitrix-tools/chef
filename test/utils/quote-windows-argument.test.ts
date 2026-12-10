import { describe, it } from 'mocha';
import { assert } from 'chai';

import { quoteWindowsArgument } from '../../src/utils/quote-windows-argument';

describe('quoteWindowsArgument', () => {
	it('should keep an argument without spaces and cmd.exe operators as it is', () => {
		assert.equal(quoteWindowsArgument('--project=chromium'), '--project=chromium');
		assert.equal(quoteWindowsArgument('C:\\tests\\a.spec.ts'), 'C:\\tests\\a.spec.ts');
	});

	it('should quote an argument with a space', () => {
		assert.equal(quoteWindowsArgument('--project=Desktop Chrome'), '"--project=Desktop Chrome"');
	});

	it('should quote an argument with cmd.exe operators', () => {
		assert.equal(quoteWindowsArgument('/^(?!.*(?:a|b)$)/'), '"/^(?!.*(?:a|b)$)/"');
		assert.equal(quoteWindowsArgument('--grep=a&b'), '"--grep=a&b"');
		assert.equal(quoteWindowsArgument('--grep=^x'), '"--grep=^x"');
	});

	it('should escape quotes and the backslashes in front of them', () => {
		assert.equal(quoteWindowsArgument('--grep="x"'), '"--grep=\\"x\\""');
		assert.equal(quoteWindowsArgument('a\\"b'), '"a\\\\\\"b"');
	});

	it('should double trailing backslashes so that they do not escape the closing quote', () => {
		assert.equal(quoteWindowsArgument('C:\\my tests\\'), '"C:\\my tests\\\\"');
	});

	it('should quote an empty argument', () => {
		assert.equal(quoteWindowsArgument(''), '""');
	});
});
