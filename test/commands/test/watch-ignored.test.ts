import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { describe, it } from 'mocha';
import { assert } from 'chai';
import chokidar from 'chokidar';

import { createWatchIgnoredMatcher } from '../../../src/commands/test/watch-ignored';

describe('createWatchIgnoredMatcher', () => {
	const isIgnored = createWatchIgnoredMatcher(['/repo/ui/install/js/ui/button/src', '/repo/ui/tests/chef/e2e/']);

	it('ignores source maps', () => {
		assert.isTrue(isIgnored('/repo/ui/install/js/ui/button/src/button.js.map'));
		assert.isTrue(isIgnored('/repo/ui/tests/chef/e2e/nested/flow.test.js.map'));
	});

	it('ignores a dist directory and everything inside it', () => {
		assert.isTrue(isIgnored('/repo/ui/install/js/ui/button/src/dist'));
		assert.isTrue(isIgnored('/repo/ui/install/js/ui/button/src/dist/button.bundle.js'));
		assert.isTrue(isIgnored('/repo/ui/tests/chef/e2e/nested/dist/flow.js'));
	});

	it('ignores test reports', () => {
		assert.isTrue(isIgnored('/repo/ui/tests/chef/e2e/test-results/.last-run.json'));
		assert.isTrue(isIgnored('/repo/ui/tests/chef/e2e/unit/test-results/coverage/lcov.info'));
	});

	it('keeps sources and tests', () => {
		assert.isFalse(isIgnored('/repo/ui/install/js/ui/button/src/button.js'));
		assert.isFalse(isIgnored('/repo/ui/install/js/ui/button/src/map.js'));
		assert.isFalse(isIgnored('/repo/ui/install/js/ui/button/src/distance.js'));
		assert.isFalse(isIgnored('/repo/ui/tests/chef/e2e/flow.test.ts'));
	});

	it('never ignores a watched directory itself', () => {
		assert.isFalse(isIgnored('/repo/ui/install/js/ui/button/src'));
		assert.isFalse(isIgnored('/repo/ui/tests/chef/e2e'));
	});

	it('does not look at directories above the watched one', () => {
		const isIgnoredUnderDist = createWatchIgnoredMatcher(['/home/dist/repo/ui/src']);

		assert.isFalse(isIgnoredUnderDist('/home/dist/repo/ui/src/button.js'));
		assert.isTrue(isIgnoredUnderDist('/home/dist/repo/ui/src/dist/button.js'));
	});

	it('accepts Windows separators', () => {
		const isIgnoredOnWindows = createWatchIgnoredMatcher(['C:\\repo\\ui\\install\\js\\ui\\button\\src']);

		assert.isTrue(isIgnoredOnWindows('C:\\repo\\ui\\install\\js\\ui\\button\\src\\button.js.map'));
		assert.isTrue(isIgnoredOnWindows('C:\\repo\\ui\\install\\js\\ui\\button\\src\\dist\\button.js'));
		assert.isTrue(isIgnoredOnWindows('C:/repo/ui/install/js/ui/button/src/dist/button.js'));
		assert.isFalse(isIgnoredOnWindows('C:\\repo\\ui\\install\\js\\ui\\button\\src\\button.js'));
	});

	it('keeps a chokidar watcher quiet for maps and dist, but not for sources', async function() {
		this.timeout(10000);

		const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'chef-watch-ignored-')));
		fs.mkdirSync(path.join(root, 'src'));
		fs.mkdirSync(path.join(root, 'dist'));

		const watcher = chokidar.watch(root, {
			ignoreInitial: true,
			ignored: createWatchIgnoredMatcher([root]),
		});

		const events: string[] = [];
		watcher.on('all', (eventName, eventPath) => {
			events.push(path.relative(root, eventPath));
		});

		try
		{
			await new Promise<void>((resolve) => {
				watcher.on('ready', () => resolve());
			});

			fs.writeFileSync(path.join(root, 'x.js.map'), '{}');
			fs.writeFileSync(path.join(root, 'dist', 'a.js'), '');
			fs.writeFileSync(path.join(root, 'src', 'a.js'), '');

			const deadline = Date.now() + 5000;
			while (!events.includes(path.join('src', 'a.js')) && Date.now() < deadline)
			{
				// eslint-disable-next-line no-await-in-loop
				await new Promise((resolve) => {
					setTimeout(resolve, 50);
				});
			}

			// Give events for the ignored files, written earlier, a moment to show up if any
			await new Promise((resolve) => {
				setTimeout(resolve, 300);
			});

			assert.deepEqual(events, [path.join('src', 'a.js')]);
		}
		finally
		{
			await watcher.close();
			fs.rmSync(root, { recursive: true, force: true });
		}
	});
});
