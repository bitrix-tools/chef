# Response format

`--reporter json` uses **two response shapes** depending on the nature of the command.

## Shared: metadata and `error`

Every response starts with the same set of fields:

```jsonc
{
  "chefVersion": "1.10.0",   // chef version
  "cwd": "/path/to/project", // working directory the command was run from
  "success": true,           // overall success
  "command": "build"         // 'build' | 'lint' | 'test' | 'test.coverage' | 'typecheck' | 'diag.<sub>'
}
```

`error` appears at the root **only** on a catastrophic failure that prevents the command from getting started (e.g. `cwd` doesn't exist, project root not detected, conflicting options):

```jsonc
{
  "success": false,
  "error": {
    "code": "CF5001",
    "message": "Working directory does not exist: /nope"
  },
  ...
}
```

If the command did get to actual work and failed on a specific extension, the root `error` is absent and per-extension errors land in `extensions[].errors[]`.

## Shape 1: operations (`build`, `lint`, `test`, `typecheck`)

```ts
type JsonOperationResult<TDetails, TSummaryExtras = {}> = {
  chefVersion: string;
  cwd: string;
  success: boolean;
  command: string;
  extensions: JsonExtensionResult<TDetails>[];
  notFound: { name: string; reason: string }[];
  summary: JsonSummary & TSummaryExtras;
  error?: JsonErrorPayload;
};
```

- `extensions[]` — per-extension results.
- `notFound[]` — names/patterns that didn't resolve to an existing extension. Doesn't make `success: false` on its own — let your consumer decide.
- `summary` — totals across extensions. `total/passed/failed` count extensions. Aggregates over inner units (tests, lint messages) live in command-specific summary fields.

### `JsonExtensionResult<TDetails>`

```ts
type JsonExtensionResult<TDetails> = {
  name: string;
  path: string;          // absolute path
  success: boolean;
  durationMs: number;
  details: TDetails;     // command-specific — see below
  errors: JsonErrorPayload[];
  warnings: JsonErrorPayload[];
};
```

### `JsonSummary`

```ts
type JsonSummary = {
  total: number;       // total extensions
  passed: number;
  failed: number;
  durationMs: number;
  errorCount: number;  // sum across extensions[].errors
  warningCount: number;
};
```

Command-specific extras:

| Command     | Extra summary fields                                                      |
|-------------|---------------------------------------------------------------------------|
| `build`     | —                                                                         |
| `lint`      | `fixedCount`                                                              |
| `test`      | `tests: { total, passed, failed, skipped, flaky }` — totals across actual tests |
| `typecheck` | `skippedCount` — extensions skipped as non-TypeScript                     |

### `JsonErrorPayload`

```ts
type JsonErrorPayload = {
  code: string;          // CF code or linter rule id
  message: string;       // text without the plugin name and the path with position: those are in file, line, column
  file?: string;         // absolute path when location is known
  line?: number;
  column?: number;
  frame?: string;        // source snippet with the line marked — for build/typecheck/test
};
```

### `details` per command

#### `build`

```ts
type BuildDetails = {
  bundles: { file: string; size: number }[];  // file is relative to extensions[].path
  dependencies: string[];
  inlined: string[];  // extensions from inline whose code is bundled in
  standalone: boolean;
};
```

Example:

```jsonc
{
  "name": "ui.buttons",
  "path": "/Users/.../ui/install/js/ui/buttons",
  "success": true,
  "durationMs": 3295,
  "details": {
    "bundles": [
      { "file": "ui.buttons.bundle.js", "size": 92007 },
      { "file": "ui.buttons.bundle.css", "size": 91087 }
    ],
    "dependencies": ["main.core", "ui.cnt"],
    "inlined": [],
    "standalone": false
  },
  "errors": [],
  "warnings": [
    {
      "code": "CF1006",
      "message": "Circular dependency: src/index.js -> src/base-button.js -> src/index.js"
    }
  ]
}
```

#### `lint`

```ts
type LintDetails = {
  errorCount: number;
  warningCount: number;
  fixedCount: number;
  skipped: boolean;
  skipReason?: string;
};
```

Linter messages live in `errors[]` and `warnings[]` of the extension. Group them by file yourself (`jq 'group_by(.file)'`).

#### `typecheck`

```ts
type TypecheckDetails = {
  skipped: boolean;       // true for non-TS extensions
  skipReason?: string;
  errorCount: number;
};
```

TS errors are in `errors[]` of the extension, with a `frame` field (source snippet).

#### `test`

```ts
type TestDetails = {
  unit: TestKindDetails;
  e2e: TestKindDetails;
  coverage?: CoverageReport;      // with --coverage of an extension with unit and e2e tests: the total of both kinds, the thresholds are checked against it
};

type TestKindDetails = {
  ran: boolean;
  listed?: boolean;        // true — tests were only listed (--list), not run
  skipReason?: string;
  durationMs: number;
  browsers: string[];      // 'chromium', 'firefox', 'webkit' — actual names
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;           // part of passed: passed only on a retry (--retries)
  total: number;
  tests: TestEntry[];
  consoleLogs: { type: string; text: string }[];
  runErrors: JsonErrorPayload[];  // run errors not tied to a test: broken config, a spec that won't compile
  coverage?: CoverageReport;      // with --coverage: coverage of the source by this kind of tests; absent when the run had no Chromium
};

type CoverageReport = {
  summary: CoverageSummary;                         // extension total (for a module: the extensions loaded)
  files: {
    file: string;                                   // path from the extension root: 'src/parser.ts' (for a module: from install/js/<module>/)
    summary: CoverageSummary;
    uncoveredLines: string;                         // uncovered lines as ranges: '11-13,23'
  }[];
  outputDirectory: string;                          // where lcov.info, cobertura-coverage.xml, index.html are
  thresholds: Partial<Record<'statements' | 'branches' | 'functions' | 'lines', number>>;  // thresholds from bundle.config, without perFile; {} when none is set, and for a module
  shortfalls: {                                     // metrics below the bundle.config threshold
    metric: string;
    actual: number;
    expected: number;
    file?: string;                                  // a file below the threshold (perFile), path as in files; absent for the total
    extension?: string;                             // for a module: the extension whose thresholds were checked
  }[];
  warnings: string[];                               // what the report left out and why: another build on the stand, no source map
};

type CoverageSummary = Record<'statements' | 'branches' | 'functions' | 'lines', {
  covered: number;
  total: number;
  pct: number;                                      // percent, rounded down to hundredths; 100 when total is 0
}>;

type TestEntry = {
  suite: string[];                                  // suite path (describe/context chain)
  title: string;
  status: 'passed' | 'failed' | 'skipped' | 'listed';
  results: Record<string, BrowserTestResult>;       // key = browser name
};

type BrowserTestResult = {
  status: 'passed' | 'failed' | 'skipped' | 'listed';
  durationMs?: number;
  failure?: TestFailure;
  retries?: number;                                 // retries it took; > 0 on a passed test means it is flaky
  attachments?: { name: string; contentType: string; path: string }[];  // screenshots, video, trace
  skipped?: boolean;                                // on a listed test (--list): it will be skipped
  skipReason?: string;                              // on a skipped e2e test, or a listed one that will be: the reason from test.skip('reason')
};

type TestFailure = {
  message: string;
  file?: string;
  line?: number;
  column?: number;
  frame?: string;                                   // source snippet with a pointer
  diff?: { actual: unknown; expected: unknown };    // for assert.deepEqual etc.
};
```

By default unit tests run in **all** browsers configured in `playwright.config.ts`, except projects with `default: false`. Use `--project chromium` to narrow to one.

Retries are counted by the final attempt: a test that passed on a retry counts in both `passed` and `flaky`, one that failed every attempt counts in `failed`. Retries come from `retries` in `playwright.config.ts` or the `--retries` option.

`skipReason` in `BrowserTestResult` is the reason an e2e test was skipped, as passed to `test.skip('reason')`, `test.skip(condition, 'reason')` or `test.fixme(...)`, including in a `describe` block. It is kept per browser: a conditional skip may apply to one browser only. The field is absent when no reason was given, and for unit tests — Mocha's `it.skip` and `this.skip()` take no reason.

With `--list` the tests do not run: each browser has `status: 'listed'`, and a test that will be skipped gets `skipped: true` and, when the reason is known before the run, `skipReason`. Only skips Playwright works out while loading the file are known: `test.skip('title', ...)` and `test.fixme(...)` (without a reason), `test.skip(condition, 'reason')` in a `describe` body. A call in the test body and `test.skip(({ browserName }) => ..., 'reason')` act only when the test runs, so such a test has no `skipped` in the list. In unit tests `it.skip` and `describe.skip` set `skipped: true`, with no reason. See [listing without running](../testing#listing-without-running).

For each failed test a record lands in `extensions[].errors[]` with `frame`/`file`/`line`/`column` — without a full stack trace.

When both kinds of tests run with `--coverage`, `coverage` of the unit and e2e parts comes without thresholds (`thresholds: {}`, `shortfalls: []`), and a shortfall of the total comes as `CF.COVERAGE_BELOW_THRESHOLD` errors in `errors[]`. When one kind measured no coverage, the total is that of the other.

#### `test.coverage`

A coverage report without running the tests: `chef test coverage <extension> --reporter json` (see [report without a run](../testing#report-without-running-the-tests)).

```ts
type TestCoverageDetails = {
  unit?: SavedKindCoverage;       // the last coverage of unit tests; absent when none is saved
  e2e?: SavedKindCoverage;        // the last coverage of e2e tests; absent when none is saved
  coverage?: CoverageReport;      // the total, when both kinds are saved
};

type SavedKindCoverage = {
  measuredAt: string;             // when it was measured, ISO 8601
  coverage: CoverageReport;       // with thresholds only when one kind is saved
};
```

An extension named exactly with no saved coverage comes with `success: false` and a `CF.COVERAGE_DATA_NOT_FOUND` error; one found by a pattern or under `--path` is left out. When no extension has saved coverage, the `CF.COVERAGE_DATA_NOT_FOUND` error comes in the root `error`. A shortfall comes as `CF.COVERAGE_BELOW_THRESHOLD` errors, source changed after the coverage was measured as a `CF.COVERAGE_DATA_OUTDATED` warning in `warnings[]`.

## Shape 2: reports (`diag.*`)

```ts
type JsonReportResult<TData> = {
  chefVersion: string;
  cwd: string;
  success: boolean;
  command: string;             // 'diag.top-used', 'diag.circular-deps', ...
  data: TData;                 // see table below
  durationMs: number;
  error?: JsonErrorPayload;
};
```

There's no `extensions[]` — instead a single `data` block carries the subcommand-specific shape.

| Command                       | `data`                                                                                |
|-------------------------------|---------------------------------------------------------------------------------------|
| `diag top-used`               | `{ scanned, results: { name, dependents }[] }`                                        |
| `diag top-deps`               | `{ scanned, results: { name, directDeps }[] }`                                        |
| `diag top-deps-tree`          | `{ scanned, results: { name, treeSize }[] }`                                          |
| `diag top-bundle-size`        | `{ scanned, sortBy, results: { name, js, css, assets, total }[] }`                    |
| `diag top-total-size`         | `{ scanned, sortBy, results: { name, ownTotal, total, directDeps, treeDeps }[] }`     |
| `diag unused-deps`            | `{ scanned, results: { name, unused: string[] }[] }`                                  |
| `diag unused`                 | `{ scanned, results: { name }[] }`                                                    |
| `diag circular-deps`          | `{ scanned, results: { name, cycles: string[][] }[] }`                                |
| `diag circular-imports`       | `{ scanned, results: { name, cycles: string[][] }[] }`                                |
| `diag find-usages`            | `{ extension, summary: { totalUsages, totalFiles, totalModules, byType, imports[], namespaces[], inheritance[], topModules[], locationsByType }, usages: { type, file, line, content, details? }[] }` |
| `diag find-loaders`           | `{ extension, totalLoaders, totalFiles, totalModules, byType, loaders: { type, file, line, content }[] }` |
| `diag deps-tree`              | tagged union by `mode`: `'tree' \| 'flat' \| 'why' \| 'not-found'`                    |
| `diag bundle-size`            | `{ extension, own, dependencies?, total? }` or `{ extension, notFound: true }`        |
| `diag config`                 | tagged union by `mode`: `'match' \| 'except' \| 'missing'`                            |

For exact field shapes see TypeScript definitions in `src/reporters/json/diag.ts`.
