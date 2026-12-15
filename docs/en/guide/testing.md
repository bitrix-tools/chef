# Testing

Chef runs tests in a real browser via [Playwright](https://playwright.dev/). Two types of tests are supported: unit tests ([Mocha](https://mochajs.org/) + [Chai](https://www.chaijs.com/)) and E2E tests (Playwright Test API). E2E tests can be written for a single extension or at the module level — for [scenarios](/en/guide/testing-module) that span several extensions.

## Setup

Initialize the test environment:

```bash
chef init tests
```

This creates two files in the project root:

| File | Description |
|------|-------------|
| `playwright.config.ts` | Playwright config for running unit and E2E tests in browser |
| `.env.test` | Credentials for automatic authentication during tests |

Fill in your local Bitrix installation credentials:

```env
BASE_URL=http://localhost
LOGIN=admin
PASSWORD=your_password
```

| Variable | Description |
|----------|-------------|
| `BASE_URL` | URL of your local Bitrix installation |
| `LOGIN` | Test user login |
| `PASSWORD` | Test user password |
| `MOCHA_WRAPPER` | Path or full URL of the unit-test runner page. Defaults to `/dev/ui/cli/mocha-wrapper.php` |

Set `MOCHA_WRAPPER` when your installation serves the unit-test runner page at a
different address — for example, when `main/dev/public` is mounted under another prefix:

```env
MOCHA_WRAPPER=/internal/dev/ui/cli/mocha-wrapper.php
```

::: warning
Do not commit `.env.test` to version control — it contains sensitive credentials.
:::

Install Playwright browsers:

```bash
npx playwright install
```

### IDE Types

`mocha`, `chai` and their types are included in Chef and used when running `chef test`. For IDE autocompletion, install the types locally:

```bash
npm install --save-dev @types/mocha @types/chai @playwright/test
```

## Running Tests

```bash
# All tests for an extension
chef test vendor.my-extension

# Unit tests only
chef test unit vendor.my-extension

# E2E tests only
chef test e2e vendor.my-extension

# Module-level scenario tests (several extensions)
chef test module crm

# Specific file
chef test unit vendor.my-extension ./utils.test.ts

# Tests matching pattern
chef test vendor.* --grep "should render"

# List tests without running them
chef test vendor.my-extension --list

# Code coverage by tests
chef test unit vendor.my-extension --coverage

# Coverage report of the last runs without running the tests
chef test coverage vendor.my-extension

# Watch mode — rerun on changes
chef test vendor.my-extension -w
```

### Live output

During a run chef shows a single per-browser status bar — one look from start to finish. While an engine warms up you see its stage; once tests start, a counter and the test currently running:

```
○ Chromium starting  ·  ○ Firefox  ·  ○ WebKit · 0.7s
○ Chromium 12/132  ·  ○ Firefox preparing  ·  ○ WebKit 8/132 · 5.3s
✓ Chromium 132/132  ·  ○ Firefox 90/132  ·  ○ WebKit building · 12.1s
```

Results are grouped by describe block: the suite path is a heading printed once, tests indented beneath it. A test that ran in several browsers is one line tagged with every engine (`◌` — still running):

```
   ui.notification > Position
     ✓ has TOP_LEFT     [Chromium ✓ · Firefox ✓ · WebKit ◌]
     ✗ has BOTTOM_RIGHT  [Chromium ✗ · Firefox ✓ · WebKit ✓]
```

Tests that passed only after a retry (Playwright's retry) are flagged as flaky:

```
     ✓ opens the dialog  (passed on attempt 2)   [Chromium ✓]
```

A skipped e2e test shows the reason from `test.skip('reason')`, `test.skip(condition, 'reason')`
or `test.fixme(...)` next to `skipped`. Unit tests have no reason: Mocha's `it.skip` and
`this.skip()` do not take one.

```
     ○ opens the dialog skipped — needs a stand with a portal
```

The final summary counts flaky tests separately — after the total, because they are already
counted in `passed` and are not a fourth category:

```
   Extensions  1 passed (1)
   Tests       130 passed (130) 2 flaky

   Flaky tests: failed at first, passed on a retry
     ↻ ui.dialog › Sharing > opens the dialog
     ↻ ui.dialog › Sharing > closes on Escape
```

Each flaky test is named and tagged with the extension it came from — a bare `2 flaky` would
give you no way to find them.

::: warning A green run with retries is weak evidence
On the first (failed) attempt Playwright writes a missing reference screenshot, and the retry
then compares against a baseline this very run produced. To take a baseline deliberately: run
with `--ignore-snapshots` first — that proves the assertions pass — and only then
`--update-snapshots`.
:::

### Mismatch with the selected test count

The printed categories must add up to the number of tests the runner selected. If a test
reported no result at all, chef prints `Mismatch` and fails the run — a summary that does not
cover the whole set proves nothing, and exiting 0 on it is not an option:

```
   Tests       6 passed (6)
   Mismatch    5 unreported — selected tests with no result
```

The count is in test runs, not unique tests: one test in three engines is three runs. So the
deduplication in the output (`4 passed` for 12 runs) is not a mismatch by itself.

### Broken test file

When a test file does not build (a syntax error, an import of a missing module) or fails while
loading (an error at the top level of the file or in the body of a `describe`, outside `it`),
the other files still run. The broken file shows up in the report as a separate group with a
failed `Failed to build` or `Failed to load` entry, the cause and a code frame at the error, and
fails the run:

```
   test/parser/broken.test.js
     ✗ Failed to build [Chromium ✗ · Firefox ✗ · WebKit ✗]

   Failed Tests (1):

   ui.bbcode.parser › test/parser/broken.test.js > Failed to build [Chromium · Firefox · WebKit]

     Unexpected token (3:12)

     1 | describe('broken', () => {
     2 |     it('x', () => {
   > 3 |         const a = ;
       |                   ^
     4 |     });

     at /…/ui/bbcode/parser/test/parser/broken.test.js:3:13
```

- An error in a module several test files import (a shared helper) gives one entry named after
  that module, listing the files that did not run because of it.
- An error in code every test file shares (usually the extension's own sources) leaves nothing
  to run — the task ends with the `build failed` status.
- An error inside a `describe` stops only that block: the tests declared before it and the
  following blocks of the file still run.
- When a module the test files share throws while loading, the entry is named `test bundle`:
  the files after that point did not load.
- E2E: Playwright runs no test at all when any spec fails to load. chef reruns without the
  broken files and reports them the same way, as separate entries. When a specific file is
  given (`chef test e2e <name> <file>`), the load error is printed as is.
- With `--reporter json` and `--reporter teamcity` such an entry is an ordinary failed test in a
  suite named after the file. With `--list` the broken files are listed in the `Errors` block.

### Debugging

```bash
# Open browser with DevTools
chef test vendor.my-extension --debug

# With visible browser window
chef test vendor.my-extension --headed

# In a specific browser
chef test vendor.my-extension --project chromium
```

In `--debug` mode, source maps are enabled and DevTools are opened — you can set breakpoints directly in your TypeScript source code.

### Listing without running

`--list` enumerates the tests that would run, without running them — handy for seeing what a suite contains or picking a pattern for `--grep`:

```bash
chef test vendor.my-extension --list
```

Tests are grouped by describe block. Deferred ones (`skip`/`fixme`) are marked `skipped`, and an e2e test also shows its reason when it is known before the run:

```
   Sharing
     ○ opens the dialog
     ○ closes on Escape skipped — needs a stand with a portal
```

The list is built without running the tests, so it shows only the skips Playwright works out while loading the file:

| How the test is skipped | In the list |
|-------------------------|-------------|
| `test.skip('title', () => {...})`, `test.fixme('title', ...)` | `skipped`, without a reason — this call takes none |
| `test.skip(condition, 'reason')` or `test.skip()` in a `describe` body | `skipped` with the reason, when the condition is true at load time (e.g. `process.env.CI`) |
| `test.skip('reason')`, `test.skip(condition, 'reason')` in the test body | a regular test: the condition is evaluated only when the test runs |
| `test.skip(({ browserName }) => ..., 'reason')` in a `describe` | a regular test: the callback is called only when the test runs |

Skips from the last two rows and their reasons show up in the run results. In unit tests `it.skip` and `describe.skip` are marked `skipped` without a reason — Mocha takes none — and `this.skip()` in a test body acts only when the test runs.

A `Summary` at the end breaks the counts down per kind — unit and e2e separately (a module has e2e only) — with the number of tests and how many run / are skipped:

```
  Summary
  Unit  132 tests · 132 runnable
  E2E   25 tests · 25 runnable
```

Works for extensions (unit + e2e), modules (`chef test module`) and the `default` and `json` reporters. It can't be combined with `--watch` or `--reporter teamcity`: TeamCity service messages only describe a test run.

### Code coverage

`--coverage` shows how much of the extension code runs in tests:

```bash
chef test unit vendor.my-extension --coverage
chef test e2e vendor.my-extension --coverage
chef test module vendor --coverage
```

A table follows the test results: the files coverage is missing in, and the total of all files.

```
 ✓ Unit tests
   │ Coverage
   │ File                       Lines  Branches  Functions  Statements  Uncovered lines
   │ ─────────────────────────────────────────────────────────────────────────────────────
   │ src/nodes/element-node.ts  97.2%     93.7%       100%       97.6%  120, 299
   │ src/parser.ts              96.3%     90.7%      97.5%       97.5%  120, 299, 340, 371
   │ src/tokenizer.ts           99.7%     97.6%       100%       99.4%  251
   │ src/url-policy.ts             0%        0%         0%          0%  1-2, 5, 7, 9-14
   │ 3 files covered in full
   │ ─────────────────────────────────────────────────────────────────────────────────────
   │ All files                  85.3%     80.4%      88.1%       86.1%
   │ Threshold                    80%       70%
   │
   │ Report: vendor/my-extension/tests/unit/test-results/coverage/index.html
```

| Column | What counts |
|--------|-------------|
| `Lines` | Lines with code, without blank lines and comments |
| `Branches` | Branches of conditions: `if`/`else`, `?:`, `&&`, `\|\|`, `??`, `case` |
| `Functions` | Functions and methods |
| `Statements` | Statements and expressions |
| `Uncovered lines` | Lines that did not run at all or ran only in part (one of their branches did not). When the ranges do not fit, the end tells how many more there are: `+12` |

The table shows where coverage is missing:

- files go by path, the directory in the path dimmed;
- files covered in full fold into one row: `3 files covered in full`;
- a module report (`chef test module`) groups the files by extension, each with its total; an extension covered in full takes one row;
- percents are rounded down to tenths: 79.99% shows as 79.9%, not 80%;
- when [thresholds](#coverage-thresholds) are set in `bundle.config.js`, the `Threshold` row under the total shows them: green when met, red when not.

The HTML report lists every file.

Coverage counts the sources you write: TypeScript and JavaScript (Flow included) from the extension directory. The report leaves out:

- the tests themselves — the `test/` and `tests/` directories;
- built bundles from `dist/` and packages from `node_modules/`;
- code of other extensions, even when a test imports it by a relative path.

A file from `src/` that no test imports is in the table too, at 0%. Otherwise an untested file would simply be missing from the total and make it look higher.

#### Coverage by e2e tests

E2E tests open Bitrix pages, and the pages load the built bundles. The tests need no changes: chef turns coverage on for every page a test opens in Chromium and maps it back to the source through the bundle's source map.

- `chef test e2e <extension> --coverage` measures coverage of that extension's code, as for unit tests: a table of the `src/` files, untested files at 0%, thresholds from `bundle.config.js`.
- `chef test module <module> --coverage` measures coverage of the module's extensions whose bundles at least one page loaded. Extensions that were not loaded are left out of the report: a module has too many of them for a table of zeros to say anything. Each extension in the report is checked against the [thresholds](#coverage-thresholds) of its own `bundle.config.js`; a module has no thresholds of its own.
- `chef test <extension> --coverage` runs both unit and e2e tests: it shows the coverage of each kind, and after them the [total](#total-of-unit-and-e2e-tests).

Coverage by e2e tests counts only a bundle the stand serves byte for byte as it is in the repository: a source map of another build would point at the wrong lines. When the bundle on the stand differs, has no source map, or no page loaded it, chef says so below the table. Then rebuild the extension or update the stand. The bundle's source map is turned on by the `sourceMaps` option of `bundle.config.js`, on by default.

#### Total of unit and e2e tests

When the extension has both unit and e2e tests, `chef test <extension> --coverage` shows the table of each kind, and after them the total in the same form. A line only the e2e tests ran counts as covered in the total, as does a line only the unit tests ran:

```
 ✓ Unit tests
   │ Coverage
   │ ...
   │ All files                  85.3%     80.4%      88.1%       86.1%
 ✓ E2E tests
   │ Coverage
   │ ...
   │ All files                  41.0%     30.2%      45.5%       42.7%
 ✓ Coverage (unit + e2e)
   │ Coverage
   │ File                       Lines  Branches  Functions  Statements  Uncovered lines
   │ ─────────────────────────────────────────────────────────────────────────────────────
   │ src/url-policy.ts          50.0%     42.8%      50.0%       52.3%  9-14
   │ 6 files covered in full
   │ ─────────────────────────────────────────────────────────────────────────────────────
   │ All files                  92.4%     88.0%      94.7%       93.2%
   │ Threshold                    80%       70%
   │
   │ Report: vendor/my-extension/tests/test-results/coverage/index.html
```

The [thresholds](#coverage-thresholds) are then checked against the total only: the tables of unit and e2e tests have no `Threshold` row. When one kind measured no coverage — say, `--grep` selected no e2e test, or the page of an e2e test failed to load — the total is that of the other kind, the task is named `Coverage (unit only)` or `Coverage (e2e only)`, and the thresholds are checked against it.

`chef test unit` and `chef test e2e` show and check the coverage of their own kind, as before. Coverage these commands measured separately can be added up by a [report without a run](#report-without-running-the-tests).

#### Report without running the tests

Each run with `--coverage` saves the coverage it measured. `chef test coverage` builds a report from the saved coverage without running the tests:

```bash
chef test coverage vendor.my-extension
chef test coverage vendor.my-extension --reporter json
chef test coverage                       # extensions with saved coverage in the current directory
```

The command takes the last coverage of unit and e2e tests, whichever there is, and shows what a run shows: the table of each kind with the time it was measured (`Unit tests (measured 2026-12-14 10:31)`), the total when both kinds are saved, and the check of the [thresholds](#coverage-thresholds) — against the total, or against the only kind. The report files are written again. When coverage is below a threshold, the exit code is `1`.

This adds up coverage of different commands — say, `chef test unit` in the morning and `chef test e2e` after the stand is updated — or brings back the HTML report of e2e tests that Playwright removed on the next run.

When the extension's source changed after the coverage was measured, the table of that kind has a warning below it: the lines may not match the current code.

```
   │ Source changed after the coverage was measured (src/parser.ts): lines may not match, run chef test unit vendor.my-extension --coverage
```

When the extension has no saved coverage, the command fails with `CF3012` and tells how to measure it. Without an extension name the command looks for extensions in the current directory (or in `--path`) and shows only those with saved coverage.

#### Report files

Next to the tests, in `test-results/coverage/` (`tests/unit/test-results/coverage/` for unit tests, `tests/e2e/test-results/coverage/` for e2e, `tests/chef/e2e/test-results/coverage/` for a module), chef writes:

| File | What for |
|------|----------|
| `index.html` | A report for the browser: the source of each file with uncovered lines and branches highlighted |
| `lcov.info` | LCOV format, read by IDEs and coverage services |
| `cobertura-coverage.xml` | Cobertura format: GitLab shows coverage in a merge request from it |

The total of unit and e2e tests writes the same files to the extension's `tests/test-results/coverage/` (`test/test-results/coverage/` when the tests lie in `test/`).

chef saves the coverage for the total and for a report without a run in `tests/test-results/coverage-data/`: `unit.json` and `e2e.json`, from the last run of each kind with `--coverage`. They lie apart from the reports because Playwright empties `tests/e2e/test-results/` at the start of each e2e run.

Each run overwrites the report. Playwright keeps e2e test results in `test-results` too: if the directory is not in `.gitignore` yet, add it there.

#### Coverage thresholds

Minimum coverage is set in the extension's `bundle.config.js`, in percent:

```js
module.exports = {
	input: 'src/index.ts',
	output: 'dist/index.bundle.js',
	namespace: 'BX.Vendor',
	tests: {
		coverage: {
			lines: 80,
			branches: 70,
		},
	},
};
```

The metrics are `statements`, `branches`, `functions` and `lines`. A metric without a threshold is not checked. The thresholds are the same for unit and e2e tests. When one kind runs, its total is checked; when both run, the [total of both](#total-of-unit-and-e2e-tests) is. When the extension total falls below a threshold, a run with `--coverage` fails even if every test passed:

```
 ✗ Unit tests (coverage below threshold)
   │ ...
   │ Coverage of lines 72.5% is below the threshold of 80%
```

The exit code is `1`. Without `--coverage` thresholds are not checked, so a regular test run is not slowed down.

Well covered files hide a poorly covered one in the total: an extension can keep 85% of its lines covered while a new file in it is not covered at all. To make each file meet the same thresholds, add `perFile: true`:

```js
tests: {
	coverage: {
		lines: 80,
		perFile: true,
	},
},
```

Then both the total and each file of the report are checked, a file at 0% that no test imports included. Below the table come the files under a threshold and the metrics they lack; the first five by path, the rest as a count:

```
 ✗ Unit tests (coverage below threshold)
   │ ...
   │ 7 files below the coverage threshold:
   │   src/format.ts       lines 62.5% < 80%
   │   src/untested.ts     lines 0% < 80%
   │   ...
   │   … 2 more
```

In a module report (`chef test module <module> --coverage`) each extension in the report is checked against the thresholds of its own `bundle.config.js`, with `perFile` when it is set there. An extension without thresholds is not checked, and a module has no thresholds config of its own. A shortfall names the extension; the exit code and the error are the same as for an extension:

```
   │ Coverage of lines in ui.bbcode.parser 64.2% is below the threshold of 80%
   │ 1 file of ui.bbcode.parser below the coverage threshold:
   │   bbcode/parser/src/untested.ts  lines 0% < 80%
```

#### Excluding code from coverage

A comment leaves code the tests are not meant to run out of the count. Usually it is a guard branch: it fires only when the calling code is wrong, and without the comment a threshold of 100% can't be met.

| Comment | What it leaves out |
|---------|--------------------|
| `/* v8 ignore next */` | The next line |
| `/* v8 ignore next 3 */` | The next three lines, any number works |
| `/* v8 ignore start */` … `/* v8 ignore stop */` | Everything between the comments |

A line comment works as well: `// v8 ignore next`.

```ts
export function describeKind(kind: string): string
{
	switch (kind)
	{
		case 'first':
			return 'First';
		/* v8 ignore next 2 */
		default:
			throw new Error(`Unknown kind: ${kind}`);
	}
}
```

Lines, branches and functions left out are not counted at all: they are not in the `Uncovered lines` column, in the total, or in the threshold check.

The comment has to cover the whole branch: a `default` branch starts at the `default:` label, an `else` branch starts at the word `else` and ends at its closing brace. With `/* v8 ignore next */` above the `throw` alone, the line is left out but the `default` branch stays uncovered. That is why `next 2` in the example sits above `default:`; for a long branch `start` and `stop` are easier.

The comments work in TypeScript and JavaScript sources, Flow included, for unit and e2e tests and in a module report. chef reads them in the source from the source map, not in the bundle, so they work even when the build strips comments from the bundle. `istanbul ignore` comments are not supported.

#### Limitations

- Coverage is measured in Chromium only: Firefox and WebKit have no API for it. Tests run in them as usual, and when the run has no Chromium at all, chef warns and suggests `--project chromium`.
- Tests run slower under coverage: the browser counts every block of code that runs. How much slower depends on the tests; tests with long loops show it most.
- `--list` does not measure coverage.

With `--reporter json` the total and the files come in the `coverage` field of the unit or e2e part, the total of both in the `coverage` field next to them (see the [response format](./json/response-format#test)), and a shortfall comes as a `CF.COVERAGE_BELOW_THRESHOLD` error: one for each metric of the total and, with `perFile`, of each file below a threshold. With `--reporter teamcity` the table is printed after the test results.

### Browsers

Without `--project`, tests follow the projects of `playwright.config.ts`:

- e2e: every project of the config. Browsers run one after another, each in a Playwright process of its own: the projects of one browser run together, so their `dependencies` and `teardown` run once. With no projects in the config, Playwright runs its default project;
- unit: in the browsers of those projects. With no projects in the config: in the browser of the config's `use`, and in Chromium, Firefox and WebKit when it sets none.

chef finds a project's browser the way Playwright does: the project's `use` is laid over the config's `use`, then `browserName` is taken, then `defaultBrowserType` (set by `devices[...]`). So a `browserName` in the config's `use` overrides the project's `devices[...]`. When neither is set, the project name is the browser if it is `chromium`, `firefox` or `webkit`. In e2e, Playwright runs a project with none of these in Chromium.

For e2e `--project` takes a Playwright project name, for unit a browser. A project with `default: false` (Playwright 1.64+) is skipped in both unit and e2e tests: it runs only when you choose it explicitly:

```ts
// playwright.config.ts
export default defineConfig({
	projects: [
		{ name: 'chromium', use: { defaultBrowserType: 'chromium' } },
		{ name: 'webkit', use: { defaultBrowserType: 'webkit' }, default: false },
	],
});
```

```bash
chef test vendor.my-extension                    # Chromium only
chef test vendor.my-extension --project webkit   # WebKit
```

When every project has `default: false`, unit tests are skipped without `--project` (`Unit tests (no browser projects)`), and Playwright ends the e2e run with `No tests found`.

### Playwright arguments

chef has its own options and deliberately does not mirror the whole Playwright CLI. Anything chef does not claim as its own goes to the runner verbatim:

```bash
# Update reference snapshots
chef test e2e vendor.my-extension --update-snapshots

# Run a test several times in a row (hunting flakes)
chef test e2e vendor.my-extension --repeat-each=3 --workers=1

# Collect a trace to investigate a failing test
chef test e2e vendor.my-extension --trace=on
```

The common ones are listed in `chef test e2e --help`, but that list is not exhaustive: every Playwright option works, including one added in a fresh runner release — no chef update needed.

Options are passed with every reporter (`default`, `json`, `teamcity`) and for `chef test module`. This applies to e2e tests — unit tests have no separate runner process to pass options to: `chef test unit` says so explicitly, and without a subcommand (`chef test vendor.my-extension`) the options apply to the e2e part of the run.

chef keeps the options that drive chef itself: `--watch`, `--path`, `--console`, `--list`, `--coverage`, `--video`, `--reporter`, `--cdp-port`, plus `--headed`, `--debug`, `--grep` and `--project`, which chef translates into runner arguments of its own. Everything else belongs to Playwright.

A typo in an option name is caught by the runner, usually with a suggestion:

```
error: unknown option '--headles'
(Did you mean --headed?)
```

Forwarded arguments are appended last, so on a conflict yours win over what chef set.

### Recording videos

The Playwright CLI has no video option, so the chef option `--video` turns video on. There is no need to edit `playwright.config.ts` for it:

```bash
# Videos of failed tests
chef test e2e vendor.my-extension --video

# A video of every test
chef test e2e vendor.my-extension --video on

# No videos, even when the config records them
chef test e2e vendor.my-extension --video off
```

The value is a Playwright video mode: `off`, `on`, `retain-on-failure`, `on-first-retry`, `on-all-retries`, `retain-on-first-failure`, `retain-on-failure-and-retries`. Without a value `--video` means `retain-on-failure`: only the videos of failed tests are kept. chef rejects an unknown mode before running the tests, and with `--reporter json` returns the error `CF2001`. Put `--video` without a value after the extension names, or give the mode with `=` (`--video=on`). Otherwise the next argument becomes the mode: chef rejects `--video vendor.my-extension` as an unknown mode.

The mode overrides `video` in the `use` of the config and in the `use` of every project. When the config sets video as an object, its size and other settings are kept. For the run chef puts a config of its own, `.playwright-video-*.config.ts`, next to the project's config: it imports the project's config and sets the mode. chef deletes the file after the run, Ctrl+C included. A config given with `--config` is handled the same way.

Playwright saves a video as `video.webm` in the test's folder inside `test-results`. chef prints the paths to the videos of failed tests in the summary, next to screenshots and traces. With `--reporter json` the paths are in the `attachments` of the test's result in each browser, and with `--video on` passed tests have them too. The `--reporter teamcity` output has no video paths.

`--video` applies to `chef test e2e`, `chef test module` and the e2e part of `chef test` without a subcommand. `chef test unit --video` fails: chef runs unit tests itself, without the Playwright runner. With `--list` no test runs, so the option has no effect.

### Calling Playwright directly

If you need to run Playwright by hand, bypassing chef, use the **project** binary:

```bash
./node_modules/.bin/playwright test <spec>
```

The binary shipped with chef won't do: `@playwright/test` then loads twice — once from chef's tree, once from the project's — and the run fails with:

```
Playwright Test did not expect test.describe() to be called here
You have two different versions of @playwright/test
```

`chef test` itself never hits this trap — it always starts the runner from the project root. If the Playwright versions in the project and in chef have drifted apart, an e2e run prints a warning showing both versions and the reminder to use the project binary.

## Bulk Runs

`chef test` without arguments or with a glob pattern (`im.v2.**`) walks through every matching extension. Extensions without tests are skipped silently — only those with tests or problems show up in the output.

Browser console output is hidden by default to keep bulk reports clean. Add `--console` if you need it:

```bash
chef test im.v2.** --console
```

### Task Statuses

Chef shows the failure reason inline next to each extension:

| Status | Meaning |
|--------|---------|
| `✓ Unit tests` | All tests passed |
| `✗ Unit tests (3 failed)` | Some tests failed, the number is how many |
| `✗ Unit tests (build failed)` | Code shared by every test file did not build — usually the extension's sources. A broken test file fails only itself (see [Broken test file](#broken-test-file)) |
| `✗ Unit tests (crashed before any tests ran)` | Crashed before the first `it` — usually a setup error |
| `⚠ Unit tests (no tests collected)` | Files exist but Mocha found no `it` (empty `describe`, `.skip`) |
| `— Unit tests (no test files)` | No `*.test.{ts,js}` in the `test/unit/` (or `test/`) directory |
| `— E2E tests (no test files)` | Same for e2e |

An extension or module with no tests is marked `skipped` (not `passed`) — counted separately in the summary.

### Final Summary

After the run chef prints an aggregated report:

- **Failed Tests (N)** — all failed tests with stack traces and code frames, grouped by extension. For e2e, paths to Playwright artifacts (screenshot, video, trace) are printed alongside, grouped by browser — ready to open in your editor.
- **Errors (N)** — build errors and runtime crashes, one line per cause.
- **Issues** — list of extensions with error/warning counts.
- **Extensions / Tests / Time** — totals: how many extensions and tests passed, failed or were skipped, how long it took. The **Tests** line flags flaky tests (passed after a retry) as a separate count. For `chef test module` the line is labeled **Modules**.

## Tips

### Test Isolation

Each test should be independent. Use `beforeEach`/`afterEach` for setup and cleanup:

```ts
describe('TodoList', () => {
  let list: TodoList;

  beforeEach(() => {
    list = new TodoList();
  });

  afterEach(() => {
    list.destroy();
  });

  it('should add item', () => {
    list.add('Buy milk');
    assert.equal(list.getCount(), 1);
  });

  it('should start empty', () => {
    assert.equal(list.getCount(), 0);
  });
});
```

### Test Organization

Group tests by functionality:

```ts
describe('UserService', () => {
  describe('create', () => {
    it('should create user with valid data', () => { /* ... */ });
    it('should throw on duplicate email', () => { /* ... */ });
  });

  describe('update', () => {
    it('should update user name', () => { /* ... */ });
    it('should not allow empty name', () => { /* ... */ });
  });

  describe('delete', () => {
    it('should soft delete user', () => { /* ... */ });
  });
});
```
