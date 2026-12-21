# JS Extension

A JS extension is the primary unit of frontend code in Bitrix. It is a standalone module with source files, build configuration and a PHP manifest.

## Creating

Create a new extension with `chef create`:

```bash
chef create ui.buttons                # TypeScript (default)
chef create ui.buttons --tech js      # JavaScript
```

Chef resolves the extension name to a path and creates the directory in `local/js/`:

```
ui.buttons  →  local/js/ui/buttons/
my.feature  →  local/js/my/feature/
crm.kanban  →  local/js/crm/kanban/
```

All necessary files will be created:

```
local/js/ui/buttons/
├── bundle.config.ts
├── config.php
├── src/
│   └── ui.buttons.ts
└── tests/
    ├── unit/
    │   └── ui.buttons.test.ts
    └── e2e/
        └── ui.buttons.spec.ts
```

If the project has a `tsconfig.json`, Chef will automatically create a TypeScript extension. If `tsconfig.json` is absent — JavaScript. You can explicitly specify via `--tech ts` or `--tech js`.

## File Structure

Full extension structure with tests:

```
local/js/ui/buttons/
├── bundle.config.ts       # Build configuration
├── config.php             # PHP manifest (dependencies, assets)
├── src/
│   └── ui.buttons.ts      # Entry point
├── dist/
│   ├── ui.buttons.bundle.js   # Compiled JS (generated on build)
│   └── ui.buttons.bundle.css  # Compiled CSS (generated on build)
└── tests/
    ├── unit/              # Unit tests (Mocha + Chai)
    │   └── ui.buttons.test.ts
    └── e2e/               # E2E tests (Playwright)
        └── ui.buttons.spec.ts
```

The extension name is derived from its path: `local/js/ui/buttons/` → `ui.buttons`.

## bundle.config.ts

Build configuration for the extension. Created in the root of the extension directory.

```ts
export default {
  input: './src/ui.buttons.ts',
  output: './dist/ui.buttons.bundle.js',
  namespace: 'BX.UI.Buttons',
};
```

> JavaScript config is also supported: `bundle.config.js`.

### Splitting JS and CSS

By default, CSS is included in the JS bundle. To output CSS as a separate file:

```ts
export default {
  input: './src/ui.buttons.ts',
  output: {
    js: './dist/ui.buttons.bundle.js',
    css: './dist/ui.buttons.bundle.css',
  },
  namespace: 'BX.UI.Buttons',
};
```

Full options reference — see [bundle.config](/en/config/bundle-config).

## config.php

PHP manifest of the extension. Contains paths to compiled files and the list of dependencies.

```php
<?php
if (!defined('B_PROLOG_INCLUDED') || B_PROLOG_INCLUDED !== true)
{
    die();
}

return [
    'js'  => './dist/ui.buttons.bundle.js',
    'css' => './dist/ui.buttons.bundle.css',
    'namespace' => 'BX.UI',
    'rel' => [
        'main.core',
    ],
    'skip_core' => false,
];
```

Chef automatically updates the `rel` array on build — it analyzes imports and writes dependencies. No need to update `rel` manually.

On build Chef also writes `namespace` from `bundle.config`, so the server takes the namespace of the extension from `config.php` instead of reading `bundle.config` on every hit. An extension without `namespace` gets an empty string.

Chef keeps the `css` key in line with the build when it holds the path to the bundle's own CSS (`./dist/<name>.bundle.css`, `dist/...` or the public path `/bitrix/js/...`) or is missing: a bundle with styles gets the path, a bundle without styles loses the key. A path to another file or an array of files stays as it is. `chef create` writes `config.php` without `css`: the path appears on the first build with styles.

## Loading on a Page

```php
\Bitrix\Main\UI\Extension::load('ui.buttons');
```

After loading, all extension exports are available via the namespace:

```ts
const button = new BX.UI.Buttons.Button({ text: 'Save' });
document.body.appendChild(button.render());
```

## Bundle Anatomy

The built bundle is an IIFE that extends the namespace object. Here is a simplified example for the `ui.buttons` extension with a dependency on `main.core`:

```js
/* eslint-disable */
this.BX = this.BX || {};
this.BX.UI = this.BX.UI || {};
(function (exports, main_core) {
    'use strict';

    class Button {
        constructor(options) {
            this.node = main_core.Tag.render`<button>${options.text}</button>`;
        }
        render() {
            return this.node;
        }
    }

    exports.Button = Button;

}((this.BX.UI.Buttons = this.BX.UI.Buttons || {}), BX));
```

- `this.BX.UI.Buttons` — the namespace object, all exports go into it
- `BX` — the global namespace of the `main.core` dependency, passed as an IIFE argument
- `import { Tag } from 'main.core'` in source becomes `main_core.Tag` in the bundle

## Tests

### Unit Tests

Run in a real browser via Playwright. Use Mocha + Chai.

::: tip
`mocha`, `chai` and their types are included in Chef and used when running `chef test`. For IDE autocompletion and type checking, install them locally:
```bash
npm install --save-dev @types/mocha @types/chai
```
:::

```ts
// tests/unit/ui.buttons.test.ts
import { it, describe } from 'mocha';
import { assert } from 'chai';

import { Button } from '../../src/ui.buttons';

describe('Button', () => {
  it('should render node', () => {
    const button = new Button({ text: 'OK' });
    assert.ok(button.render() instanceof HTMLElement);
  });
});
```

### E2E Tests

Use the Playwright Test API.

Without authentication — for public pages:

```ts
// tests/e2e/ui.buttons.spec.ts
import { test, expect } from '@playwright/test';

test('button is visible on page', async ({ page }) => {
  await page.goto('/my-page');
  await expect(page.locator('.ui-btn')).toBeVisible();
});
```

With automatic authentication — import from `ui.test.e2e.auth`:

```ts
// tests/e2e/ui.buttons.spec.ts
import { test, expect } from 'ui.test.e2e.auth';

test('button is visible on page', async ({ page }) => {
  // page is already authenticated
  await page.goto('/my-page');
  await expect(page.locator('.ui-btn')).toBeVisible();
});
```

### Running

```bash
chef test ui.buttons                    # All tests
chef test unit ui.buttons               # Unit only
chef test e2e ui.buttons                # E2E only
chef test ui.buttons --headed           # With visible browser
chef test ui.buttons --debug            # With DevTools and sourcemaps
```

See [Testing](/en/guide/testing) for details.
