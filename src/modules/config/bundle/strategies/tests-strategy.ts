import { ConfigStrategy } from '../../config-strategy';
import { BundleConfig } from '../bundle-config';
import { COVERAGE_METRICS, type CoverageMetric } from '../../../engines/test/coverage/create-coverage-report';

export const testsStrategy = {
	key: 'tests',
	getDefault(): BundleConfig['tests']
	{
		return {
			localization: {
				languageId: 'en',
				autoLoad: true,
			},
		};
	},
	prepare(value: any): BundleConfig['tests']
	{
		if (value && typeof value === 'object')
		{
			return { ...this.getDefault(), ...value };
		}

		return this.getDefault();
	},
	validate(value: any): true | string
	{
		if (!value || typeof value !== 'object')
		{
			return 'Invalid \'test\' value';
		}

		const { coverage } = value;
		if (coverage === undefined)
		{
			return true;
		}

		if (!coverage || typeof coverage !== 'object' || Array.isArray(coverage))
		{
			return 'Invalid \'tests.coverage\' value: expected an object like { lines: 80, branches: 70 }';
		}

		for (const [metric, threshold] of Object.entries(coverage))
		{
			if (metric === 'perFile')
			{
				if (typeof threshold !== 'boolean')
				{
					return 'Invalid \'tests.coverage.perFile\' value: expected true or false';
				}

				continue;
			}

			if (!COVERAGE_METRICS.includes(metric as CoverageMetric))
			{
				return `Unknown metric in 'tests.coverage': ${metric}. Use ${COVERAGE_METRICS.join(', ')}`;
			}

			if (typeof threshold !== 'number' || threshold < 0 || threshold > 100)
			{
				return `Invalid 'tests.coverage.${metric}' value: expected a percent from 0 to 100`;
			}
		}

		return true;
	},
} satisfies ConfigStrategy<BundleConfig['tests']>
