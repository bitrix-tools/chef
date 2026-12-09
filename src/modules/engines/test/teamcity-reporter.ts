import type { TestToken, ConsoleLog, NodeOutputSection, ListingCounts } from './test-types';

function escape(text: string): string
{
	return text
		.replace(/\|/g, '||')
		.replace(/'/g, "|'")
		.replace(/\n/g, '|n')
		.replace(/\r/g, '|r')
		.replace(/\[/g, '|[')
		.replace(/]/g, '|]');
}

function message(name: string, attrs: Record<string, string | number | boolean | undefined> = {}): string
{
	const parts = Object.entries(attrs)
		.filter(([, value]) => value !== undefined)
		.map(([key, value]) => `${key}='${escape(String(value))}'`);

	if (parts.length === 0)
	{
		return `##teamcity[${name}]`;
	}

	return `##teamcity[${name} ${parts.join(' ')}]`;
}

function stringify(value: unknown): string
{
	if (typeof value === 'string')
	{
		return value;
	}

	return JSON.stringify(value, null, 2) ?? String(value);
}

export class TeamcityReporter
{
	#passed = 0;
	#failed = 0;
	#testCount = 0;
	#started = false;
	#suitePath: Map<string, string[]> = new Map();

	setBrowserCount(_count: number): void {}
	setTotalTests(_count: number): void {}
	setBrowsers(_names: string[]): void {}
	stop(): void {}
	updateStatus(_status: string, _browser?: string): void {}
	clearStatus(): void {}

	#write(text: string): void
	{
		process.stdout.write(text + '\n');
	}

	#ensureStarted(): void
	{
		if (!this.#started)
		{
			this.#started = true;
			this.#write(message('enteredTheMatrix'));
			this.#write(message('testingStarted'));
		}
	}

	#getSuitePath(browser?: string): string[]
	{
		const key = browser ?? '';
		let path = this.#suitePath.get(key);
		if (!path)
		{
			path = [];
			this.#suitePath.set(key, path);
		}
		return path;
	}

	#formatTestName(token: TestToken, browser?: string): string
	{
		const path = this.#getSuitePath(browser);
		const parts = [...path, token.title ?? ''];
		const fullName = parts.join(' > ');
		return browser ? `[${browser}] ${fullName}` : fullName;
	}

	handleToken(token: TestToken, browser?: string): void
	{
		this.#ensureStarted();

		if (token.id === 'SUITE_START' && !token.root)
		{
			this.#getSuitePath(browser).push(token.title ?? '');
		}

		if (token.id === 'SUITE_END' && !token.root)
		{
			this.#getSuitePath(browser).pop();
		}

		if (token.id === 'TEST_PASSED' || token.id === 'TEST_FAILED' || token.id === 'TEST_PENDING')
		{
			this.#testCount++;

			const name = this.#formatTestName(token, browser);

			this.#write(message('testStarted', { name }));

			if (token.id === 'TEST_FAILED')
			{
				this.#failed++;

				const details = token.error?.stack;
				const errorMessage = token.error?.message ?? '';

				if (token.showDiff && token.actual !== undefined && token.expected !== undefined)
				{
					this.#write(message('testFailed', {
						name,
						message: errorMessage,
						details,
						type: 'comparisonFailure',
						actual: stringify(token.actual),
						expected: stringify(token.expected),
					}));
				}
				else
				{
					this.#write(message('testFailed', {
						name,
						message: errorMessage,
						details,
					}));
				}
			}
			else if (token.id === 'TEST_PENDING')
			{
				this.#write(message('testIgnored', {
					name,
					message: token.skipReason ?? 'skipped',
				}));
			}
			else
			{
				this.#passed++;
			}

			this.#write(message('testFinished', {
				name,
				duration: token.duration,
			}));
		}
	}

	finish(options: { consoleLogs?: ConsoleLog[]; nodeOutput?: NodeOutputSection[] } = {}): { passed: number; failed: number; failures: never[]; browsers: never[]; listing?: ListingCounts; flaky?: number; flakyTests?: string[]; unreported?: number }
	{
		const consoleLogs = options.consoleLogs ?? [];

		if (consoleLogs.length > 0)
		{
			for (const log of consoleLogs)
			{
				const prefix = log.type === 'error' ? 'ERROR'
					: log.type === 'warning' ? 'WARNING'
					: 'LOG';
				this.#write(`[${prefix}] ${log.text}`);
			}
		}

		for (const section of options.nodeOutput ?? [])
		{
			const label = section.browser ? `[${section.browser}] ` : '';
			for (const message of section.messages)
			{
				for (const line of message.split('\n'))
				{
					this.#write(`[LOG] ${label}${line}`);
				}
			}
		}

		if (this.#started)
		{
			this.#write(message('testingFinished'));
		}

		// Flaky and unreported counts are left at 0 on purpose: TeamCity tracks retries and
		// the selected-test count from the service messages themselves, so duplicating them
		// in the returned metrics would double-count in the CI report.
		return { passed: this.#passed, failed: this.#failed, failures: [], browsers: [], flaky: 0, flakyTests: [], unreported: 0 };
	}
}
