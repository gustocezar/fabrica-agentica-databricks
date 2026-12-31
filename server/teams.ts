// Times de agentes (estilo /team): planejar → aprovar → subir um agente por papel → orquestrar backlog
// → rodada de desafio → síntese.
import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, writeFileSync, readFileSync, appendFileSync, statSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { kvAll, kvPut, kvDelete, kvGet, kvReplace } from './db.ts';
import { HOME, ON_APPS } from './config.ts';
import { cleanEnv, sendPrompt, sendKeys, killSession, shq } from './tmux.ts';
import { checkPermissionMode } from './roles.ts';
import { roleSystemPrompt, ROLE_PRESETS } from './roles.ts';
import { prepareWorktrees } from './worktrees.ts';
import type { Store } from './store.ts';
import type { TeamTaskReview } from '../shared/types.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { PAYMENT_SAMPLES, type PaymentPlanRequest, type PaymentPlanRevision, type PaymentSqlComparison, type Team, type TeamPlan, type TeamRole, type TeamTask, type Agent } from '../shared/types.ts';
import { checkPaymentSample, PAYMENT_CONTRACT, paymentInputDigest } from './payment-check.ts';
import { createPaymentSql, isPaymentSqlSample } from './payment-sql.ts';
import { evidenceWorktreeRoot, readTaskVerification, taskContractDigest, validEvidenceCommit, verifyTaskArtifact } from './task-evidence.ts';

const execFileP = promisify(execFile);
const PAYMENT_REQUESTS_NS = 'team-payment-requests';

type RouteFn = (method: string, path: string, h: (req: IncomingMessage, res: ServerResponse, params: string[], url: URL) => Promise<void> | void, auth?: boolean) => void;
interface Helpers {
  json: (res: ServerResponse, status: number, body: unknown) => void;
  readBody: <T>(req: IncomingMessage, limit?: number) => Promise<T>;
  HttpError: new (status: number, message: string) => Error;
}

const PLAN_SCHEMA = {
  type: 'object',
  required: ['name', 'goal', 'roles', 'tasks', 'outOfScope', 'acceptance'],
  properties: {
    name: { type: 'string', description: 'nome curto do time, kebab-case' },
    goal: { type: 'string' },
    roles: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'title', 'emoji', 'mission'],
        properties: { id: { type: 'string' }, title: { type: 'string' }, emoji: { type: 'string' }, mission: { type: 'string' } },
      },
    },
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'title', 'role', 'dependsOn'],
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
          role: { type: 'string' },
          dependsOn: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    outOfScope: { type: 'array', items: { type: 'string' } },
    acceptance: { type: 'array', items: { type: 'string' } },
  },
};

function plannerPrompt(goal: string, cwd: string, maxRoles: number, hint?: string): string {
  const presets = ROLE_PRESETS.map((r) => `- ${r.id}: ${r.title} ${r.emoji}`).join('\n');
  return [
    'Você é o planejador de um time de agentes Claude Code que vão trabalhar EM PARALELO, cada um na sua própria sessão.',
    `Pasta de trabalho: ${cwd}`,
    `Objetivo do usuário: ${goal}`,
    hint ? `Observações do usuário: ${hint}` : '',
    '',
    'Se ajudar, explore rapidamente a pasta (somente leitura, poucas chamadas) para entender o contexto.',
    `Monte um time PEQUENO: de 2 a ${maxRoles} papéis, só os que realmente agregam. Papéis comuns (pode criar outros):`,
    presets,
    '',
    'Regras do plano:',
    '- Cada tarefa deve ser concluível por um único agente em ~10-30 min e ter um resultado verificável.',
    '- Crie mais tarefas do que papéis (um pequeno backlog), com dependências (dependsOn) só quando necessárias.',
    '- ids de tarefa: T1, T2, ...; `role` deve ser o id de um dos papéis; ids de papel em kebab-case.',
    '- `mission` de cada papel: 1-3 frases específicas para ESTE objetivo.',
    '- `outOfScope`: o que o time NÃO deve fazer. `acceptance`: como saber que terminou bem.',
    '- Escreva tudo em português.',
  ]
    .filter(Boolean)
    .join('\n');
}

function slug(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'time';
}

function taskAccepted(task: TeamTask): boolean {
  if (task.status !== 'done') return false;
  if (!task.verification) return true;
  const attempt = task.verificationAttempt;
  return !!attempt?.submission && attempt.contractDigest === taskContractDigest(task) &&
    !!task.evidence?.some((item) => item.attemptId === attempt.id && item.contractDigest === attempt.contractDigest &&
      item.submission.id === attempt.submission?.id && item.submission.commit === attempt.submission.commit && item.result === 'passed');
}

export function readyTasks(team: Team, role?: string): TeamTask[] {
  const done = new Set(team.tasks.filter(taskAccepted).map((t) => t.id));
  return team.tasks.filter((t) => t.status === 'todo' && (!role || t.role === role) && t.dependsOn.every((d) => done.has(d)));
}

function invalidPlan(message: string): never {
  throw Object.assign(new Error(message), { status: 400 });
}

export function validatePlan(raw: Partial<TeamPlan>, goal: string): TeamPlan {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.roles) || !raw.roles.length) invalidPlan('o time precisa de ao menos um papel');
  if (!Array.isArray(raw.tasks) || !raw.tasks.length) invalidPlan('o plano precisa de ao menos uma tarefa');
  const strings = (value: unknown) => Array.isArray(value) && value.every((entry) => typeof entry === 'string');
  if ([raw.goal, raw.name].some((value) => value !== undefined && typeof value !== 'string') ||
      [raw.outOfScope, raw.acceptance].some((value) => value !== undefined && !strings(value))) {
    invalidPlan('objetivo, nome ou critérios inválidos no plano');
  }
  const roles = new Set<string>();
  for (const role of raw.roles) {
    if (!role || typeof role.id !== 'string' || !role.id.trim() ||
        [role.title, role.emoji, role.mission].some((value) => value !== undefined && typeof value !== 'string')) {
      invalidPlan('identificador ou descrição do papel inválido');
    }
    const id = slug(role.id);
    if (roles.has(id)) invalidPlan(`papel duplicado após normalização (${id})`);
    roles.add(id);
  }
  // O comando fabrica done procura identificadores sem distinguir maiúsculas de minúsculas.
  const tasks = new Map<string, TeamPlan['tasks'][number]>();
  for (const task of raw.tasks) {
    if (!task || typeof task.id !== 'string' || !task.id.trim() ||
        typeof task.title !== 'string' || (task.description !== undefined && typeof task.description !== 'string') ||
        !strings(task.dependsOn) || typeof task.role !== 'string' || !task.role.trim()) {
      invalidPlan('identificador, papel ou dependências inválidas na tarefa');
    }
    if (!roles.has(slug(task.role))) invalidPlan(`tarefa ${task.id} tem papel desconhecido (${task.role})`);
    const id = task.id.trim().toUpperCase();
    if (id === 'CHALLENGE' || id === 'SYNTHESIS') invalidPlan('identificador reservado para uma fase do time');
    if (tasks.has(id)) invalidPlan(`tarefa duplicada (${id})`);
    tasks.set(id, { ...task, id, dependsOn: [...new Set(task.dependsOn.map((d) => d.trim().toUpperCase()))] });
  }
  const remaining = new Map<string, number>();
  const downstream = new Map<string, string[]>();
  const ready: string[] = [];
  for (const task of tasks.values()) {
    for (const dep of task.dependsOn) {
      if (dep === task.id) invalidPlan(`tarefa ${task.id} depende de si mesma`);
      if (!tasks.has(dep)) invalidPlan(`tarefa ${task.id} depende de uma tarefa que falta (${dep})`);
      const dependents = downstream.get(dep) ?? [];
      dependents.push(task.id);
      downstream.set(dep, dependents);
    }
    if (task.dependsOn.length === 0) ready.push(task.id);
    remaining.set(task.id, task.dependsOn.length);
  }
  for (const id of ready) {
    for (const dependent of downstream.get(id) ?? []) {
      const count = remaining.get(dependent)! - 1;
      remaining.set(dependent, count);
      if (count === 0) ready.push(dependent);
    }
  }
  if (ready.length !== tasks.size) {
    const blocked = [...remaining].filter(([, count]) => count > 0).map(([id]) => id);
    invalidPlan(`dependência circular bloqueia as tarefas ${blocked.join(', ')}`);
  }
  return normalizePlan({ ...raw, tasks: [...tasks.values()] }, goal);
}

export function normalizePlan(raw: Partial<TeamPlan>, goal: string): TeamPlan {
  const roles: TeamRole[] = (raw.roles ?? []).map((r, i) => ({
    id: slug(r.id || r.title || `papel-${i + 1}`),
    title: r.title || r.id || `Papel ${i + 1}`,
    emoji: r.emoji || ROLE_PRESETS.find((p) => p.id === r.id)?.emoji || '🤖',
    mission: r.mission || '',
  }));
  const roleIds = new Set(roles.map((r) => r.id));
  const tasks = (raw.tasks ?? []).map((t, i) => ({
    id: t.id || `T${i + 1}`,
    title: t.title || `Tarefa ${i + 1}`,
    description: t.description,
    role: roleIds.has(slug(t.role ?? '')) ? slug(t.role!) : roles[i % Math.max(roles.length, 1)]?.id ?? '',
    dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn : [],
    verification: readTaskVerification(t.verification),
  }));
  return {
    name: slug(raw.name || goal.slice(0, 30)),
    goal: raw.goal || goal,
    roles,
    tasks,
    outOfScope: raw.outOfScope ?? [],
    acceptance: raw.acceptance ?? [],
  };
}

function paymentRevision(body: { goal?: unknown; sample?: unknown } | null, version: number): PaymentPlanRevision {
  const goal = typeof body?.goal === 'string' ? body.goal.trim() : '';
  if (!goal || goal.length > 2_000) invalidPlan('informe um objetivo de até 2.000 caracteres');
  if (typeof body?.sample !== 'string' || !Object.hasOwn(PAYMENT_SAMPLES, body.sample)) invalidPlan('selecione um lote sintético');
  const sample = body.sample as PaymentPlanRevision['sample'];
  const role = { id: 'qualidade', title: 'Qualidade de dados', emoji: '🔎', mission: 'Conferir o lote sintético.' };
  return {
    version,
    sample,
    plan: validatePlan({
      name: 'conferencia-pagamentos',
      goal,
      roles: [role],
      tasks: [
        { id: 'T1', title: 'Conferir esquema', role: role.id, dependsOn: [], description: 'Conferir o identificador do pagamento e o valor em centavos.' },
        { id: 'T2', title: 'Reconciliar pagamentos', role: role.id, dependsOn: ['T1'], description: 'Comparar chaves, ocorrências e valores esperados.' },
      ],
      acceptance: ['Identificar chaves ausentes, duplicadas ou inesperadas e valores divergentes.'],
      outOfScope: ['Consultar fontes externas ou alterar pagamentos.'],
    }, goal),
    scope: { contract: PAYMENT_CONTRACT, inputDigest: paymentInputDigest(sample), mode: 'local-read-only', maxBudgetUSD: 0, maxAttempts: 1 },
  };
}

function teammateRules(team: Team, role: TeamRole, workdir: string): string {
  const mates = team.roles.filter((r) => r.id !== role.id).map((r) => `- ${r.emoji} ${r.title} (\`${r.id}\`): ${r.mission}`).join('\n');
  return [
    roleSystemPrompt(role.title, role.mission),
    '',
    `## Você faz parte do time "${team.name}"`,
    `Objetivo do time: ${team.goal}`,
    '',
    'Colegas (cada um numa sessão própria, em paralelo):',
    mates || '- (nenhum)',
    '',
    team.outOfScope.length ? `Fora do escopo:\n${team.outOfScope.map((x) => `- ${x}`).join('\n')}\n` : '',
    team.acceptance.length ? `Critérios de aceite do time:\n${team.acceptance.map((x) => `- ${x}`).join('\n')}\n` : '',
    '## Protocolo da Fábrica (obrigatório)',
    'Use o comando de terminal `fabrica` (já está no PATH e liberado) para se comunicar:',
    '- `fabrica status working <0-100> "<nota curta>"`: ao começar e a cada avanço relevante.',
    '- `fabrica ask "<pergunta>"`: quando precisar de uma decisão do humano. A resposta chega como mensagem; enquanto isso, adiante o que puder.',
    '- `fabrica msg <id-do-papel> "<mensagem>"`: para falar com um colega (ex.: combinar contrato de API).',
    `- \`fabrica done <ID_DA_TAREFA> --report <arquivo.md>\`: ao concluir. Escreva antes o relatório em \`${join(team.runDir, 'reports')}/${role.id}-<ID>.md\` com: o que fez, arquivos alterados, como verificar (comandos e resultados), riscos e pendências.`,
    '- `fabrica tasks`: mostra o backlog do time.',
    '',
    'Regras:',
    '- Trabalhe só nas tarefas atribuídas a você; a Fábrica libera dependências após concluir a tarefa. Quando o plano exige evidência, envie o commit e aguarde a verificação no painel.',
    '- Mensagens que começam com "[Fábrica]" vêm do orquestrador (tarefas, mensagens de colegas, respostas do humano).',
    '- Baseie conclusões em evidência (saída de comandos, arquivo:linha). Não invente resultados.',
    `- Diretório de trabalho: ${workdir}. Não altere arquivos fora dele, exceto os relatórios do run.`,
  ]
    .filter((l) => l !== '')
    .join('\n');
}

function taskPrompt(team: Team, task: TeamTask, role: TeamRole, attemptId?: string): string {
  const evidence = task.verification && attemptId
    ? ['A entrega exige um arquivo no commit atual da sua worktree.',
      'Arquivo: ' + task.verification.path + ' · SHA-256 esperado: ' + task.verification.sha256,
      'Envie com fabrica done ' + shq(task.id) + ' --attempt ' + attemptId + ' --commit "$(git rev-parse HEAD)". Aguarde a verificação no painel.']
    : [];
  return [
    `[Fábrica] Nova tarefa para você (${role.title}): ${task.id} · ${task.title}`,
    task.description ? `\n${task.description}` : '',
    ...(evidence.length ? evidence : [`\nQuando terminar: escreva o relatório em ${join(team.runDir, 'reports', `${role.id}-${task.id}.md`)} e rode \`fabrica done ${task.id} --report ${join(team.runDir, 'reports', `${role.id}-${task.id}.md`)}\`.`]),
    'Comece rodando `fabrica status working 5 "iniciando"`.',
  ].join('\n');
}

function newVerificationAttempt(task: TeamTask) {
  return task.verification ? { id: randomUUID(), contractDigest: taskContractDigest(task) } : undefined;
}

/** Soma do custo de todos os agentes pertencentes a um time. */
export function teamSpendUSD(team: Team, agents: Agent[]): number {
  const keys = new Set(Object.values(team.agentKeys));
  let sum = 0;
  for (const a of agents) if (keys.has(a.key) && typeof a.costUSD === 'number') sum += a.costUSD;
  return Math.round(sum * 10_000) / 10_000;
}

/** Teto efetivo do time (teto inicial + créditos extras liberados), ou undefined se sem teto. */
export function effectiveTeamLimit(team: Team): number | undefined {
  const base = team.options.maxBudgetUSD;
  if (base === undefined || !Number.isFinite(base)) return undefined;
  return Math.round((base + (team.budgetBonusUSD ?? 0)) * 100) / 100;
}

/** Calcula delta de custo, chamadas de ferramenta e duração de uma tarefa ao encerrar. */
export function computeTaskMetrics(task: TeamTask, agent: Agent | undefined, now = Date.now()): { costUSD?: number; toolCalls?: number; durationMs?: number } {
  const durationMs = task.assignedAt ? Math.max(0, now - task.assignedAt) : undefined;
  const costUSD = agent?.costUSD !== undefined ? Math.max(0, Math.round((agent.costUSD - (task.costStartUSD ?? 0)) * 10_000) / 10_000) : undefined;
  const toolCalls = agent?.toolCalls !== undefined ? Math.max(0, agent.toolCalls - (task.toolCallsStart ?? 0)) : undefined;
  return { costUSD, toolCalls, durationMs };
}

const REVIEW_VERDICTS = ['concorda', 'refina', 'contesta', 'indisponivel'] as const satisfies readonly TeamTaskReview['verdict'][];

/** Dados enviados aos colegas na rodada de desafio e na síntese. */
export function formatTaskHandoff(tasks: TeamTask[], { exceptRole, reviews = [] }: { exceptRole?: string; reviews?: TeamTaskReview[] } = {}): string {
  return tasks.map((task, index) => {
    if (task.status !== 'done' || task.role === exceptRole) return '';
    const ref = /^T[1-9]\d{0,5}$/.test(task.id) ? task.id : `Tarefa ${index + 1} do plano`;
    const taskReviews = reviews.filter((review) => review.taskId === task.id);
    const verdicts = REVIEW_VERDICTS.map((verdict) => {
      const count = taskReviews.filter((review) => review.verdict === verdict).length;
      return count ? `${verdict} ${count}` : '';
    }).filter(Boolean);
    return [
      `- ${ref} · concluída`,
      typeof task.costUSD === 'number' && Number.isFinite(task.costUSD) ? `US$ ${task.costUSD.toFixed(4)}` : '',
      Number.isFinite(task.durationMs) ? `${task.durationMs} ms` : '',
      Number.isFinite(task.toolCalls) ? `${task.toolCalls} chamadas de ferramenta` : '',
      verdicts.length ? `pareceres (${verdicts.join(', ')})` : '',
    ].filter(Boolean).join(' · ');
  }).filter(Boolean).join('\n');
}

export class Teams extends EventEmitter {
  private teams = new Map<string, Team>();
  private store: Store;
  private paymentSql: ReturnType<typeof createPaymentSql>;
  private timer: NodeJS.Timeout | null = null;
  private lastJson = '';
  /** Gate de orçamento global (Residente / squad): quando devolve um motivo, pausa o despacho de novas tarefas. */
  isGloballyPaused?: () => string | null;
  /** Callback ao concluir ou pausar uma tarefa: permite emitir o trace unificado e gravar `task.traceId`. */
  onTaskFinished?: (info: { team: Team; task: TeamTask; role: TeamRole; agentKey: string; agent?: Agent; outcome: 'done' | 'paused' }) => string | undefined;

  constructor(store: Store, paymentSql = ON_APPS ? undefined : createPaymentSql()) {
    super();
    this.store = store;
    this.paymentSql = paymentSql;
    for (const t of kvAll<Team>('teams')) this.teams.set(t.id, t);
  }

  list(): Team[] {
    return [...this.teams.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  start(): void {
    const loop = async () => {
      try {
        await this.orchestrate();
      } catch (err) {
        console.error('[fabrica] erro na orquestração:', err);
      }
      this.timer = setTimeout(loop, 2000);
    };
    void loop();
  }

  private save(t: Team): void {
    kvPut('teams', t.id, t);
    try {
      writeFileSync(join(t.runDir, 'tasks.json'), JSON.stringify({ name: t.name, goal: t.goal, phase: t.phase, tasks: t.tasks, questions: t.questions }, null, 2));
    } catch {
      /* pasta removida */
    }
    this.emitIfChanged();
  }

  private emitIfChanged(): void {
    const list = this.list();
    const json = JSON.stringify(list);
    if (json !== this.lastJson) {
      this.lastJson = json;
      this.emit('teams', list);
    }
  }

  // ---------------- planejamento ----------------

  async plan(goal: string, cwd: string, maxRoles = 4, hint?: string): Promise<TeamPlan & { costUSD?: number }> {
    const claude = await this.store.resolveClaude();
    const args = [
      '-p',
      '--output-format', 'json',
      '--json-schema', JSON.stringify(PLAN_SCHEMA),
      '--model', process.env.FABRICA_PLANNER_MODEL || 'sonnet',
      '--tools', 'Read,Glob,Grep',
      '--no-session-persistence',
      '--max-budget-usd', '1.5',
      plannerPrompt(goal, cwd, maxRoles, hint),
    ];
    let stdout: string;
    try {
      ({ stdout } = await execFileP(claude, args, { cwd, env: cleanEnv(), timeout: 240_000, maxBuffer: 16 * 1024 * 1024 }));
    } catch (err) {
      // A mensagem do execFile traz o comando inteiro (schema e prompt do planejador): mostra só o motivo.
      const e = err as { killed?: boolean; stdout?: string; stderr?: string; message?: string };
      let motivo = e.killed ? 'passou de 4 min' : (e.stderr || '').trim().split('\n').slice(-3).join(' ');
      try {
        const r = JSON.parse(e.stdout ?? '') as { result?: string; is_error?: boolean };
        if (r.is_error && r.result) motivo = r.result;
      } catch {}
      throw new Error(`o planejador não conseguiu montar o time${motivo ? `: ${motivo.slice(0, 300)}` : ''}`);
    }
    const out = JSON.parse(stdout);
    let raw: Partial<TeamPlan> | undefined = out.structured_output;
    if (!raw && typeof out.result === 'string') {
      const m = out.result.match(/\{[\s\S]*\}/);
      if (m) raw = JSON.parse(m[0]);
    }
    if (!raw) throw new Error('o planejador não devolveu um plano válido');
    return { ...validatePlan(raw, goal), costUSD: out.total_cost_usd };
  }

  // ---------------- subir o time ----------------

  async create(plan: TeamPlan, cwd: string, options: Team['options']): Promise<Team> {
    const p = validatePlan(plan, typeof plan?.goal === 'string' ? plan.goal : '');
    if (p.tasks.some((task) => task.verification) && !evidenceWorktreeRoot(cwd)) {
      invalidPlan('para verificar um arquivo de entrega, selecione a raiz do repositório Git');
    }
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
    const id = `${stamp}-${p.name}-${randomUUID().slice(0, 12)}`;
    const runDir = join(cwd, '.fabrica', 'runs', id);

    const team: Team = {
      id,
      name: p.name,
      goal: p.goal,
      cwd,
      runDir,
      createdAt: Date.now(),
      phase: 'working',
      roles: p.roles,
      tasks: p.tasks.map((t) => ({ ...t, status: 'todo' as const })),
      outOfScope: p.outOfScope,
      acceptance: p.acceptance,
      questions: [],
      agentKeys: {},
      options,
    };
    const worktrees = options.worktrees ? await prepareWorktrees(cwd, id, p.roles) : undefined;
    // Preparar os prompts e diretórios de todos os papéis antes de iniciar a primeira sessão.
    let prepared: { role: TeamRole; workdir: string; sys: string }[];
    try {
      prepared = team.roles.map((role) => {
        const workdir = worktrees ? worktrees.directories.get(role.id)! : cwd;
        return { role, workdir, sys: teammateRules(team, role, workdir) };
      });
      for (const dir of ['prompts', 'reports', 'status']) mkdirSync(join(runDir, dir), { recursive: true });
      for (const { role, sys } of prepared) writeFileSync(join(runDir, 'prompts', `${role.id}.md`), sys);
      await this.ignoreFabricaDir(cwd);
    } catch (err) {
      const kept = await worktrees?.rollback();
      const detail = kept?.length ? ` Áreas preservadas para inspeção: ${kept.join(', ')}.` : '';
      throw new Error(`Falha ao preparar os arquivos do time.${detail}`, { cause: err });
    }
    this.teams.set(id, team);
    for (const { role, workdir, sys } of prepared) {
      const first = readyTasks(team, role.id)[0];
      const attempt = first && newVerificationAttempt(first);
      const prompt = first
        ? taskPrompt(team, first, role, attempt?.id)
        : '[Fábrica] Suas tarefas dependem do trabalho dos colegas. Enquanto isso, estude (somente leitura) o contexto relevante para o seu papel e rode `fabrica status waiting 0 "aguardando dependências"`. A Fábrica te avisa quando houver tarefa.';
      const agent = await this.store.createAgent({
        name: `${team.name}-${role.id}`,
        cwd: workdir,
        prompt,
        systemPrompt: sys,
        model: options.model,
        permissionMode: options.permissionMode,
        role: role.id,
        roleTitle: role.title,
        emoji: role.emoji,
        teamId: team.id,
        env: { FABRICA_TEAM_ID: team.id, FABRICA_ROLE: role.id, FABRICA_RUN_DIR: runDir },
        extraArgs: ['--allowedTools', 'Bash(fabrica *)', '--add-dir', runDir],
      });
      team.agentKeys[role.id] = agent.id;
      // Só marca como "doing" depois que a sessão subiu de fato (senão a tarefa fica presa se o spawn falhar).
      if (first) {
        first.status = 'doing';
        first.assignedAt = Date.now();
        first.verificationAttempt = attempt;
      }
    }
    this.save(team);
    this.store.recordEvent({ uid: `team:${id}:start`, agentKey: `team:${id}`, agentName: team.name, ts: Date.now(), kind: 'team', title: `Time ${team.name} começou com ${team.roles.length} papéis`, detail: team.goal });
    return team;
  }

  private async ignoreFabricaDir(cwd: string): Promise<void> {
    try {
      const { stdout } = await execFileP('git', ['-C', cwd, 'rev-parse', '--git-common-dir'], { env: cleanEnv() });
      const exclude = join(resolve(cwd, stdout.trim()), 'info', 'exclude');
      const cur = existsSync(exclude) ? readFileSync(exclude, 'utf8') : '';
      if (!cur.split('\n').includes('.fabrica/')) appendFileSync(exclude, `${cur.endsWith('\n') || !cur ? '' : '\n'}.fabrica/\n`);
    } catch {
      /* não é repositório git */
    }
  }

  // ---------------- comandos do CLI dos agentes ----------------

  teamOf(agentKey: string): { team: Team; role: TeamRole } | null {
    for (const t of this.teams.values()) {
      const roleId = Object.entries(t.agentKeys).find(([, k]) => k === agentKey)?.[0];
      if (roleId) return { team: t, role: t.roles.find((r) => r.id === roleId)! };
    }
    return null;
  }

  async cli(agentKey: string, cmd: string, args: string[]): Promise<string> {
    const agent = this.store.managed.get(agentKey);
    if (!agent) return 'erro: este terminal não é um agente da Fábrica (FABRICA_AGENT_ID desconhecido)';
    const ctx = this.teamOf(agentKey);
    const ev = (kind: 'status' | 'ask' | 'msg' | 'team', title: string, detail?: string) =>
      this.store.recordEvent({ uid: `cli:${agentKey}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`, agentKey, agentName: agent.name, ts: Date.now(), kind, title, detail });

    switch (cmd) {
      case 'whoami':
        return ctx ? `${agent.name} · papel ${ctx.role.title} (${ctx.role.id}) · time ${ctx.team.name}` : agent.name;
      case 'status': {
        const [state = 'working', pctRaw, ...rest] = args;
        const pct = Number.isFinite(Number(pctRaw)) ? Math.max(0, Math.min(100, Number(pctRaw))) : undefined;
        const note = (Number.isFinite(Number(pctRaw)) ? rest : [pctRaw, ...rest]).filter(Boolean).join(' ');
        this.store.setProgress(agentKey, pct, note || state);
        if (ctx) writeFileSync(join(ctx.team.runDir, 'status', `${ctx.role.id}.json`), JSON.stringify({ state, pct, note, at: new Date().toISOString() }, null, 2));
        ev('status', `${pct ?? '–'}% · ${note || state}`);
        return 'ok: status registrado';
      }
      case 'ask': {
        const q = args.join(' ').trim();
        if (!q) return 'uso: fabrica ask "<pergunta>"';
        if (!ctx) return 'erro: `ask` só funciona para agentes de um time; pergunte direto no terminal.';
        ctx.team.questions.push({ id: `Q${ctx.team.questions.length + 1}`, role: ctx.role.id, agentKey, question: q, askedAt: Date.now() });
        this.save(ctx.team);
        ev('ask', `Pergunta: ${q}`);
        this.store.nudge();
        return 'ok: pergunta enviada ao humano. Continue com o que puder; a resposta chegará como mensagem [Fábrica].';
      }
      case 'msg': {
        const [to, ...rest] = args;
        const text = rest.join(' ').trim();
        if (!ctx || !to || !text) return 'uso: fabrica msg <id-do-papel> "<mensagem>"';
        const targetKey = ctx.team.agentKeys[to];
        const target = targetKey && this.store.managed.get(targetKey);
        if (!target) return `erro: papel "${to}" não existe. Papéis: ${Object.keys(ctx.team.agentKeys).join(', ')}`;
        await sendPrompt(target.tmuxSession, `[Fábrica] Mensagem de ${ctx.role.title} (${ctx.role.id}): ${text}\n(Responda com \`fabrica msg ${ctx.role.id} "..."\` se necessário.)`);
        ev('msg', `→ ${to}: ${text}`);
        return `ok: mensagem entregue para ${to}`;
      }
      case 'tasks': {
        if (!ctx) return 'sem time';
        return ctx.team.tasks.map((t) => `${t.status === 'done' ? '✔' : t.status === 'doing' ? '▶' : '·'} ${t.id} [${t.role}] ${t.title}${t.dependsOn.length ? ` (depende de ${t.dependsOn.join(', ')})` : ''}`).join('\n');
      }
      case 'review': {
        if (!ctx || ctx.team.phase !== 'challenge' || ctx.team.challengeDone?.includes(ctx.role.id)) {
          return 'erro: registre pareceres durante a sua rodada de desafio';
        }
        const [taskId, input] = args;
        const verdict = REVIEW_VERDICTS.find((value) => value === input);
        if (args.length !== 2 || !verdict) return `uso: fabrica review <tarefa> <${REVIEW_VERDICTS.join('|')}>`;
        const task = ctx.team.tasks.find((item) => item.id === taskId);
        if (!task || task.status !== 'done' || task.role === ctx.role.id) {
          return 'erro: selecione uma tarefa concluída de outro papel';
        }
        const otherReviews = ctx.team.challengeReviews?.filter((review) => review.taskId !== task.id || review.roleId !== ctx.role.id) ?? [];
        ctx.team.challengeReviews = [...otherReviews, { taskId: task.id, roleId: ctx.role.id, verdict }];
        this.save(ctx.team);
        return 'ok: parecer registrado';
      }
      case 'done': {
        if (!ctx) return 'sem time';
        const id = (args[0] ?? '').toUpperCase();
        const ri = args.indexOf('--report');
        const report = ri >= 0 ? args[ri + 1] : undefined;
        if (id === 'CHALLENGE') {
          // Persistido no próprio time (kv): um restart do serviço não pode perder quem já concluiu.
          const doneSet = new Set(ctx.team.challengeDone ?? []);
          doneSet.add(ctx.role.id);
          ctx.team.challengeDone = [...doneSet];
          this.save(ctx.team);
          ev('team', `${ctx.role.title} concluiu a rodada de desafio`);
          return 'ok: desafio registrado. Aguarde a síntese.';
        }
        if (id === 'SYNTHESIS') {
          if (ctx.team.tasks.some((task) => task.verification) &&
              (ctx.team.phase !== 'synthesis' || !ctx.team.tasks.every(taskAccepted))) {
            return 'erro: aguarde o aceite de todas as tarefas e a fase de síntese';
          }
          ctx.team.phase = 'done';
          ctx.team.synthesisPath = report ?? join(ctx.team.runDir, 'synthesis.md');
          this.save(ctx.team);
          ev('team', `Time ${ctx.team.name} concluído 🎉`, ctx.team.synthesisPath);
          return 'ok: time concluído. Obrigado!';
        }
        const task = ctx.team.tasks.find((t) => t.id.toUpperCase() === id);
        if (!task) return `erro: tarefa "${args[0]}" não existe. Rode \`fabrica tasks\`.`;
        if (task.role !== ctx.role.id) return 'erro: esta tarefa pertence a outro papel';
        if (taskAccepted(task)) return 'ok: tarefa já concluída';
        if (ctx.team.phase !== 'working' || task.status !== 'doing') return 'erro: a tarefa ainda não foi atribuída ou o time está pausado';
        const attempt = task.verificationAttempt;
        if (task.verification) {
          const attemptFlag = args.indexOf('--attempt');
          const commitFlag = args.indexOf('--commit');
          const commit = commitFlag >= 0 ? args[commitFlag + 1] : undefined;
          if (!attempt || attemptFlag < 0 || args[attemptFlag + 1] !== attempt.id || !validEvidenceCommit(commit)) {
            return 'erro: informe a tentativa atribuída e o SHA completo do commit';
          }
          const previous = attempt.submission;
          if (previous && !task.evidence?.some((receipt) => receipt.submission.id === previous.id)) {
            return previous.commit === commit ? 'ok: este commit já aguarda verificação' : 'erro: verifique o envio anterior no painel antes de enviar outro commit';
          }
          attempt.submission = { id: randomUUID(), commit };
          if (report) task.report = resolve(agent.cwd, report);
          this.save(ctx.team);
          ev('team', task.id + ' aguarda verificação do commit');
          return 'ok: commit enviado para verificação no painel';
        }
        if (report) task.report = resolve(agent.cwd, report);
        this.completeTask(ctx.team, task, ctx.role, agentKey);
        const metrics = [
          task.costUSD !== undefined ? 'US$ ' + task.costUSD.toFixed(2) : '',
          task.toolCalls !== undefined ? task.toolCalls + ' tools' : '',
        ].filter(Boolean).join(' · ');
        ev('team', ctx.role.emoji + ' ' + task.id + ' concluída: ' + task.title + (metrics ? ' (' + metrics + ')' : ''), task.report);
        const next = readyTasks(ctx.team, ctx.role.id)[0];
        return next ? `ok: ${task.id} concluída. A próxima tarefa (${next.id}) chegará em instantes.` : `ok: ${task.id} concluída. Sem mais tarefas para você agora; aguarde.`;
      }
      default:
        return 'comandos: status | ask | msg | done | tasks | review | whoami (Mestre: agents | read | send | wait | spawn | teams)';
    }
  }

  private completeTask(team: Team, task: TeamTask, role: TeamRole, agentKey: string): void {
    const now = Date.now();
    const agent = this.store.getAgent(agentKey);
    Object.assign(task, computeTaskMetrics(task, agent, now));
    task.status = 'done';
    task.doneAt = now;
    this.save(team);
    const traceId = this.onTaskFinished?.({ team, task, role, agentKey, agent, outcome: 'done' });
    if (traceId) {
      task.traceId = traceId;
      this.save(team);
    }
    this.store.setProgress(agentKey, 100, task.id + ' concluída');
  }

  answer(teamId: string, qid: string, answer: string): Promise<void> {
    const t = this.teams.get(teamId);
    const q = t?.questions.find((x) => x.id === qid);
    if (!t || !q) throw Object.assign(new Error('pergunta não encontrada'), { status: 404 });
    q.answer = answer;
    q.answeredAt = Date.now();
    this.save(t);
    const m = this.store.managed.get(q.agentKey);
    this.store.nudge();
    return m ? sendPrompt(m.tmuxSession, `[Fábrica] Resposta do humano para "${q.question}":\n${answer}`) : Promise.resolve();
  }

  async stopTeam(id: string): Promise<void> {
    const t = this.teams.get(id);
    if (!t) throw Object.assign(new Error('time não encontrado'), { status: 404 });
    for (const key of Object.values(t.agentKeys)) {
      const m = this.store.managed.get(key);
      if (m) await killSession(m.tmuxSession);
    }
    if (t.phase !== 'done') t.phase = 'stopped';
    this.save(t);
    this.store.nudge();
  }

  async forgetTeam(id: string): Promise<void> {
    const t = this.teams.get(id);
    if (!t) return;
    await this.stopTeam(id);
    for (const key of Object.values(t.agentKeys)) this.store.forgetAgent(key);
    this.teams.delete(id);
    kvDelete('teams', id);
    this.emitIfChanged();
  }

  /** Renomeia o time só para exibição (apelido). O nome original (sessões, pasta do run) não muda. */
  setNick(id: string, nick: string): void {
    const t = this.teams.get(id);
    if (!t) return;
    const v = nick.trim().slice(0, 40);
    t.nick = v || undefined;
    this.save(t);
    this.emitIfChanged();
  }

  /** Atualiza (ou remove, se null) o teto de orçamento de um time. */
  setTeamBudget(id: string, maxBudgetUSD: number | null): Team {
    const t = this.teams.get(id);
    if (!t) throw Object.assign(new Error('time não encontrado'), { status: 404 });
    if (maxBudgetUSD === null) {
      delete t.options.maxBudgetUSD;
      delete t.budgetBonusUSD;
      if (t.phase === 'paused' && t.budgetPaused) {
        t.phase = t.pausedFromPhase ?? 'working';
        delete t.pausedFromPhase;
        delete t.budgetPaused;
      }
    } else {
      t.options.maxBudgetUSD = Math.round(maxBudgetUSD * 100) / 100;
    }
    this.save(t);
    this.store.nudge();
    return t;
  }

  /** Libera crédito extra (ou remove o teto) e retoma um time pausado por orçamento sem perder o contexto. */
  resumeTeamBudget(id: string, opts: { addUSD?: number; clear?: boolean }): Team {
    const t = this.teams.get(id);
    if (!t) throw Object.assign(new Error('time não encontrado'), { status: 404 });
    if (opts.clear) {
      delete t.options.maxBudgetUSD;
      delete t.budgetBonusUSD;
    } else if (opts.addUSD !== undefined) {
      const add = Math.round(opts.addUSD * 100) / 100;
      t.budgetBonusUSD = Math.round(((t.budgetBonusUSD ?? 0) + add) * 100) / 100;
    }
    if (t.phase === 'paused') {
      t.phase = t.pausedFromPhase ?? 'working';
      delete t.pausedFromPhase;
      delete t.budgetPaused;
    }
    const newLimit = effectiveTeamLimit(t);
    this.store.recordEvent({
      uid: `team:${t.id}:budget-resume:${Date.now()}`,
      agentKey: `team:${t.id}`,
      agentName: t.nick ?? t.name,
      ts: Date.now(),
      kind: 'team',
      title: newLimit !== undefined ? `▶ Time ${t.nick ?? t.name} retomado (novo teto: US$ ${newLimit.toFixed(2)})` : `▶ Time ${t.nick ?? t.name} retomado (sem teto)`,
    });
    this.save(t);
    this.store.nudge();
    return t;
  }

  private async pauseTeamForBudget(team: Team, spentUSD: number, limitUSD: number): Promise<void> {
    if (team.phase === 'working' || team.phase === 'challenge' || team.phase === 'synthesis') {
      team.pausedFromPhase = team.phase;
    }
    team.phase = 'paused';
    const now = Date.now();
    const reason = `Orçamento do time atingido: US$ ${spentUSD.toFixed(2)} de US$ ${limitUSD.toFixed(2)}`;
    team.budgetPaused = { at: now, spentUSD, limitUSD, reason };
    // Interrompe agentes ativos (Escape) preservando o contexto para poder retomar depois.
    for (const key of Object.values(team.agentKeys)) {
      const a = this.store.getAgent(key);
      if (a?.tmux?.alive && a.state === 'working') {
        await sendKeys(a.tmux.session, 'Escape').catch(() => {});
      }
    }
    // Registra trace de pausa para qualquer tarefa em andamento.
    for (const task of team.tasks) {
      if (task.status !== 'doing') continue;
      const role = team.roles.find((r) => r.id === task.role);
      const ak = team.agentKeys[task.role];
      if (role && ak) {
        this.onTaskFinished?.({ team, task, role, agentKey: ak, agent: this.store.getAgent(ak), outcome: 'paused' });
      }
    }
    this.store.recordEvent({
      uid: `team:${team.id}:budget-pause:${now}`,
      agentKey: `team:${team.id}`,
      agentName: team.nick ?? team.name,
      ts: now,
      kind: 'alert',
      title: `⏸ ${reason} — agentes pausados`,
    });
    this.save(team);
    this.store.nudge();
  }

  // ---------------- orquestração ----------------

  private agentOf(team: Team, roleId: string): Agent | undefined {
    const key = team.agentKeys[roleId];
    return key ? this.store.getAgent(key) : undefined;
  }

  private canReceive(a: Agent | undefined): boolean {
    return !!a && (a.state === 'waiting' || a.state === 'idle') && !!a.tmux?.alive;
  }

  private async orchestrate(): Promise<void> {
    const globallyPaused = this.isGloballyPaused?.() ?? null;
    for (const team of this.teams.values()) {
      if (team.phase === 'done' || team.phase === 'stopped' || team.phase === 'paused') continue;

      // Checa teto de orçamento do próprio time antes de despachar trabalho.
      const limit = effectiveTeamLimit(team);
      if (limit !== undefined) {
        const spent = teamSpendUSD(team, this.store.agents);
        if (spent >= limit) {
          await this.pauseTeamForBudget(team, spent, limit);
          continue;
        }
      }

      if (globallyPaused) continue;

      if (team.phase === 'working') {
        let changed = false;
        for (const role of team.roles) {
          const doing = team.tasks.find((t) => t.role === role.id && t.status === 'doing');
          if (doing) {
            // Se a sessão morreu com a tarefa em andamento, devolve a tarefa ao backlog
            // em vez de deixar o time inteiro travado para sempre.
            const holder = this.agentOf(team, role.id);
            const submission = doing.verificationAttempt?.submission;
            const waitingForVerification = submission && !doing.evidence?.some((receipt) => receipt.submission.id === submission.id);
            if (!waitingForVerification && holder && (!holder.tmux?.alive || holder.state === 'ended')) {
              doing.status = 'todo';
              delete doing.assignedAt;
              delete doing.verificationAttempt;
              delete doing.report;
              delete doing.costStartUSD;
              delete doing.toolCallsStart;
              changed = true;
              this.store.recordEvent({ uid: `team:${team.id}:reset:${doing.id}:${Date.now()}`, agentKey: holder.key, agentName: holder.name, ts: Date.now(), kind: 'team', title: `⚠️ ${doing.id} voltou para "A fazer": a sessão de ${role.title} encerrou no meio da tarefa` });
            }
            continue;
          }
          const next = readyTasks(team, role.id)[0];
          const agent = this.agentOf(team, role.id);
          if (next && this.canReceive(agent)) {
            const attempt = newVerificationAttempt(next);
            try {
              await sendPrompt(agent!.tmux!.session, taskPrompt(team, next, role, attempt?.id));
            } catch (err) {
              console.error(`[fabrica] falha ao atribuir ${next.id} para ${role.id}:`, err);
              continue;
            }
            // Marca como "doing" só depois do envio confirmado, registrando linha de base de custo e ferramentas.
            next.status = 'doing';
            next.assignedAt = Date.now();
            next.verificationAttempt = attempt;
            next.costStartUSD = agent!.costUSD ?? 0;
            next.toolCallsStart = agent!.toolCalls ?? 0;
            changed = true;
            this.store.recordEvent({ uid: `team:${team.id}:assign:${next.id}`, agentKey: agent!.key, agentName: agent!.name, ts: Date.now(), kind: 'team', title: `${role.emoji} recebeu ${next.id}: ${next.title}` });
          }
        }
        if (team.tasks.length && team.tasks.every(taskAccepted)) {
          changed = true;
          if (team.options.challenge && team.roles.length > 1) {
            team.phase = 'challenge';
            team.challengeDone = [];
            await this.startChallenge(team);
            team.challengeSentAt = Date.now();
          } else {
            team.phase = 'synthesis';
            await this.startSynthesis(team);
          }
        }
        if (changed) this.save(team);
      } else if (team.phase === 'challenge') {
        if (!team.challengeSentAt) {
          // O serviço reiniciou antes (ou no meio) do envio dos prompts de desafio: reenvia agora.
          await this.startChallenge(team);
          team.challengeSentAt = Date.now();
          this.save(team);
        }
        const done = new Set(team.challengeDone ?? []);
        const alive = team.roles.filter((r) => this.agentOf(team, r.id)?.tmux?.alive);
        if (alive.every((r) => done.has(r.id))) {
          team.phase = 'synthesis';
          this.save(team);
          await this.startSynthesis(team);
        }
      }
    }
    this.emitIfChanged();
  }

  private async startChallenge(team: Team): Promise<void> {
    for (const role of team.roles) {
      const a = this.agentOf(team, role.id);
      if (!a?.tmux?.alive) continue;
      const out = '"$FABRICA_RUN_DIR/reports/$FABRICA_ROLE-challenge.md"';
      await sendPrompt(
        a.tmux.session,
        [
          '[Fábrica] Todas as tarefas foram concluídas. Rodada de DESAFIO:',
          'Revise os resultados das tarefas dos colegas. Use o plano e verifique as entregas no seu contexto de trabalho. Registre o que você conseguiu confirmar, contestar ou refinar.',
          formatTaskHandoff(team.tasks, { exceptRole: role.id }) || '(sem tarefas concluídas dos colegas)',
          'Use fabrica tasks para consultar os IDs do plano.',
          `Registre cada parecer com fabrica review <tarefa> <${REVIEW_VERDICTS.join('|')}>. Use indisponivel quando não puder verificar.`,
          `Escreva em ${out} e depois rode \`fabrica done CHALLENGE --report ${out}\`.`,
        ].join('\n'),
      );
    }
    this.store.recordEvent({ uid: `team:${team.id}:challenge`, agentKey: `team:${team.id}`, agentName: team.name, ts: Date.now(), kind: 'team', title: `Time ${team.name}: rodada de desafio` });
  }

  private async startSynthesis(team: Team): Promise<void> {
    const leadRole = team.roles.find((r) => /lead|tech-lead|pm/.test(r.id)) ?? team.roles[0];
    const a = this.agentOf(team, leadRole.id) ?? team.roles.map((r) => this.agentOf(team, r.id)).find((x) => x?.tmux?.alive);
    const out = '"$FABRICA_RUN_DIR/synthesis.md"';
    if (!a?.tmux?.alive) {
      team.phase = 'done';
      this.save(team);
      return;
    }
    await sendPrompt(
      a.tmux.session,
      [
        '[Fábrica] Hora da SÍNTESE final do time. Confira o resultado das tarefas:',
        formatTaskHandoff(team.tasks, { reviews: team.challengeReviews }) || '(sem tarefas concluídas)',
        team.options.challenge ? `Participantes que concluíram o desafio: ${team.challengeDone?.length ?? 0}.` : '',
        `Escreva ${out} com as seções: Resumo, Consenso, Divergências, Descartado, Próximos passos, Como verificar.`,
        'Confira os critérios de aceite do plano inicial e indique o que você conseguiu verificar.',
        `Depois rode \`fabrica done SYNTHESIS --report ${out}\`.`,
      ]
        .filter(Boolean)
        .join('\n'),
    );
    this.store.recordEvent({ uid: `team:${team.id}:synthesis`, agentKey: `team:${team.id}`, agentName: team.name, ts: Date.now(), kind: 'team', title: `Time ${team.name}: síntese com ${leadRole.title}` });
  }

  // ---------------- rotas ----------------

  registerRoutes(route: RouteFn, h: Helpers): void {
    route('GET', '/api/teams', (_req, res) => h.json(res, 200, this.list()));
    if (!ON_APPS) this.registerPaymentRoutes(route, h);

    route('POST', '/api/teams/plan', async (req, res) => {
      const b = await h.readBody<{ goal?: string; cwd?: string; maxRoles?: number; hint?: string }>(req);
      const goal = typeof b?.goal === 'string' ? b.goal.trim() : '';
      const cwd = resolve((typeof b?.cwd === 'string' ? b.cwd.trim().replace(/^~/, HOME) : '') || HOME);
      if (!goal) throw new h.HttpError(400, 'descreva o objetivo do time');
      if (!existsSync(cwd) || !statSync(cwd).isDirectory()) throw new h.HttpError(400, `pasta não existe: ${cwd}`);
      let plan;
      try {
        plan = await this.plan(goal, cwd, Math.max(2, Math.min(6, Number(b.maxRoles) || 4)), b.hint);
      } catch (err) {
        throw new h.HttpError(502, (err as Error).message);
      }
      h.json(res, 200, { cwd, plan });
    });

    route('POST', '/api/teams', async (req, res) => {
      const b = await h.readBody<{ plan: TeamPlan; cwd: string; options?: Partial<Team['options']> }>(req);
      if (!b?.plan || typeof b.cwd !== 'string' || !b.cwd.trim()) throw new h.HttpError(400, 'plano e pasta são obrigatórios');
      const cwd = resolve(b.cwd.replace(/^~/, HOME));
      if (!existsSync(cwd)) throw new h.HttpError(400, `pasta não existe: ${cwd}`);
      if (b.options?.worktrees !== undefined && typeof b.options.worktrees !== 'boolean') {
        throw new h.HttpError(400, 'Worktree por papel deve ser uma opção booleana.');
      }
      let maxBudgetUSD: number | undefined;
      if (b.options?.maxBudgetUSD !== undefined && b.options.maxBudgetUSD !== null && String(b.options.maxBudgetUSD) !== '') {
        if (typeof b.options.maxBudgetUSD !== 'number' || !Number.isFinite(b.options.maxBudgetUSD) || b.options.maxBudgetUSD < 0.5 || b.options.maxBudgetUSD > 10_000) {
          throw new h.HttpError(400, 'o teto do time precisa ficar entre US$ 0,50 e US$ 10.000');
        }
        maxBudgetUSD = Math.round(b.options.maxBudgetUSD * 100) / 100;
      }
      const team = await this.create(b.plan, cwd, {
        challenge: b.options?.challenge ?? true,
        worktrees: b.options?.worktrees ?? false,
        permissionMode: checkPermissionMode(b.options?.permissionMode ?? 'default', h.HttpError),
        model: b.options?.model || undefined,
        maxBudgetUSD,
      });
      h.json(res, 201, team);
    });

    route('POST', '/api/teams/:id/budget', async (req, res, [id]) => {
      const b = await h.readBody<{ maxBudgetUSD?: unknown }>(req);
      if (b.maxBudgetUSD === null || b.maxBudgetUSD === '') {
        h.json(res, 200, this.setTeamBudget(decodeURIComponent(id), null));
        return;
      }
      if (typeof b.maxBudgetUSD !== 'number' || !Number.isFinite(b.maxBudgetUSD) || b.maxBudgetUSD < 0.5 || b.maxBudgetUSD > 10_000) {
        throw new h.HttpError(400, 'o teto do time precisa ficar entre US$ 0,50 e US$ 10.000');
      }
      h.json(res, 200, this.setTeamBudget(decodeURIComponent(id), b.maxBudgetUSD));
    });

    route('POST', '/api/teams/:id/budget/resume', async (req, res, [id]) => {
      const b = await h.readBody<{ addUSD?: unknown; clear?: unknown }>(req);
      if (b.clear === true) {
        h.json(res, 200, this.resumeTeamBudget(decodeURIComponent(id), { clear: true }));
        return;
      }
      const raw = b.addUSD === undefined ? 5 : b.addUSD;
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0.5 || raw > 10_000) {
        throw new h.HttpError(400, 'o crédito extra precisa ficar entre US$ 0,50 e US$ 10.000');
      }
      h.json(res, 200, this.resumeTeamBudget(decodeURIComponent(id), { addUSD: raw }));
    });

    route('POST', '/api/teams/:id/answer', async (req, res, [id]) => {
      const b = await h.readBody<{ qid: string; answer: string }>(req);
      if (!b.answer?.trim()) throw new h.HttpError(400, 'resposta vazia');
      await this.answer(decodeURIComponent(id), b.qid, b.answer.trim());
      h.json(res, 200, { ok: true });
    });

    route('POST', '/api/teams/:id/stop', async (_req, res, [id]) => {
      await this.stopTeam(decodeURIComponent(id));
      h.json(res, 200, { ok: true });
    });

    route('POST', '/api/teams/:id/forget', async (_req, res, [id]) => {
      await this.forgetTeam(decodeURIComponent(id));
      h.json(res, 200, { ok: true });
    });

    route('POST', '/api/teams/:id/tasks/:taskId/verify', async (req, res, [id, taskId]) => {
      const input = await h.readBody<{ attemptId?: string; submissionId?: string } | null>(req);
      const team = this.teams.get(decodeURIComponent(id));
      const task = team?.tasks.find((item) => item.id === decodeURIComponent(taskId));
      if (!team || !task?.verification) throw new h.HttpError(404, 'tarefa com verificação não encontrada');
      const attempt = task.verificationAttempt;
      const submission = attempt?.submission;
      if (!attempt || !submission || attempt.id !== input?.attemptId || submission.id !== input.submissionId) {
        throw new h.HttpError(409, 'o envio mudou. Atualize o painel antes de verificar.');
      }
      const existing = task.evidence?.find((item) => item.submission.id === submission.id);
      if (existing) return h.json(res, 200, existing);
      if (team.phase !== 'working' || task.status !== 'doing') throw new h.HttpError(409, 'o time ou a tarefa não está em execução');
      const role = team.roles.find((item) => item.id === task.role);
      const agentKey = team.agentKeys[task.role];
      const agent = this.store.managed.get(agentKey);
      if (!role || !agent) throw new h.HttpError(409, 'a área da tentativa não está disponível');
      const result = attempt.contractDigest === taskContractDigest(task)
        ? verifyTaskArtifact(agent.cwd, submission.commit, task.verification) : 'stale';
      const evidence = { attemptId: attempt.id, contractDigest: attempt.contractDigest, submission, checkedAt: Date.now(), result };
      task.evidence = [...(task.evidence ?? []), evidence];
      if (result === 'passed') this.completeTask(team, task, role, agentKey);
      else this.save(team);
      this.store.recordEvent({
        uid: 'team:verify:' + submission.id, agentKey, agentName: agent.name, ts: evidence.checkedAt, kind: 'team',
        title: task.id + (result === 'passed' ? ' concluída com evidência verificada' : ' continua pendente após verificação'),
      });
      h.json(res, 200, evidence);
    });

    route('POST', '/api/teams/:id/nick', async (req, res, [id]) => {
      const b = await h.readBody<{ nick?: string }>(req);
      this.setNick(decodeURIComponent(id), b.nick ?? '');
      h.json(res, 200, { ok: true });
    });

    route('GET', '/api/teams/:id/file', (_req, res, [id], url) => {
      const t = this.teams.get(decodeURIComponent(id));
      if (!t) throw new h.HttpError(404, 'time não encontrado');
      const p = resolve(url.searchParams.get('path') ?? '');
      const rel = relative(t.cwd, p);
      if (rel.startsWith('..') || !existsSync(p)) throw new h.HttpError(404, 'arquivo não encontrado');
      h.json(res, 200, { path: p, text: readFileSync(p, 'utf8').slice(0, 200_000) });
    });

  }

  private registerPaymentRoutes(route: RouteFn, h: Helpers): void {
    const base = '/api/teams/requests';
    type RevisionInput = { version?: unknown; goal?: unknown; sample?: unknown } | null;
    const conflict = () => new h.HttpError(409, 'o pedido mudou. Atualize e confira a versão antes de continuar.');

    const getRequest = (id: string) => {
      const request = kvGet<PaymentPlanRequest>(PAYMENT_REQUESTS_NS, id);
      if (!request) throw new h.HttpError(404, 'pedido não encontrado');
      return request;
    };
    const current = (id: string, version: unknown) => {
      const request = getRequest(id);
      const revision = request.revisions.at(-1)!;
      if (!Number.isSafeInteger(version)) throw new h.HttpError(400, 'informe a versão do plano');
      if (version !== revision.version) throw conflict();
      return { request, revision };
    };
    const withRevision = (request: PaymentPlanRequest, revisions: PaymentPlanRevision[]) =>
      ({ ...request, updatedAt: Date.now(), revisions });

    const saveUpdate = (request: PaymentPlanRequest, update: PaymentPlanRequest) => {
      if (!kvReplace(PAYMENT_REQUESTS_NS, request.id, request, update)) throw conflict();
      return update;
    };

    const recordComparison = (id: string, version: number, comparison: PaymentSqlComparison): PaymentPlanRequest => {
      // Uma nova revisão pode ter sido criada enquanto a consulta externa aguardava.
      // Registrar o resultado somente na revisão de origem e preservar um resultado final existente.
      for (let attempt = 0; attempt < 3; attempt++) {
        const request = getRequest(id);
        const index = request.revisions.findIndex((revision) => revision.version === version);
        const revision = request.revisions[index];
        const previous = revision?.sqlComparison;
        if (previous?.id !== comparison.id || revision.evidence?.attemptId !== comparison.attemptId) throw conflict();
        if (previous.status !== 'enviando' && previous.status !== 'pendente') return request;
        const revisions = request.revisions.slice();
        revisions[index] = { ...revision, sqlComparison: comparison };
        const update = withRevision(request, revisions);
        if (kvReplace(PAYMENT_REQUESTS_NS, request.id, request, update)) return update;
      }
      throw conflict();
    };

    route('GET', base, (_req, res) => {
      h.json(res, 200, kvAll<PaymentPlanRequest>(PAYMENT_REQUESTS_NS).reverse());
    });
    route('GET', base + '/databricks', (_req, res) => {
      h.json(res, 200, this.paymentSql ? { target: this.paymentSql.target, queryDigest: this.paymentSql.queryDigest } : null);
    });
    route('GET', base + '/:id', (_req, res, [id]) => h.json(res, 200, getRequest(id)));
    route('POST', base, async (req, res) => {
      const revision = paymentRevision(await h.readBody<RevisionInput>(req), 1);
      const record = { id: randomUUID(), updatedAt: Date.now(), revisions: [revision] };
      kvPut(PAYMENT_REQUESTS_NS, record.id, record);
      h.json(res, 201, record);
    });
    route('POST', base + '/:id/revisions', async (req, res, [id]) => {
      const input = await h.readBody<RevisionInput>(req);
      const { request, revision } = current(id, input?.version);
      const next = paymentRevision(input, revision.version + 1);
      h.json(res, 201, saveUpdate(request, withRevision(request, [...request.revisions, next])));
    });
    route('POST', base + '/:id/authorize', async (req, res, [id]) => {
      const input = await h.readBody<RevisionInput>(req);
      const { request, revision } = current(id, input?.version);
      const record = revision.authorizedAt !== undefined ? request : saveUpdate(request, withRevision(request, [
        ...request.revisions.slice(0, -1),
        { ...revision, authorizedAt: Date.now() },
      ]));
      h.json(res, 200, record);
    });
    route('POST', base + '/:id/start', async (req, res, [id]) => {
      const input = await h.readBody<RevisionInput>(req);
      const { request, revision } = current(id, input?.version);
      if (revision.evidence) return h.json(res, 200, request);
      if (revision.authorizedAt === undefined) throw new h.HttpError(409, 'autorize esta versão do plano antes de conferir');
      const pause = this.isGloballyPaused?.();
      if (pause) throw new h.HttpError(409, pause);
      const inputDigest = paymentInputDigest(revision.sample);
      if (revision.scope.contract !== PAYMENT_CONTRACT || (revision.scope.inputDigest && revision.scope.inputDigest !== inputDigest)) {
        throw new h.HttpError(409, 'a entrada ou o contrato mudou. Salve e autorize uma nova versão.');
      }
      // O verificador é determinístico e não tem efeitos externos. A reserva e a evidência
      // ficam na mesma gravação. Uma reserva antiga sem evidência reaproveita o identificador.
      const reservation = revision.reservation ?? { id: randomUUID(), at: Date.now() };
      const evidence = checkPaymentSample(revision.sample, revision.version, reservation.id);
      const completed = { ...revision, scope: { ...revision.scope, inputDigest }, reservation, evidence };
      const update = withRevision(request, [...request.revisions.slice(0, -1), completed]);
      if (!kvReplace(PAYMENT_REQUESTS_NS, request.id, request, update)) {
        const latest = current(id, input?.version);
        if (latest.revision.evidence) return h.json(res, 200, latest.request);
        throw conflict();
      }
      h.json(res, revision.reservation ? 200 : 201, update);
    });
    route('POST', base + '/:id/databricks', async (req, res, [id]) => {
      const input = await h.readBody<{ version?: unknown; host?: unknown; warehouseId?: unknown; queryDigest?: unknown } | null>(req);
      const { request, revision } = current(id, input?.version);
      const { sample, evidence, sqlComparison } = revision;
      if (!evidence?.reconciliation || !isPaymentSqlSample(sample) ||
          evidence.attemptId !== revision.reservation?.id || evidence.revision !== revision.version) {
        throw new h.HttpError(409, 'esta versão precisa de uma reconciliação local que possa ser comparada no Databricks');
      }
      if (sqlComparison && sqlComparison.status !== 'enviando' && sqlComparison.status !== 'pendente') {
        return h.json(res, 200, request);
      }
      if (sqlComparison?.status === 'enviando') {
        if (Date.now() - sqlComparison.startedAt < 30000) return h.json(res, 200, request);
        const record = recordComparison(id, revision.version, {
          ...sqlComparison,
          status: 'indisponivel',
          checkedAt: Date.now(),
          detail: 'O envio não foi confirmado. Consulte o histórico do warehouse antes de criar outra versão.',
        });
        return h.json(res, 200, record);
      }
      const runner = this.paymentSql;
      if (!runner) throw new h.HttpError(503, 'configure o piloto local do Databricks SQL');
      const target = sqlComparison?.target ?? { host: input?.host, warehouseId: input?.warehouseId };
      if (target.host !== runner.target.host || target.warehouseId !== runner.target.warehouseId ||
          (!sqlComparison && input?.queryDigest !== runner.queryDigest)) {
        throw new h.HttpError(409, 'o destino ou a consulta mudou. Confira a configuração do piloto.');
      }
      if (!sqlComparison) {
        if (evidence.inputDigest !== paymentInputDigest(sample)) throw conflict();
        const pause = this.isGloballyPaused?.();
        if (pause) throw new h.HttpError(409, pause);
      }
      const comparison: PaymentSqlComparison = sqlComparison ?? {
        id: randomUUID(),
        status: 'enviando',
        startedAt: Date.now(),
        attemptId: evidence.attemptId,
        target: runner.target,
        queryDigest: runner.queryDigest,
      };
      if (!sqlComparison) {
        // Reservar antes do POST externo para impedir um segundo envio em caso de repetição.
        saveUpdate(request, withRevision(request, [...request.revisions.slice(0, -1), { ...revision, sqlComparison: comparison }]));
      }
      const outcome = await runner.check(sample, evidence, comparison.statementId);
      const record = recordComparison(id, revision.version, { ...comparison, ...outcome, checkedAt: Date.now() });
      h.json(res, 200, record);
    });
  }
}
