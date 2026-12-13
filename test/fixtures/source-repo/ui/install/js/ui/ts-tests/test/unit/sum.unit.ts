import { describe, it } from 'mocha';
import { assert as importedAssert } from 'chai';

import { sum } from '../../src/index';

describe('sum', () => {
	it('adds numbers', () => {
		const spy: sinon.SinonSpy = sinon.spy();
		spy(sum(1, 2));

		assert.equal(sum(1, 2), 3);
		expect(sum(2, 2)).to.equal(4);
		importedAssert.isTrue(spy.calledOnce);

		// @ts-expect-error: sum takes numbers only
		sum('1', 2);
	});
});
