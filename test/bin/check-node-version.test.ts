import { describe, it } from 'mocha';
import { assert } from 'chai';

import { checkNodeVersion } from '../../bin/check-node-version.js';

const engines = '^22.22.2 || ^24.15.0 || >=26.0.0';

describe('checkNodeVersion', () => {
	it('should accept versions from the engines range', () => {
		for (const version of ['v22.22.2', 'v22.30.0', 'v24.15.0', 'v24.20.1', 'v26.0.0', 'v27.1.0'])
		{
			assert.deepEqual(checkNodeVersion({ version, engines }), { status: 'ok' }, version);
		}
	});

	it('should fail below the version that can start chef', () => {
		const result = checkNodeVersion({ version: 'v22.11.0', engines });

		assert.equal(result.status, 'error');
		assert.include(result.message, '[CF5006] chef needs Node.js 22.12.0 or newer, but runs on v22.11.0');
		assert.include(result.message, engines);
	});

	it('should fail on Node.js 20', () => {
		assert.equal(checkNodeVersion({ version: 'v20.19.0', engines }).status, 'error');
	});

	it('should warn on versions that start chef but are outside the engines range', () => {
		for (const version of ['v22.12.0', 'v22.22.1', 'v23.11.0', 'v24.0.0', 'v24.14.9', 'v25.8.1'])
		{
			const result = checkNodeVersion({ version, engines });

			assert.equal(result.status, 'warning', version);
			assert.include(result.message, `[CF5006] Node.js ${version} is not supported by chef`);
		}
	});

	it('should not warn when the engines range has an unknown form', () => {
		assert.deepEqual(checkNodeVersion({ version: 'v23.0.0', engines: '22.x || 24.x' }), { status: 'ok' });
	});

	it('should still fail below the minimum without the engines range', () => {
		assert.equal(checkNodeVersion({ version: 'v22.9.0', engines: undefined }).status, 'error');
		assert.deepEqual(checkNodeVersion({ version: 'v23.0.0', engines: undefined }), { status: 'ok' });
	});

	it('should skip versions it cannot parse', () => {
		assert.deepEqual(checkNodeVersion({ version: 'nightly', engines }), { status: 'ok' });
	});
});
