# chef {{version}} — guide for AI coding agents

chef (`@bitrix/chef`) builds, type-checks, lints and tests Bitrix JS extensions. This guide is printed by the installed chef and describes what this version can do. Project conventions — which options to use, what to agree on before a change — come from the project's own instructions and its `chef.config`.

## Concepts

- **Extension** — a directory with `bundle.config.ts` (or `.js`) under a module's `install/js/` or under `local/js/`. Its name is the path after `js/` joined with dots: `ui/install/js/ui/buttons/` → `ui.buttons`.
- **Other buildable directories** — component templates, activities, site templates: any directory with `bundle.config.*` or a legacy `script.es6.js`. They have no name and are addressed by path: `-p <path>`.
- **Sources and output** — sources live in `src/` (or `script.es6.js`). `chef build` writes bundles (`dist/*.bundle.js`, `*.css`, `*.map`, `script.js`) and `config.php`, regenerating them on every build.
- **Dependencies** — the `rel` list in `config.php` is derived from the imports in `src/`. Extensions listed in `inline` of `bundle.config` are left out of it: the code used from them is bundled in.
- **Namespace** — `namespace` in `config.php` is copied from `bundle.config` on every build; an extension without one gets an empty string. The server takes the namespace of an extension from there, so it is not edited by hand.
- **Project root** — chef finds it by itself (a Bitrix source repository or a project with `local/`), so commands work from anywhere inside it.

## What chef can do

- **Build** — `chef build <name>` or `chef build -p <path>` compiles TypeScript, JavaScript, CSS and Vue sources into bundles and updates `config.php`. TypeScript types are checked during the build. `--production` builds minified bundles.
- **Check types** — `chef typecheck <name>` checks types without writing bundles; `--file` narrows the check to specific files. Only `src/` is checked by default; `--tests` also checks the TypeScript files in `test/` and `tests/` (unit tests with the Mocha, Chai and sinon globals, `e2e/` with the Node types), `--tests-only` checks the tests without `src/`, and a test file named in `--file` is checked without either. `chef build` never checks tests.
- **Lint** — `chef lint <name>`; `--fix` applies automatic fixes. Lints with oxlint (the project's oxlint config, or the Bitrix24 presets). oxlint lints Flow files through position-preserving copies; a file nothing can parse is reported as a parsing error.
- **Test** — `chef test <name>` runs unit tests (Mocha in a browser) and e2e tests (Playwright); `chef test unit` and `chef test e2e` run one kind, `chef test module` runs module-level scenario tests. `--list` shows tests without running them, `--grep` filters them by name. Without `--project` tests follow the `playwright.config.ts` projects, except projects with `default: false`, which run only when named in `--project`: e2e runs every project, one browser at a time (projects of one browser share a Playwright process); unit tests run in the browsers of the projects. A project's browser follows Playwright: the project's `use` laid over the config's `use`, `browserName` before `defaultBrowserType`, then a project named `chromium`, `firefox` or `webkit`. For e2e `--project` takes Playwright project names, for unit tests browser names. Playwright runner options that chef does not own (workers, retries, repeat-each, update-snapshots and any other) are passed to Playwright for e2e tests in every reporter mode; unit tests reject them. E2E tests need `playwright.config.ts` and `.env.test` (`chef init tests`).
- **Coverage** — `--coverage` measures how much of the source the tests run, in Chromium only, with no change to the tests: a table of the source files coverage is missing in, by path, grouped by extension with the total of each in a module report (lines, branches, functions, statements, uncovered lines; files covered in full fold into one row, the full list is in the HTML report) and report files `lcov.info`, `cobertura-coverage.xml` and `index.html` in `<tests dir>/test-results/coverage/`. `chef test unit <name> --coverage` and `chef test e2e <name> --coverage` count the extension's own source: tests, `dist/`, `node_modules/` and code outside the extension directory are not counted, a source file no test runs counts at 0%. `chef test module <module> --coverage` counts the module's extensions whose bundles the pages loaded; each of them is checked against the thresholds of its own `bundle.config`, one without thresholds is not, and a shortfall names the extension. E2E coverage maps the bundle the stand serves through its source map, so the stand must serve the bundle as built in the repository; otherwise the report lists a warning. `tests.coverage` in `bundle.config` sets minimum percents (`{ lines: 80, branches: 70 }`) for unit and e2e alike: below them the run fails with `CF3011` even when every test passed. With `perFile: true` each file of the report must meet them too, a file no test imports included; the files below are listed under the table, and in JSON each shortfall carries `file` (and `extension` in a module report).
- **Unit + e2e coverage and report without a run** — `chef test <name> --coverage` of an extension with both unit and e2e tests prints the table of each kind, then a `Coverage (unit + e2e)` total of the same form (a line either kind ran counts as covered) with report files in `<tests dir>/test-results/coverage/`; the thresholds, `perFile` included, are checked against the total only, and in JSON the total is `details.coverage` next to `unit` and `e2e`. When one kind measured nothing, the total is that of the other (`Coverage (unit only)`). Each run with `--coverage` saves its V8 coverage to `<tests dir>/test-results/coverage-data/unit.json` or `e2e.json`. `chef test coverage [names...]` (also `--path`, `--reporter json`, command `test.coverage`) rebuilds the reports from the last saved coverage of each kind without running the tests: tables with the time measured, the total when both are saved, thresholds and exit code as in a run. No saved coverage: `CF3012` with the command to measure it; source changed after the measurement: warning `CF3013` naming the command to rerun.
- **Coverage exclusions** — `/* v8 ignore next */`, `/* v8 ignore next N */` and `/* v8 ignore start */` … `/* v8 ignore stop */` in TypeScript, JavaScript and Flow sources leave code out of coverage, for unit and e2e alike: it is not counted in the table, the total or the thresholds. They are read in the source from the source map, so a bundle without comments does not matter; a branch is left out only when the comment covers it whole, starting at `default:` or `else`.
- **Create** — `chef create <name>` scaffolds an extension: `bundle.config`, `config.php`, an entry point in `src/`, unit and e2e test stubs.
- **Path aliases** — `chef aliases` regenerates `aliases.tsconfig.json`, which lets TypeScript resolve imports of other extensions by name.
- **Analyze** — `chef diag` subcommands: dependency trees, where an extension is used from JS (`find-usages`) and loaded from PHP (`find-loaders`), bundle sizes, circular dependencies, unused extensions and dependencies.
- **Browser support** — `chef baseline <feature>` tells whether a web feature works in the project's browser targets; `chef diag baseline` checks extensions for unsupported features.
- **Migrate** — `chef flow-to-ts` converts Flow-typed code to TypeScript.

## Behavior worth knowing

- Without a target (`<name>` or `-p <path>`), `build`, `lint`, `typecheck` and `test` process every extension below the current directory. Extensions are not looked for in `node_modules`, `.git` and linked git worktrees inside it (a folder whose `.git` file points to `…/worktrees/…`); a run started inside a worktree processes that worktree.
- Names accept glob patterns: `*` — one level, `**` — all levels (`'ui.bbcode.*'`). Unquoted patterns are expanded or rejected by the shell.
- Types are checked by the TypeScript 7 bundled with chef, not by the project's `typescript` package: an editor or `npx tsc` running TypeScript 5 or 6 can report different errors, mostly for types taken from JS dependencies.
- A TypeScript build also writes `dist/*.bundle.d.ts`: it adds only the extension namespace to the global scope, holding exactly what the entry exports under the export names (`BX.Main.PopupOptions`); internal types stay private to the file. In TypeScript code, take another extension's types with `import type { … } from '<extension>'`.
- The build's browser-support check (`CF1020`, `CF1022`) skips usages behind feature detection: `if (typeof structuredClone === 'function') { … }`, `Promise.try ? Promise.try(fn) : …`, `'at' in list && list.at(-1)`. A method call is compared with builtin methods only when the object it is called on may be such a builtin: methods of the module's own classes and of objects typed with product types are not checked.
- The browser-support check reads `@mdn/browser-compat-data` and orders versions by the browser's release list (17.10 is newer than 17.9): the newest statement for a stable release counts (a feature only in a `preview` release or behind a flag is unsupported, a partial implementation is supported, a feature removed in a stable release is unsupported even if the minimum target still has it), `≤80` counts as version 80, and a targets range such as `safari 15.2-15.3` counts from its lower bound. `chef baseline <feature>` compares versions the same way and shows `≤80` as is.
- The build ignores Babel config files (`.babelrc`, `babel.config.*`): Babel runs only with chef's own settings.
- `--force` builds even when type or import checks fail.
- `--watch` keeps running until interrupted.
- When a newer chef is published and stdout is not a terminal, chef prints one line to stderr at exit: `chef: update available <current> → <latest>, run: npm i -g @bitrix/chef`. stdout is not affected. The registry is checked in the background at most once a day, so the line appears from the run after the check. There is no line with `NO_UPDATE_NOTIFIER` or `CI` set, or when chef runs from its sources.
- chef checks the Node.js version on start: below 22.12 it exits with `CF5006`; on a version outside the supported range (`engines` of its `package.json`) it prints a `CF5006` warning to stderr and goes on, stdout is not affected.
- A test file that fails to build or load (syntax error, missing import, a throw outside `it`) does not stop the run: the other files still run, and the broken one is reported as a failed test (`Failed to build` / `Failed to load`) in a suite named after the file, with the cause and its location.
- Browser targets come from `enforce.targets` of `chef.config`, then the extension's own targets (`targets` in `bundle.config`, the nearest browserslist config, the `BROWSERSLIST` env variable), then `defaults.targets`, then `baseline widely available`. With `deny.targets` in `chef.config` own targets are never applied: only the browserslist config of the project root counts, and own targets fail the build with `CF2001` (or give a warning).
- `CF2001` — an option is not allowed: the project's `chef.config` denies it, or it conflicts with another option.
- `CF2007` — browserslist rejected the browser targets: a misspelled config file (`.browserlistrc`, `browserlist`), two configs in one directory, or an unknown query. The message names the extension or the file the targets come from and the browserslist reason.

## Machine-readable output

- With `--reporter json`, commands that support it print a single JSON document to stdout and nothing else. Format: `{{docsDirectory}}/guide/json/response-format.md`.
- Exit codes are the same with and without `--reporter json`: `0` — success, `1` — errors (build, lint, type check, tests, an extension not found), `2` — incompatible options. `chef diag` also exits with `1` when it finds problems, but with `--reporter json` only when the check could not run. A stopped `--watch` exits with `130` (`SIGINT`) or `143` (`SIGTERM`).
- Every error and warning carries a `CFxxxx` code — see "Error codes" below.
- The `message` of a build error or warning has no plugin name and no position: they are in `file`, `line` and `column`. A message about a module without a position starts with the module path.
- A skipped e2e test carries the reason given to `test.skip('reason')`, `test.skip(condition, 'reason')` or `test.fixme(...)`: `skipReason` of its per-browser result with `--reporter json`, the `testIgnored` message with `--reporter teamcity`, after `skipped` in the regular output. Unit tests have no skip reason: Mocha's `it.skip` and `this.skip()` take none.
- `--list` marks a test that will be skipped (`skipped: true` in its per-browser result with `--reporter json`) only when the skip is decided while the file loads: `test.skip(title, body)`, `test.fixme(title, body)`, `test.skip(condition, 'reason')` in a describe block (with its `skipReason`), Mocha's `it.skip` / `describe.skip`. A skip called in the test body or with a callback (`test.skip(({ browserName }) => …, 'reason')`) is evaluated only when the test runs, so the list shows that test as runnable.

## Commands

Run `chef help <command>` (e.g. `chef help test unit`) for option descriptions. A subcommand without its own option line accepts the same options as its parent.

{{commands}}

## Error codes

Explanations and fixes: `{{docsDirectory}}/guide/errors.md` (search for the code).

{{errorCodes}}

## Documentation

Markdown documentation of chef {{version}}, paths relative to `{{docsDirectory}}`. Links like `/en/guide/testing` inside it point to `guide/testing.md`.

{{documents}}
