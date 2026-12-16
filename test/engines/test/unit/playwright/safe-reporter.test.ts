import { EventEmitter } from 'node:events';
import * as vm from 'node:vm';

import { describe, it } from 'mocha';
import { assert } from 'chai';

import { SAFE_REPORTER, SAFE_REPORTER_SCRIPT } from '../../../../../src/modules/engines/test/unit/playwright/safe-reporter';

type Sent = { actual?: unknown; expected?: unknown; message?: string; stack?: string };

// Runs the page script in a bare context that stands in for the test page: `window` is the
// global itself, as in a browser. The page's reporter is replaced by one that sends what it
// gets the way the real one does, through JSON.stringify.
function createPage()
{
	const context = vm.createContext({ Mocha: { Runner: { constants: { EVENT_TEST_FAIL: 'fail' } } } });
	vm.runInContext('globalThis.window = globalThis;', context);
	vm.runInContext(SAFE_REPORTER_SCRIPT, context);

	const sent: Sent[] = [];

	class PageReporter
	{
		constructor(runner: EventEmitter)
		{
			runner.on('fail', (test: unknown, error: Sent) => {
				sent.push(JSON.parse(JSON.stringify({
					actual: error.actual,
					expected: error.expected,
					message: error.message,
					stack: error.stack,
				})));
			});
		}
	}

	const SafeReporter = context[SAFE_REPORTER](PageReporter);
	const runner = new EventEmitter();
	new SafeReporter(runner, {});

	return {
		evaluate: (code: string) => vm.runInContext(code, context),
		fail(error: object): Sent
		{
			runner.emit('fail', {}, error);

			return sent.at(-1);
		},
	};
}

function fakeElement(outerHTML: string)
{
	return { nodeType: 1, nodeName: 'BODY', cloneNode: () => ({ outerHTML }) };
}

describe('safe reporter page script', () => {
	it('replaces window with its name', () => {
		const page = createPage();

		const sent = page.fail({ actual: page.evaluate('window'), expected: 1 });

		assert.deepEqual(sent, { actual: '[object Window]', expected: 1 });
	});

	it('replaces a DOM node with its tag', () => {
		const page = createPage();

		const sent = page.fail({ actual: fakeElement('<body class="page"></body>'), expected: 1 });

		assert.equal(sent.actual, '<body class="page"></body>');
	});

	it('replaces a cycle with [Circular]', () => {
		const page = createPage();
		const circular: Record<string, unknown> = { name: 'loop' };
		circular.self = circular;

		const sent = page.fail({ actual: circular, expected: { name: 'loop' } });

		assert.deepEqual(sent.actual, { name: 'loop', self: '[Circular]' });
		assert.deepEqual(sent.expected, { name: 'loop' });
	});

	it('keeps an object that is referenced twice but has no cycle', () => {
		const page = createPage();
		const shared = { id: 1 };
		const node = fakeElement('<div></div>');

		const sent = page.fail({ actual: { first: shared, second: shared, node }, expected: 1 });

		assert.deepEqual(sent.actual, { first: { id: 1 }, second: { id: 1 }, node: '<div></div>' });
	});

	it('replaces the node and the back-references of a class instance', () => {
		const page = createPage();

		class Stack
		{
			components: Component[] = [];
		}

		class Component
		{
			element = fakeElement('<div></div>');
			stack: Stack;

			constructor(stack: Stack)
			{
				this.stack = stack;
				stack.components.push(this);
			}
		}

		const sent = page.fail({ actual: new Component(new Stack()), expected: null });

		assert.deepEqual(sent.actual, { element: '<div></div>', stack: { components: ['[Circular]'] } });
	});

	it('replaces a function with its name', () => {
		const page = createPage();

		const sent = page.fail({ actual: function handler() {}, expected: () => {} });

		assert.equal(sent.actual, '[Function: handler]');
		assert.equal(sent.expected, '[Function: expected]');
	});

	it('keeps values JSON can carry as they are', () => {
		const page = createPage();
		const actual = { list: [1, 'two', null], nested: { flag: true } };
		const error = { actual, expected: 'text', message: 'expected a to equal b' };

		page.fail(error);

		assert.strictEqual(error.actual, actual);
		assert.equal(error.expected, 'text');
		assert.equal(error.message, 'expected a to equal b');
	});

	it('turns a message or stack that is not a string into text', () => {
		const page = createPage();

		const sent = page.fail({ message: { reason: 'bad' }, stack: page.evaluate('window') });

		assert.equal(sent.message, '{"reason":"bad"}');
		assert.equal(sent.stack, '[object Window]');
	});

	it('leaves the error as it is when it cannot be changed', () => {
		const page = createPage();
		const error = Object.freeze({ actual: function handler() {}, expected: 1 });

		assert.doesNotThrow(() => page.fail(error));
	});
});
