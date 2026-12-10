// Outside double quotes cmd.exe splits an argument at whitespace and reads these as operators
const CMD_SPECIAL_CHARACTERS = /[\s"&|<>^()]/;

/**
 * Quotes an argument of a command that `spawn` starts through cmd.exe (`shell: true` on Windows).
 * cmd.exe joins the arguments as they are, so `--project=Desktop Chrome` would reach the program
 * as two arguments and the `|` of a regular expression would start a pipe. A `"` inside is escaped
 * for the argument parser of the started program, together with the backslashes in front of it.
 */
export function quoteWindowsArgument(argument: string): string
{
	if (argument !== '' && !CMD_SPECIAL_CHARACTERS.test(argument))
	{
		return argument;
	}

	const escaped = argument
		.replaceAll(/(\\*)"/g, '$1$1\\"')
		.replace(/(\\+)$/, '$1$1');

	return `"${escaped}"`;
}
