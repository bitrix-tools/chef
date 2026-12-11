import type { Task, TaskResult } from '../../../modules/task/task-types';

/**
 * The task, with a warning found while it ran put first under its result: printed in the
 * middle of the run, it would cut into the list of tests.
 */
export function withWarning(task: Task, getWarning: () => string | null): Task
{
	return {
		...task,
		run: async (onUpdate): Promise<TaskResult> => {
			const result = await task.run(onUpdate);
			const warning = getWarning();
			if (!warning)
			{
				return result;
			}

			return {
				...result,
				details: [{ type: 'block', text: warning, color: 'yellow' }, ...(result.details ?? [])],
			};
		},
	};
}
