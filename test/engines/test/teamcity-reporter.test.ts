import { describe, it, afterEach } from 'mocha';
import { assert } from 'chai';

import { TeamcityReporter } from '../../../src/modules/engines/test/teamcity-reporter';

import type { TestToken } from '../../../src/modules/engines/test/test-types';

describe('TeamcityReporter', () => {
	const originalWrite = process.stdout.write;

	afterEach(() => {
		process.stdout.write = originalWrite;
	});

	function captureMessages(tokens: TestToken[]): string[]
	{
		let output = '';
		process.stdout.write = ((chunk: string) => {
			output += chunk;
			return true;
		}) as typeof process.stdout.write;

		try
		{
			const reporter = new TeamcityReporter();
			for (const token of tokens)
			{
				reporter.handleToken(token);
			}
		}
		finally
		{
			process.stdout.write = originalWrite;
		}

		return output.split('\n').filter(Boolean);
	}

	it('reports the reason of a skipped test as the testIgnored message', () => {
		const messages = captureMessages([
			{ id: 'TEST_PENDING', title: 'later', skipReason: 'needs a [stand]' },
		]);

		assert.include(messages, "##teamcity[testIgnored name='later' message='needs a |[stand|]']");
	});

	it('falls back to "skipped" when no reason was given', () => {
		const messages = captureMessages([
			{ id: 'TEST_PENDING', title: 'later' },
		]);

		assert.include(messages, "##teamcity[testIgnored name='later' message='skipped']");
	});
});
