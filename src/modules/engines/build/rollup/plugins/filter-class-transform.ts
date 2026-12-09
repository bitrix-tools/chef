import { escapeRegExp } from '../../../../../utils/escape-reg-exp';

/**
 * Creates a filter for the Babel Rollup plugin that accepts only modules
 * declaring a class with one of the given names.
 */
export function createClassSourceFilter(classNames: string[]): (id: string, code: string) => boolean
{
	const classPattern = new RegExp(
		`(?:^|\\n)\\s*(?:export\\s+(?:default\\s+)?)?class\\s+(${
			classNames.map(escapeRegExp).join('|')
		})\\b`,
	);

	return (id: string, code: string) => classPattern.test(code);
}

/**
 * Babel plugin that marks classes NOT in the filter set
 * so that transform-classes skips them.
 *
 * Works by visiting ClassDeclaration/ClassExpression before
 * transform-classes runs, and calling path.skip() on non-matching classes.
 * This prevents subsequent visitors from processing these nodes.
 */
export function createClassFilterPlugin(classNames: string[]): any
{
	const classNameSet = new Set(classNames);

	return {
		visitor: {
			// eslint-disable-next-line @typescript-eslint/naming-convention
			'ClassDeclaration|ClassExpression'(path: any)
			{
				const name = getClassName(path);
				if (!name || !classNameSet.has(name))
				{
					path.skip();
				}
			},
		},
	};
}

function getClassName(path: any): string | null
{
	if (path.node.id?.name)
	{
		return path.node.id.name;
	}

	if (
		path.parentPath?.isVariableDeclarator()
		&& path.parentPath.node.id?.type === 'Identifier'
	)
	{
		return path.parentPath.node.id.name;
	}

	return null;
}
