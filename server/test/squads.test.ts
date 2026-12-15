// Testes do orçamento consolidado por squad (apps/squads.mjs):
// validação, casamento de membros, agregação entre usuários, teto diário/mensal e retomada pelo admin.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { matchSquad, SquadManager, validateSquadInput } from '../../apps/squads.mjs';

describe('validateSquadInput', () => {
  test('aceita e-mail exato, *@dominio, *, teto diário/mensal e ação warn/pause', () => {
    const v = validateSquadInput({
      name: 'Squad Dados',
      members: 'Ana@Empresa.com, *@dados.empresa.com, *',
      dailyCapUSD: 50,
      monthlyCapUSD: 800,
      action: 'pause',
    });
    assert.equal(v.id, 'squad-dados');
    assert.deepEqual(v.members, ['ana@empresa.com', '*@dados.empresa.com', '*']);
    assert.equal(v.dailyCapUSD, 50);
    assert.equal(v.monthlyCapUSD, 800);
    assert.equal(v.action, 'pause');
  });

  test('rejeita entradas inválidas com erro claro', () => {
    assert.throws(() => validateSquadInput({ name: '', members: '*', dailyCapUSD: 10 }), /nome/);
    assert.throws(() => validateSquadInput({ name: 'X', members: 'invalido', dailyCapUSD: 10 }), /membro inválido/);
    assert.throws(() => validateSquadInput({ name: 'X', members: '*' }), /pelo menos um teto/);
    assert.throws(() => validateSquadInput({ name: 'X', members: '*', dailyCapUSD: 0.1 }), /teto diário/);
    assert.throws(() => validateSquadInput({ name: 'X', members: '*', dailyCapUSD: 10, action: 'kill' }), /ação/);
  });
});

const date = new Date(2026, 11, 9, 12).getTime();
const config = { name: 'Dados', members: ['ana@emp.com'], dailyCapUSD: 10, monthlyCapUSD: 100, action: 'pause' };
const admin = 'admin@emp.com';

test('escolhe o teto atingido, exige escolha para dois tetos e respeita o modo de aviso', async () => {
  const mgr = new SquadManager();
  await mgr.upsert(config, admin, date);
  const monthly = mgr.reportSpend('ana@emp.com', { todayUSD: 5, monthUSD: 100 }, date).squad;
  assert.ok(monthly);
  assert.deepEqual([monthly.dailyHit, monthly.monthlyHit, monthly.paused], [false, true, true]);
  await assert.rejects(mgr.resume('dados', { period: 'day' }, admin, date), { status: 409 });
  const resolved = await mgr.resume('dados', {}, admin, date);
  assert.equal(resolved.credit.period, 'month');
  assert.equal(resolved.effectiveDailyCapUSD, 10);
  assert.equal(resolved.effectiveMonthlyCapUSD, 110);
  assert.equal(resolved.resumed, true);

  const both = mgr.reportSpend('ana@emp.com', { todayUSD: 10, monthUSD: 130 }, date).squad;
  assert.ok(both?.reason);
  assert.deepEqual([both.dailyHit, both.monthlyHit], [true, true]);
  assert.match(both.reason, /teto diário.*teto mensal/);
  await assert.rejects(mgr.resume('dados', {}, admin, date), /Escolha o dia ou o mês/);
  const day = await mgr.resume('dados', { period: 'day' }, admin, date);
  assert.equal(day.effectiveDailyCapUSD, 20);
  assert.equal(day.effectiveMonthlyCapUSD, 110);
  assert.equal(day.paused, true);
  assert.equal(day.resumed, false);
  assert.match(day.reason, /teto mensal/);

  await mgr.upsert({ ...config, action: 'warn' }, admin, date);
  const warn = await mgr.resume('dados', { period: 'month' }, admin, date);
  assert.deepEqual([warn.monthlyHit, warn.paused, warn.resumed], [true, false, false]);
});

test('confirma o Lakebase, sinaliza a cópia parcial e recupera o estado salvo após reiniciar', async () => {
  const saved = new Map<string, unknown>();
  let volumeFails = true;
  let snapshot: unknown[] = [];
  const lakebase = {
    read: async () => structuredClone([...saved.values()]),
    write: async (id: string, value: unknown) => { if (value) saved.set(id, structuredClone(value)); else saved.delete(id); },
  };
  const volume = {
    read: async () => structuredClone(snapshot),
    write: async (values: unknown[]) => {
      if (volumeFails) throw new Error('HTTP 503');
      snapshot = structuredClone(values);
    },
  };
  const first = new SquadManager({ lakebase, volume });
  const created = await first.upsert(config, admin, date);
  assert.deepEqual(created.persistence, { status: 'partial', primary: 'lakebase', failed: 'volume' });
  assert.equal(snapshot.length, 0);
  const restarted = new SquadManager({ lakebase, volume });
  await restarted.load();
  assert.equal(restarted.statusOf('dados', date)?.monthlyCapUSD, 100);
  restarted.reportSpend('ana@emp.com', { todayUSD: 6, monthUSD: 100 }, date);
  const params = { period: 'month', periodKey: created.periodKeys.month, requestId: 'credito-parcial-0001' };
  const credited = await restarted.resume('dados', params, admin, date);
  assert.equal(credited.persistence.status, 'partial');
  volumeFails = false;
  const recovered = await restarted.resume('dados', params, admin, date);
  assert.equal(recovered.credit.replayed, true);
  assert.equal(recovered.bonusMonthUSD, 10);
  assert.equal(recovered.persistence.status, 'saved');
  assert.equal(snapshot.length, 1);
  volumeFails = true;
  assert.deepEqual(await restarted.remove('dados'), { status: 'partial', primary: 'lakebase', failed: 'volume' });
  const afterRemoval = new SquadManager({ lakebase, volume });
  await afterRemoval.load();
  assert.equal(afterRemoval.statusOf('dados', date), null);
});

test('não confirma pela cópia no Volume quando o Lakebase está indisponível na restauração', async () => {
  let volumeWrites = 0;
  const mgr = new SquadManager({
    lakebase: { read: async () => { throw Error('Lakebase indisponível'); }, write: async () => assert.fail('gravação prematura') },
    volume: { read: async () => [{ ...config, id: 'dados' }], write: async () => { volumeWrites++; } },
  });
  await mgr.load();
  assert.equal(mgr.statusOf('dados', date)?.dailyCapUSD, 10);
  assert.equal(mgr.ready, false);
  await assert.rejects(mgr.upsert({ ...config, dailyCapUSD: 20 }, admin, date), {
    status: 503,
    persistence: { status: 'pending', primary: 'lakebase' },
  });
  assert.equal(volumeWrites, 0);
  assert.equal(mgr.statusOf('dados', date)?.dailyCapUSD, 10);
});

test('deduplica crédito confirmado sem resposta, inclusive após reiniciar e com pedidos simultâneos', async () => {
  let saved: unknown[] = [];
  let responseLost = false;
  let writes = 0;
  const lakebase = {
    read: async () => structuredClone(saved),
    write: async (_id: string, value: unknown) => {
      writes++;
      saved = [structuredClone(value)];
      if (responseLost) throw Error('resposta perdida');
    },
  };
  const first = new SquadManager({ lakebase, volume: null });
  const initial = await first.upsert(config, admin, date);
  first.reportSpend('ana@emp.com', { todayUSD: 5, monthUSD: 130 }, date);
  const payload = { period: 'month', periodKey: initial.periodKeys.month, requestId: 'credito-perdido-0001' };
  responseLost = true;
  await assert.rejects(first.resume('dados', payload, admin, date), {
    status: 503, persistence: { status: 'pending', primary: 'lakebase' },
  });
  assert.equal(first.statusOf('dados', date)?.effectiveMonthlyCapUSD, 100);
  responseLost = false;
  const second = new SquadManager({ lakebase, volume: null });
  await second.load();
  second.reportSpend('ana@emp.com', { todayUSD: 5, monthUSD: 130 }, date);
  assert.equal((await second.resume('dados', payload, admin, date)).credit.replayed, true);
  assert.equal(writes, 2);
  const newCredit = { ...payload, requestId: 'credito-novo-000001' };
  const results = await Promise.all([second.resume('dados', newCredit, admin, date), second.resume('dados', newCredit, admin, date)]);
  assert.deepEqual(results.map((value: { credit: { replayed: boolean } }) => value.credit.replayed), [false, true]);
  assert.equal(second.statusOf('dados', date)?.effectiveMonthlyCapUSD, 120);
  assert.equal(writes, 3);
  await assert.rejects(second.resume('dados', { ...payload, addUSD: 20 }, admin, date), { status: 409 });
  const later = new Date(2027, 0, 1, 12).getTime();
  second.reportSpend('ana@emp.com', { todayUSD: 5, monthUSD: 130 }, later);
  await assert.rejects(second.resume('dados', { ...payload, requestId: 'credito-atrasado-001' }, admin, later), /período mudou/);
  assert.equal(second.statusOf('dados', later)?.bonusMonthUSD, 0);
});

test('HTTP 503 e falha de rede do Volume deixam criação, crédito e exclusão sem confirmação', () => {
  const script = `
    import assert from 'node:assert/strict';
    import { SquadManager } from './apps/squads.mjs';
    const now = ${date};
    const config = ${JSON.stringify(config)};
    const admin = ${JSON.stringify(admin)};
    let file;
    let failure = 'http';
    globalThis.fetch = async (url, req) => {
      if (String(url).endsWith('/oidc/v1/token')) return Response.json({ access_token: 'mock', expires_in: 3600 });
      if (req.method !== 'PUT') return file ? Response.json(file) : new Response(null, { status: 404 });
      if (failure === 'http') return new Response('indisponível', { status: 503 });
      if (failure === 'network') throw Error('falha de rede');
      file = JSON.parse(req.body);
      return new Response(null, { status: 204 });
    };
    const mgr = new SquadManager();
    await assert.rejects(mgr.upsert(config, admin, now), { status: 503 });
    assert.equal(mgr.statusOf('dados', now), null);
    failure = null;
    const created = await mgr.upsert(config, admin, now);
    assert.deepEqual(created.persistence, { status: 'saved', primary: 'volume' });
    mgr.reportSpend('ana@emp.com', { todayUSD: 8, monthUSD: 100 }, now);
    const input = { period: 'month', periodKey: created.periodKeys.month, requestId: 'volume-retry-0001' };
    failure = 'network';
    await assert.rejects(mgr.resume('dados', input, admin, now), { status: 503 });
    assert.equal(mgr.statusOf('dados', now).effectiveMonthlyCapUSD, 100);
    failure = null;
    assert.equal((await mgr.resume('dados', input, admin, now)).bonusMonthUSD, 10);
    failure = 'http';
    await assert.rejects(mgr.remove('dados'), { status: 503 });
    assert.ok(mgr.statusOf('dados', now));
    const restarted = new SquadManager();
    await restarted.load();
    assert.equal(restarted.statusOf('dados', now).bonusMonthUSD, 10);
    failure = null;
    await restarted.remove('dados');
    const afterRemoval = new SquadManager();
    await afterRemoval.load();
    assert.equal(afterRemoval.statusOf('dados', now), null);
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: new URL('../..', import.meta.url),
    env: { ...process.env, FABRICA_VOLUME: '/Volumes/c/s/v', FABRICA_VOLUME_SNAPSHOTS: 'on', FABRICA_LAKEBASE: 'off', DATABRICKS_HOST: 'https://teste.cloud.databricks.com' },
  });
});

describe('matchSquad', () => {
  test('prioriza e-mail exato sobre domínio e sobre curinga *', () => {
    const squads = [
      { id: 'geral', name: 'Geral', members: ['*'] },
      { id: 'eng', name: 'Engenharia', members: ['*@empresa.com'] },
      { id: 'vip', name: 'VIP', members: ['ana@empresa.com'] },
    ];
    assert.equal(matchSquad(squads, 'ana@empresa.com')?.id, 'vip');
    assert.equal(matchSquad(squads, 'joao@empresa.com')?.id, 'eng');
    assert.equal(matchSquad(squads, 'externo@parceiro.com')?.id, 'geral');
  });
});

describe('SquadManager: agregação multiusuário, pausa coordenada e retomada', () => {
  test('soma gasto de vários usuários da squad, pausa ao bater 100% e retoma quando admin libera crédito', async () => {
    const mgr = new SquadManager();
    const now = Date.UTC(2026, 11, 9, 14, 0, 0);

    await mgr.upsert({ name: 'Squad Dados', members: ['ana@emp.com', 'bruno@emp.com'], dailyCapUSD: 10, monthlyCapUSD: 100, action: 'pause' }, 'admin@emp.com', now);
    await mgr.upsert({ name: 'Squad Web', members: ['carla@emp.com'], dailyCapUSD: 5, action: 'warn' }, 'admin@emp.com', now);

    // Ana gasta 6, Bruno gasta 3 -> total 9 (< 10): ativa
    const r1 = mgr.reportSpend('ana@emp.com', { todayUSD: 6, monthUSD: 20 }, now);
    assert.equal(r1.paused, false);
    const r2 = mgr.reportSpend('bruno@emp.com', { todayUSD: 3, monthUSD: 15 }, now);
    assert.equal(r2.paused, false);
    assert.equal(r2.squad?.spentTodayUSD, 9);

    // Bruno chega a 4.5 -> total 10.5 (>= 10): pausa coordenada com transição
    const r3 = mgr.reportSpend('bruno@emp.com', { todayUSD: 4.5, monthUSD: 16.5 }, now);
    assert.equal(r3.paused, true);
    assert.equal('transition' in r3 && r3.transition, true);
    assert.match(r3.reason ?? '', /Squad "Squad Dados" atingiu o teto diário/);
    assert.equal(r3.squad?.byUser.length, 2);

    // Ana também passa a ver paused=true
    assert.equal(mgr.statusForUser('ana@emp.com', now).paused, true);

    // Squad Web com action='warn' atinge teto mas NÃO pausa
    const w1 = mgr.reportSpend('carla@emp.com', { todayUSD: 6, monthUSD: 6 }, now);
    assert.equal(w1.squad?.limitHit, true);
    assert.equal(w1.paused, false);

    // Visibilidade: usuário comum vê só sua squad; admin vê todas
    assert.equal(mgr.listStatuses('ana@emp.com', false, now).length, 1);
    assert.equal(mgr.listStatuses('ana@emp.com', false, now)[0].id, 'squad-dados');
    assert.equal(mgr.listStatuses('admin@emp.com', true, now).length, 2);

    // Admin libera +US$ 10 no dia: squad volta a ficar ativa (teto efetivo = 20)
    const resumed = await mgr.resume('squad-dados', { addUSD: 10, period: 'day' }, 'admin@emp.com', now);
    assert.ok(resumed);
    assert.equal(resumed.paused, false);
    assert.equal(resumed.effectiveDailyCapUSD, 20);
    assert.equal(resumed.bonusDayUSD, 10);

    // Estouro do teto mensal também pausa mesmo abaixo do diário
    const mHit = mgr.reportSpend('ana@emp.com', { todayUSD: 6, monthUSD: 90 }, now);
    assert.equal(mHit.paused, true);
    assert.match(mHit.reason ?? '', /teto mensal/);

    // Remover squad funciona e 404 na segunda vez
    await mgr.remove('squad-web');
    assert.equal(mgr.listStatuses('admin@emp.com', true, now).length, 1);
    await assert.rejects(() => mgr.remove('squad-web'), /não encontrada/);
  });
});
