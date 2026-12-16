# Error Codes

During build, testing and other operations, Chef reports errors and warnings with diagnostic codes in the `CFxxxx` format:

```
✗ ui.my-extension
  [CF1002] Unexpected token (3:5)

  > 3 | const x = {;
      |            ^
```

The code helps you quickly identify the nature of the problem and find a solution.

## Categories

| Range | Category | Description |
|-------|----------|-------------|
| `CF1xxx` | Build | Errors and warnings during extension build |
| `CF2xxx` | Config | Configuration file errors |
| `CF3xxx` | Testing | Problems when running tests |
| `CF5xxx` | Environment | Environment and CLI errors |
| `CF9xxx` | Internal | Chef internal errors |

## CF1xxx — Build {#build}

### CF1001 — TypeScript Type Error {#CF1001}

TypeScript detected a type mismatch in the code.

```
✗ ui.my-extension
  [CF1001] TS2322: Type 'string' is not assignable to type 'number'.

  src/index.ts:5:7
```

**How to fix:**

Open the file at the specified line. The original TS error code is included in the message (e.g., `TS2322`) — look it up in the [TypeScript documentation](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html).

Common cases:
- `TS2322` — incompatible types in assignment
- `TS2307` — module not found. Check that the extension exists and aliases are up to date (`chef init build`)
- `TS2345` — wrong argument type passed to a function

### CF1002 — Syntax Error {#CF1002}

JavaScript, TypeScript or CSS parsing error.

```
✗ ui.my-extension
  [CF1002] Unexpected token (3:5)

  > 3 | const x = {;
      |            ^
```

**How to fix:**

Open the file at the specified line and column. Common causes:
- Unclosed bracket, quote, or template string
- Missing comma or semicolon
- Invalid CSS syntax (unclosed block, selector error)

### CF1003 — Minification Error {#CF1003}

Failed to minify the bundle during production build.

**How to fix:**

Usually indicates code that was parsed successfully but contains constructs not supported by the minifier. Try building without `--production` — if the dev build succeeds, the issue is specifically with minification. Report the error to Chef developers.

### CF1004 — Concat File Not Found {#CF1004}

A file specified in the `concat` option of `bundle.config` does not exist.

```
⚠ ui.my-extension
  [CF1004] JS file not found: './src/legacy/utils.js'
```

**How to fix:**

Check the paths in the `concat` section of your `bundle.config`:

```ts
export default {
  input: 'src/index.ts',
  output: 'dist/index.bundle.js',
  concat: {
    js: [
      './src/legacy/utils.js',  // ← verify this file exists
      './dist/index.bundle.js',
    ],
  },
};
```

### CF1005 — Concat File Read Error {#CF1005}

A file from `concat` exists but cannot be read.

**How to fix:**

Check file permissions. Make sure the file is not corrupted and has a valid encoding.

### CF1006 — Circular Dependency {#CF1006}

Two or more modules import each other, forming a cycle.

```
⚠ ui.my-extension
  [CF1006] Circular dependency: src/a.ts → src/b.ts → src/a.ts
```

**How to fix:**

Circular dependencies can lead to `undefined` values on import. Options:
- **Extract shared code** into a separate module that both files import
- **Merge the modules** if they are tightly coupled
- **Use lazy imports** (`import()`) in one of the modules

::: tip
If the circular dependency doesn't cause runtime issues, the warning can be ignored. However, it's recommended to eliminate cycles for predictability.
:::

### CF1007 — Missing Export {#CF1007}

The imported name is not exported by the specified module.

```
✗ ui.my-extension
  [CF1007] 'formatDate' is not exported by 'src/utils.ts', imported by 'src/index.ts'
```

**How to fix:**

- Check that the name is spelled correctly (case-sensitive)
- Verify the function/class/variable is actually exported (`export`)
- If the name was renamed — update the import
- **If importing a TypeScript type** — use `import type`. Without `type`, the bundler looks for a runtime export that doesn't exist:

```ts
// ✗ Error: 'UserOptions' is not exported
import { UserOptions } from './types';

// ✓ Correct
import type { UserOptions } from './types';
```

### CF1008 — this Rewritten to undefined {#CF1008}

Usage of `this` at the top level of a module. When building in module format, top-level `this` is replaced with `undefined`.

**How to fix:**

- Replace `this` with `globalThis` or `window` if you need the global object
- If `this` is used inside a class or function — this is a false positive, safe to ignore

### CF1009 — Use of eval {#CF1009}

The code contains an `eval()` call.

**How to fix:**

`eval()` in a module context behaves differently than in regular scripts. Where possible, replace with alternatives (`new Function()`, `JSON.parse`, etc.).

::: warning
`eval()` is a serious security vulnerability. Avoid using it in production code.
:::

### CF1010 — Missing Global Variable Name {#CF1010}

No name specified for the global variable in IIFE format.

**How to fix:**

Add `namespace` to `bundle.config`:

```ts
export default {
  input: 'src/index.ts',
  output: 'dist/index.bundle.js',
  namespace: 'BX.MyExtension',
};
```

### CF1011 — Unused External Import {#CF1011}

A value imported from an external dependency is not used in the code.

**How to fix:**

Remove the unused import. If the import is needed for side effects, use `import 'module'` without destructuring.

### CF1012 — Unresolved Import {#CF1012}

The module specified in `import` was not found.

**How to fix:**

- Check the path is correct (relative paths must start with `./` or `../`)
- For npm packages — install the package (`npm install`)
- For Bitrix extensions — make sure the extension exists and is accessible

### CF1013 — Missing Name for IIFE Export {#CF1013}

The extension exports values but no name is specified for the IIFE wrapper.

**How to fix:**

Same as [CF1010](#CF1010) — specify `namespace` in `bundle.config`.

### CF1014 — Plugin Warning {#CF1014}

A general warning from one of the build plugins.

**How to fix:**

Read the warning text — it contains problem details. Usually a non-critical situation that doesn't require immediate action.

### CF1016 — Extension Cannot Be Inlined {#CF1016}

An extension from the [`inline`](/en/config/bundle-config#inlining-extensions) option is imported, but it has no sources to bundle: there is no `bundle.config` or entry point — only a `.d.ts` declaration file.

```
  [CF1016] Cannot inline "ui.legacy": the extension has no source to bundle (bundle.config with a JS, TS or CSS input)
```

**How to fix:**

- Check the extension name in `inline`
- If the extension has only a built bundle, remove it from `inline` — it will be loaded as an external dependency

### CF1017 — Inlined Extension Is Loaded Again {#CF1017}

An extension is bundled in through [`inline`](/en/config/bundle-config#inlining-extensions), but another dependency still loads it on the page through its `rel`. The code runs twice: classes from different copies fail `instanceof` checks, and registries, event subscriptions and caches are not shared.

```
  [CF1017] "ui.buttons" is inlined, but is also loaded through ui.forms → ui.buttons
```

**How to fix:**

- Remove the extension from `inline` if the dependency in the chain is needed
- Or inline the dependency that loads it as well

### CF1099 — Unknown Build Warning {#CF1099}

A Rollup warning that doesn't fall into any of the categories above.

**How to fix:**

Read the warning text. If the issue is unclear, report it to Chef developers with the full warning text.

## CF2xxx — Config {#config}

### CF2001 — Option Denied by Project Config {#CF2001}

A setting in `bundle.config` is denied by the project's `chef.config`. With the `deny.targets` rule the message lists the own targets found for the extension: an option in `bundle.config`, a browserslist file inside the project or an environment variable.

**How to fix:**

Check `chef.config.ts` in the project root — the project administrator has restricted allowed values. Contact the person responsible for the project configuration.

### CF2002 — Invalid Config Value {#CF2002}

A value in `bundle.config` has an incorrect type or format.

**How to fix:**

Refer to the [bundle.config documentation](/en/config/bundle-config). Common mistakes:
- `output` — string instead of object
- `concat` — wrong structure (expected `{ js: [...], css: [...] }`)
- `targets` — number instead of string

### CF2003 — Playwright Config Not Found {#CF2003}

`playwright.config.ts` was not found in the project.

**How to fix:**

Initialize the test environment:

```bash
chef init tests
```

See the [Testing](/en/guide/testing) section for details.

### CF2004 — Entry Point Not Set {#CF2004}

The `input` parameter is missing from `bundle.config`.

**How to fix:**

Add `input` to `bundle.config`:

```ts
export default {
  input: 'src/index.ts',
  output: 'dist/index.bundle.js',
};
```

### CF2007 — Invalid Browser Targets {#CF2007}

browserslist could not read the browser targets of the extension. The message names where the targets come from and the reason:

```
  [CF2007] Cannot read the browserslist config of ui/install/js/ui/buttons: `.browserlistrc` instead of `.browserslistrc` in /…/ui/install/js/ui/buttons
  [CF2007] Invalid browser targets in ui/install/js/ui/buttons/.browserslistrc: Unknown browser chromium
```

Common causes:
- a typo in the file name: `.browserlistrc` or `browserlist` instead of `.browserslistrc` or `browserslist`;
- two configs in one directory: `.browserslistrc` and `browserslist`, or the `browserslist` key in `package.json`;
- an unknown browser or a wrong query in `.browserslistrc`, `targets` in `bundle.config`, `enforce.targets` or `defaults.targets` in `chef.config`, or the `BROWSERSLIST` environment variable.

**How to fix:**

- Rename the config file or remove the extra one
- Fix the query — check it with `npx browserslist "<query>"`

## CF3xxx — Testing {#test}

### CF3001 — Unknown Browser Type {#CF3001}

An unsupported browser was specified in the `--project` option.

**How to fix:**

Available browsers: `chromium`, `firefox`, `webkit`.

```bash
chef test main.core --project chromium firefox
```

### CF3002 — No E2E Tests Found {#CF3002}

No E2E test files were found in the extension.

**How to fix:**

Create test files in the `tests/e2e/` directory of the extension. Files must match the `*.test.ts` or `*.spec.ts` pattern.

### CF3003 — Playwright Error {#CF3003}

Playwright exited with an error when running tests.

**How to fix:**

- Make sure Playwright is installed (`npx playwright install`)
- Check the configuration in `playwright.config.ts`
- Run tests with `--headed` for visual debugging:

```bash
chef test main.core --headed
```

### CF3006 — Unit Tests Stopped Responding {#CF3006}

The unit-test page reported no results for 5 minutes, and the run was stopped. The results received before that stay in the report, and the message names the result the run stalled after.

Mocha stopped running tests: an exception escaped into the runner itself (for example, into the page's reporter), or a test with its timeout turned off (`this.timeout(0)`) never ended.

**How to fix:**

- Find the test that comes after the one named in the message and check that it ends
- Don't turn a test's timeout off — set a finite one: `this.timeout(30000)`
- Open the page in a browser and see where the run stops:

```bash
chef test main.core --headed
```

### CF3011 — Coverage Below Threshold {#CF3011}

A run with `--coverage` measured coverage below a threshold from `tests.coverage` in `bundle.config`. The tests themselves may have passed.

**How to fix:**

- Open the report `test-results/coverage/index.html` next to the tests (`tests/unit/` or `tests/e2e/`) and add tests for the uncovered code
- Or revise the threshold in `bundle.config.js` if it is set too high

When both unit and e2e tests run, the threshold is checked against their total: its report is in `tests/test-results/coverage/index.html`.

See [Code coverage](/en/guide/testing#code-coverage) for details.

### CF3012 — No Saved Coverage {#CF3012}

`chef test coverage` builds a report from the coverage runs with `--coverage` save, and the extension has none: its tests never ran with `--coverage`, or the saved coverage was removed with `tests/test-results/`.

**How to fix:**

Run the tests with coverage, then ask for the report again:

```bash
chef test vendor.my-extension --coverage
chef test coverage vendor.my-extension
```

### CF3013 — Coverage Measured Before the Source Changed {#CF3013}

A warning of `chef test coverage`: the extension's source changed after the coverage was measured, so the lines of the report may not match the current code.

**How to fix:**

Run the tests of that kind with `--coverage` again — the warning names the command.

See [Report without running the tests](/en/guide/testing#report-without-running-the-tests) for details.

## CF5xxx — Environment {#environment}

### CF5001 — Directory Outside Project Root {#CF5001}

The specified directory is outside the project root.

**How to fix:**

Make sure you're running Chef from within the project directory or specifying a path inside the project:

```bash
cd /path/to/project
chef build ui.buttons
```

### CF5006 — Unsupported Node.js Version {#CF5006}

Chef checks the Node.js version on start.

- Below Node.js 22.12 chef does not start: it prints an error and exits with code 1.
- When the version is not among the supported ones (22.22.2+, 24.15+ or 26+), chef prints a warning to stderr and goes on. Some dependencies only target the supported versions, so chef may fail in an unexpected place.

```
[CF5006] chef needs Node.js 22.12.0 or newer, but runs on v22.9.0. Supported versions: ^22.22.2 || ^24.15.0 || >=26.0.0. Update Node.js.
[CF5006] Node.js v24.3.0 is not supported by chef and it may fail. Supported versions: ^22.22.2 || ^24.15.0 || >=26.0.0. Update Node.js.
```

**How to fix:**

Update Node.js to a supported version and check it with `node --version`.

## CF9xxx — Internal Errors {#internal}

Errors with `CF9xxx` codes indicate internal Chef problems. They are not caused by your code.

### CF9001 — Package Read Error {#CF9001}

Failed to read or parse extension metadata.

### CF9002 — Uncaught Exception {#CF9002}

Unhandled error during task execution.

### CF9003 — File Conversion Failed {#CF9003}

Failed to convert a file during Flow → TypeScript migration.

### CF9004 — Alias Generation Error {#CF9004}

Failed to generate TypeScript aliases during `chef init build`.

### CF9005 — Unexpected Build Error {#CF9005}

Unexpected error during the build process.

## CHEF_* — Extended Diagnostics {#chef}

Additional warnings without a numeric code. Each message pinpoints a specific source line and ships with a ready-to-apply fix recipe.

### CHEF_DTS — .d.ts Type Inlining {#CHEF_DTS}

The public `.d.ts` of your extension contains the expanded shape of a type from a sibling extension instead of a reference to the original symbol. Full breakdown and per-idiom recipes are on the [.d.ts Type Inlining](/en/guide/dts-inlining) page.

---

**If you get a CF9xxx error** — this is a Chef bug. Please [create an issue](https://github.com/bitrix-tools/chef/issues) with the full error text and reproduction steps.
