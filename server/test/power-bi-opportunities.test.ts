import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planPowerBIOpportunities, suggestPowerBITargets } from '../../shared/power-bi-opportunities.ts';
import { comparePowerBIBenchmarks, type PowerBIBenchmark } from '../../shared/power-bi-benchmark.ts';
import type { PowerBIInventory } from '../../shared/power-bi-migration.ts';

const inventory: PowerBIInventory = { paginas: [], marcadores: [], linhagem_visual: [], lacunas: [],
  modelo: { tabelas: [{ nome: 'Pagamentos', colunas: ['pago'], medidas: ['Saldo'], conectores: ['Databricks.Catalogs'],
    objetos_uc_candidatos: ['Workspace.Financeiro.Pagamentos'] }], papeis: ['Analistas'],
    relacionamentos: [{ crossFilteringBehavior: 'bothDirections' }],
    referencias_dax: [{ tabela: 'Pagamentos', medida: 'Saldo', referencias: [] }] } };

test('propõe melhorias a partir dos sinais e só sugere destinos autorizados', () => {
  const plan = planPowerBIOpportunities(inventory);
  assert.deepEqual(plan.map((item) => item.area), ['Performance', 'Governança', 'Ontologia', 'Segurança']);
  assert.match(plan[0].sinal, /1 relações/);
  assert.match(plan[1].sinal, /1 com candidato físico/);
  assert.match(plan[2].sinal, /1 medidas/);
  assert.deepEqual(suggestPowerBITargets(inventory, 'Pagamentos', ['workspace.financeiro.pagamentos', 'workspace.outro.pagamentos']),
    ['workspace.financeiro.pagamentos']);
  assert.deepEqual(suggestPowerBITargets(inventory, 'Pagamentos', ['workspace.outro.pagamentos']), []);
});

const reference: PowerBIBenchmark = { indicador: 'Valor pago', contexto: 'Novembro, analista, mesma captura',
  cache: 'quente', metodo: 'interacao', metrica: 'abertura', destino: 'Power BI', amostrasMs: [1200, 1000, 900] };

test('compara medianas equivalentes e preserva regressões de desempenho', () => {
  assert.deepEqual(comparePowerBIBenchmarks(reference, { ...reference, destino: 'React', amostrasMs: [830, 770, 800] }),
    { anterior: 1000, atual: 800, delta: 200, ganhoPercentual: 20 });
  assert.equal(comparePowerBIBenchmarks(reference, { ...reference, amostrasMs: [1300, 1250, 1220] })?.ganhoPercentual, -25);
  assert.equal(comparePowerBIBenchmarks(reference, { ...reference, cache: 'frio' }), undefined);
  assert.equal(comparePowerBIBenchmarks(reference, { ...reference, contexto: 'Outro perfil' }), undefined);
  assert.equal(comparePowerBIBenchmarks(reference, { ...reference, metrica: 'execucao', metodo: 'motor' }), undefined);
});
