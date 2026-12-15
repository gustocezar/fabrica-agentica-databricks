import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { beforeEach, test, type TestContext } from 'node:test';
import type { CreateAgentInput, Store } from '../store.ts';
import type { Team, TeamPlan } from '../../shared/types.ts';
import { getDb } from '../db.ts';
import { Teams } from '../teams.ts';
import { prepareWorktrees } from '../worktrees.ts';

const plan: TeamPlan = {
  name: 'Entrega',
  goal: 'Conferir isolamento',
  roles: ['dev', 'qa'].map((id) => ({ id, title: id.toUpperCase(), emoji: '', mission: '' })),
  tasks: [
    { id: 'T1', title: 'Implementar', role: 'dev', dependsOn: [] },
    { id: 'T2', title: 'Verificar', role: 'qa', dependsOn: ['T1'] },
  ],
  acceptance: [],
  outOfScope: [],
};
const options: Team['options'] = { worktrees: true, challenge: false, permissionMode: 'default' };

beforeEach(() => getDb(':memory:').exec('DELETE FROM kv'));

function mkdirTest(t: TestContext): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'fabrica-test-worktrees-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function setupGit(t: TestContext): string {
  const dir = mkdirTest(t);
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.name', 'Teste Fábrica');
  git(dir, 'config', 'user.email', 'teste@example.invalid');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'config', 'core.hooksPath', '.git/hooks');
  writeFileSync(join(dir, 'arquivo.txt'), 'conteúdo do commit\n');
  git(dir, 'add', 'arquivo.txt');
  git(dir, 'commit', '-qm', 'Base comum');
  return dir;
}

function storeWithSessions(checkStart?: (input: CreateAgentInput) => void) {
  const sessions: CreateAgentInput[] = [];
  const store = {
    createAgent: async (input: CreateAgentInput) => {
      checkStart?.(input);
      sessions.push(input);
      return { id: `agente-${sessions.length}` };
    },
    recordEvent() {},
  };
  return { teams: new Teams(store as unknown as Store), sessions };
}

test('a opção de worktrees exige Git e um commit inicial antes de criar qualquer sessão', async (t) => {
  const cwd = mkdirTest(t);
  const { teams, sessions } = storeWithSessions();
  await assert.rejects(teams.create(plan, cwd, options), { status: 400, message: /repositório Git/ });
  git(cwd, 'init', '-q');
  await assert.rejects(teams.create(plan, cwd, options), { status: 400, message: /commit inicial/ });
  assert.equal(existsSync(join(cwd, '.fabrica')), false);
  assert.deepEqual(teams.list(), []);
  assert.deepEqual(sessions, []);
});

test('todas as worktrees e prompts ficam prontos antes da primeira sessão e os nomes permitem novos times', async (t) => {
  const cwd = setupGit(t);
  const base = git(cwd, 'rev-parse', 'HEAD').trim();
  const { teams, sessions } = storeWithSessions((input) => {
    const root = join(cwd, '.fabrica', 'worktrees', input.teamId!);
    assert.deepEqual(readdirSync(root).sort(), ['dev', 'qa']);
    for (const role of plan.roles) {
      assert.equal(git(join(root, role.id), 'rev-parse', 'HEAD').trim(), base);
      assert.ok(existsSync(join(cwd, '.fabrica', 'runs', input.teamId!, 'prompts', `${role.id}.md`)));
    }
  });
  const [first, second] = await Promise.all([teams.create(plan, cwd, options), teams.create(plan, cwd, options)]);
  assert.notEqual(first.id, second.id);
  assert.equal(new Set(sessions.map((input) => input.cwd)).size, 4);
  for (const input of sessions) assert.notEqual(input.cwd, cwd);
  assert.equal(git(cwd, 'rev-parse', 'HEAD').trim(), base);
});

test('falha no segundo checkout desfaz a tentativa e preserva trabalho preexistente', async (t) => {
  const cwd = setupGit(t);
  const old = join(cwd, '.fabrica', 'worktrees', 'entrega-dev');
  mkdirSync(join(cwd, '.fabrica', 'worktrees'), { recursive: true });
  git(cwd, 'worktree', 'add', '-b', 'fabrica/entrega/dev', old);
  writeFileSync(join(old, 'arquivo.txt'), 'trabalho em andamento\n');
  const list = git(cwd, 'worktree', 'list', '--porcelain');
  const branches = git(cwd, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads');
  const hook = join(cwd, '.git', 'hooks', 'post-checkout');
  writeFileSync(hook, '#!/bin/sh\ncase "$PWD" in */qa) exit 19 ;; esac\n', { mode: 0o755 });
  const { teams, sessions } = storeWithSessions();
  await assert.rejects(teams.create(plan, cwd, options), { status: 409, message: /papel "QA"/ });
  assert.deepEqual(sessions, []);
  assert.deepEqual(teams.list(), []);
  assert.equal(existsSync(join(cwd, '.fabrica', 'runs')), false);
  assert.deepEqual(readdirSync(join(cwd, '.fabrica', 'worktrees')), ['entrega-dev']);
  assert.equal(git(cwd, 'worktree', 'list', '--porcelain'), list);
  assert.equal(git(cwd, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads'), branches);
  assert.equal(readFileSync(join(old, 'arquivo.txt'), 'utf8'), 'trabalho em andamento\n');
  rmSync(hook);
  await teams.create(plan, cwd, options);
  assert.equal(sessions.length, 2);
});

test('preserva arquivos deixados por um checkout com falha e informa a área ao usuário', async (t) => {
  const cwd = setupGit(t);
  writeFileSync(join(cwd, '.git', 'info', 'exclude'), 'diagnostico.txt\n');
  writeFileSync(join(cwd, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\ncase "$PWD" in */qa) echo resultado > diagnostico.txt; exit 19 ;; esac\n', { mode: 0o755 });
  const { teams, sessions } = storeWithSessions();
  await assert.rejects(teams.create(plan, cwd, options), { status: 409, message: /Áreas preservadas.*\/qa/ });
  assert.deepEqual(sessions, []);
  const root = join(cwd, '.fabrica', 'worktrees');
  const names = readdirSync(root);
  assert.equal(names.length, 1);
  assert.deepEqual(readdirSync(join(root, names[0])), ['qa']);
  assert.equal(readFileSync(join(root, names[0], 'qa', 'diagnostico.txt'), 'utf8'), 'resultado\n');
});

test('uma referência preexistente na mesma tentativa não é removida pela limpeza', async (t) => {
  const cwd = setupGit(t);
  git(cwd, 'branch', 'fabrica/caso-de-colisao/qa');
  const before = git(cwd, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads');
  await assert.rejects(prepareWorktrees(cwd, 'caso-de-colisao', plan.roles), { status: 409, message: /papel "QA"/ });
  assert.equal(git(cwd, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads'), before);
  assert.deepEqual(readdirSync(join(cwd, '.fabrica', 'worktrees')), []);
});

test('a opção desativada mantém a pasta compartilhada, inclusive sem Git', async (t) => {
  const cwd = mkdirTest(t);
  const { teams, sessions } = storeWithSessions();
  const team = await teams.create(plan, cwd, { ...options, worktrees: false });
  assert.equal(basename(team.runDir), team.id);
  assert.deepEqual(sessions.map((input) => input.cwd), [cwd, cwd]);
  assert.equal(existsSync(join(cwd, '.fabrica', 'worktrees')), false);
});
