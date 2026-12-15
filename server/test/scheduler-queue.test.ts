import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, test, type TestContext } from 'node:test';
import { getDb } from '../db.ts';
import { Scheduler, type ExecResult } from '../scheduler.ts';
import type { Store } from '../store.ts';
import type { AgentEvent } from '../../shared/types.ts';

beforeEach(() => getDb(':memory:').exec('DELETE FROM kv'));

const turn = () => new Promise<void>((done) => setImmediate(done));
const result: ExecResult = { code: 0, stdout: JSON.stringify({ result: 'Rodada simulada concluída', total_cost_usd: 0.01 }), stderr: '', timedOut: false };

function harness(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'fabrica-fila-agendados-'));
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: new Date(2026, 11, 13, 14).getTime() });
  const events: AgentEvent[] = [];
  const calls: { prompt: string; finish: (r: ExecResult) => void }[] = [];
  const store = Object.assign(new EventEmitter(), {
    resolveClaude: async () => 'simulado',
    recordEvent: (event: AgentEvent) => events.push(event),
  });
  const scheduler = new Scheduler(store as unknown as Store, (_bin, _args, prompt) => new Promise((finish) => {
    calls.push({ prompt, finish });
  }));
  let pause: string | null = null;
  scheduler.isPaused = () => pause;
  scheduler.start();
  t.after(async () => {
    scheduler.stop();
    for (const call of calls) call.finish(result);
    await turn();
    rmSync(cwd, { recursive: true, force: true });
  });
  const config = (name: string, enabled = true) => ({
    name, mission: 'Conferir dados sintéticos', cwd, enabled, triggers: [],
  });
  const create = (name: string, enabled = true) => scheduler.create(config(name, enabled)).id;
  const view = (id: string) => scheduler.list().find((s) => s.id === id)!;
  const attachPause = (value: string | null) => { pause = value; };
  const started = () => events.filter((event) => event.title.includes('rodada começou')).map((event) => event.agentName);
  const cycle = async () => {
    t.mock.timers.tick(10_000);
    await turn();
  };
  async function finish(index: number) {
    await turn();
    calls[index].finish(result);
    await turn();
  }
  return { scheduler, started, calls, create, view, config, attachPause, cycle, finish };
}

test('o ciclo retoma uma rodada presa quando a pausa termina sem novo gatilho', async (t) => {
  const h = harness(t);
  const id = h.create('Dados');
  assert.equal(h.scheduler.enqueue(id, 'primeira', 'manual'), 'started');
  assert.equal(h.scheduler.enqueue(id, 'próxima', 'interval'), 'queued');
  h.attachPause('Teto mensal atingido');
  await h.finish(0);
  await h.cycle();
  assert.equal(h.view(id).running, false);
  assert.equal(h.view(id).queued, true);
  assert.equal(h.view(id).queuePauseReason, 'Teto mensal atingido');
  assert.equal(h.calls.length, 1);

  h.attachPause(null);
  await h.cycle();
  await h.cycle();
  assert.equal(h.view(id).running, true);
  assert.equal(h.view(id).queued, false);
  assert.equal(h.view(id).queuePauseReason, undefined);
  assert.equal(h.calls.length, 2);
  assert.equal(h.scheduler.runsOf(id).filter((run) => run.trigger === 'próxima').length, 1);
});

test('desativar gatilhos descarta só os pedidos automáticos, inclusive quando agrupados', async (t) => {
  const h = harness(t);
  const first = h.create('Primeiro');
  const second = h.create('Segundo');
  const mixed = h.create('Pedidos agrupados');
  const automatic = h.create('Somente automático');
  h.scheduler.enqueue(first, 'primeira', 'manual');
  h.scheduler.enqueue(second, 'segunda', 'manual');
  assert.equal(h.scheduler.enqueue(mixed, 'intervalo', 'interval'), 'queued');
  assert.equal(h.scheduler.enqueue(mixed, 'Rodar agora', 'manual'), 'coalesced');
  assert.equal(h.scheduler.enqueue(mixed, 'arquivos alterados', 'files', { extra: ['arquivo-exclusivo-do-gatilho'] }), 'coalesced');
  assert.equal(h.scheduler.enqueue(automatic, 'intervalo', 'interval'), 'queued');

  h.attachPause('Teto diário atingido');
  h.scheduler.update(mixed, h.config('Pedidos agrupados', false));
  h.scheduler.update(automatic, h.config('Somente automático', false));
  assert.equal(h.view(mixed).queued, true);
  assert.equal(h.view(mixed).queuedManual, true);
  assert.equal(h.view(automatic).queued, false);
  await h.finish(0);
  h.attachPause(null);
  await h.cycle();
  assert.equal(h.scheduler.runsOf(mixed)[0].triggerType, 'manual');
  assert.equal(h.scheduler.runsOf(mixed)[0].trigger, 'Rodar agora');
  assert.doesNotMatch(h.calls[2].prompt, /arquivo-exclusivo-do-gatilho/);
  assert.deepEqual(h.scheduler.runsOf(automatic), []);
});

test('pedidos novos respeitam a fila, duas vagas globais e uma rodada por agendado', async (t) => {
  const h = harness(t);
  const first = h.create('Primeiro');
  const second = h.create('Segundo');
  const deleted = h.create('Excluído');
  const waiting = h.create('Terceiro');
  const manual = h.create('Quarto', false);
  h.scheduler.enqueue(first, 'primeira', 'manual');
  h.scheduler.enqueue(second, 'segunda', 'manual');
  h.scheduler.enqueue(first, 'outra do primeiro', 'interval');
  h.scheduler.enqueue(deleted, 'vai ser excluído', 'manual');
  h.scheduler.enqueue(waiting, 'aguarda a segunda vaga', 'manual');

  h.attachPause('Teto diário atingido');
  h.scheduler.remove(deleted);
  await h.finish(1);
  assert.deepEqual(h.started(), ['Primeiro', 'Segundo']);
  h.attachPause(null);
  assert.equal(h.scheduler.enqueue(manual, 'novo pedido manual', 'manual'), 'queued');
  assert.deepEqual(h.started(), ['Primeiro', 'Segundo', 'Terceiro']);
  assert.equal(h.view(first).queued, true);
  assert.equal(h.scheduler.list().filter((s) => s.running).length, 2);

  await h.finish(0);
  assert.deepEqual(h.started(), ['Primeiro', 'Segundo', 'Terceiro', 'Primeiro']);
  assert.equal(h.view(first).queued, false);
  await h.finish(2);
  assert.deepEqual(h.started(), ['Primeiro', 'Segundo', 'Terceiro', 'Primeiro', 'Quarto']);
  assert.equal(h.scheduler.runsOf(manual)[0].triggerType, 'manual');
  assert.equal(h.scheduler.list().filter((s) => s.running).length, 2);
});

test('excluir antes de o executor ficar pronto impede a chamada', async (t) => {
  const h = harness(t);
  const deleted = h.create('Excluído durante a preparação');
  assert.equal(h.scheduler.enqueue(deleted, 'rodar agora', 'manual'), 'started');
  h.scheduler.remove(deleted);
  await turn();
  assert.equal(h.calls.length, 0);
  assert.throws(() => h.scheduler.runsOf(deleted), { status: 404 });
});
