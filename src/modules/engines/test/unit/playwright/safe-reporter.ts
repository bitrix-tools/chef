// Global that wraps the test page's reporter class (see SAFE_REPORTER_SCRIPT).
export const SAFE_REPORTER = '__chefSafeReporter';

/**
 * Page script that defines `__chefSafeReporter(Reporter)`: a subclass of the test page's
 * reporter that makes a failed test's error safe to send to chef.
 *
 * The page's reporter sends each result as `JSON.stringify(token)`, and a failed test's
 * token carries the assertion's `actual` and `expected` as they are. `window` or a
 * circular object makes JSON.stringify throw inside Mocha's "fail" event, which stops the
 * run: Mocha never calls back, and the test command waits forever. A DOM node or a
 * function doesn't throw, but arrives as `{}` or not at all. So before the page's
 * reporter sees the error, values JSON can't carry are replaced with a readable text:
 * `[object Window]`, the node's tag, `[Function: name]`, `[Circular]`.
 *
 * Kept as source text for the same reason as the test file loader: a function passed to
 * page.evaluate is serialized after tsx has wrapped its named inner functions in a
 * `__name(...)` helper the browser doesn't have. Must run after Mocha is loaded.
 */
export const SAFE_REPORTER_SCRIPT = `(() => {
	const isWindow = (value) => value !== null && typeof value === 'object' && value.window === value;

	// Duck-typed, so a node from another frame is recognized too.
	const isNode = (value) => value !== null && typeof value === 'object'
		&& typeof value.nodeType === 'number' && typeof value.nodeName === 'string';

	// Text for a value JSON can't carry; null when JSON handles the value itself.
	const describe = (value) => {
		if (typeof value === 'function')
		{
			return '[Function: ' + (value.name || 'anonymous') + ']';
		}

		if (typeof value === 'bigint')
		{
			return value + 'n';
		}

		if (typeof value === 'symbol')
		{
			return value.toString();
		}

		if (isWindow(value))
		{
			return '[object Window]';
		}

		if (isNode(value))
		{
			return value.nodeType === 1 && typeof value.cloneNode === 'function'
				? value.cloneNode(false).outerHTML
				: Object.prototype.toString.call(value);
		}

		return null;
	};

	// The value itself when JSON can carry it as is, a copy with the unsupported parts
	// replaced otherwise.
	const toSafeValue = (value) => {
		const described = describe(value);
		if (described !== null)
		{
			return described;
		}

		if (value === null || typeof value !== 'object')
		{
			return value;
		}

		let replaced = false;
		// Objects on the path from the root to the value being serialized: meeting one of
		// them again is a cycle. An object referenced twice side by side is not.
		const ancestors = [];

		try
		{
			const json = JSON.stringify(value, function (key, nested) {
				const nestedDescribed = describe(nested);
				if (nestedDescribed !== null)
				{
					replaced = true;

					return nestedDescribed;
				}

				if (nested === null || typeof nested !== 'object')
				{
					return nested;
				}

				while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this)
				{
					ancestors.pop();
				}

				if (ancestors.includes(nested))
				{
					replaced = true;

					return '[Circular]';
				}

				ancestors.push(nested);

				return nested;
			});

			return replaced ? JSON.parse(json) : value;
		}
		catch
		{
			// A getter that throws, or anything else JSON fails on.
			return Object.prototype.toString.call(value);
		}
	};

	const toSafeText = (value) => {
		const safe = toSafeValue(value);

		return typeof safe === 'string' ? safe : JSON.stringify(safe);
	};

	const makeSafe = (error) => {
		if (error === null || typeof error !== 'object')
		{
			return;
		}

		for (const key of ['actual', 'expected'])
		{
			if (key in error)
			{
				error[key] = toSafeValue(error[key]);
			}
		}

		for (const key of ['message', 'stack'])
		{
			if (key in error && error[key] !== undefined && typeof error[key] !== 'string')
			{
				error[key] = toSafeText(error[key]);
			}
		}
	};

	const { EVENT_TEST_FAIL } = Mocha.Runner.constants;

	globalThis.${SAFE_REPORTER} = (Reporter) => class extends Reporter
	{
		constructor(runner, options)
		{
			// Subscribed before the page's reporter, so its own listener gets the safe error.
			runner.on(EVENT_TEST_FAIL, (test, error) => {
				// A throw here would stop the run just like the one it prevents.
				try
				{
					makeSafe(error);
				}
				catch
				{
					// Leave the error as it is.
				}
			});

			super(runner, options);
		}
	};
})();
//# sourceURL=chef-safe-reporter.js`;
