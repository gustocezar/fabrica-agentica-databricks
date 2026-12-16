import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import type { PaymentPilot, PaymentPilotAttempt, PaymentPilotExecutor, PaymentPlanRevision } from '../shared/types.ts';
import { FABRICA_HOME } from './config.ts';
import { PAYMENT_CONTRACT, paymentInputDigest } from './payment-check.ts';
import { paymentPilotFiles, paymentPilotSql } from './payment-pilot-task.ts';

type Evidence = NonNullable<PaymentPilotAttempt['evidence']>;
const shaPattern = /^[a-f0-9]{40}$/;
const maxSqlBytes = 16 * 1024;

function git(folder: string, ...args: string[]): string {
  return execFileSync('git', [
    '--no-replace-objects', '--literal-pathspecs', '-c', 'core.hooksPath=/dev/null',
    '-c', 'core.fsmonitor=false', ...args,
  ], {
    cwd: folder,
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_OPTIONAL_LOCKS: '0' },
    timeout: 3_000,
    maxBuffer: 128 * 1024,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

export function paymentPilotAvailable(): boolean {
  return typeof DatabaseSync.prototype.setAuthorizer === 'function';
}

export function paymentPilotDigest(requestId: string, revision: PaymentPlanRevision): string {
  return createHash('sha256').update(JSON.stringify([
    requestId, revision.version, revision.plan.goal, revision.sample, revision.scope,
    revision.authorizedAt, paymentPilotFiles,
  ])).digest('hex');
}

export function paymentPilotInputCurrent(revision: PaymentPlanRevision): boolean {
  return revision.scope.contract === PAYMENT_CONTRACT &&
    (!revision.scope.inputDigest || revision.scope.inputDigest === paymentInputDigest(revision.sample));
}

export function preparePaymentPilot(requestId: string, revision: PaymentPlanRevision, executor: PaymentPilotExecutor): PaymentPilot {
  const root = join(FABRICA_HOME, 'payment-pilots');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const existing = revision.pilot;
  const id = randomUUID();
  const workspace = existing ? dirname(existing.repository) : mkdtempSync(join(realpathSync(root), 'pedido-'));
  const repository = existing?.repository ?? join(workspace, 'base');
  const worktree = join(workspace, executor + '-' + id);
  const contractDigest = paymentPilotDigest(requestId, revision);
  let added = false;

  try {
    let baseCommit = existing?.baseCommit;
    if (!baseCommit) {
      mkdirSync(repository, { mode: 0o700 });
      git(repository, 'init', '--object-format=sha1', '--initial-branch=main', '--template=');
      for (const [path, content] of Object.entries(paymentPilotFiles)) {
        const file = join(repository, path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, content);
      }
      git(repository, 'add', '--', ...Object.keys(paymentPilotFiles));
      git(repository, '-c', 'user.name=Fábrica Agêntica', '-c', 'user.email=fabrica@example.invalid',
        '-c', 'commit.gpgSign=false', 'commit', '-m', 'Prepara a tarefa sintética de pagamentos');
      baseCommit = git(repository, 'rev-parse', 'HEAD').trim();
    }
    git(repository, 'worktree', 'add', '--detach', worktree, baseCommit);
    added = true;
    writeFileSync(join(worktree, 'FABRICA-ATTEMPT.json'), JSON.stringify({
      pedido: requestId, tarefa: 'T1', revisao: revision.version, tentativa: id, executor,
      objetivo: revision.plan.goal, commitBase: baseCommit, contrato: contractDigest,
      caminhos: [paymentPilotSql], limite: 'Uma entrega por executor nesta revisão',
      verificacoes: ['escopo Git', 'reconciliação local com lotes sintéticos'],
    }, null, 2) + '\n', { mode: 0o600 });
    return {
      baseCommit, repository, contractDigest,
      attempts: [...(existing?.attempts ?? []), { id, executor, worktree, startedAt: Date.now() }],
      releasedBy: existing?.releasedBy,
    };
  } catch (error) {
    if (!existing) rmSync(workspace, { recursive: true, force: true });
    else if (added) git(repository, 'worktree', 'remove', '--force', worktree);
    throw error;
  }
}

export function paymentPilotCommitIsCurrent(attempt: PaymentPilotAttempt, commit: unknown): commit is string {
  if (typeof commit !== 'string' || !shaPattern.test(commit)) return false;
  try {
    return git(attempt.worktree, 'rev-parse', '--verify', 'HEAD').trim() === commit;
  } catch {
    return false;
  }
}

export function verifyPaymentPilot(pilot: PaymentPilot, commit: string, notes?: string): Evidence {
  const proof = { commit, checkedAt: Date.now(), notes };
  const fail = (detail: string): Evidence => ({ ...proof, result: 'failed', detail });
  try {
    git(pilot.repository, 'merge-base', '--is-ancestor', pilot.baseCommit, commit);
    const paths = git(pilot.repository, 'diff-tree', '-r', '--no-commit-id', '--name-only', '-z',
      '--no-renames', '--no-ext-diff', '--no-textconv', pilot.baseCommit, commit, '--').split('\0').filter(Boolean);
    if (paths.length !== 1 || paths[0] !== paymentPilotSql) {
      return fail('O diff precisa alterar exclusivamente ' + paymentPilotSql + '.');
    }
    const entry = git(pilot.repository, 'ls-tree', '-z', commit, '--', paymentPilotSql);
    const object = /^100644 blob ([a-f0-9]{40})\t/.exec(entry)?.[1];
    if (!object || Number(git(pilot.repository, 'cat-file', '-s', object)) > maxSqlBytes) {
      return fail('Entregue um arquivo SQL regular de até 16 KiB.');
    }
    const query = git(pilot.repository, 'cat-file', 'blob', object);
    const worker = fileURLToPath(new URL('./payment-pilot-check.ts', import.meta.url));
    const result = JSON.parse(execFileSync(process.execPath, ['--max-old-space-size=64', worker], {
      input: query, timeout: 3_000, killSignal: 'SIGKILL', maxBuffer: 32 * 1024, env: {}, encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    })) as { cases?: Evidence['cases']; detail?: string };
    if (!result.cases?.length) return fail(result.detail ?? 'A conferência local não retornou resultados.');
    const passed = result.cases.every((item) => item.matched);
    return { ...proof, result: passed ? 'passed' : 'failed', cases: result.cases,
      detail: passed ? 'Todos os cenários conferem por pagamento.' : 'A consulta divergiu em pelo menos um cenário.' };
  } catch {
    return fail('Não foi possível conferir o commit a partir da base do piloto ou a consulta excedeu o prazo.');
  }
}
