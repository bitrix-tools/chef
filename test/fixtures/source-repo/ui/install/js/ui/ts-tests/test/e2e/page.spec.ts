import * as fs from 'node:fs';

export const hasWorkingDirectory: boolean = fs.existsSync(process.cwd());
