import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

export async function localOutput(path: string) {
  const parent = await realpath(dirname(resolve(path)));
  const output = join(parent, basename(resolve(path)));
  const existing = await lstat(output).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink())) throw new Error('A saída precisa ser uma pasta local real.');
  for (const directory of [parent, ...(existing ? [output] : [])]) {
    let gitResult: string;
    try {
      gitResult = execFileSync('git', ['rev-parse', '--is-inside-work-tree', '--is-bare-repository'],
        { cwd: directory, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...Object.fromEntries(
          Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))), LC_ALL: 'C' } });
    } catch (error) {
      if ((error as {status?: number; stderr?: Buffer}).status === 128 &&
        /not a git repository/i.test(String((error as {stderr?: Buffer}).stderr))) continue;
      throw new Error('Não foi possível verificar se a saída está fora do Git.');
    }
    if (gitResult.split(/\s+/).includes('true')) throw new Error('Escolha uma saída fora de qualquer repositório Git.');
  }
  await mkdir(output, { recursive: true, mode: 0o700 });
  return output;
}

export async function saveLocalJson(path: string, value: unknown) {
  const temp = path + '.' + randomUUID();
  try {
    await writeFile(temp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}
