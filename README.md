<p align="center">
  <img src=".github/assets/logo.svg" width="140" alt="Chef Logo">
</p>

<h1 align="center">Chef</h1>

<p align="center">
  <b>CLI-инструмент для сборки, тестирования и поддержки JS-расширений Bitrix</b>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@bitrix/chef"><img src="https://img.shields.io/npm/v/@bitrix/chef.svg?style=flat-square&colorA=18181B&colorB=28CF8D" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@bitrix/chef"><img src="https://img.shields.io/npm/dm/@bitrix/chef.svg?style=flat-square&colorA=18181B&colorB=28CF8D" alt="npm downloads"></a>
  <a href="https://github.com/bitrix-tools/chef/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-28CF8D?style=flat-square&colorA=18181B" alt="License"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-%5E22.22.2_%7C%7C_%5E24.15.0_%7C%7C_%3E%3D26.0.0-28CF8D?style=flat-square&colorA=18181B" alt="Node.js"></a>
  <a href="https://bitrix-tools.github.io/chef/"><img src="https://img.shields.io/badge/docs-bitrix--tools.github.io%2Fchef-28CF8D?style=flat-square&colorA=18181B" alt="Documentation"></a>
</p>

<p align="center">
  <a href="./README.en.md">English</a>
</p>

<br>

## Возможности

- **TypeScript First** — нативная поддержка TypeScript с автоматической транспиляцией
- **Сборка** — бандлер на основе Rollup с Babel, PostCSS и автозаменой `process.env.NODE_ENV`
- **Тесты** — unit-тесты (Mocha + Chai) в реальных браузерах через Playwright и E2E-тесты
- **Линтинг** — oxlint с пресетами Bitrix24 и языковой сервер для редакторов
- **Scaffold** — создание новых расширений командой `chef create`
- **Миграция** — конвертация Flow.js в TypeScript командой `chef flow-to-ts`
- **Диагностика** — анализ зависимостей, размеров бандлов, циклических зависимостей и неиспользуемых расширений

<br>

## Быстрый старт

```bash
npm install -g @bitrix/chef
```

Инициализация окружения сборки:

```bash
chef init build
```

Создание и сборка первого расширения:

```bash
chef create my.extension
chef build my.extension
```

<br>

## Команды

| Команда | Описание |
|---------|----------|
| `chef build` | Сборка расширений (TypeScript, Babel, PostCSS) |
| `chef test` | Запуск unit и E2E тестов (подкоманды `unit`/`e2e`/`module` для раздельного запуска) |
| `chef typecheck` | Проверка типов TypeScript в расширениях |
| `chef lint` | Линтинг расширений через oxlint |
| `chef diag` | Диагностика: зависимости, размеры бандлов, циклы, неиспользуемые расширения |
| `chef baseline` | Проверка доступности веб-фич для текущих browser targets |
| `chef create <name>` | Создание нового расширения |
| `chef aliases` | Регенерация алиасов путей для TypeScript |
| `chef init build` | Инициализация TypeScript, алиасов и browserslist |
| `chef init tests` | Инициализация тестового окружения |
| `chef init hooks` | Установка VCS-хуков для автообновления алиасов |
| `chef init agents` | Подключение справки chef для AI-агентов (`AGENTS.md`, `CLAUDE.md`) |
| `chef flow-to-ts` | Миграция Flow.js в TypeScript |
| `chef help agent` | Справка для AI-агентов под установленную версию chef |

<br>

## Конфигурация

Создайте `bundle.config.ts` в директории расширения:

```ts
export default {
  input: './src/my.extension.ts',
  output: {
    js: './dist/my.extension.bundle.js',
    css: './dist/my.extension.bundle.css',
  },
  namespace: 'BX.MyExtension',
};
```

### Параметры

| Параметр | Тип | Описание |
|----------|-----|----------|
| `input` | `string` | Точка входа (`.ts`, `.js` или `.css`) |
| `output` | `string \| {js?, css?}` | Путь к выходному бандлу |
| `namespace` | `string` | Глобальный неймспейс для экспортов |
| `concat` | `{js?: string[], css?: string[]}` | Конкатенация файлов в указанном порядке |
| `targets` | `string \| string[]` | Целевые браузеры для транспиляции |
| `sourceMaps` | `boolean` | Генерация source maps |
| `minification` | `boolean \| object` | Минификация через Terser |
| `treeshake` | `boolean` | Удаление неиспользуемого кода (по умолчанию: true) |
| `plugins` | `Plugin[]` | Кастомные Rollup-плагины |
| `resolveNodeModules` | `boolean` | Резолв зависимостей из node_modules |
| `babel` | `boolean` | Включение/отключение Babel (по умолчанию: true) |
| `transformClasses` | `boolean \| string[]` | Транспиляция классов — все (`true`) или по именам |
| `rebuild` | `string[]` | Расширения для пересборки после сборки текущего |
| `emitDeclaration` | `boolean` | Генерация `.d.ts` с namespace-декларациями (по умолчанию: true) |
| `safeNamespaces` | `boolean` | Безопасные обращения к неймспейсам зависимостей через optional chaining |
| `banner` | `string \| {top?, bottom?}` | Комментарий в начале и/или в конце JS-бандла |
| `standalone` | `boolean \| object` | Автономная сборка с инлайном зависимостей |
| `cssImages` | `object` | Обработка изображений в CSS (`type`, `maxSize`, `absolutePaths`) |
| `baseline` | `boolean` | Проверка доступности веб-фич при сборке (по умолчанию: true) |

> Также поддерживается JavaScript-конфигурация (`bundle.config.js`).

### Проектный конфиг

Файл `chef.config.ts` в корне проекта задаёт правила для всех расширений:

```ts
export default {
  deny: {
    sfc: true,                         // запретить Vue SFC
    exportDefault: true,               // запретить export default
    standalone: {
      severity: 'warning',             // или предупреждать
      message: 'Standalone не рекомендуется',
    },
  },
  defaults: { targets: 'last 2 versions' },
  enforce: { sourceMaps: false },
};
```

- **deny** — запрет опций (`error` блокирует сборку, `warning` показывает предупреждение)
- **defaults** — значения по умолчанию (можно переопределить в `bundle.config`)
- **enforce** — принудительные значения (нельзя переопределить)

<br>

## Browserslist

Chef использует [browserslist](https://github.com/browserslist/browserslist) для определения целевых браузеров при транспиляции через Babel и автопрефиксинге CSS.

По умолчанию Chef нацеливается на `baseline widely available` — браузеры с [широкой поддержкой](https://web-platform-dx.github.io/web-features/) современных веб-возможностей.

### Как это работает

1. Если `targets` указан в `bundle.config.ts` — используется он
2. Иначе Chef ищет файл `.browserslistrc` вверх по дереву директорий
3. Если файл не найден — используется `baseline widely available`

### Кастомные цели

Указать цели напрямую в конфиге:

```ts
export default {
  // ...
  targets: ['last 2 versions', 'not dead'],
};
```

Или создать файл `.browserslistrc` в корне проекта (команда `chef init build` создаст его автоматически):

```
baseline widely available
```

<br>

## Структура проекта

```
local/js/vendor/extension/
├── bundle.config.ts           # Конфигурация сборки
├── config.php                 # Конфиг расширения Bitrix
├── src/
│   └── extension.ts           # Точка входа (имя совпадает с расширением)
├── dist/
│   ├── extension.bundle.js    # Скомпилированный бандл
│   ├── extension.bundle.d.ts  # Декларации типов (TypeScript)
│   └── extension.bundle.css   # Скомпилированные стили
└── test/
    ├── unit/                  # Unit-тесты (Mocha + Chai)
    │   └── example.test.ts
    └── e2e/                   # E2E-тесты (Playwright)
        └── example.spec.ts
```

Конфигурация TypeScript (`tsconfig.json`) размещается в корне проекта и используется всеми расширениями. Создаётся командой `chef init build`.

> Также поддерживаются JavaScript-расширения (точки входа `.js`).

<br>

## Настройка TypeScript

Инициализация окружения сборки:

```bash
chef init build
```

Команда:

1. **Сканирует все расширения** в проекте
2. **Генерирует `aliases.tsconfig.json`** с алиасами путей для каждого расширения
3. **Создаёт `tsconfig.json`** с рекомендованными настройками
4. **Создаёт `.browserslistrc`** с рекомендованными целевыми браузерами

После инициализации можно импортировать расширения по имени:

```ts
import { Loc, Tag } from 'main.core';
import { Button } from 'ui.buttons';
```

> Если `tsconfig.json` уже существует, команда предложит перезаписать его. Можно вручную добавить `"extends": "./aliases.tsconfig.json"` в существующий конфиг.

<br>

## Настройка тестов

Для запуска unit и E2E тестов необходимо сначала инициализировать тестовое окружение:

```bash
chef init tests
```

Создаёт два файла в корне проекта:

| Файл | Описание |
|------|----------|
| `playwright.config.ts` | Конфиг Playwright для запуска unit и E2E тестов в браузере |
| `.env.test` | Учётные данные для автоматической аутентификации при тестировании |

### Настройка `.env.test`

Заполните учётные данные вашей локальной установки Bitrix:

```env
BASE_URL=http://localhost
LOGIN=admin
PASSWORD=your_password
```

> **Безопасность:** Не коммитьте `.env.test` в систему контроля версий — файл содержит конфиденциальные данные.

### Установка браузеров Playwright

```bash
npx playwright install
```

### Запуск тестов

```bash
chef test main.core                       # Тестирование конкретного расширения
chef test ui.* --headed                   # Прямые дочерние, с видимым браузером
chef test im.v2.**                        # Все вложенные расширения
chef test main.core -w                    # Watch-режим
chef test --grep "should render"          # Фильтр по имени теста
chef test main.core --debug               # Открыть браузер с DevTools и sourcemaps
chef test main.core --project chromium    # Запуск только в конкретном браузере
chef test module crm                      # Сценарные тесты модуля (несколько расширений)
chef test e2e ui.buttons --update-snapshots   # Опции Playwright уходят раннеру как есть
```

<br>

## Требования

- Node.js 22.22.2+, 24.15+ или 26+
- Проект на Bitrix или директория с исходниками модуля

<br>

## Лицензия

[MIT](./LICENSE)

<br>

---

<p align="center">
  Создано для разработчиков Bitrix
</p>
