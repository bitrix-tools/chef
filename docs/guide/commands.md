# Команды

## chef build

Сборка расширений с помощью Rollup, Babel и PostCSS.

```bash
chef build [extensions...] [options]
```

| Параметр | Описание |
|----------|----------|
| `extensions` | Имена расширений или glob-паттерны (`main.core`, `ui.bbcode.*`) |
| `-w, --watch` | Отслеживать изменения и пересобирать |
| `-p, --path [path]` | Собрать конкретную директорию |
| `-v, --verbose` | Подробный вывод сборки |
| `-f, --force` | Пропустить проверки и принудительно пересобрать |
| `--production` | Production-режим (минификация, без source maps) |

```bash
chef build main.core ui.buttons    # Собрать конкретные расширения
chef build main.core -w            # Собрать и отслеживать изменения
chef build ui.bbcode.*             # Собрать прямые дочерние расширения
chef build im.v2.**                # Собрать все вложенные расширения
chef build                         # Собрать всё в текущей директории
chef build ui.buttons --production # Production-сборка
```

### Glob-паттерны

| Паттерн | Описание | Пример |
|---------|----------|--------|
| `*` | Один уровень вложенности | `ui.bbcode.*` → `ui.bbcode.parser`, `ui.bbcode.model` |
| `**` | Все уровни вложенности | `im.v2.**` → `im.v2.const`, `im.v2.provider.service.settings` |

::: tip
В zsh экранируйте glob-паттерны, чтобы предотвратить раскрытие оболочкой: `chef build ui.\*`
:::

## chef test

Запуск unit и E2E тестов через Playwright.

```bash
chef test [extensions...] [options]        # unit + e2e
chef test unit [extensions...] [file?]     # только unit
chef test e2e [extensions...] [file?]      # только e2e
chef test module [modules...] [options]    # сценарные тесты уровня модуля
```

| Параметр | Описание |
|----------|----------|
| `extensions` | Имена расширений или glob-паттерны |
| `modules` | Только для `module` — имена модулей (по умолчанию — модуль из текущей директории) |
| `file` | Только для `unit`/`e2e` — имя файла с тестами (`dom.test.ts`) |
| `-w, --watch` | Отслеживать изменения и перезапускать тесты |
| `-p, --path [path]` | Тестировать конкретную директорию |
| `--headed` | Запускать с видимым окном браузера |
| `--debug` | Открыть браузер с DevTools и sourcemaps |
| `--grep <pattern>` | Запускать только тесты, соответствующие паттерну |
| `--project <names>` | Запускать в конкретных браузерах (chromium, firefox, webkit); для e2e — имена проектов Playwright |
| `--console` | Печатать консольный вывод браузера (по умолчанию скрыт) |
| `--coverage` | Измерить [покрытие кода](/guide/testing#покрытие-кода) расширения тестами (в Chromium) |
| `--video [mode]` | Только e2e — [записывать видео](/guide/testing#запись-видео) в режиме Playwright; без значения — `retain-on-failure` |

```bash
chef test main.core ui.buttons                    # Все тесты
chef test unit main.core                          # Только unit
chef test unit main.core ./render-tag.test.ts     # Конкретный файл
chef test e2e ui.buttons                          # Только e2e
chef test ui.* --headed                           # Прямые дочерние, с видимым браузером
chef test im.v2.**                                # Все вложенные расширения
chef test main.core -w                            # Watch-режим
chef test main.core --debug                       # Отладка с DevTools
chef test --grep "should render"                  # Фильтрация по имени
chef test main.core --project chromium firefox    # Конкретные браузеры
chef test main.core --console                     # С консольным выводом браузера
chef test unit main.core --coverage               # Покрытие кода unit-тестами
chef test e2e ui.buttons --coverage               # Покрытие кода e2e-тестами
chef test e2e ui.buttons --video                  # Видео упавших e2e-тестов
chef test module crm                              # Сценарные тесты модуля crm
chef test module                                  # Модуль из текущей директории
```

Подкоманда `module` запускает сценарные E2E-тесты уровня модуля — для проверок, в которых участвует сразу несколько расширений. Подробнее в разделе [Сценарные тесты](/guide/testing-module).

## chef typecheck

Проверка типов TypeScript в расширениях.

```bash
chef typecheck [extensions...] [options]
```

| Параметр | Описание |
|----------|----------|
| `extensions` | Имена расширений или glob-паттерны |
| `-p, --path [path]` | Искать расширения, начиная с указанной директории |
| `--file <patterns...>` | Проверить конкретные файлы (пути относительно директории расширения) |
| `--exclude <patterns...>` | Исключить файлы из проверки (пути или glob-паттерны относительно директории расширения) |
| `--tests` | Проверить также TypeScript-файлы тестов расширения (`test/`, `tests/`) |
| `--tests-only` | Проверить только TypeScript-файлы тестов, без `src/` |

```bash
chef typecheck main.core                           # Проверить конкретное расширение
chef typecheck ui.bbcode.*                         # Проверить группу расширений
chef typecheck main.core --file src/lib/dom.ts     # Проверить конкретный файл
chef typecheck main.core --exclude 'src/legacy/**' # Исключить файлы из проверки
chef typecheck main.core --tests                   # Проверить и тесты
chef typecheck main.core --tests-only              # Проверить только тесты
chef typecheck                                     # Проверить всё в текущей директории
```

::: tip
При сборке (`chef build`) типы проверяются автоматически. Команда `chef typecheck` полезна, когда нужно проверить типы без полной сборки.
:::

## chef lint

Линтинг расширений через oxlint.

```bash
chef lint [extensions...] [options]
```

| Параметр | Описание |
|----------|----------|
| `extensions` | Имена расширений или glob-паттерны |
| `-p, --path [path]` | Искать и линтить расширения, начиная с указанной директории |
| `--fix` | Автоматически исправлять проблемы |
| `--file <patterns...>` | Линтить конкретные файлы (glob-паттерны относительно `src/`) |
| `--exclude <patterns...>` | Исключить файлы из линтинга (glob-паттерны относительно директории расширения) |
| `--no-cache` | Отключить кеширование (по умолчанию кеш включён) |
| `--lsp` | Запустить языковой сервер oxlint для редакторов на stdin/stdout |

```bash
chef lint main.core                        # Линтинг конкретного расширения
chef lint ui.*                             # Линтинг группы расширений
chef lint main.core --fix                  # Автоматическое исправление
chef lint main.core --file "*.ts"          # Линтить только .ts файлы
chef lint main.core --exclude 'src/old/**' # Исключить файлы из линтинга
```

### oxlint

chef берёт конфиг проекта, `oxlint.config.ts` или `.oxlintrc.json`,
а если его нет — пресеты Bitrix24: `@bitrix24/oxlint-config-bitrix24` и
`@bitrix24/oxlint-config-bitrix24-mobile`. Файлы, подходящие под `ignorePatterns` конфига проекта,
не линтятся, Flow-файлы тоже.

```bash
chef lint main.core                        # Линтинг через oxlint
chef lint -p ui --fix                      # Исправить весь модуль
```

- **Flow-файлы.** Парсера Flow в oxlint нет. chef линтит Flow-файл через копию, которую oxlint
  может прочитать и в которой сохранены все позиции оригинала: у maybe-типов (`?string`) убирается
  `?`, и файл линтится как TypeScript; у файла, который TypeScript прочитать не может, типы
  стираются пробелами. Находки, вызванные самим преобразованием, не выводятся, как и форматирование
  внутри аннотаций Flow-типов. С `--fix` исправления переносятся обратно в оригинал; файлы со
  стёртыми типами выводятся, но не исправляются.
- **Файлы, которые не удалось разобрать,** выводятся с ошибкой разбора, а не пропускаются молча.
- **Скорость.** Расширения уходят в oxlint группами по мере того, как находятся, один процесс oxlint
  линтит сотни файлов; результаты выводятся по порядку, как только готова их группа.
- **Позиции** выводятся в колонках UTF-16, как у ESLint.

### Языковой сервер

`chef lint --lsp` (или бинарник `chef-oxlint --lsp`) запускает языковой сервер oxlint за прокси,
который понимает Flow-файлы так же, как `chef lint`. Редакторам, которые запускают бинарник oxlint
как языковой сервер, можно указать `chef-oxlint`: с `--lsp` он запускает языковой сервер chef,
остальные аргументы передаёт oxlint без изменений. Без аргументов `chef-oxlint` тоже запускает
языковой сервер, если первым на стандартный ввод приходит сообщение LSP, как это делают редакторы.
См. [PhpStorm](./phpstorm-plugin.md#oxlint).

## chef diag

Диагностика и анализ расширений по всему проекту.

```bash
chef diag <subcommand> [options]
```

### Подкоманды

| Подкоманда | Описание |
|------------|----------|
| `top-used` | Самые востребованные расширения (по числу зависимых) |
| `top-deps` | Расширения с наибольшим числом прямых зависимостей |
| `top-deps-tree` | Расширения с наибольшим деревом транзитивных зависимостей |
| `top-bundle-size` | Расширения с самыми тяжёлыми бандлами (JS + CSS + ассеты) |
| `top-total-size` | Расширения с наибольшим суммарным размером (свой код + зависимости) |
| `deps-tree` | Дерево зависимостей расширения |
| `bundle-size` | Размер бандла расширения (JS + CSS + ассеты) |
| `config` | Поиск расширений по параметрам `bundle.config` |
| `unused-deps` | Расширения с неиспользуемыми зависимостями |
| `circular-deps` | Проверка на циклические зависимости |
| `circular-imports` | Проверка на циклические импорты между файлами |
| `find-usages` | Поиск использований JS-кода расширения (импорты, namespace, наследование) |
| `find-loaders` | Поиск PHP-подключений расширения (`Extension::load`, `CJSCore::Init`, `config.php rel`) |
| `unused` | Расширения, на которые никто не ссылается |
| `re-exports` | Расширения, которые ре-экспортируют символы из других расширений |
| `baseline` | Проверка использования веб-фич, не поддерживаемых целевыми браузерами |

### Общие параметры

| Параметр | Описание |
|----------|----------|
| `-p, --path [path]` | Сканировать расширения, начиная с указанной директории |
| `-l, --limit <n>` | Ограничить количество результатов (по умолчанию: 20) |
| `-i, --include <patterns>` | Показать только расширения, соответствующие glob-паттерну |
| `-x, --exclude <patterns>` | Исключить расширения по glob-паттерну |
| `--sort <column>` | Сортировка по колонке (для `top-bundle-size` и `top-total-size`) |

Паттерны поддерживают `*`, `**`, `?`, `[abc]` и другие glob-конструкции. Несколько паттернов через запятую или повторением опции:

```bash
--include 'ui.*'                # Только расширения ui.*
--exclude 'main.*,im.*'        # Все, кроме main.* и im.*
--include 'ui.*' -x 'ui.vue.*' # ui.*, но без ui.vue.*
```

### Примеры

```bash
chef diag top-used                             # Самые востребованные расширения
chef diag top-bundle-size --limit 10           # TOP 10 тяжёлых бандлов
chef diag top-bundle-size --sort js            # Сортировка по размеру JS
chef diag top-total-size --sort own            # Сортировка по собственному размеру
chef diag top-used --exclude 'main.*,im.*'     # Исключить main и im из результатов
chef diag deps-tree im.v2.application.core     # Дерево зависимостей расширения
chef diag deps-tree main.core --depth 2        # Ограничить глубину дерева
chef diag deps-tree main.core --why ui.vue3    # Найти путь до конкретной зависимости
chef diag bundle-size ui.buttons               # Размер бандла расширения
chef diag bundle-size crm.timeline --with-deps # С размером всех зависимостей
chef diag circular-deps                        # Все циклические зависимости
chef diag circular-deps main.core              # Проверить конкретное расширение
chef diag unused-deps                          # Неиспользуемые зависимости
chef diag find-usages ui.buttons               # Сводка использований ui.buttons (JS)
chef diag find-usages ui.notification --list   # Полный список локаций
chef diag find-usages ui.notification --imports UI                       # Только файлы с import { UI }
chef diag find-usages ui.notification --namespace BX.UI.Notification.Center
chef diag find-usages ui.notification --kind extends                     # Только наследники
chef diag find-loaders ui.notification         # Где extension подключают из PHP
chef diag config --key namespace               # Расширения с namespace в конфиге
chef diag config --key minification --missing  # Расширения без минификации
chef diag config --key input --except          # Расширения с параметрами кроме input
chef diag unused                               # Неиспользуемые расширения
chef diag re-exports                           # Ре-экспорты символов из других расширений
chef diag re-exports 'calendar.*'              # Только в calendar.*
chef diag re-exports 'im.v2.**' ui.text-editor # Несколько паттернов сразу
chef diag baseline                             # Обзор несовместимых фич по всем расширениям
chef diag baseline ui.buttons                  # Проверить конкретное расширение
```

## chef aliases

Регенерация алиасов путей для TypeScript (`aliases.tsconfig.json`).

```bash
chef aliases [options]
```

| Параметр | Описание |
|----------|----------|
| `-p, --path [path]` | Корень проекта для сканирования расширений |
| `-q, --quiet` | Тихий режим — однострочный вывод без цветов |

```bash
chef aliases                       # Перегенерировать алиасы
chef aliases -q                    # Тихий режим (для скриптов и хуков)
```

Обычно запускается автоматически через VCS-хуки (см. `chef init hooks`).

## chef create

Создание нового расширения Bitrix со стандартной структурой файлов.

```bash
chef create <name> [options]
```

| Параметр | Описание |
|----------|----------|
| `name` | Имя расширения (`my.extension`) |
| `-p, --path [path]` | Создать в указанной директории |
| `-t, --tech [tech]` | Технология: `ts` или `js`. По умолчанию определяется автоматически по окружению |
| `-f, --force` | Перезаписать без подтверждения |

```bash
chef create my.extension                          # TypeScript-расширение
chef create my.extension --tech js                # JavaScript-расширение
chef create my.extension -p ./local/js/vendor     # В конкретной директории
```

Сгенерированные файлы:

```
my.extension/
├── bundle.config.ts
├── config.php
└── src/
    └── my.extension.ts
```

## chef init

Инициализация окружения сборки и тестирования.

### chef init build

Инициализация TypeScript, алиасов путей и browserslist.

```bash
chef init build [options]
```

| Параметр | Описание |
|----------|----------|
| `-p, --path [path]` | Инициализировать в указанной директории |

Команда:
1. Сканирует все расширения в проекте
2. Генерирует `aliases.tsconfig.json` с алиасами путей для каждого расширения
3. Создаёт `tsconfig.json` с рекомендованными настройками
4. Создаёт `.browserslistrc` с рекомендованными целевыми браузерами

Подробнее — в разделе [TypeScript](/guide/typescript).

### chef init tests

Инициализация тестового окружения Playwright.

```bash
chef init tests [options]
```

| Параметр | Описание |
|----------|----------|
| `-p, --path [path]` | Инициализировать в указанной директории |

Создаёт `playwright.config.ts` и `.env.test` в корне проекта.

Подробнее — в разделе [Тестирование](/guide/testing).

### chef init hooks

Установка VCS-хуков для автоматического обновления алиасов путей.

```bash
chef init hooks [options]
```

| Параметр | Описание |
|----------|----------|
| `-p, --path [path]` | Корень проекта, где будут установлены хуки |

Поддерживает Git и Mercurial. Хуки запускают `chef aliases --quiet` после pull, merge, checkout и rebase, чтобы `aliases.tsconfig.json` всегда оставался актуальным.

### chef init agents

Подключение справки chef для AI-агентов.

```bash
chef init agents [options]
```

| Параметр | Описание |
|----------|----------|
| `-p, --path [path]` | Корень проекта, куда будут записаны инструкции |

Добавляет в `AGENTS.md` (и в существующий `CLAUDE.md`) блок, который отправляет агента к `chef help agent`. Подробнее — в разделе [AI-агенты](/guide/ai-agents).

## chef baseline

Проверка доступности веб-фич для текущих browser targets проекта.

```bash
chef baseline [query] [options]
```

| Параметр | Описание |
|----------|----------|
| `query` | ID фичи или поисковый запрос (`subgrid`, `"private fields"`, `Promise.any`) |
| `--list` | Вывести все поддерживаемые и транспилируемые фичи |
| `-p, --path [path]` | Путь к проекту (для чтения `.browserslistrc`) |

Без аргументов или с `--list` выводит полный список доступных фич, сгруппированный по категориям (JavaScript, CSS, API, HTML).

### Поиск фич

Поиск работает по ID, названию, описанию и MDN-идентификаторам (`compat_features`). Запросы автоматически нормализуются — пробелы конвертируются в дефисы для сопоставления с ID.

```bash
chef baseline subgrid                 # Поиск по ID
chef baseline "private fields"        # Поиск по compat_features
chef baseline "container queries"     # Поиск CSS-фичи
chef baseline "Promise.any"           # Поиск JS API
```

### Статусы

В результатах отображается статус относительно текущих targets:

- `✓ supported` — нативно поддерживается всеми целевыми браузерами
- `~ transpiled` — JS-синтаксис, транспилируется Babel
- `✗ unsupported` — не поддерживается, требуется полифил или фолбэк

Для фич, транспилируемых Babel, отображается детализация по каждому трансформу — какие работают нативно, какие будут транспилированы.

### Примеры

```bash
chef baseline                         # Все доступные фичи (supported + transpiled)
chef baseline class-syntax            # Детали фичи с Babel-трансформами
chef baseline "arrow functions"       # Поиск по описанию
chef baseline --list                  # Полный список по категориям
```

## chef flow-to-ts

Миграция кода с типизацией Flow.js в TypeScript.

```bash
chef flow-to-ts [extensions...] [options]
```

| Параметр | Описание |
|----------|----------|
| `extensions` | Имена расширений или glob-паттерны (`main.core`, `ui.bbcode.*`) |
| `-p, --path [path]` | Мигрировать конкретную директорию |
| `--rm-ts` | Удалить существующие `.ts` файлы после миграции |
| `--rm-js` | Удалить оригинальные `.js` файлы после миграции |

Что делает:
- Переименовывает `.js` файлы в `.ts` через `hg rename`
- Конвертирует синтаксис Flow в эквиваленты TypeScript
- Обновляет `bundle.config.js` → `bundle.config.ts`

Подробнее — в разделе [Flow.js → TypeScript](/guide/flow-to-ts).

## chef help

Справка по командам и справка для AI-агентов.

```bash
chef help [command...]
```

```bash
chef help                    # Список команд
chef help build              # Все опции команды
chef help test unit          # Опции подкоманды
chef help agent              # Справка для AI-агентов
```

`chef help agent` печатает справку для AI-агентов, которая соответствует установленной версии chef. Подробнее — в разделе [AI-агенты](/guide/ai-agents).

## Коды выхода

Ошибку можно определить по коду выхода — chef можно запускать в CI и git-хуках без разбора вывода.

| Код | Когда |
|-----|-------|
| `0` | Команда выполнена без ошибок |
| `1` | Ошибка сборки, линтинга, проверки типов или упавшие тесты; расширение не найдено; `chef diag` нашёл проблемы (с `--reporter json` — только если проверку не удалось выполнить) |
| `2` | Несовместимые опции (например, `--watch` с `--reporter json`) |
| `130`, `143` | Режим `--watch` остановлен через `Ctrl+C` (`SIGINT`) или `SIGTERM` |
