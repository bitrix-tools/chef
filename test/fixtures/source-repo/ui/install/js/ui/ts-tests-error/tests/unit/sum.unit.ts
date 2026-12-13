import { sum } from '../../src/index';

describe('sum', () => {
	it('adds numbers', () => {
		const total: string = sum(1, 2);

		// @ts-expect-error: nothing is wrong with this call
		sum(1, 2);

		assert.ok(total, process.env.HOME);
	});
});
