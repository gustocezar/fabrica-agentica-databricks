import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepare, runMatrix } from '../../scripts/homologar-power-bi.ts';

const base = { medida: 'Valor Pago', assinatura: 'soma-sintetica', filtros: 'sem filtros adicionais',
  unidade: 'BRL', perfil: 'teste', atualizacao: 'fixture-v1', workspace: 'local', warehouse: 'fixture',
  objeto: 'exemplo.pagamentos.movimentos', coluna: 'valor' };
const plan = { versao: 1, baseline: 'pagamentos-v1', relatorio: 'Pagamentos',
  casos: [{ ...base, id: 'jan', recorte: '2026-01' }, { ...base, id: 'fev', recorte: '2026-02' }] };

test('retoma janeiro ao receber fevereiro e invalida evidência se o contexto mudar', () => {
  const [jan, fev] = prepare(plan);
  const january = { chave: jan.chave, linhagem: 'fixture-local', consulta: { id: 'sql-jan', valor: '20.0' },
    referencia: { evidencia: 'captura-sintetica-jan', valor: '20.00' } };
  const first = runMatrix([jan, fev], new Map(), [january]);
  assert.deepEqual(first.map(row => row.estado), ['homologado', 'pendente']);
  const previous = new Map(first.map(row => [row.chave, row]));
  const february = { chave: fev.chave, linhagem: 'fixture-local', consulta: { id: 'sql-fev', valor: '25.05' },
    referencia: { evidencia: 'captura-sintetica-fev', valor: '25.04' } };
  assert.deepEqual(runMatrix([jan, fev], previous, [february]).map(row => row.estado), ['homologado', 'divergente']);
  const changed = prepare({ ...plan, casos: [plan.casos[0], { ...plan.casos[1], filtros: 'outro recorte' }] });
  assert.deepEqual(runMatrix(changed, previous, []).map(row => row.estado), ['homologado', 'pendente']);
  assert.throws(() => runMatrix(changed, previous, [february]), /fora do contexto/);
});

test('sem referência ou evidência de linhagem o valor não é homologado', () => {
  const [jan] = prepare(plan);
  const result = runMatrix([jan], new Map(), [{ chave: jan.chave, consulta: { id: 'sql', valor: '20' } }]);
  assert.equal(result[0].estado, 'pendente');
});
