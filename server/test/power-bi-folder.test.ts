import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planPowerBIFolder, powerBIFolderLimit, powerBIProjectMetadata, resolvePowerBIProjectPath, safePowerBIPath } from '../../shared/power-bi-folder.ts';

test('agrupa formatos e versões nomeadas na mesma pasta sem unir áreas diferentes', () => {
  const list = ['lote/Pagamentos.pbix', 'lote/Pagamentos v2.PBIT', 'lote/Pagamentos.pbip',
    'lote/Pagamentos.SemanticModel/definition/tables/Pagamentos.tmdl',
    'lote/Pagamentos.SemanticModel/.pbi/cache.abf', 'lote/outro/Pagamentos.pbix', 'lote/notas.txt'];
  const plan = planPowerBIFolder(list.map(path => ({path, file: path})));
  assert.equal(plan.ignored, 3);
  assert.equal(plan.candidates.length, 4);
  assert.equal(plan.candidates.filter(({ key }) => key === 'lote/pagamentos').length, 3);
  assert.equal(plan.candidates.filter(({ key }) => key === 'lote/outro/pagamentos').length, 1);
});

test('limita os candidatos e rejeita referências fora da pasta selecionada', () => {
  const plan = planPowerBIFolder(Array.from({ length: 32 }, (_, index) => ({ path: 'lote/' + index + '.pbix', file: index })));
  assert.equal(plan.candidates.length, powerBIFolderLimit);
  assert.equal(plan.ignored, 8);
  assert.equal(safePowerBIPath('lote/../fora.pbix'), false);
  assert.equal(safePowerBIPath('lote/NUL.tmdl'), false);
  assert.equal(powerBIProjectMetadata('lote/X.SemanticModel/.pbi/cache.abf'), false);
  assert.equal(resolvePowerBIProjectPath('lote/A.Report', '../A.SemanticModel'), 'lote/A.SemanticModel');
  assert.equal(resolvePowerBIProjectPath('lote/A.Report', '../../externo'), undefined);
});
