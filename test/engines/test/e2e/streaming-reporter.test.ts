import { describe, it, afterEach } from 'mocha';
import { assert } from 'chai';

import StreamingReporter, { findSkipReason } from '../../../../src/modules/engines/test/e2e/playwright/streaming-reporter';
import { parseTokenStream } from '../../../../src/modules/engines/test/e2e/parse-token-stream';

import type { FullConfig, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import type { TestToken } from '../../../../src/modules/engines/test/test-types';

type Annotation = { type: string; description?: string };

function createTest(annotations: Annotation[] = []): TestCase
{
	return {
		annotations,
		retries: 0,
		titlePath: () => ['', 'chromium', 'spec.ts', 'Suite', 'later'],
	} as unknown as TestCase;
}

function createSkippedResult(annotations: Annotation[] = []): TestResult
{
	return {
		status: 'skipped',
		retry: 0,
		duration: 0,
		errors: [],
		attachments: [],
		annotations,
	} as unknown as TestResult;
}

describe('findSkipReason', () => {
	it('takes the reason of test.skip() called inside the test body from the result', () => {
		const reason = findSkipReason(createTest(), createSkippedResult([{ type: 'skip', description: 'needs a stand' }]));

		assert.equal(reason, 'needs a stand');
	});

	it('takes the reason of test.skip() called in a describe block from the test', () => {
		const reason = findSkipReason(createTest([{ type: 'skip', description: 'not on CI' }]), createSkippedResult());

		assert.equal(reason, 'not on CI');
	});

	it('takes the reason of test.fixme()', () => {
		const reason = findSkipReason(createTest(), createSkippedResult([{ type: 'fixme', description: 'broken by #123' }]));

		assert.equal(reason, 'broken by #123');
	});

	it('ignores other annotations and a skip without a reason', () => {
		const reason = findSkipReason(
			createTest([{ type: 'issue', description: 'https://example.com/1' }]),
			createSkippedResult([{ type: 'skip' }, { type: 'skip', description: '  ' }]),
		);

		assert.isUndefined(reason);
	});
});

describe('StreamingReporter', () => {
	const originalWrite = process.stdout.write;

	afterEach(() => {
		process.stdout.write = originalWrite;
	});

	function captureTokens(run: (reporter: StreamingReporter) => void): TestToken[]
	{
		let output = '';
		process.stdout.write = ((chunk: string) => {
			output += chunk;
			return true;
		}) as typeof process.stdout.write;

		try
		{
			run(new StreamingReporter());
		}
		finally
		{
			process.stdout.write = originalWrite;
		}

		return parseTokenStream(output).events
			.flatMap((event) => (event.type === 'token' ? [event.token] : []));
	}

	it('passes the skip reason on the TEST_PENDING token', () => {
		const tokens = captureTokens((reporter) => {
			reporter.onTestEnd(createTest(), createSkippedResult([{ type: 'skip', description: 'needs a stand' }]));
		});

		assert.lengthOf(tokens, 1);
		assert.equal(tokens[0].id, 'TEST_PENDING');
		assert.equal(tokens[0].title, 'later');
		assert.equal(tokens[0].skipReason, 'needs a stand');
	});

	it('leaves the skip reason out when none was given', () => {
		const tokens = captureTokens((reporter) => {
			reporter.onTestEnd(createTest(), createSkippedResult([{ type: 'skip' }]));
		});

		assert.lengthOf(tokens, 1);
		assert.isUndefined(tokens[0].skipReason);
	});

	describe('--list', () => {
		const originalList = process.env.CHEF_LIST;

		afterEach(() => {
			if (originalList === undefined)
			{
				delete process.env.CHEF_LIST;
			}
			else
			{
				process.env.CHEF_LIST = originalList;
			}
		});

		function listTests(tests: TestCase[]): TestToken[]
		{
			process.env.CHEF_LIST = '1';

			return captureTokens((reporter) => {
				reporter.onBegin({} as FullConfig, { allTests: () => tests } as unknown as Suite);
			});
		}

		function createListedTest(title: string, expectedStatus: string, annotations: Annotation[] = []): TestCase
		{
			return {
				annotations,
				expectedStatus,
				titlePath: () => ['', 'chromium', 'spec.ts', 'Suite', title],
			} as unknown as TestCase;
		}

		it('marks a test skipped in a describe block with its reason', () => {
			const tokens = listTests([
				createListedTest('inner', 'skipped', [{ type: 'skip', description: 'not on CI' }]),
				createListedTest('declared', 'skipped', [{ type: 'skip' }]),
				createListedTest('runs', 'passed'),
			]);

			assert.deepEqual(
				tokens.map((token) => [token.id, token.title, token.pending, token.skipReason]),
				[
					['TEST_LISTED', 'inner', true, 'not on CI'],
					['TEST_LISTED', 'declared', true, undefined],
					['TEST_LISTED', 'runs', false, undefined],
				],
			);
		});
	});
});
