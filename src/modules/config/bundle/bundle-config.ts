import type { Plugin, TreeshakingOptions, TreeshakingPreset } from 'rollup';
import type { MinifyOptions } from 'terser';

export interface BundleConfig {
	input: string;
	/**
	 * Path to a TypeScript declaration file (`.d.ts`) that exposes the
	 * extension's design-time types. Used by `chef aliases` and
	 * `webpack.config.js` to resolve IDE imports of this extension to the
	 * declaration instead of `input`. Has no effect on the runtime build.
	 */
	types?: string;
	output: string | { js: string; css: string };
	namespace?: string;
	concat?: {
		js?: string[];
		css?: string[];
	};
	adjustConfigPhp?: boolean;
	treeshake?: boolean | TreeshakingPreset | TreeshakingOptions;
	'protected'?: boolean;
	plugins?: Plugin[];
	resolveNodeModules?: boolean;
	cssImages?: {
		type?: 'inline' | 'copy';
		output?: string;
		maxSize?: number;
		absolutePaths?: boolean;
		/**
		 * Glob patterns (relative to the extension root) of images that are
		 * never inlined and are always copied to the output directory.
		 */
		exclude?: string[];
	};
	resolveFilesImport?: {
		output?: string;
		include?: string[];
		exclude?: string[];
	};
	targets?: string | string[];
	/** @deprecated Use `targets` instead */
	browserslist?: string | string[];
	minification?: boolean | MinifyOptions;
	transformClasses?: boolean | string[];
	standalone?: boolean | {
		remap?: Record<string, string>;
	};
	sourceMaps?: boolean;
	tests?: {
		localization?: {
			languageId?: string;
			autoLoad?: boolean;
		};
		// Minimum coverage of the extension source by unit tests, in percent: a run with
		// --coverage that falls below fails.
		coverage?: {
			statements?: number;
			branches?: number;
			functions?: number;
			lines?: number;
			// Each file must meet the thresholds too, not only the total of the extension.
			perFile?: boolean;
		};
	};
	rebuild?: string[];
	/**
	 * Extensions (names or glob patterns) whose code is bundled into this
	 * extension instead of being loaded as an external dependency. Only the
	 * code that is actually imported and used ends up in the bundle; inlined
	 * extensions are left out of `rel` in `config.php`.
	 */
	inline?: string[];
	emitDeclaration?: boolean | 'ambient' | 'module' | 'both' | { enabled?: boolean; mode?: 'ambient' | 'module' | 'both' };
	/**
	 * Whether `chef aliases` should add this extension to `paths` in
	 * `aliases.tsconfig.json`. Default: `true`.
	 *
	 * Set to `false` for extensions that publish their own ambient module
	 * declaration (`declare module '<ext>' { ... }`) — a paths mapping would
	 * make the file simultaneously a primary module and an augmentation of
	 * itself, leading to TypeScript errors.
	 */
	alias?: boolean;
	safeNamespaces?: boolean;
	/**
	 * Comment added to the JS bundle after the build. A string is placed at the
	 * top of the bundle; `{ top, bottom }` places text at the top and/or the end.
	 * Text that is not a comment is wrapped into a legal comment (`/*! ... *\/`).
	 */
	banner?: string | { top?: string; bottom?: string };
	baseline?: boolean;
	production?: boolean;
}

/** @deprecated Use new format: `plugins: [...]` and `resolveNodeModules: true` */
export interface LegacyPluginsConfig {
	babel?: boolean;
	resolve?: boolean;
	custom?: Plugin[];
}
