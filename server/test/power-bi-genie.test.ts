import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareGenieDraft, inspectAIBIDraft, planPowerBIGenie } from '../../shared/power-bi-genie.ts';

const baseline = { versao: 1 as const, id: 'pagamentos-baseline', criadoEm: '2026-12-17T00:00:00Z', origem: 'PBIP',
  secoes: [], lacunas: [] };
const draft = { datasets: [{ name: 'pagamentos', queryLines: ['SELECT 1'] }], pages: [
  { name: 'pagamentos', layout: [{ widget: { spec: { widgetType: 'counter', frame: { title: 'Valor Pago' } } } },
    { widget: { textbox_spec: ['Nota'] } }] },
] };

test('usa a baseline e orienta relatório via PBIT e modelo via TMDL', () => {
  const path = '/Volumes/workspace/exemplo_sintetico/carga_pagamentos/Valor Pago.pbit';
  const plan = planPowerBIGenie(baseline, { path, schema: 'workspace.exemplo_sintetico', indicator: 'Valor Pago' });
  assert.equal(plan.baselineId, baseline.id);
  assert.equal(plan.modo, 'relatorio');
  assert.match(plan.prompt, /\/importBI @"\/Volumes\/workspace.+Valor Pago\.pbit"/);
  assert.match(plan.prompt, /pagamentos-baseline/);
  assert.equal(planPowerBIGenie(baseline, { format: 'tmdl' }).modo, 'modelo');
  assert.throws(() => planPowerBIGenie(baseline, { path: '/Volumes/workspace/teste/a/../x.pbit' }), /caminho/);
  assert.throws(() => planPowerBIGenie(baseline, { path, format: 'tmdl' }), /coincidir/);
});

test('lê a definição sem executar SQL e distingue observação pendente de valor divergente', () => {
  const found = inspectAIBIDraft(draft);
  assert.deepEqual(found, { paginas: 1, visuais: 1, datasets: 1, indicadores: ['Valor Pago'] });
  assert.throws(() => inspectAIBIDraft({ pages: [], datasets: [] }), /lvdash\.json/);
  const pending = compareGenieDraft(baseline, 'Valor Pago', '3529400', { draft: found, valor: '3529400' }, {});
  assert.deepEqual(pending.at(-1), { criterio: 'Paridade do valor', baseline: 'Mesmo recorte e unidade',
    fabrica: 'Coincide', genie: 'Pendente' });
  const diff = compareGenieDraft(baseline, 'Valor Pago', '3529400', {}, { draft: found, valor: '35294' });
  assert.equal(diff.at(-1)?.genie, 'Diverge');
  assert.equal(compareGenieDraft(baseline, 'Valor Pago', '', {}, { draft: found, valor: '35294' }).at(-1)?.genie, 'Pendente');
});
