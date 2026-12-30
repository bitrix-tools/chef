# TypeScript

Chef поддерживает [TypeScript](https://www.typescriptlang.org/) из коробки — компиляция `.ts` файлов встроена в конвейер сборки. Никаких дополнительных настроек для сборки не требуется.

## Инициализация

Для работы TypeScript в IDE и корректной проверки типов нужно инициализировать конфигурацию:

```bash
chef init build
```

Команда создаёт три файла в корне проекта:

| Файл | Описание |
|------|----------|
| `aliases.tsconfig.json` | Алиасы путей для всех расширений в проекте |
| `tsconfig.json` | Основной конфиг TypeScript, расширяет алиасы |
| `.browserslistrc` | Целевые браузеры для Babel и PostCSS |

После инициализации TypeScript-расширения создаются автоматически:

```bash
chef create ui.buttons    # создаст bundle.config.ts и src/ui.buttons.ts
```

## Конфигурация

### tsconfig.json

Генерируется с рекомендованными настройками:

```json
{
  "extends": "./aliases.tsconfig.json",
  "compilerOptions": {
    "module": "ESNext",
    "target": "ESNext",
    "moduleResolution": "bundler",
    "esModuleInterop": true,
    "allowJs": true,
    "checkJs": false,
    "strict": true,
    "lib": ["ESNext", "DOM", "DOM.Iterable", "WebWorker"]
  },
  "include": [
    "**/*.ts"
  ]
}
```

Если `tsconfig.json` уже существовал, Chef спросит, перезаписать ли его (по умолчанию — нет). Если вы сохранили существующий файл, добавьте строку вручную:

```json
{
  "extends": "./aliases.tsconfig.json",
  // ваши настройки...
}
```

### aliases.tsconfig.json

Автоматически генерируется на основе всех расширений в проекте:

```json
{
  "compilerOptions": {
    "types": ["./bitrix/js/ui/dev/src/ui.dev.ts"],
    "paths": {
      "main.core": ["./bitrix/js/main/core/src"],
      "ui.buttons": ["./local/js/ui/buttons/src"]
    }
  }
}
```

Пути в `paths` отсчитываются от папки, в которой лежит `aliases.tsconfig.json`, поэтому `baseUrl` не нужен — TypeScript 7 его больше не поддерживает. Если в файле остался `baseUrl` от прошлых версий Chef, перегенерируйте алиасы.

Благодаря этому импорты расширений по имени работают и в редакторе, и при проверке типов:

```ts
import { Loc, Tag } from 'main.core';
import { Button } from 'ui.buttons';
```

### Обновление алиасов

При добавлении новых расширений в проект алиасы нужно регенерировать:

```bash
chef init build
```

Команда пересканирует все расширения и обновит `aliases.tsconfig.json`. `tsconfig.json` при этом не перезаписывается.

## Типизация Bitrix API

Расширение `ui.dev` предоставляет типы для глобального объекта `BX` и других API Bitrix. Chef автоматически подключает его в `aliases.tsconfig.json` через поле `types`, если расширение найдено в проекте.

После этого в коде доступна типизация:

```ts
BX.message('hello');          // тип string
BX.ready(() => { /* ... */ }); // колбэк
```

## Написание расширений

### Точка входа

Все публичные классы и функции экспортируются из точки входа:

```ts
// src/ui.buttons.ts
export class Button {
  #node: HTMLElement;

  constructor(private options: { text: string }) {
    this.#node = document.createElement('button');
    this.#node.textContent = options.text;
  }

  render(): HTMLElement {
    return this.#node;
  }
}

export class ButtonGroup {
  #buttons: Button[] = [];

  add(button: Button): this {
    this.#buttons.push(button);
    return this;
  }
}
```

### Импорт зависимостей

Другие расширения импортируются по имени — как npm-пакеты:

```ts
import { Tag, Loc } from 'main.core';
import { Button } from 'ui.buttons';
import { Popup } from 'main.popup';
```

При сборке Chef подменяет эти импорты на обращения к глобальным неймспейсам зависимостей, а сами зависимости записывает в `config.php`.

### bundle.config.ts

Конфиг сборки тоже типизирован — импортируйте `BundleConfig` из `@bitrix/chef`:

```ts
import type { BundleConfig } from '@bitrix/chef';

export default {
  input: './src/ui.buttons.ts',
  output: {
    js: './dist/ui.buttons.bundle.js',
    css: './dist/ui.buttons.bundle.css',
  },
  namespace: 'BX.UI.Buttons',
} as BundleConfig;
```

## Тесты на TypeScript

### Unit-тесты

```ts
// tests/unit/ui.buttons.test.ts
import { it, describe } from 'mocha';
import { assert } from 'chai';

import { Button } from '../../src/ui.buttons';

describe('Button', () => {
  it('should render HTMLElement', () => {
    const button = new Button({ text: 'OK' });
    assert.instanceOf(button.render(), HTMLElement);
  });

  it('should contain correct text', () => {
    const button = new Button({ text: 'Save' });
    assert.equal(button.render().textContent, 'Save');
  });
});
```

Для работы типов в IDE установите локально:

```bash
npm install --save-dev @types/mocha @types/chai
```

### E2E-тесты

```ts
// tests/e2e/ui.buttons.spec.ts
import { test, expect } from '@playwright/test';

test('button renders on page', async ({ page }) => {
  await page.goto('/my-page');
  await expect(page.locator('.ui-btn')).toBeVisible();
});
```

Для работы типов Playwright в IDE:

```bash
npm install --save-dev @playwright/test
```

## Проверка типов

Chef проверяет типы автоматически при сборке (`chef build`). Если есть ошибки типов, сборка завершится с ошибкой.

Для проверки типов без сборки используйте команду `chef typecheck`:

```bash
chef typecheck main.core                       # Проверить расширение
chef typecheck ui.bbcode.*                     # Проверить группу расширений
chef typecheck main.core --file src/lib/dom.ts # Проверить конкретный файл
chef typecheck                                 # Проверить всё в текущей директории
```

При проверке используются настройки из `tsconfig.json` — включая `lib`, `strict` и другие `compilerOptions`. Это гарантирует, что ошибки в IDE и при сборке совпадают.

Проверку выполняет компилятор TypeScript 7. Если IDE работает на TypeScript 5.x, часть ошибок может отличаться: TypeScript 7 иначе выводит типы из JS-файлов зависимостей.

Некоторые ошибки не выводятся, потому что глобальные объекты Bitrix типизированы не полностью:

- `Cannot find name` (TS2304) — обращение к необъявленному глобальному имени;
- `Cannot use namespace 'BX' as a value` (TS2708) — `BX` используется как значение, а какое-то расширение объявило в нём только типы;
- неразрешённый side-effect-импорт (TS2882), например `import 'ui.forms'` — если в `tsconfig.json` не включён `noUncheckedSideEffectImports`.

### Типы в тестах

По умолчанию проверяется только код расширения в `src/`. С флагом `--tests` `chef typecheck` проверяет и TypeScript-файлы тестов в `test/` и `tests/`, с теми же настройками `tsconfig.json`:

```bash
chef typecheck main.core --tests
chef typecheck main.core --tests-only                 # Только тесты, без src/
chef typecheck main.core --file test/unit/dom.test.ts # Файл теста проверяется и без --tests
```

Тесты проверяются с глобальными именами того окружения, в котором выполняются:

- unit-тесты (всё, кроме `e2e/`) — `describe`, `it` и другие функции Mocha, `assert` и `expect` из Chai, `sinon`;
- e2e-тесты (`test/e2e/`) — типы Node.js.

Типы этих библиотек берутся из `node_modules` проекта: `@types/mocha`, `@types/chai`, `@types/sinon` и `@types/node`. Если пакета нет, имена из него будут ошибками `Cannot find name`.

Ошибки в тестах проверяют и то, что код *не* компилируется: `// @ts-expect-error` над строкой, в которой ожидается ошибка типа. Если ошибки нет, chef сообщит `Unused '@ts-expect-error' directive` (TS2578):

```ts
// @ts-expect-error: id должен быть числом
new User({ id: '1' });
```

`chef build` тесты не проверяет.
