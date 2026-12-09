# Browserslist

Chef uses [browserslist](https://github.com/browserslist/browserslist) to determine target browsers for [Babel](https://babeljs.io/) transpilation and [PostCSS](https://postcss.org/) autoprefixing.

By default, Chef targets `baseline widely available` — browsers with [widely available](https://web-platform-dx.github.io/web-features/) support for modern web features.

## How it works

1. If `enforce.targets` is set in `chef.config`, Chef uses it
2. If `targets` is specified in `bundle.config.ts`, Chef uses it directly
3. Otherwise, Chef looks for a `.browserslistrc` file up the directory tree from the extension
4. If no file is found, `defaults.targets` from `chef.config` is used
5. If it is not set either, the default `baseline widely available` is used

A project can deny extensions their own targets with the [`deny.targets`](/en/config/chef-config#deny-targets) rule in `chef.config` — then only the config in the project root is taken into account.

## Browser data

Chef takes browser versions and their support from the [caniuse-lite](https://github.com/browserslist/caniuse-lite) database, which ships with Chef and is refreshed with every Chef release. To get fresh data, update Chef:

```bash
npm i -g @bitrix/chef
```

If the database is older than half a year, Chef reminds you after running a command. The browserslist advice `npx update-browserslist-db` does not help here: it updates the database in the current project, not the one shipped with Chef.

The web feature support check of the build and of `chef diag baseline` takes its data from [@mdn/browser-compat-data](https://github.com/mdn/browser-compat-data) and compares versions by the browser's release order, so 17.10 counts as newer than 17.9. The newest support statement for a stable release counts: a feature available only in a browser's preview release (`preview`) or only behind a flag counts as unsupported, a partial implementation counts as support. A feature removed from a browser in a stable release counts as unsupported, even when the minimum version of the targets still has it. The CSS check takes support under a prefix or another name (such as `-webkit-mask-box-image` for `mask-border`) as a fallback. A version like `≤80` ("80 or earlier") counts as version 80. A range in the targets, such as `safari 15.2-15.3`, counts from its lower bound. The `chef baseline` command compares versions the same way and shows a version like `≤80` as is.

## Custom targets

Specify targets directly in the config:

```ts
export default {
  // ...
  targets: ['last 2 versions', 'not dead'],
};
```

Or create a `.browserslistrc` file in the project root (use `chef init build` to generate one):

```
baseline widely available
```

## Migrating from `browserslist`

The `browserslist` option in `bundle.config` is deprecated. Use `targets` instead:

```ts
// Before
export default {
  browserslist: ['last 2 versions'],
};

// After
export default {
  targets: ['last 2 versions'],
};
```

The old `browserslist` option continues to work for backwards compatibility.
