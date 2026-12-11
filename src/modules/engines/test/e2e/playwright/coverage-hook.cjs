/**
 * Preloaded into the Playwright processes of `chef test e2e --coverage` (NODE_OPTIONS
 * --require). Playwright Test has no coverage of its own and the specs are the user's,
 * so the coverage is switched on from outside: through the client instrumentation, the
 * same hooks Playwright records traces and videos with, every browser context gets
 * JavaScript coverage on each of its pages, and before the context closes the coverage
 * of the scripts chef asked for is written to a file.
 *
 * CHEF_COVERAGE_DIRECTORY — where to write the files, one per context, and the CHROMIUM_MARKER
 *                           file once a Chromium context was created: no marker means no
 *                           coverage could be measured at all.
 * CHEF_COVERAGE_PATHS     — JSON array of URL path prefixes of the scripts to keep.
 *
 * Plain CommonJS on purpose: it runs before any transpiler of the test runner.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const outputDirectory = process.env.CHEF_COVERAGE_DIRECTORY;
const pathPrefixes = JSON.parse(process.env.CHEF_COVERAGE_PATHS || '[]');
const CHROMIUM_MARKER = 'chromium';

// The playwright-core instance of the test runner of the project, resolved the way
// `npx playwright` resolves it, from the project root. Null in any other process the
// variables reach, such as npx itself or a Node script a test starts: pages are opened in
// the test workers, and those run a script of the playwright package.
function loadPlaywright()
{
	try
	{
		const packageFile = require.resolve('playwright/package.json', { paths: [process.cwd()] });
		const packageDirectory = fs.realpathSync(path.dirname(packageFile));
		const mainScript = process.argv[1] ? fs.realpathSync(process.argv[1]) : '';
		if (!mainScript.startsWith(packageDirectory + path.sep))
		{
			return null;
		}

		return createRequire(packageFile)('playwright-core');
	}
	catch
	{
		return null;
	}
}

function isKept(url)
{
	try
	{
		const { pathname } = new URL(url);

		return pathPrefixes.some((prefix) => pathname.startsWith(prefix));
	}
	catch
	{
		return false;
	}
}

function install()
{
	const playwright = loadPlaywright();
	const instrumentation = playwright?._instrumentation;
	if (!instrumentation || typeof instrumentation.addListener !== 'function')
	{
		return;
	}

	// Coverage started on each page of a context: stopped and written when it closes.
	const startedByContext = new WeakMap();
	let fileIndex = 0;

	instrumentation.addListener({
		runAfterCreateBrowserContext: async (context) => {
			if (context.browser()?.browserType().name() !== 'chromium')
			{
				return;
			}

			fs.writeFileSync(path.join(outputDirectory, CHROMIUM_MARKER), '');

			const started = new Map();
			const start = (page) => {
				// Sent from the 'page' event, before the test gets the page and navigates it.
				started.set(page, page.coverage.startJSCoverage({ resetOnNavigation: false }).then(() => true, () => false));
			};

			context.pages().forEach(start);
			context.on('page', start);
			startedByContext.set(context, started);
		},

		runBeforeCloseBrowserContext: async (context) => {
			const started = startedByContext.get(context);
			if (!started)
			{
				return;
			}

			const scripts = [];
			for (const [page, isStarted] of started)
			{
				if (page.isClosed() || !(await isStarted))
				{
					continue;
				}

				try
				{
					const entries = await page.coverage.stopJSCoverage();
					for (const entry of entries)
					{
						if (entry.source && isKept(entry.url))
						{
							scripts.push({ url: entry.url, source: entry.source, functions: entry.functions });
						}
					}
				}
				catch
				{
					// The page went away while stopping: nothing to keep from it.
				}
			}

			if (scripts.length > 0)
			{
				fileIndex++;
				const file = path.join(outputDirectory, `${process.pid}-${fileIndex}.json`);
				fs.writeFileSync(file, JSON.stringify(scripts));
			}
		},
	});
}

if (outputDirectory)
{
	install();
}
