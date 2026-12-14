# Формат ответа

`--reporter json` использует **две формы ответа** в зависимости от природы команды.

## Общее: метаданные и поле `error`

Каждый ответ начинается с одинакового набора полей:

```jsonc
{
  "chefVersion": "1.10.0",   // версия chef
  "cwd": "/path/to/project", // рабочая директория, в которой запустили команду
  "success": true,           // итоговый успех
  "command": "build"         // 'build' | 'lint' | 'test' | 'test.coverage' | 'typecheck' | 'diag.<sub>'
}
```

`error` появляется в корне **только** при катастрофическом сбое до того, как команда успела что-то выполнить (например, `cwd` не существует, не нашёлся корень проекта, конфликт опций):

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

Если команда успела дойти до работы с расширениями и упала на каком-то из них — `error` корня будет отсутствовать, конкретные ошибки попадут в `extensions[].errors[]`.

## Форма 1: операции (`build`, `lint`, `test`, `typecheck`)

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

- `extensions[]` — результаты по каждому найденному расширению.
- `notFound[]` — имена/паттерны, которые не разрешились в существующие расширения. Не приводят к `success: false` сами по себе — потребитель решает, считать ли это ошибкой.
- `summary` — агрегаты по расширениям. Счётчики `total/passed/failed` всегда считают расширения. Агрегаты по «единицам внутри» (тестам, lint-сообщениям) живут в `summary.<command-specific>` (см. ниже).

### `JsonExtensionResult<TDetails>`

```ts
type JsonExtensionResult<TDetails> = {
  name: string;
  path: string;          // абсолютный путь к расширению
  success: boolean;
  durationMs: number;
  details: TDetails;     // зависит от команды — см. ниже
  errors: JsonErrorPayload[];
  warnings: JsonErrorPayload[];
};
```

### `JsonSummary`

```ts
type JsonSummary = {
  total: number;       // расширений всего
  passed: number;
  failed: number;
  durationMs: number;
  errorCount: number;  // суммарно по всем extensions[].errors
  warningCount: number;
};
```

Дополнительные поля у конкретных команд:

| Команда     | Дополнительные поля `summary`                                              |
|-------------|----------------------------------------------------------------------------|
| `build`     | —                                                                          |
| `lint`      | `fixedCount`                                                               |
| `test`      | `tests: { total, passed, failed, skipped, flaky }` — агрегат по самим тестам |
| `typecheck` | `skippedCount` — количество расширений, пропущенных как не-TypeScript      |

### `JsonErrorPayload`

```ts
type JsonErrorPayload = {
  code: string;          // код из таблицы CF либо rule id линтера
  message: string;       // текст без имени плагина и пути с позицией — они в file, line, column
  file?: string;         // абсолютный путь, где есть локация
  line?: number;
  column?: number;
  frame?: string;        // фрагмент исходника с пометкой строки — для build/typecheck/test
};
```

### `details` по командам

#### `build`

```ts
type BuildDetails = {
  bundles: { file: string; size: number }[];  // file — относительный к extensions[].path
  dependencies: string[];
  inlined: string[];  // расширения из inline, встроенные в бандл
  standalone: boolean;
};
```

Пример:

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

Сами сообщения linter'а — в `errors[]` и `warnings[]` корня extension. Группировку по файлам делайте сами (`jq 'group_by(.file)'`).

#### `typecheck`

```ts
type TypecheckDetails = {
  skipped: boolean;       // true для не-TS расширений
  skipReason?: string;
  errorCount: number;
};
```

TS-ошибки — в `errors[]` корня extension, с полем `frame` (фрагмент исходника).

#### `test`

```ts
type TestDetails = {
  unit: TestKindDetails;
  e2e: TestKindDetails;
  coverage?: CoverageReport;      // с --coverage у расширения с unit- и e2e-тестами: общий итог обоих видов, пороги проверяются по нему
};

type TestKindDetails = {
  ran: boolean;
  listed?: boolean;        // true — тесты только перечислены (--list), не запускались
  skipReason?: string;
  durationMs: number;
  browsers: string[];      // 'chromium', 'firefox', 'webkit' — реальные имена
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;           // из passed: прошли не с первой попытки (повторы, --retries)
  total: number;
  tests: TestEntry[];
  consoleLogs: { type: string; text: string }[];
  runErrors: JsonErrorPayload[];  // ошибки запуска, не привязанные к тесту: сломанный конфиг, спека не компилируется
  coverage?: CoverageReport;      // с --coverage: покрытие исходников этим видом тестов; нет, если в прогоне не было Chromium
};

type CoverageReport = {
  summary: CoverageSummary;                         // итог по расширению (у модуля — по загруженным расширениям)
  files: {
    file: string;                                   // путь от корня расширения: 'src/parser.ts' (у модуля — от install/js/<модуль>/)
    summary: CoverageSummary;
    uncoveredLines: string;                         // непокрытые строки диапазонами: '11-13,23'
  }[];
  outputDirectory: string;                          // где lcov.info, cobertura-coverage.xml, index.html
  thresholds: Partial<Record<'statements' | 'branches' | 'functions' | 'lines', number>>;  // пороги из bundle.config, без perFile; {}, если не заданы, и у модуля
  shortfalls: {                                     // метрики ниже порога из bundle.config
    metric: string;
    actual: number;
    expected: number;
    file?: string;                                  // файл ниже порога (perFile), путь как в files; нет — итог
    extension?: string;                             // у модуля: расширение, по порогам которого проверено
  }[];
  warnings: string[];                               // что не вошло в отчёт и почему: бандл другой сборки на стенде, нет source map
};

type CoverageSummary = Record<'statements' | 'branches' | 'functions' | 'lines', {
  covered: number;
  total: number;
  pct: number;                                      // процент, округлён вниз до сотых; 100, если total = 0
}>;

type TestEntry = {
  suite: string[];                                  // путь suite через describe/context
  title: string;
  status: 'passed' | 'failed' | 'skipped' | 'listed';
  results: Record<string, BrowserTestResult>;       // ключ — имя браузера
};

type BrowserTestResult = {
  status: 'passed' | 'failed' | 'skipped' | 'listed';
  durationMs?: number;
  failure?: TestFailure;
  retries?: number;                                 // сколько повторов понадобилось; > 0 у passed — тест нестабилен
  attachments?: { name: string; contentType: string; path: string }[];  // скриншоты, видео, trace
  skipped?: boolean;                                // у listed (--list): тест будет пропущен
  skipReason?: string;                              // у skipped или listed-пропускаемого e2e-теста: причина из test.skip('причина')
};

type TestFailure = {
  message: string;
  file?: string;
  line?: number;
  column?: number;
  frame?: string;                                   // фрагмент исходника с указателем
  diff?: { actual: unknown; expected: unknown };    // для assert.deepEqual и т.п.
};
```

По умолчанию unit-тесты прогоняются во **всех** браузерах из `playwright.config.ts`, кроме проектов с `default: false`. `--project chromium` сужает до одного.

Повторы считаются по итоговой попытке: тест, прошедший со второго раза, попадает в `passed` и в `flaky`, а упавший на всех попытках — в `failed`. Повторы включаются через `retries` в `playwright.config.ts` или опцию `--retries`.

`skipReason` в `BrowserTestResult` — причина пропуска e2e-теста, переданная в `test.skip('причина')`, `test.skip(условие, 'причина')` или `test.fixme(...)`, в том числе на уровне `describe`. Хранится по браузерам: условный пропуск может сработать только в одном. Поля нет, если причина не указана, и у unit-тестов — `it.skip` и `this.skip()` в Mocha причину не принимают.

С `--list` тесты не запускаются: у каждого браузера `status: 'listed'`, а тест, который будет пропущен, получает `skipped: true` и, если причина известна до запуска, `skipReason`. Известны только пропуски, которые Playwright вычисляет при загрузке файла: `test.skip('название', ...)` и `test.fixme(...)` (без причины), `test.skip(условие, 'причина')` в теле `describe`. Вызов в теле теста и `test.skip(({ browserName }) => ..., 'причина')` срабатывают только при запуске — в списке у такого теста `skipped` нет. У unit-тестов `skipped: true` ставят `it.skip` и `describe.skip`, причины нет. Подробнее — в [листинге без прогона](../testing#листинг-без-прогона).

В корневом `extensions[].errors[]` для каждого упавшего теста создаётся запись с `frame`/`file`/`line`/`column` — без полного стек-трейса.

Если прогнаны оба вида тестов с `--coverage`, `coverage` у unit- и e2e-части приходит без порогов (`thresholds: {}`, `shortfalls: []`), а недобор до порога общего итога — ошибками `CF.COVERAGE_BELOW_THRESHOLD` в `errors[]`. Если один из видов покрытия не дал, общий итог считается по другому.

#### `test.coverage`

Отчёт о покрытии без прогона тестов: `chef test coverage <расширение> --reporter json` (см. [отчёт без прогона](../testing#отчет-без-прогона-тестов)).

```ts
type TestCoverageDetails = {
  unit?: SavedKindCoverage;       // последний замер unit-тестов; нет, если не сохранён
  e2e?: SavedKindCoverage;        // последний замер e2e-тестов; нет, если не сохранён
  coverage?: CoverageReport;      // общий итог, если сохранены оба вида
};

type SavedKindCoverage = {
  measuredAt: string;             // когда измерено, ISO 8601
  coverage: CoverageReport;       // пороги — только если сохранён один вид
};
```

Расширение без сохранённых замеров, названное по имени, приходит с `success: false` и ошибкой `CF.COVERAGE_DATA_NOT_FOUND`; найденное по маске или в `--path` в ответ не попадает. Если замеров не нашлось ни у одного расширения, ошибка `CF.COVERAGE_DATA_NOT_FOUND` приходит в корневом `error`. Недобор до порога — ошибки `CF.COVERAGE_BELOW_THRESHOLD`, исходники, изменённые после замера, — предупреждение `CF.COVERAGE_DATA_OUTDATED` в `warnings[]`.

## Форма 2: отчёты (`diag.*`)

```ts
type JsonReportResult<TData> = {
  chefVersion: string;
  cwd: string;
  success: boolean;
  command: string;             // 'diag.top-used', 'diag.circular-deps', ...
  data: TData;                 // см. таблицу ниже
  durationMs: number;
  error?: JsonErrorPayload;
};
```

В отличие от операций нет `extensions[]` — вместо него один блок `data` со специфичной для подкоманды структурой.

| Команда                       | `data`                                                                                |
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
| `diag deps-tree`              | tagged union по `mode`: `'tree' \| 'flat' \| 'why' \| 'not-found'`                    |
| `diag bundle-size`            | `{ extension, own, dependencies?, total? }` либо `{ extension, notFound: true }`      |
| `diag config`                 | tagged union по `mode`: `'match' \| 'except' \| 'missing'`                            |

Конкретные поля смотрите в TypeScript-определениях `src/reporters/json/diag.ts`.
