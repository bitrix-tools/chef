# Changelog

## v2.8.2 <Badge type="tip" text="12/21/2026" />

`chef test unit` no longer hangs when a test fails an assertion on a value that JSON cannot carry: `window`, a DOM node, a function or an object that refers to itself. The report shows such values as text: `[object Window]`, `<div></div>`, `[Function: name]`, `[Circular]`. The failure is visible, the run goes on and exits with code 1. When the test page sends no results for 5 minutes, `chef test unit` stops the run with `CF3006` and names the test after which results stopped coming. With `--debug` and `--cdp-port` there is no time limit.

## v2.8.1 <Badge type="tip" text="12/21/2026" />

`chef build` keeps the `css` key of `config.php` in line with the build: a bundle with styles gets the path to its own CSS, a bundle without styles loses the key. A path to another file and an array of files stay as they are. `chef create` no longer writes `css` to `config.php`: the path appears on the first build with styles.

## v2.8.0 <Badge type="tip" text="12/15/2026" />

Videos of e2e tests on request. `chef test e2e --video` keeps the videos of failed tests, and `--video <mode>` takes any Playwright video mode: `on` records every test, `off` records none even when the config does. There is no need to edit `playwright.config.ts`: the mode overrides `video` in the `use` of the config and of every project, and keeps the video size set in the config. The option works with `chef test e2e`, `chef test module` and the e2e part of `chef test`. The paths to the videos of failed tests are printed in the summary, and with `--reporter json` they are in `attachments`.

## v2.7.0 <Badge type="tip" text="12/14/2026" />

Code coverage. `chef test --coverage` shows how much of an extension's source the tests run. The flag also works with `chef test unit`, `chef test e2e` and `chef test module`. Coverage is measured in Chromium and needs no change to the tests: for e2e tests chef turns it on in the pages they open and maps it to the source through the bundle's source map.

After the results comes a table of the files coverage is missing in, with the total. HTML, LCOV and Cobertura reports are saved next to the tests. A source file no test imports counts at 0%. When both unit and e2e tests run, their combined total is shown. `chef test coverage` builds the report from the saved measurements without running the tests.

Minimum coverage is set in `bundle.config`, in `tests.coverage`; with `perFile: true` each file must meet it too. Below it the run fails with `CF3011`. A module report checks each extension against its own thresholds. Code is left out of the count with `/* v8 ignore … */` comments.

`chef typecheck --tests` also checks the TypeScript files of tests in `test/` and `tests/`. Unit tests are checked with the Mocha, Chai and sinon globals, e2e tests with the Node.js types. `--tests-only` checks the tests alone.

The `chef test` output is tidier:
- the `.env.test` warnings come before the run;
- output blocks are set apart by a blank line;
- an e2e spec that failed to load because of a missing package is named by its file instead of `<anonymous>`.

## v2.6.2 <Badge type="tip" text="12/11/2026" />

The built chef starts faster: its modules are no longer loaded through tsx. TypeScript configs of Playwright and oxlint are still supported. Building a small JS extension takes about a third less CPU time, and `chef typecheck` half as much. Without a target, `build`, `lint`, `typecheck`, `test` and `chef aliases` no longer look for extensions in `node_modules`, `.git` and linked git worktrees. In a repository with several worktrees the search is dozens of times faster: `chef aliases` in a large repository took 150 s and now takes about 10 s. When chef runs inside a worktree, it processes that worktree.

`chef lint` loads `oxlint.config.ts` on Node.js 22.12–22.17 too, where Node cannot strip types; lint used to fail with `CF9002`. When oxlint cannot run for an extension, `chef lint` now exits with code 1 in the regular output too, not only with `--reporter json`.

## v2.6.1 <Badge type="tip" text="12/10/2026" />

Building TypeScript extensions is faster. During `.d.ts` generation, the check whether the declarations inline types of sibling extensions now sends its requests to the compiler in batches instead of one request per pair of types. `tsconfig.json` with its whole `extends` chain is read once per run instead of separately for type checking, transpilation and declaration generation; changes to any config of the chain are still picked up. The build output does not change.

## v2.6.0 <Badge type="tip" text="12/10/2026" />

chef dependencies are updated to their new versions, and chef now needs Node.js 22.22.2+, 24.15+ or 26+. On start chef checks the Node.js version: below 22.12 it does not start and reports error `CF5006` (it used to fail with an unclear internal error), on other unsupported versions it prints a `CF5006` warning to stderr and goes on. `chef-oxlint` no longer crashes on Node.js 26 when stdin is closed. oxlint is updated to 1.97, and some rules find more errors: for example, `unicorn/explicit-length-check` reports `length <= 0`. Playwright is updated to 1.65: projects without their own Playwright need to run `npx playwright install` once before unit tests.

The build no longer reads `.babelrc` and `babel.config.*`: Babel runs only with chef's own settings. `<script lang="ts">` of Vue SFC is now transpiled for the target browsers like the rest of the extension. With `--reporter json` the `message` of build errors and warnings no longer includes the plugin name and the position: they are in `file`, `line` and `column`. Absolute paths in messages are no longer cut. An error in the browserslist config (a misspelled file name, two configs in one directory, an unknown query) is reported as `CF2007`, naming where the targets come from, instead of crashing chef.

The browser support check compares versions by the browser's release order (17.10 is newer than 17.9), not as numbers. The newest support record for a stable browser release counts: a feature available only in a preview release or behind a flag is unsupported, and so is a feature removed from the browser. This may bring new warnings and errors. A `≤80` version counts as 80, and `chef baseline` shows it as is.

Playwright projects with `default: false` are skipped unless named in `--project`. e2e runs every project of the config by its name, grouped by browser. Before, only projects named after a browser ran, and projects like `Mobile Chrome` were silently skipped. A project's browser takes the `use` of the whole config into account, as Playwright does. The reason from `test.skip('reason')` is shown in the regular output, in TeamCity and in JSON. `--list` shows which tests will be skipped and why.

## v2.5.1 <Badge type="tip" text="11/25/2026" />

With `--reporter json`, Playwright options that chef does not handle itself (`--workers`, `--retries`, `--repeat-each`, `--update-snapshots` and others) are now passed to the runner, as with the regular output. Previously they were lost in JSON mode for `chef test`, `chef test e2e` and `chef test module`. `--list` combined with `--reporter teamcity` now fails with an error: previously the flag was silently ignored and the tests actually ran. Playwright options passed to `chef test unit --reporter json` now produce an error in JSON instead of plain text.

## v2.5.0 <Badge type="tip" text="11/25/2026" />

When a build, tests or a migration fail, chef now exits with code 1 for the regular output too, not only with `--reporter json`. Previously `chef build`, `chef test` and `chef flow-to-ts` exited with 0 even on errors, so CI and git hooks missed them. Code 1 is also returned in other cases: an extension is not found (`build`, `lint`, `typecheck`, `test`, `flow-to-ts`, `diag`); tests fail with `--reporter teamcity`; `chef baseline` finds nothing; `chef diag circular-imports` over all extensions finds cycles. A `--watch` run stopped with `Ctrl+C` or `SIGTERM` exits with 130 or 143.

When a newer chef is published and stdout is not a terminal (an AI agent, a script), chef prints a line to stderr after the command: `chef: update available <current> → <latest>, run: npm i -g @bitrix/chef`. A terminal still shows the box. There is no notice when the `NO_UPDATE_NOTIFIER` or `CI` environment variable is set, or when chef runs from its sources. Previously quick commands such as `chef --version` exited before the check for a new version finished; now the check completes.

## v2.4.0 <Badge type="tip" text="11/23/2026" />

The new `deny.targets` rule in `chef.config` prevents extensions from setting their own browser targets. Own targets are `targets` (or `browserslist`) set to a string or an array in `bundle.config`, a browserslist config in the extension directory or between it and the project root, and the `BROWSERSLIST` and `BROWSERSLIST_CONFIG` environment variables. `browserslist: true` does not violate the rule. Own targets are never applied, whatever the `severity`: with `error` the build stops with a `CF2001` error listing the sources found, and with `warning` the extension is built with the project targets and a warning is shown. Project targets come from `enforce.targets`, then from the browserslist config in the project root, then from `defaults.targets`, and if none of them is set, `baseline widely available` is used.

Builds, unit tests, `chef diag` and `chef baseline` now use the same targets. Previously unit tests and `chef baseline` ignored `enforce.targets` and `defaults.targets`. `defaults.targets` used to never apply; now it is used when the extension has no own targets and no browserslist config is found. `enforce.targets` is now resolved into a list of browsers before the build. Previously the query was passed as is, and the browser-support check could fail to recognize it.

## v2.3.1 <Badge type="tip" text="11/16/2026" />

The browser-support check during the build reports fewer false positives. A method call is compared with a builtin method only when the object may be of that builtin type: `BX.defer()`, `app.use()` and `this.move()` are no longer taken for `DisposableStack` methods. Code behind feature detection (`if (typeof X === 'function')`, `X.foo ? X.foo() : …`) is no longer reported.

## v2.3.0 <Badge type="tip" text="11/10/2026" />

The build writes `namespace` from `bundle.config` to the extension's `config.php`, or an empty string if there is none. The server can take the namespace from `config.php` instead of reading `bundle.config` on every hit.

## v2.2.0 <Badge type="tip" text="10/28/2026" />

ESLint has been removed from chef. `chef lint` lints with oxlint only, and the `--linter` option has been removed. If your scripts or CI pass it, drop it, otherwise `chef lint` fails with `unknown option`. The `CHEF_LINTER` variable is no longer read. ESLint and its dependencies are no longer installed with chef.

## v2.1.0 <Badge type="tip" text="10/28/2026" />

The generated `.d.ts` of an extension adds only the extension namespace to the global scope. It declares exactly what the entry point exports, under the export names, including types and interfaces: `BX.Main.PopupOptions` instead of a global `PopupOptions`. Internal types and classes referenced by public signatures stay private to the file: they cannot be reached from outside and do not collide with same-named types of other extensions. npm package types are private as well.

Edge cases of `.d.ts` generation are fixed. A type exported under another name (`Refusal as RefusalModel`) is declared only under that name, and references point to it instead of a copy. A symbol exported under several names (`PopupManager` and `PopupWindowManager`) is declared once, and the other names refer to it; previously they were missing. References to values of other extensions keep `typeof`, and an extension's TypeScript sources are found even when its alias points at a JS entry. Inlined npm types now include the values they reference, such as `typeof Fragment` and `typeof nextTick` in Vue; previously these were errors.

## v2.0.2 <Badge type="tip" text="10/22/2026" />

`chef diag find-usages` and `chef diag unused` no longer read JS files in `lang` directories. These hold phrase files, not code: Bitrix can keep an extension's phrases in a JS file in `lang/<language>/` instead of `config.php`. Previously such files were scanned as sources, and phrase text could produce a false usage of an extension. PHP files in `lang` were already skipped. JS files are now skipped too, as the command help states.

## v2.0.1 <Badge type="tip" text="10/16/2026" />

`chef-oxlint` run with no arguments serves the language server when the first thing on its stdin is an LSP message, the way an editor connects. The Oxc plugin for JetBrains IDEs before 0.0.44 starts a manually set binary without `--lsp` unless **Add --lsp CLI argument** is checked. `chef-oxlint` then linted the working directory like plain oxlint and never answered the editor, and after 100 seconds the IDE reported `'initialized' response not received from the server`. Running it from a terminal or in CI works as before. The PhpStorm guide describes the setting for older plugin versions.

A broken test file no longer stops the whole run. A file that does not build (a syntax error, an import of a missing module) or fails while loading (an error outside `it`) is reported as a separate group with a failed `Failed to build` or `Failed to load` entry, the cause and a code frame, and the other files still run. Before, in unit tests such a file turned the whole extension into `build failed` or silently dropped the tests of the files after it, and the run could stay green. In e2e, chef reruns Playwright without the broken spec files. A TypeScript syntax error points at the source line, not the transpiled code, and unit test stack traces no longer shift in sources with U+2028/U+2029 characters. When tests could not start in one browser, the results of the others stay in the report. With `--list` the errors that kept tests from being listed are printed.

## v2.0.0 <Badge type="tip" text="10/14/2026" />

Major version: the default linter has changed. `chef lint` now lints with oxlint and does not read `eslint.config.*`, so results may differ from before, including in CI. To keep ESLint, run `chef lint --linter eslint` or set `CHEF_LINTER=eslint`.

chef uses the project's oxlint config (`oxlint.config.ts` or `.oxlintrc.json`) and falls back to the Bitrix24 presets `@bitrix24/oxlint-config-bitrix24` and `@bitrix24/oxlint-config-bitrix24-mobile`. Files matched by `ignorePatterns` in the project config are skipped. oxlint cannot read Flow, so chef lints Flow files through a copy that keeps every position of the original: the `?` of maybe types is removed and the file is read as TypeScript, and if TypeScript cannot parse it, the types are replaced with spaces. Findings caused by the transformation are not reported, and `--fix` edits are applied to the original. A file that cannot be parsed is reported with its parse error instead of being skipped silently. Extensions are passed to oxlint in batches as they are found, so a single oxlint process lints hundreds of files.

There is now a language server for editors: `chef lint --lsp` or the `chef-oxlint --lsp` binary. It handles Flow files the same way `chef lint` does, opens each extension as a separate workspace, and a config path set in the editor takes precedence over the presets. The docs explain how to set it up in PhpStorm.

Fixed `banner` edge cases. Text with an unclosed `/*` no longer comments out the bundle, a lone `\r` and the U+2028/U+2029 separators count as line breaks, the banner goes to the very top of a minified bundle, and plugins from `plugins` see the bundle with the banner already added. With `--reporter json`, the result is no longer cut off at 64 KiB when piped (e.g. to `jq`) on macOS. Updated source-map-js to fix a vulnerability.

## v1.29.0 <Badge type="tip" text="10/12/2026" />

`bundle.config` has a new `banner` option — a comment added to the JS bundle on every build, such as a copyright notice or a license. A string is added to the top of the bundle, and an object `{ top, bottom }` adds text to the top, the end or both. Plain text is wrapped into a legal comment `/*! ... */`, which minifiers and bundlers keep when the bundle is processed again; text that is already a comment is inserted as is. The banner is added to the finished bundle, so neither comment stripping in TypeScript builds nor minification removes it, and with `concat` it wraps the whole concatenated file. The source map is shifted by the added lines, so positions in the debugger stay correct.

## v1.28.1 <Badge type="tip" text="10/2/2026" />

Fixed the vulnerabilities `npm audit` reported in chef's development dependencies: mocha is updated to version 12 and esbuild to 0.28. Installing and running chef is not affected: the package dependencies are unchanged, and the built chef code is identical to the previous version.

## v1.28.0 <Badge type="tip" text="10/2/2026" />

`bundle.config` has a new `inline` option — a list of extensions whose code is bundled in instead of being loaded as an external dependency. Only the code that is actually imported and used ends up in the bundle; the rest is removed during the build. Inlined extensions are left out of `rel` in `config.php`, and their own dependencies stay external unless they are listed in `inline` too. Names accept glob patterns (`'ui.bbcode.*'`), sources may be TypeScript, JavaScript or Flow regardless of the extension's language, CSS of the inlined code goes to the CSS bundle, and `chef test` inlines the same extensions into the test bundle. An extension without sources fails the build with CF1016. When an inlined extension is still loaded on the page through `rel` of another dependency and its code would run twice, chef warns with CF1017. The JSON build report has a new `inlined` field. Errors raised by build plugins now keep their CFxxxx code.

## v1.27.0 <Badge type="tip" text="9/30/2026" />

Type checking, TypeScript transpilation and `.d.ts` bundling now run on TypeScript 7.1, the new compiler written in Go. `chef typecheck` is about 3 times faster, and building TypeScript extensions is 1.6–1.9 times faster. TypeScript 7 infers types from JS dependencies more strictly, so some extensions may get new errors: Flow function parameters with a type annotation are now required when called from TypeScript, the JSDoc type `Object` no longer means `any`, and some `@ts-expect-error` directives become unused. An IDE running TypeScript 5 or 6 may report different errors than chef. Uses of the global `BX` — `BX.ready()`, `window.BX`, `globalThis.BX` — are still not reported, even when nothing declares the `BX` value. `chef aliases` no longer writes `baseUrl` to `aliases.tsconfig.json`, since TypeScript 7 does not support it; older files with `baseUrl` are still read as before. False CHEF_DTS warnings about types being inlined into `.d.ts` are gone.

Chef starts about 5 times faster: each command loads only its own dependencies. The Baseline check parses sources with the native Oxc parser and falls back to Babel only when Oxc cannot handle a file.

Browser data (caniuse-lite) now updates with every chef release. Instead of the browserslist warning suggesting `update-browserslist-db`, chef shows its own notice that suggests updating chef itself.

Dependencies are updated to their latest versions within the current major versions, including security fixes for rollup, postcss and svgo.

## v1.26.0 <Badge type="tip" text="9/28/2026" />

Chef now explains to AI coding agents how to work with it. `chef help agent` prints a Markdown guide: what an extension is and how names work, what chef can do and which aspects of its behavior matter, plus every command with its options, the error codes and the documentation index. The guide imposes no working rules — those are up to the project, in its own instructions and in `chef.config`. Commands, options and error codes are generated from chef itself, so the guide always matches the installed version. The English documentation now ships inside the npm package, and the guide points to its files, so the agent needs no internet access. `chef init agents` adds a short block to the project's `AGENTS.md` (and to an existing `CLAUDE.md`) that sends agents to `chef help agent`; there is no need to rerun it after updating chef. `chef help <command>` now shows every option of a command and its subcommands — previously it printed only the description line.

## v1.25.0 <Badge type="tip" text="9/26/2026" />

`cssImages` can now control inlining for individual images. The `?no-inline` marker in `url()` turns inlining off: the file is copied to `dist` even if it is smaller than `maxSize`. The `?inline` marker does the opposite and inlines the file regardless of its size, including with `type: 'copy'`. The marker is removed from the resulting URL, other query parameters are kept. For groups of files there is a new `cssImages.exclude` option with glob patterns relative to the extension root. An SVG referenced with a fragment (`sprite.svg#icon`) is no longer inlined: previously the fragment was lost and the whole file was embedded instead of the referenced part. Now such a file is copied and the fragment is kept in the URL.

## v1.24.2 <Badge type="tip" text="9/14/2026" />

Removed the @playwright/test version mismatch warning shown when running e2e tests. Playwright is always taken from the project, and the version bundled with chef is only used when the project has none, so differing versions are expected.

## v1.24.1 <Badge type="tip" text="9/7/2026" />

Fixed building TypeScript components that set a `namespace`: the `script.d.ts` file emitted by the build itself is no longer fed into the type-check program. It used to redeclare the global `BX`, so every successful build broke the next one with TS2339 errors (`BX.PopupWindow`, `BX.Loader`) in files nobody had touched. `chef typecheck` reported the same phantom errors. Declaration files from other sources are still picked up.

## v1.24.0 <Badge type="tip" text="9/7/2026" />

The unit-test runner page path is now configurable through the `MOCHA_WRAPPER` variable in `.env.test`. Previously `/dev/ui/cli/mocha-wrapper.php` was hardcoded, so unit tests could not run on installations that serve this page at a different address. Both a root-relative path and a full URL are accepted; a full URL replaces the host from `BASE_URL`. The default value is unchanged. The "test page unavailable" error now mentions this variable.

## v1.23.1 <Badge type="tip" text="9/3/2026" />

`chef test unit` now loads Playwright from the project instead of chef's own dependencies.

Unit runs used to import Playwright from chef's node_modules. A global install resolves its version range without a lockfile, so chef's copy drifted ahead of the version the project pinned and the run failed with "Executable doesn't exist" for a browser revision nobody had installed — the project's `npx playwright install` only covers the version the project pinned. `chef test e2e` was unaffected because it spawns `npx playwright` from the project root.

Both runners now use the same Playwright and the same browsers. When the project declares no Playwright, chef falls back to its own copy as before.

## v1.23.0 <Badge type="tip" text="9/2/2026" />

The test reporter no longer loses flaky tests: the summary shows how many passed on a retry, names them, and warns that Playwright writes a missing reference screenshot on the failed attempt — a green run with retries is no proof of the baseline. A run where some selected tests reported no result now fails with a Mismatch message instead of exiting 0 green — such a run will turn red in CI. --reporter json gained retries on the per-browser result and flaky in the counters.

## v1.22.0 <Badge type="tip" text="9/1/2026" />

Playwright options can now be passed straight to chef test: anything chef does not claim as its own goes to the runner, so chef test e2e ui.buttons --update-snapshots works with no workarounds. The common options are listed in chef test e2e --help, but every Playwright option works, including ones added in fresh runner releases. When the @playwright/test versions in the project and in chef have drifted apart, an e2e run warns and points at the project binary for direct calls. A --list run now shows why it failed instead of a bare "errored".

## v1.21.0 <Badge type="tip" text="7/10/2026" />

chef test output improvements:
- Single per-browser status bar: startup stages (starting/building/preparing) then N/M counters and the running test, one look from launch to finish
- Results grouped by describe block (like --list): the suite path as a heading, tests beneath it; a multi-browser test is one line tagged with every engine
- Retried tests are flagged as flaky, counted separately in the summary
- Skip launching a browser when an extension has no test files
- Ctrl+C during a run restores the terminal properly (cursor and input mode)

## v1.20.0 <Badge type="tip" text="7/9/2026" />

chef test improvements:
- --list — enumerate tests without running them (unit/e2e/module), with a per-kind summary
- --console [browser|node|all] — print console.* output from tests
- Failed e2e artifacts (screenshot, video, trace) in the report and --json, grouped by browser
- JSON reporter for module tests; unified e2e handling for extensions and modules
- --grep normalized to NFC (correct Cyrillic matching); a hint when a multi-word pattern is passed without quotes
- Clear errors instead of "no tests collected": unreachable test page, broken config, failed e2e run

## v1.19.0 <Badge type="tip" text="7/6/2026" />

Dropped Mercurial support. The chef flow-to-ts and chef init hooks commands now work with Git only: file moves via git mv, git hooks instead of .hg/hgrc.

## v1.18.1 <Badge type="tip" text="7/2/2026" />

Fixed source maps of built bundles — positions no longer drift (lines point to the real source code). Types accessed through a main.core container (e.g. Cache.MemoryCache) now resolve to a namespace reference in .d.ts instead of a relative import

## v1.18.0 <Badge type="tip" text="7/1/2026" />

Flow-to-TypeScript migration now converts module.exports to export default in bundle.config. All files created by chef (templates, aliases.tsconfig.json, migration output) end with a trailing newline

## v1.17.1 <Badge type="tip" text="7/1/2026" />

Docs for multi-user e2e tests: defining multiple users in .env.test and selecting them via test.use({ user }) and loginAs

## v1.17.0 <Badge type="tip" text="6/25/2026" />

Added the chef test module command for module-level E2E scenario tests — for checks that span several extensions at once. Tests live in the module's tests/chef/e2e/; on an installed Bitrix they are looked up under local/modules/. Extensions and modules with no tests are now reported as skipped instead of passed.

## v1.16.0 <Badge type="tip" text="6/10/2026" />

Sequential browser execution in e2e tests and reworked test output.

- Browser engines in e2e runs now execute sequentially, one at a time — runs are stable on memory-constrained machines
- The status bar shows every browser's state: finished, running (with a spinner and counter), or queued, plus the total elapsed time
- Every test run in every browser is rendered as its own line with an accumulating browser tag
- The final summary includes a per-browser breakdown
- Tests that pass on retry are no longer reported as failed
- Fixed duplicated lines and leaked control sequences in non-terminal output (IDE, CI, pipes)
- Durations across all reports use a single format: milliseconds, seconds, minutes, hours

## v1.15.0 <Badge type="tip" text="5/20/2026" />

- fix(build): preserve config.php when the build fails. Previously, a type-check or Rollup error would rewrite rel with an empty array, and PhpConfigManager's fallback would turn it into ['main.polyfill.core'] with skip_core: true. The bundle on disk stayed intact while the manifest was silently corrupted.
- feat(diag): find-usages was reworked on top of AST and split into two commands — find-usages (consumer lookup) and find-loaders (loader lookup).

## v1.14.0 <Badge type="tip" text="5/18/2026" />

The `baseline-check` module — which detects JavaScript and CSS features unsupported by target browsers during `chef build` and `chef diag baseline` — has been completely rewritten.

**Before:** the API matcher relied on hardcoded lists (`staticMethods`, `globalApis`, `instanceMethodOwners`), so every new JavaScript API slipped past the check until someone added it to the list manually. As a result, `RegExp.escape`, `Promise.try`, `Object.groupBy`, `Iterator.from` and other modern APIs went undetected even with outdated `.browserslistrc` targets.

**After:** the check is built automatically from two sources:

- **`@mdn/browser-compat-data`** — the same data MDN uses to render its compatibility tables. Every static method, constructor, global function, and instance method is indexed up front. Static vs instance is resolved through the TC39 `spec_url` (the formal source of truth) with a runtime introspection fallback.

- **AST via `@babel/parser`** — replaces the line-based regex scan. Handles JS / TS / TSX / JSX / Flow, ignores API names inside string literals and comments, and respects local shadowing (`const Promise = bluebird`, `import { Promise } from 'bluebird'`, etc.).

- **Syntax features** (`?.`, `??`, `??=`, `||=`, `&&=`, `**`, `...`) are now checked against `bcd.javascript.operators` via a declarative AST-node-to-BCD-key bridge.

**Additionally:**

- The checker was extracted to a standalone `src/modules/baseline/` module shared by the rollup plugin and the `chef diag baseline` command. The command now forces baseline checks via `extension.generate()` even when the bundle config does not opt in.

- For instance methods (e.g. `.some()` exists on Array since ES5 and on Iterator since Chrome 122+), a warning is reported only when the method is unsupported on every owner — otherwise common iteration methods like `.map()` and `.filter()` would falsely trigger on modern bundles.

**Test coverage:** 212 new tests added under `test/baseline/` (`bcd-index`, `ast-walker`, `syntax-map`, `ignore`, `api-coverage`, `css-coverage`, `e2e`). The existing 58 tests were migrated to the new module API and 13 regression cases were added. End-to-end tests spawn `chef diag baseline` and `chef build` against a fresh fixture repo to lock down the actual user-facing behaviour.

## v1.13.1 <Badge type="tip" text="5/14/2026" />

- build: re-exports from external extensions now compile to plain assignments (exports.Foo = dep.Foo) instead of live-binding getters via Object.defineProperty — fixes the runtime "Maximum call stack size exceeded" crash when two extensions share a namespace
- diag: new `chef diag re-exports` command — finds extensions that re-export symbols from other extensions, flags critical cases (shared namespace, self-reference) and wildcard re-exports
- build: warnings during build for same-namespace re-exports (CF1015) and inter-extension circular dependencies (CF1006) — both with a code frame on the actual `import` line and concrete fix hints, including Runtime.loadExtension() for deferred loading
- build: in-bundle file circular imports are now filtered — only direct cycles (A → B → A) are reported, longer chains are left to `chef diag circular-imports`; rich `details` explain the TDZ failure mode and how to fix
- build: TypeScript directory imports auto-index — `import './lib'` and `import './lib/'` correctly resolve to `./lib/index.{ts,tsx,mts,cts}` (Vite-like behaviour)

## v1.13.0 <Badge type="tip" text="5/14/2026" />

- build: re-exports from external extensions now compile to plain assignments (exports.Foo = dep.Foo) instead of live-binding getters via Object.defineProperty — fixes the runtime "Maximum call stack size exceeded" crash when two extensions share a namespace
- diag: new `chef diag re-exports` command — finds extensions that re-export symbols from other extensions, flags critical cases (shared namespace, self-reference) and wildcard re-exports
- build: warnings during build for same-namespace re-exports (CF1015) and inter-extension circular dependencies (CF1006) — both with a code frame on the actual `import` line and concrete fix hints, including Runtime.loadExtension() for deferred loading
- build: in-bundle file circular imports are now filtered — only direct cycles (A → B → A) are reported, longer chains are left to `chef diag circular-imports`; rich `details` explain the TDZ failure mode and how to fix
- build: TypeScript directory imports auto-index — `import './lib'` and `import './lib/'` correctly resolve to `./lib/index.{ts,tsx,mts,cts}` (Vite-like behaviour)

## v1.12.5 <Badge type="tip" text="5/13/2026" />

- diag: richer CHEF_DTS warning with a per-kind fix recipe (vue-components, computed-arrow, export-const, generic) — heading, code frame, at-location, and a ready-to-paste fix snippet
- diag: drop phantom CHEF_DTS warnings on structurally empty sibling exports like Object.freeze({} as const) (e.g. Special from ui.icon-set.api.core)
- docs: new "Troubleshooting" page with a section on DTS inlining (RU + EN)
- ci: release tests now run on a single Node version (22) per OS

## v1.12.4 <Badge type="tip" text="5/12/2026" />

fix(windows): `chef aliases` now works correctly on Windows — `aliases.tsconfig.json` contains POSIX-only path separators and TypeScript resolves aliases again.

Cross-platform fixes for `chef build`, `chef test`, `chef lint`, `chef diag`, `chef init` and related modules: a single path-normalisation approach via `normalizePath`/`isAbsoluteAnyPlatform`, `shell` flag for `npx`/`hg` spawns on Windows, `pathToFileURL` for dynamic imports and clickable links, `os.tmpdir()` instead of hard-coded `/tmp`, stack-trace regex accepts Windows paths, `chef.config.ts` loads through `tsx/cjs/api`.

ci: a matrix of tests now runs on ubuntu/macos/windows × Node 22/24 before npm publish, so a failure on any platform blocks the release.

## v1.12.0 <Badge type="tip" text="5/8/2026" />

Declaration emit-time diagnostics (e.g. TS4023) now surface as build warnings instead of being silently dropped. A new structural detector warns when a type literal in the .d.ts matches the shape of a value imported from a sibling extension (including transitive re-exports), and suggests adding a `: typeof X` annotation to keep the namespace reference. Fixed duplicate output for destructured exports like `export const { a, b, c } = X` — previously the statement was rendered once per destructured name. Stale .d.ts is now removed when a fresh bundle cannot be produced, so consumers do not work against a phantom API.

## v1.11.0 <Badge type="tip" text="5/7/2026" />

New `--reporter <name>` flag for build/lint/test/typecheck/diag commands.
Available reporters: `default` (human-readable, default), `json` (structured JSON
to stdout), and `teamcity` (`chef test` only).

JSON shape:
- Top-level `chefVersion` and `cwd`
- Unresolved extension names go into a separate `notFound` field
- Test failures carry `file`/`line`/`column`/`frame` and `diff` (no full stack trace)
- Test JSON builds the suite path correctly and reports the actual browser name (`chromium`/`firefox`/`webkit`)
- Lint and typecheck no longer duplicate messages between `details` and `errors`
- `bundles[].fileName` renamed to `bundles[].file`

## v1.10.0 <Badge type="tip" text="5/4/2026" />

- Improved `chef test` bulk run output: extensions without tests are skipped silently, errors and failed tests are aggregated into a single end-of-run summary
- Failure reason is now shown inline next to each task: `(build failed)`, `(N failed)`, `(crashed before any tests ran)`, `(no tests collected)`, `(no test files)`
- Added `--console` flag — browser console output is now hidden by default to keep bulk reports clean
- Added a `Tests` row to the final summary with totals across all extensions

## v1.9.1 <Badge type="tip" text="4/30/2026" />

Global namespaces for npm-remapped dependencies: when standalone.exposeNamespaces is enabled, npm package exports are now registered under the source extension namespace (e.g. ui.lexical.core → globalThis.BX.UI.Lexical.Core).

## v1.9.0 <Badge type="tip" text="4/29/2026" />

- Rewrote the .d.ts emitter on top of the TypeScript Compiler API: AST-positional edits, proper npm type resolution via sibling extensions, ImportTypeNode support, emit for entries that import outside packageRoot
- Transitively walk sibling npm imports when matching ownership — types from sub-packages (e.g. @vue/runtime-core behind vue) now reference the sibling's ambient namespace instead of being inlined
- bundle.config: new `types` field pointing at a .d.ts file — `chef aliases` and webpack resolvers use it instead of `input` for design-time resolution

## v1.8.3 <Badge type="tip" text="4/17/2026" />

• standalone: npm packages in remap now resolve through Rollup's node-resolve (ESM instead of CJS)
• standalone: simplified dependency namespace exposure — less runtime code, cleaner bundle
• test runner: test bundle no longer inlines the dependency graph; building tests for large packages no longer breaks

## v1.8.2 <Badge type="tip" text="4/16/2026" />

Fixed runtime errors in standalone builds with `exposeNamespaces: true`: TDZ errors with circular dependencies, crashes on read-only properties of frozen objects, and conflicts when a dependency namespace matches the current extension namespace.

## v1.8.1 <Badge type="tip" text="4/16/2026" />

- Unused import warnings now show exact names and files with code frames

## v1.8.0 <Badge type="tip" text="4/15/2026" />

- Added production build mode and package.json export conditions support
- Standalone builds now include CSS and assets from dependencies
- Fixed d.ts generation: correct handling of re-exports through barrel files and tsconfig path resolution
- Fixed absolute paths in sourcemaps when concatenating files
- Fixed safeNamespaces for Rollup 4 IIFE format
- Fixed CSS-only dependency resolution in config.php
- Added --force flag to skip project config validation

## v1.7.0 <Badge type="tip" text="4/15/2026" />

- Standalone builds: inline all dependencies into a single bundle with `remap` support for dependency overrides
- CSS-only extensions: use CSS file as entry point without JS wrapper
- `cssImages.absolutePaths` option for absolute image URLs in CSS
- `exposeNamespaces` option for standalone builds
- Fixed protected extension inlining in standalone mode
- E2E tests: proper Playwright config lookup and graceful handling of empty test suites

## v1.6.3 <Badge type="tip" text="4/13/2026" />

- Fixed removal of side-effect imports during build (e.g. handler registration files)
- Fixed `adjustConfigPhp: false` being ignored in bundle.config
- Tree-shaking settings aligned with Rollup defaults

## v1.6.2 <Badge type="tip" text="4/13/2026" />

Added support for `tests/` directory as an alternative to `test/` for unit and e2e tests

## v1.6.1 <Badge type="tip" text="4/11/2026" />

- Fixed selective class transpilation: static properties of other classes are no longer affected

## v1.6.0 <Badge type="tip" text="4/11/2026" />

- New `chef baseline` command — check web feature availability for current browser targets
- New `chef diag baseline` subcommand — overview of unsupported features across all extensions
- Build now warns about usage of APIs and CSS properties not supported by target browsers
- `chef typecheck` now resolves external dependencies via tsconfig paths and includes extension `.d.ts` files
- `transformClasses` accepts an array of class names for selective transpilation

## v1.5.1 <Badge type="tip" text="4/1/2026" />

- Fixed update check crash on Windows (EINVAL when spawning npm.cmd)
- Diagnostic commands (chef diag) no longer write files to disk when resolving dependencies

## v1.5.0 <Badge type="tip" text="4/1/2026" />

- New diagnostic commands: `deps-tree` (dependency tree with `--depth`, `--flat`, `--why`) and `bundle-size` (bundle size with `--with-deps`)
- Asset sizes (images, fonts, SVG) are now included in `top-bundle-size` and `top-total-size` — only files actually referenced from bundles are counted
- Column sorting for `top-bundle-size` (`--sort js|css|assets|total`) and `top-total-size` (`--sort own|total|deps|tree`)
- Fixed parsing of `config.php` files with early conditional returns
- Fixed `.d.ts` generation: JSDoc-annotated interfaces are now placed outside the namespace
- Fixed `preset-env` application to TypeScript files based on `targets`

## v1.4.1 <Badge type="tip" text="3/30/2026" />

Fixed startup crash on global install. Fixed doubled indentation in TypeScript extension bundles

## v1.4.0 <Badge type="tip" text="3/29/2026" />

- Reworked `.d.ts` file generation: entry-point traversal, cross-file type resolution, re-export aliases, abstract classes, function overloads, unique symbols, generics
- Fixed transpilation of TypeScript files imported from outside the package root (e.g. `../../src/`)
- Added declaration emitter test suite (99 cases)

## v1.3.1 <Badge type="tip" text="3/27/2026" />

Added update notification for new chef versions. When running CLI in a terminal, npm registry is checked for updates with results cached for 24 hours. If a newer version is available, an informative message with update instructions is displayed after the command finishes.

## v1.3.0 <Badge type="tip" text="3/27/2026" />

- Tab indentation in bundle output instead of spaces
- Summary output when building or testing multiple extensions
- deny.exportDefault rule in chef.config — block export default in entry points
- Fixed false circular dependency reports and faster filtered scans
- Suppressed Babel deoptimised styling warning for large files
- Fixed TypeScript dependency transpilation in standalone test bundles

## v1.2.1 <Badge type="tip" text="3/26/2026" />

- Fixed CSS image path generation when copying to dist — stable structure with images/ prefix and correct url() rewriting
- Fixed config.php creation when building components and templates — file is only updated for extensions
- Fixed console error capture in chef test — runtime errors and uncaught exceptions are now displayed, output is deduplicated across browsers
- Fixed bundle duplication when concat file has the same basename as output
- Fixed blank lines left by stripped comments in TypeScript builds
- Excluded bundle output files from chef lint and chef typecheck
- Added support for rollup-compatible treeshake option format in bundle.config
- Added --exclude option for lint and typecheck commands

## v1.2.0 <Badge type="tip" text="3/25/2026" />

New chef typecheck command for checking TypeScript types in extensions. Supports extension names, glob patterns, --path and --file options. Not-found errors unified under CF2005.

## v1.1.2 <Badge type="tip" text="3/25/2026" />

Fixed type checking during build: compilerOptions from tsconfig.json (including lib) are now passed to the type checker. Updated tsconfig.json template with DOM.Iterable and WebWorker libraries.

## v1.1.1 <Badge type="tip" text="3/25/2026" />

Fixed namespace for dependencies without bundle.config — uses BX in source environment, BX for bitrix/ extensions and window for others in project environment. Comments are no longer stripped from JS extensions, only from TypeScript.

## v1.1.0 <Badge type="tip" text="3/24/2026" />

New safeNamespaces option in bundle.config — safe dependency namespace access via optional chaining in the IIFE wrapper. Fixed copying large CSS images to dist and CSS ordering in bundles.

## v1.0.0 <Badge type="tip" text="3/24/2026" />

- `chef lint` command — extension linting via ESLint 9 with TypeScript support, caching, and auto-fix
- `chef diag` command — project diagnostics: top dependencies, bundle sizes, circular dependencies, unused extensions, usage search
- `chef aliases` and `chef init hooks` commands — TypeScript path alias generation and VCS hooks for auto-updating
- `chef --version` flag to check installed version
- Bundle minification via Terser instead of oxc-minify
- Extension config validation before build with detailed error messages
- Warning when `.env.test` is missing before running tests
- Test watcher debounce to prevent concurrent reruns
- `--include`/`--exclude` filters for diagnostic commands

## v0.0.0-beta.15 <Badge type="tip" text="3/13/2026" />

- Generate `.d.ts` namespace declarations for TypeScript extensions
- Strip comments from bundle output
- `**` glob pattern for deep extension matching
- Bundle CSS and dependencies into test bundle
- Structured diagnostics with CF error codes
- Replace internal dependencies: terser → oxc-minify, php-parser → built-in config.php parser, rollup-plugin-postcss → built-in CSS plugin, p-queue → built-in queue
- Remove unused dependencies (@vue/compiler-sfc, @rollup/plugin-typescript)
- Remove ora dependency from test and init reporters

## v0.0.0-beta.14 <Badge type="tip" text="3/11/2026" />

Added TypeScript type-checking during build. Errors are displayed with a code snippet, underline, and a clickable file link. If errors are found, the build stops before Rollup starts.

## v0.0.0-beta.13 <Badge type="tip" text="3/11/2026" />

- Fixed chef init when installed from npm
- Fixed message formatting in chef init
- Bilingual release notes (RU/EN) with per-locale changelog in docs

## v0.0.0-beta.12 <Badge type="tip" text="3/11/2026" />

- PhpStorm integration — run/debug tests, TeamCity reporter, CDP debugging
- New test reporter with live per-browser status updates
- Test bundle caching across browsers and Rollup module caching across extensions
- Project config `chef.config.ts` — deny rules, defaults, enforce policies
- Auto-replace environment variables in builds
- Improved Flow → TypeScript migration with new type transformations
- Production builds (`--production`), standalone bundles, custom Rollup plugins
- Lazy-load commands and plugins for faster cold start
- Bilingual documentation deployed to GitHub Pages
- npm publishing via Trusted Publisher (OIDC provenance)

