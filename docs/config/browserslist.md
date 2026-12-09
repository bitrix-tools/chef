# Browserslist

Chef использует [browserslist](https://github.com/browserslist/browserslist) для определения целевых браузеров при транспиляции через [Babel](https://babeljs.io/) и автопрефиксинге CSS через [PostCSS](https://postcss.org/).

По умолчанию Chef нацеливается на `baseline widely available` — браузеры с [широкой поддержкой](https://web-platform-dx.github.io/web-features/) современных веб-возможностей.

## Как это работает

1. Если в `chef.config` задан `enforce.targets` — используется он
2. Если в `bundle.config.ts` указан параметр `targets` — используется он
3. Иначе Chef ищет файл `.browserslistrc` вверх по дереву директорий от расширения
4. Если файл не найден — используется `defaults.targets` из `chef.config`
5. Если и его нет — используется `baseline widely available`

Проект может запретить расширениям собственные таргеты правилом [`deny.targets`](/config/chef-config#deny-targets) в `chef.config` — тогда учитывается только конфиг в корне проекта.

## Данные о браузерах

Версии браузеров и их поддержку Chef берёт из базы [caniuse-lite](https://github.com/browserslist/caniuse-lite), которая поставляется вместе с Chef и обновляется с каждым его релизом. Чтобы получить свежие данные, достаточно обновить Chef:

```bash
npm i -g @bitrix/chef
```

Если база старше полугода, Chef напомнит об этом после выполнения команды. Совет browserslist `npx update-browserslist-db` здесь не поможет: он обновляет базу в текущем проекте, а не ту, что поставляется с Chef.

Проверка поддержки веб-фич при сборке и в `chef diag baseline` берёт данные из [@mdn/browser-compat-data](https://github.com/mdn/browser-compat-data) и сравнивает версии по порядку релизов браузера, поэтому 17.10 считается новее 17.9. Фича, которая есть только в предварительной версии браузера (`preview`), считается неподдерживаемой. Версия вида `≤80` («не позже 80») считается версией 80. Диапазон из таргетов, например `safari 15.2-15.3`, учитывается по нижней границе. Команда `chef baseline` сравнивает версии так же и показывает версию вида `≤80` как есть.

## Кастомные цели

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

## Миграция с `browserslist`

Параметр `browserslist` в `bundle.config` объявлен устаревшим. Используйте `targets` вместо него:

```ts
// Было
export default {
  browserslist: ['last 2 versions'],
};

// Стало
export default {
  targets: ['last 2 versions'],
};
```

Старый параметр `browserslist` продолжает работать для обратной совместимости.
