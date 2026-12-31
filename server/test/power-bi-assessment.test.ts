import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessPowerBI, assessmentTotal, comparePowerBIBaselines, readPowerBIBaseline } from '../../shared/power-bi-assessment.ts';
import type { PowerBIInventory } from '../../shared/power-bi-migration.ts';

function inventory(): PowerBIInventory {
  return {
    paginas: [{ id: 'p', nome: 'Pagamentos', filtros: 1, assinatura_filtros: 'filtro-v1',
      visuais: [{ id: 'v', tipo: 'card', filtros: 0 }] }],
    filtros_relatorio: 0,
    marcadores: [], lacunas: [], linhagem_visual: [],
    modelo: {
      tabelas: [{ nome: 'Pagamentos', colunas: ['valor'], medidas: ['Valor Pago'], conectores: [] }],
      relacionamentos: [{ fromTable: 'Pagamentos', fromColumn: 'data', toTable: 'Datas', toColumn: 'data' }],
      referencias_dax: [{ tabela: 'Pagamentos', medida: 'Valor Pago', assinatura: 'dax-v1', referencias: ['Pagamentos[valor]'] }],
      kpis: [], papeis: ['Leitor'],
      regras: [{ tipo: 'RLS', tabela: 'Pagamentos', nome: 'Leitor', assinatura: 'regra-v1' }],
      cobertura_regras: 'declaracoes',
    },
  };
}

test('materializa números observados e conserva migração sem identidade de usuário', () => {
  const baseline = assessPowerBI(inventory(), 'a', 'PBIP', '2026-12-17T15:00:00Z');
  const totals = Object.fromEntries(baseline.secoes.map((section) => [section.id, assessmentTotal(section)]));
  assert.deepEqual([totals.tabelas, totals.colunas, totals.joins, totals.medidas, totals.regras, totals.filtros, totals.kpis],
    [1, 1, 1, 1, 1, 1, 0]);
  assert.deepEqual(JSON.parse(JSON.stringify(baseline)), readPowerBIBaseline(JSON.parse(JSON.stringify(baseline))));
  assert.equal(readPowerBIBaseline({ ...baseline, secoes: [{ id: 'paginas' }] }), undefined);
});

test('detecta mudança de definição com mesmos totais e omite deltas para seções indisponíveis', () => {
  const original = assessPowerBI(inventory(), 'a', 'PBIP', '2026-12-17T15:00:00Z');
  const changed = inventory();
  changed.paginas[0].assinatura_filtros = 'filtro-v2';
  changed.modelo!.referencias_dax[0].assinatura = 'dax-v2';
  changed.modelo!.papeis = [];
  changed.modelo!.regras![0].assinatura = 'regra-v2';
  const comparison = comparePowerBIBaselines(original, assessPowerBI(changed, 'b', 'PBIP', original.criadoEm));
  for (const key of ['medidas', 'regras', 'filtros']) {
    const item = comparison.find((row) => row.id === key)!;
    assert.equal(item.antes, item.agora);
    assert.equal(item.alterados.length, 1);
  }
  assert.deepEqual(comparison.find((row) => row.id === 'papeis')?.naoEncontrados, ['Leitor']);

  changed.modelo = null;
  const partial = comparePowerBIBaselines(original, assessPowerBI(changed, 'c', 'PBIX', original.criadoEm));
  assert.deepEqual(partial.find((row) => row.id === 'medidas'), {
    id: 'medidas', titulo: 'Indicadores / medidas', antes: 1, agora: null, cobertura: 'Indisponível',
    novos: [], naoEncontrados: [], alterados: [],
  });
});

test('lê a proveniência de baselines novas e rejeita uma impressão digital inválida', () => {
  const proveniencia = { tipo: 'arquivo', sha256: '0'.repeat(64) } as const;
  const baseline = assessPowerBI(inventory(), 'a', 'PBIT', '2026-12-17T15:00:00Z', proveniencia);
  assert.deepEqual(readPowerBIBaseline(JSON.parse(JSON.stringify(baseline)))?.proveniencia, proveniencia);
  assert.equal(readPowerBIBaseline({ ...baseline, proveniencia: { ...proveniencia, sha256: 'invalido' } }), undefined);
});
