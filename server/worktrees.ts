import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, rmdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { TeamRole } from '../shared/types.ts';
import { cleanEnv } from './tmux.ts';

const execFileP = promisify(execFile);

interface CreatedWorktree {
  path: string;
  ref: string;
}

function worktreeError(status: number, message: string): Error {
  return Object.assign(new Error(message), { status });
}

export async function prepareWorktrees(cwd: string, teamId: string, roles: TeamRole[]) {
  if (new Set(roles.map((role) => role.id)).size !== roles.length) {
    throw worktreeError(400, 'Cada papel precisa de um identificador distinto para criar as worktrees.');
  }
  const source = realpathSync(cwd);
  async function git(...args: string[]): Promise<string> {
    const { stdout } = await execFileP('git', ['-C', source, ...args], { env: cleanEnv() });
    return stdout;
  }

  try {
    if ((await git('rev-parse', '--is-inside-work-tree')).trim() !== 'true') throw new Error('fora da área de trabalho');
  } catch {
    throw worktreeError(400, 'Escolha uma pasta de trabalho de um repositório Git para usar uma worktree por papel.');
  }
  let base: string;
  try {
    base = (await git('rev-parse', '--verify', 'HEAD^{commit}')).trim();
  } catch {
    throw worktreeError(400, 'O repositório precisa de um commit inicial para criar as worktrees.');
  }

  const root = join(source, '.fabrica', 'worktrees', teamId);
  try {
    mkdirSync(dirname(root), { recursive: true });
    mkdirSync(root);
  } catch {
    throw worktreeError(409, 'A Fábrica não conseguiu preparar a pasta das worktrees. Confira as permissões da pasta de trabalho.');
  }

  const created: CreatedWorktree[] = [];
  const directories = new Map<string, string>();
  async function rollback(): Promise<string[]> {
    const kept: string[] = [];
    for (const { path, ref } of [...created].reverse()) {
      try {
        if ((await git('rev-parse', '--verify', ref)).trim() !== base) throw new Error('referência alterada');
        const entries = (await git('worktree', 'list', '--porcelain', '-z')).split('\0');
        if (entries.includes(`branch ${ref}`)) {
          // Preserve também arquivos ignorados produzidos por um hook de checkout.
          if (await git('-C', path, 'status', '--porcelain', '--untracked-files=all', '--ignored=matching')) {
            throw new Error('arquivos modificados na worktree');
          }
          await git('worktree', 'remove', path);
        } else if (existsSync(path)) {
          throw new Error('pasta sem worktree registrada');
        }
        // Apaga somente a nossa referência, se ela ainda apontar para o commit original.
        await git('update-ref', '-d', ref, base);
      } catch {
        kept.push(`${path} (${ref.replace('refs/heads/', '')})`);
      }
    }
    try { rmdirSync(root); } catch { /* a pasta pode conter trabalho preservado */ }
    return kept;
  }

  for (const role of roles) {
    const path = join(root, role.id);
    const branch = `fabrica/${teamId}/${role.id}`;
    const ref = `refs/heads/${branch}`;
    try {
      // O valor anterior vazio exige uma referência inexistente. Uma colisão não transfere sua posse.
      await git('update-ref', ref, base, '');
      created.push({ path, ref });
      await git('worktree', 'add', path, branch);
      directories.set(role.id, path);
    } catch (err) {
      const kept = await rollback();
      const stderr = (err as { stderr?: string }).stderr?.trim().split('\n').find((line) => /^(fatal|error):/i.test(line));
      const detail = stderr ? ` ${stderr}` : '';
      const preserved = kept.length ? ` Áreas preservadas para inspeção: ${kept.join(', ')}.` : '';
      throw worktreeError(409, `Não foi possível preparar a worktree do papel "${role.title}".${detail}${preserved} Verifique o repositório e tente novamente.`);
    }
  }
  return { directories, rollback };
}
