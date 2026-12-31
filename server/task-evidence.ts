import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import type { TaskEvidence, TaskVerification, TeamPlan } from '../shared/types.ts';

const commitPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const maxArtifactBytes = 1024 * 1024;
const sha256 = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');

export function readTaskVerification(value: unknown): TaskVerification | undefined {
  if (value === undefined) return undefined;
  const { path, sha256: expected } = (value ?? {}) as Partial<TaskVerification>;
  if (typeof path !== 'string' || path.length > 240 || /[\\\x00-\x1f\x7f]/.test(path) ||
      path.split('/').some((part) => !part || part === '.' || part === '..' || /^\.git$/i.test(part)) ||
      typeof expected !== 'string' || !/^[a-f0-9]{64}$/i.test(expected)) {
    throw Object.assign(new Error('a verificação exige um caminho Git relativo e um SHA-256 de 64 caracteres'), { status: 400 });
  }
  return { path, sha256: expected.toLowerCase() };
}

export function taskContractDigest(task: TeamPlan['tasks'][number]): string {
  return sha256(JSON.stringify([task.id, task.title, task.description ?? '', task.role, task.dependsOn,
    task.verification?.path, task.verification?.sha256]));
}

export function validEvidenceCommit(commit: unknown): commit is string {
  return typeof commit === 'string' && commitPattern.test(commit);
}

function git(cwd: string, ...args: string[]): Buffer {
  return execFileSync('git', ['--no-replace-objects', '--literal-pathspecs', ...args], {
    cwd,
    env: { PATH: process.env.PATH, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' },
    timeout: 3000,
    maxBuffer: maxArtifactBytes + 4096,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

export function evidenceWorktreeRoot(cwd: string): boolean {
  try {
    const root = git(cwd, 'rev-parse', '--show-toplevel').toString().trimEnd();
    return realpathSync(root) === realpathSync(cwd);
  } catch {
    return false;
  }
}

export function verifyTaskArtifact(cwd: string, commit: string, check: TaskVerification): TaskEvidence['result'] {
  if (!validEvidenceCommit(commit) || !evidenceWorktreeRoot(cwd)) return 'unavailable';
  try {
    const head = () => git(cwd, 'rev-parse', '--verify', 'HEAD').toString().trim();
    if (head() !== commit) return 'stale';
    const entry = git(cwd, 'ls-tree', '-z', commit, '--', check.path).toString();
    if (!entry) return 'missing';
    const blob = /^100(?:644|755) blob ([a-f0-9]{40}|[a-f0-9]{64})\t/.exec(entry)?.[1];
    const size = blob && Number(git(cwd, 'cat-file', '-s', blob));
    if (!blob || typeof size !== 'number' || !Number.isSafeInteger(size) || size > maxArtifactBytes) return 'unavailable';
    const observed = sha256(git(cwd, 'cat-file', 'blob', blob));
    if (head() !== commit) return 'stale';
    return observed === check.sha256 ? 'passed' : 'failed';
  } catch {
    return 'unavailable';
  }
}
