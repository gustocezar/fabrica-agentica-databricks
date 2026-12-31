// Testes de orçamento com pausa automática (Residente + Times + Agendados),
// custo/ferramentas/duração por tarefa, alertas de baixa eficiência e contagem de spans no transcript.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Agent, Team, TeamTask } from '../../shared/types.ts';

const TMP = mkdtempSync(join(tmpdir(), 'fabrica-budget-'));
const HOME_F = join(TMP, 'fabrica');
mkdirSync(HOME_F, { recursive: true });
process.env.FABRICA_HOME = HOME_F;

const db = await import('../db.ts');
db.getDb(join(HOME_F, 'fabrica.db'));

const { Residente } = await import('../residente.ts');
const { computeTaskMetrics, effectiveTeamLimit, formatTaskHandoff, readyTasks, teamSpendUSD, Teams, validatePlan } = await import('../teams.ts');
const { taskContractDigest } = await import('../task-evidence.ts');
const { computeAlerts } = await import('../alerts.ts');
const { Scheduler, ScheduleError } = await import('../scheduler.ts');
const { applyLine, totalWithCarry } = await import('../transcripts.ts');

after(() => {
  rmSync(TMP, { recursive: true, force: true });
});

class FakeStore extends EventEmitter {
  agents: Agent[] = [];
  alerts: unknown[] = [];
  recorded: { uid: string; kind: string; title: string }[] = [];
  managed = new Map();
  recordEvent(e: { uid: string; kind: string; title: string }): void {
    this.recorded.push(e);
  }
  getAgent(k: string): Agent | undefined {
    return this.agents.find((a) => a.key === k);
  }
  setProgress(): void {}
  nudge(): void {}
}

test('um commit verificado aceita uma tarefa uma vez e só então libera a dependência', async (t) => {
  const store = new FakeStore();
  const cwd = mkdtempSync(join(TMP, 'evidence-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const commit = () => {
    git('add', '.');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--quiet', '-m', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  git('init', '--quiet');
  writeFileSync(join(cwd, 'README.md'), 'fixture');
  const absent = commit();
  const roles = ['dev', 'qa'].map((id) => ({ id, title: id, mission: '', emoji: '' }));
  const verification = { path: 'resultado.txt', sha256: createHash('sha256').update('correto\n').digest('hex') };
  const contract = { id: 'T1', title: 'Gerar relatório', role: 'dev', dependsOn: [], verification };
  assert.throws(() => validatePlan({ roles, tasks: [{ ...contract, verification: { ...verification, path: '../resultado.txt' } }] }, ''), { status: 400 });
  assert.throws(() => validatePlan({ roles, tasks: [{ ...contract, verification: { ...verification, sha256: 'xyz' } }] }, ''), { status: 400 });
  const attempt = { id: randomUUID(), contractDigest: taskContractDigest(contract) };
  const team: Team = {
    id: 'tm-evidence', name: 'evidence', goal: 'verificar', cwd, runDir: cwd, createdAt: Date.now(), phase: 'working',
    roles, tasks: [
      { ...contract, status: 'doing', assignedAt: Date.now(), verificationAttempt: attempt },
      { id: 'T2', title: 'Consumir relatório', role: 'qa', dependsOn: ['T1'], status: 'todo' },
    ], agentKeys: { dev: 'dev-evidence', qa: 'qa-evidence' }, outOfScope: [], acceptance: [], questions: [],
    options: { challenge: false, worktrees: true, permissionMode: 'plan' },
  };
  store.managed.set(team.agentKeys.dev, { name: 'dev', cwd });
  store.managed.set(team.agentKeys.qa, { name: 'qa', cwd });
  db.kvPut('teams', team.id, team);
  t.after(() => db.kvDelete('teams', team.id));
  let teams = new Teams(store as never);
  const getTeam = () => teams.list().find((item) => item.id === team.id)!;
  const task = () => getTeam().tasks[0];
  type Handler = Parameters<Parameters<typeof teams.registerRoutes>[0]>[2];
  const verify = async (attemptId: string, submissionId: string) => {
    let handler: Handler | undefined;
    let receipt: unknown;
    class TestError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
    teams.registerRoutes((method, path, fn) => {
      if (method === 'POST' && path.endsWith('/verify')) handler = fn;
    }, {
      HttpError: TestError,
      json: (_response, _status, body) => { receipt = body; },
      readBody: async <T>() => ({ attemptId, submissionId }) as T,
    });
    assert.ok(handler);
    await handler({} as never, {} as never, [team.id, 'T1'], new URL('http://localhost'));
    return receipt as { result: string };
  };
  const submit = (sha: string) => teams.cli(team.agentKeys.dev, 'done', ['T1', '--attempt', attempt.id, '--commit', sha]);
  const currentSubmission = () => task().verificationAttempt?.submission?.id ?? assert.fail('envio ausente');
  assert.match(await teams.cli(team.agentKeys.qa, 'done', ['T1']), /outro papel/);
  assert.match(await teams.cli(team.agentKeys.qa, 'done', ['T2']), /não foi atribuída/);
  assert.match(await teams.cli(team.agentKeys.dev, 'done', ['SYNTHESIS']), /aguarde o aceite/);
  assert.match(await teams.cli(team.agentKeys.dev, 'done', ['T1', '--attempt', 'antiga', '--commit', absent]), /^erro:/);
  assert.deepEqual(readyTasks(getTeam()), []);

  assert.match(await submit(absent), /enviado/);
  const first = currentSubmission();
  assert.match(await submit(absent), /já aguarda/);
  await assert.rejects(verify('antiga', first), { status: 409 });
  // A entrega pendente sobrevive à recriação do serviço.
  teams = new Teams(store as never);
  assert.equal((await verify(attempt.id, first)).result, 'missing');
  assert.deepEqual(readyTasks(getTeam()), []);

  writeFileSync(join(cwd, 'resultado.txt'), 'incorreto\n');
  assert.match(await submit(commit()), /enviado/);
  assert.equal((await verify(attempt.id, currentSubmission())).result, 'failed');
  assert.deepEqual(readyTasks(getTeam()), []);

  writeFileSync(join(cwd, 'resultado.txt'), 'correto\n');
  assert.match(await submit(commit()), /enviado/);
  const stale = currentSubmission();
  writeFileSync(join(cwd, 'README.md'), 'outro commit');
  const head = commit();
  assert.equal((await verify(attempt.id, stale)).result, 'stale');
  assert.deepEqual(readyTasks(getTeam()), []);

  assert.match(await submit(head), /enviado/);
  const last = currentSubmission();
  await assert.rejects(verify(attempt.id, stale), { status: 409 });
  let finishes = 0;
  teams.onTaskFinished = () => { finishes++; return undefined; };
  const accepted = await verify(attempt.id, last);
  assert.equal(accepted.result, 'passed');
  assert.deepEqual(await verify(attempt.id, last), accepted);
  assert.equal(finishes, 1);
  assert.deepEqual(readyTasks(getTeam()).map((item) => item.id), ['T2']);
  teams = new Teams(store as never);
  assert.deepEqual(task().evidence?.map((item) => item.result), ['missing', 'failed', 'stale', 'passed']);
  assert.deepEqual(readyTasks(getTeam()).map((item) => item.id), ['T2']);
  task().verification = { ...verification, sha256: '0'.repeat(64) };
  assert.deepEqual(readyTasks(getTeam()), []);
});

test('o repasse automático usa apenas referências do plano, resultado e métricas', () => {
  const task: TeamTask = {
    id: 'T1', title: 'título privado', description: 'conversa sintética',
    role: 'papel-privado', status: 'done', dependsOn: [],
    report: '/Users/privado/relatorio.md', traceId: 'id-da-sessao',
    costUSD: 0.25, durationMs: 800, toolCalls: 2,
  };
  const tasks: TeamTask[] = [
    task,
    { ...task, id: '/Users/privado/tarefa', costUSD: undefined, durationMs: undefined, toolCalls: 0 },
    { ...task, id: 'T3', role: 'revisor' },
    { ...task, id: 'T4', status: 'todo' },
  ];
  assert.equal(formatTaskHandoff(tasks, { exceptRole: 'revisor' }), [
    '- T1 · concluída · US$ 0.2500 · 800 ms · 2 chamadas de ferramenta',
    '- Tarefa 2 do plano · concluída · 0 chamadas de ferramenta',
  ].join('\n'));
  const synthesis = formatTaskHandoff(tasks, { reviews: [
    { taskId: 'T3', roleId: 'revisor-privado', verdict: 'refina' },
  ] });
  assert.match(synthesis, /- T3 · concluída.*pareceres \(refina 1\)/);
  assert.doesNotMatch(synthesis, /privad[oa]/);
});

test('fabrica review valida, atualiza e restaura o parecer de cada revisor', async (t) => {
  const store = new FakeStore();
  const roles = ['autor', 'qa', 'revisor'].map((id) => ({ id, title: id, emoji: '', mission: '' }));
  const team: Team = {
    id: 'tm-parecer', name: 'piloto', goal: 'testar', cwd: TMP, runDir: TMP,
    createdAt: Date.now(), phase: 'challenge', roles, questions: [], outOfScope: [], acceptance: [],
    tasks: [
      { id: 'T1', role: 'autor', status: 'done', dependsOn: [], title: 'Entrega' },
      { id: 'T2', role: 'qa', status: 'done', dependsOn: [], title: 'Testes' },
    ],
    agentKeys: { autor: 'ag-autor', qa: 'ag-qa', revisor: 'ag-revisor' },
    options: { challenge: true, worktrees: false, permissionMode: 'plan' },
  };
  for (const key of Object.values(team.agentKeys)) store.managed.set(key, { name: key });
  db.kvPut('teams', team.id, team);
  t.after(() => db.kvDelete('teams', team.id));

  const teams = new Teams(store as never);
  assert.match(await teams.cli('ag-qa', 'review', ['T1', '/Users/privado/log']), /^uso:/);
  assert.match(await teams.cli('ag-qa', 'review', ['T2', 'contesta']), /^erro:/);
  assert.match(await teams.cli('ag-qa', 'review', ['T1', 'refina']), /^ok:/);
  assert.match(await teams.cli('ag-qa', 'review', ['T1', 'concorda']), /^ok:/);
  assert.match(await teams.cli('ag-revisor', 'review', ['T1', 'contesta']), /^ok:/);
  assert.match(await teams.cli('ag-qa', 'done', ['CHALLENGE']), /^ok:/);
  assert.match(await teams.cli('ag-qa', 'review', ['T1', 'refina']), /^erro:/);

  const restored = new Teams(store as never).list().find((value) => value.id === team.id);
  assert.ok(restored);
  assert.deepEqual(restored.challengeReviews, [
    { taskId: 'T1', roleId: 'qa', verdict: 'concorda' },
    { taskId: 'T1', roleId: 'revisor', verdict: 'contesta' },
  ]);
  assert.match(formatTaskHandoff(restored.tasks, { reviews: restored.challengeReviews }), /T1 · concluída · pareceres \(concorda 1, contesta 1\)/);
});

describe('Residente: pausa automática por orçamento e crédito extra', () => {
  test('com capAction=pause dispara onBudgetPause ao atingir 100%, e resumeBudget libera +US$ e desbloqueia', () => {
    const store = new FakeStore();
    const fakeTeams = {
      list: () => [
        {
          id: 'tm-1',
          name: 'squad-a',
          tasks: [
            { id: 'T1', title: 'API', role: 'backend', dependsOn: [], status: 'done', doneAt: Date.now(), costUSD: 1.5 },
            { id: 'T2', title: 'Testes', role: 'qa', dependsOn: [], status: 'done', doneAt: Date.now(), costUSD: 0.5 },
          ],
        },
      ],
    };
    const res = new Residente(store as never, fakeTeams as never);
    const pauses: { spent: number; cap: number; source: string }[] = [];
    res.onBudgetPause = (info) => {
      pauses.push({ spent: info.spent, cap: info.cap, source: info.source });
    };
    res.start();

    res.setCap(2);
    res.setCapAction('pause');
    assert.equal(res.isBudgetPaused(), false);

    const now = Date.now();
    const mk = (cost: number) => [{ key: 'ag-1', name: 'Backend', sessionId: 'sess-budget-1', startedAt: now, costUSD: cost } as unknown as Agent];

    // Abaixo do teto: não pausa
    store.emit('agents', mk(1.5));
    assert.equal(res.isBudgetPaused(), false);
    assert.equal(pauses.length, 0);

    // Atinge 100%: dispara pausa automática exatamente uma vez
    store.emit('agents', mk(2.1));
    assert.equal(res.isBudgetPaused(), true);
    assert.equal(pauses.length, 1);
    assert.equal(pauses[0].source, 'daily');

    // Nova atualização acima do mesmo teto não dispara pausa duplicada
    store.emit('agents', mk(2.2));
    assert.equal(pauses.length, 1);

    // Estado expõe eficiência hoje (US$ 2,00 / 2 tarefas = US$ 1,00/tarefa)
    const stPaused = res.state();
    assert.equal(stPaused.spend.paused, true);
    assert.equal(stPaused.spend.action, 'pause');
    assert.equal(stPaused.efficiency.tasksDoneToday, 2);
    assert.equal(stPaused.efficiency.avgCostPerTaskUSD, 1);

    // Libera +US$ 5: desbloqueia sem perder o gasto acumulado
    const spend = res.resumeBudget(5);
    assert.equal(spend.paused, false);
    assert.equal(spend.cap, 7);
    assert.equal(spend.bonusToday, 5);
    assert.equal(res.isBudgetPaused(), false);

    // Pausa externa (orçamento de squad) também bloqueia e dispara callback
    res.setExternalPause(true, 'Squad Dados atingiu US$ 50/dia');
    assert.equal(res.isBudgetPaused(), true);
    assert.equal(res.state().spend.pauseSource, 'squad');
    assert.equal(pauses.length, 2);
    assert.equal(pauses[1].source, 'squad');

    res.setExternalPause(false);
    assert.equal(res.isBudgetPaused(), false);
  });
});

describe('Times: teto por time e métricas por tarefa', () => {
  test('computeTaskMetrics mede delta de custo, ferramentas e duração (nunca negativo)', () => {
    const t0 = 1_700_000_000_000;
    const task: TeamTask = { id: 'T1', title: 'Criar API', role: 'backend', dependsOn: [], status: 'doing', assignedAt: t0, costStartUSD: 1.25, toolCallsStart: 10 };
    const agent = { key: 'a1', costUSD: 2.05, toolCalls: 24 } as Agent;
    const m = computeTaskMetrics(task, agent, t0 + 95_000);
    assert.equal(m.costUSD, 0.8);
    assert.equal(m.toolCalls, 14);
    assert.equal(m.durationMs, 95_000);

    // Mesmo se a sessão resetar para um valor menor, delta não fica negativo
    const mReset = computeTaskMetrics(task, { key: 'a1', costUSD: 0.1, toolCalls: 2 } as Agent, t0 + 1000);
    assert.equal(mReset.costUSD, 0);
    assert.equal(mReset.toolCalls, 0);
  });

  test('teamSpendUSD, effectiveTeamLimit, setTeamBudget e resumeTeamBudget', () => {
    const team: Team = {
      id: 'tm-budget',
      name: 'etl',
      goal: 'pipeline',
      cwd: TMP,
      runDir: TMP,
      createdAt: Date.now(),
      phase: 'paused',
      pausedFromPhase: 'challenge',
      budgetPaused: { at: Date.now(), spentUSD: 5.2, limitUSD: 5, reason: 'Orçamento atingido' },
      roles: [{ id: 'dev', title: 'Dev', emoji: '💻', mission: 'codar' }],
      tasks: [],
      outOfScope: [],
      acceptance: [],
      questions: [],
      agentKeys: { dev: 'ag-dev', qa: 'ag-qa' },
      options: { challenge: true, worktrees: false, permissionMode: 'default', maxBudgetUSD: 5 },
    };
    const agents = [
      { key: 'ag-dev', costUSD: 3.1 } as Agent,
      { key: 'ag-qa', costUSD: 2.1 } as Agent,
      { key: 'ag-outro', costUSD: 9.9 } as Agent,
    ];
    assert.equal(teamSpendUSD(team, agents), 5.2);
    assert.equal(effectiveTeamLimit(team), 5);

    db.kvPut('teams', team.id, team);
    const store = new FakeStore();
    const teams = new Teams(store as never);
    const resumed = teams.resumeTeamBudget(team.id, { addUSD: 10 });
    assert.equal(resumed.phase, 'challenge');
    assert.equal(resumed.budgetPaused, undefined);
    assert.equal(effectiveTeamLimit(resumed), 15);

    const cleared = teams.setTeamBudget(team.id, null);
    assert.equal(effectiveTeamLimit(cleared), undefined);
  });
});

describe('Alertas: pausa por orçamento e baixa eficiência / possível loop', () => {
  test('gera alerta high para time pausado e medium para tarefa/agente queimando sem entrega', () => {
    const now = Date.now();
    const agents: Agent[] = [
      {
        key: 'ag-team',
        managed: true,
        source: 'fabrica',
        name: 'Backend',
        cwd: TMP,
        project: 'proj',
        state: 'working',
        stateSince: now - 15 * 60_000,
        costUSD: 4.5,
        toolCalls: 42,
        teamId: 'tm-eff',
      },
      {
        key: 'ag-solo',
        managed: true,
        source: 'fabrica',
        name: 'LoopSolo',
        cwd: TMP,
        project: 'proj',
        state: 'working',
        stateSince: now - 12 * 60_000,
        costUSD: 2.5,
        toolCalls: 30,
        progress: 0,
      },
      {
        key: 'ag-ok',
        managed: true,
        source: 'fabrica',
        name: 'Saudavel',
        cwd: TMP,
        project: 'proj',
        state: 'working',
        stateSince: now - 12 * 60_000,
        costUSD: 2.5,
        toolCalls: 30,
        progress: 60, // tem progresso -> não dispara alerta de loop
      },
    ];
    const teams: Team[] = [
      {
        id: 'tm-eff',
        name: 'dados',
        goal: 'etl',
        cwd: TMP,
        runDir: TMP,
        createdAt: now - 20 * 60_000,
        phase: 'working',
        roles: [{ id: 'backend', title: 'Backend', emoji: '⚙️', mission: 'api' }],
        tasks: [
          {
            id: 'T1',
            title: 'Migração',
            role: 'backend',
            dependsOn: [],
            status: 'doing',
            assignedAt: now - 15 * 60_000,
            costStartUSD: 1.0,
            toolCallsStart: 5,
          },
        ],
        outOfScope: [],
        acceptance: [],
        questions: [],
        agentKeys: { backend: 'ag-team' },
        options: { challenge: false, worktrees: false, permissionMode: 'default' },
      },
      {
        id: 'tm-paused',
        name: 'financeiro',
        goal: 'relatório',
        cwd: TMP,
        runDir: TMP,
        createdAt: now - 30 * 60_000,
        phase: 'paused',
        budgetPaused: { at: now - 60_000, spentUSD: 10.2, limitUSD: 10, reason: 'Teto atingido' },
        roles: [],
        tasks: [],
        outOfScope: [],
        acceptance: [],
        questions: [],
        agentKeys: {},
        options: { challenge: false, worktrees: false, permissionMode: 'default', maxBudgetUSD: 10 },
      },
    ];

    const alerts = computeAlerts(agents, teams, now);
    assert.ok(alerts.some((a) => a.id === 'team:tm-paused:budget' && a.kind === 'budget' && a.severity === 'high'));
    assert.ok(alerts.some((a) => a.id === 'team:tm-eff:eff:T1' && a.kind === 'efficiency' && a.severity === 'medium'));
    assert.ok(alerts.some((a) => a.id === 'ag-solo:efficiency' && a.kind === 'efficiency'));
    assert.ok(!alerts.some((a) => a.id === 'ag-ok:efficiency'));
  });
});

describe('Scheduler: bloqueia rodadas quando pausado por orçamento', () => {
  test('gatilho manual devolve 429 e gatilho automático é ignorado enquanto pausado', () => {
    const store = new FakeStore();
    const sched = new Scheduler(store as never);
    const created = sched.create({
      name: 'Teste Budget',
      cwd: TMP,
      mission: 'Checar testes',
      enabled: false,
      triggers: [{ type: 'interval', minutes: 60 }],
    });
    sched.isPaused = () => 'Teto diário atingido';
    assert.throws(
      () => sched.enqueue(created.id, 'manual', 'manual'),
      (err: unknown) => err instanceof ScheduleError && err.status === 429 && /orçamento/i.test(err.message),
    );
    assert.equal(sched.enqueue(created.id, 'intervalo', 'interval'), 'coalesced');
  });
});

describe('Transcripts: conta toolCalls e captura spans LLM + ferramentas', () => {
  test('applyLine registra spans de modelo e ferramenta, fecha no tool_result e herda toolCalls no carry', () => {
    const summary: Parameters<typeof applyLine>[1] = { pending: [], subagents: [], carry: { toolCalls: 5, costUSD: 0.5 } };
    const t1 = '2026-12-09T10:00:00.000Z';
    const t2 = '2026-12-09T10:00:02.000Z';

    applyLine(
      {
        type: 'assistant',
        uuid: 'u1',
        timestamp: t1,
        message: {
          model: 'claude-sonnet-5-5',
          usage: { input_tokens: 100, output_tokens: 40, cache_read_input_tokens: 500, cache_creation_input_tokens: 0 },
          content: [{ type: 'tool_use', id: 'tu-1', name: 'Read', input: { file_path: '/tmp/a.ts' } }],
        },
      },
      summary,
      'ag-1',
    );

    applyLine(
      {
        type: 'user',
        uuid: 'u2',
        timestamp: t2,
        message: {
          content: [{ type: 'tool_result', tool_use_id: 'tu-1', content: 'ok', is_error: false }],
        },
      },
      summary,
      'ag-1',
    );

    assert.equal(summary.toolCalls, 1);
    assert.equal(totalWithCarry(summary).toolCalls, 6);
    assert.equal(summary.spans?.length, 2);
    assert.equal(summary.spans?.[0].kind, 'llm');
    assert.equal(summary.spans?.[0].model, 'claude-sonnet-5-5');
    assert.equal(summary.spans?.[0].tokens?.output, 40);
    assert.equal(summary.spans?.[1].kind, 'tool');
    assert.equal(summary.spans?.[1].name, 'Read');
    assert.equal(summary.spans?.[1].ok, true);
    assert.equal(summary.spans?.[1].endedAt, Date.parse(t2));
  });
});

test('gasto mensal sobrevive à limpeza, à recarga e à virada do mês', (t) => {
  const day = (month: number, date: number, hour = 12) => new Date(2033, month - 1, date, hour).getTime();
  t.mock.timers.enable({ apis: ['Date'], now: day(1, 31) });
  const store = new FakeStore();
  const teams = { list: () => [] } as never;
  const residente = new Residente(store as never, teams);
  residente.start();
  const session = (id: string, startedAt: number, costUSD: number) =>
    ({ key: id, sessionId: id, name: id, startedAt, costUSD }) as Agent;
  const continuing = (cost: number) => session('mensal-a', day(1, 31, 8), cost);
  store.emit('agents', [continuing(4)]);
  t.mock.timers.setTime(day(2, 2));
  store.emit('agents', [continuing(10)]);
  assert.equal(residente.spendThisMonth(), 6);
  t.mock.timers.setTime(day(2, 20));
  store.emit('agents', [session('mensal-b', day(2, 20, 8), 5)]);
  assert.equal(residente.spendThisMonth(), 11);
  assert.equal(residente.state().spend.today, 5);
  const restored = new Residente(new FakeStore() as never, teams);
  assert.equal(restored.spendThisMonth(), 11);
  assert.equal(restored.state().spend.today, 5);
  t.mock.timers.setTime(day(2, 27));
  store.emit('agents', [session('mensal-c', day(2, 27, 8), 3)]);
  t.mock.timers.setTime(day(3, 1));
  store.emit('agents', []);
  assert.equal(residente.spendThisMonth(), 0);
  assert.equal(residente.spendSince(day(2, 25)), 3);
});
