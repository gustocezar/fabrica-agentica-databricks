import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, stat, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { localOutput } from '../private-local-output.ts';
import { prepare, runMatrix, type Result } from '../../scripts/homologar-power-bi.ts';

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

test('recusa criar a pasta privada dentro de um checkout Git', async () => {
  const repo = await mkdtemp(join(tmpdir(), 'fabrica-checkpoint-git-'));
  const output = join(repo, 'power-bi');
  try {
    execFileSync('git', ['init', '--quiet', repo]);
    await assert.rejects(localOutput(output), /fora de qualquer repositório Git/);
    await assert.rejects(stat(output), { code: 'ENOENT' });
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test('homologa o cartão de pagamentos em dois recortes vinculados ao arquivo de baseline', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'fabrica-visual-pagamentos-'));
  try {
    const baselinePath = join(scratch, 'baseline.json');
    const planPath = join(scratch, 'plano.json');
    const evidencePath = join(scratch, 'evidencias.json');
    const destination = join(scratch, 'resultado');
    const baseline = { versao: 1, id: plan.baseline, origem: 'Exemplo sintético', criadoEm: '2026-12-17T15:00:00Z',
      lacunas: [], secoes: [{ id: 'visuais', titulo: 'Visuais', cobertura: 'declarado',
        itens: [{ chave: JSON.stringify(['pag', 'cartao-total']), descricao: 'Cartão de pagamentos' }] }] };
    const baselineBytes = JSON.stringify(baseline);
    const baselineSha256 = createHash('sha256').update(baselineBytes).digest('hex');
    const binding = { baselineSha256, pagina: 'pag', visual: 'cartao-total' };
    const visualPlan = { ...plan, versao: 2, baselineSha256,
      casos: plan.casos.map(row => ({ ...row, pagina: binding.pagina, visual: binding.visual })) };
    await writeFile(baselinePath, baselineBytes);
    await writeFile(planPath, JSON.stringify(visualPlan));

    const cli = fileURLToPath(new URL('../../scripts/homologar-power-bi.ts', import.meta.url));
    const run = (input: string[] = []) => execFileSync(process.execPath,
      [cli, planPath, destination, ...input, '--baseline', baselinePath], { stdio: 'pipe' });
    const manifest = async (): Promise<{ baselineSha256: string; casos: Result[] }> =>
      JSON.parse(await readFile(join(destination, 'manifesto.json'), 'utf8'));
    run();
    const planned = await manifest();
    assert.equal(planned.baselineSha256, baselineSha256);
    assert.deepEqual(planned.casos.map(row => [row.pagina, row.visual, row.estado]),
      [['pag', 'cartao-total', 'pendente'], ['pag', 'cartao-total', 'pendente']]);
    const evidence = planned.casos.map((row, i) => ({
      ...binding, chave: row.chave, linhagem: 'fixture-local',
      referencia: { evidencia: 'captura-sintetica-' + i, valor: i === 0 ? '20.00' : '25.04' },
      consulta: { id: 'sql-sintetico-' + i, valor: i === 0 ? '20.00' : '25.05' },
    }));
    await writeFile(evidencePath, JSON.stringify(evidence));
    run([evidencePath]);
    assert.deepEqual((await manifest()).casos.map(row => row.estado), ['homologado', 'divergente']);

    for (const invalid of [
      { ...evidence[1], visual: 'outro-cartao' },
      { ...evidence[1], baselineSha256: 'a'.repeat(64) },
    ]) {
      await writeFile(evidencePath, JSON.stringify([invalid]));
      assert.throws(() => run([evidencePath]), /fora do contexto atual/);
    }
    assert.deepEqual((await manifest()).casos.map(row => row.estado), ['homologado', 'divergente']);
    await writeFile(evidencePath, JSON.stringify([{
      ...evidence[1], referencia: { evidencia: 'nova-captura-sintetica', valor: '25.05' },
    }]));
    run([evidencePath]);
    const approved = await manifest();
    assert.deepEqual(approved.casos.map(row => row.estado), ['homologado', 'homologado']);
    assert.deepEqual(approved.casos[0].evidencia, evidence[0]);
    assert.equal(approved.casos[1].evidencia.visual, binding.visual);

    const dataset: { baselineSha256: string; visual: string; valor: string }[] = JSON.parse(await readFile(join(destination, 'dados-homologados.json'), 'utf8'));
    assert.deepEqual(dataset.map(row => [row.baselineSha256, row.visual, row.valor]),
      [[baselineSha256, binding.visual, '20'], [baselineSha256, binding.visual, '25.05']]);
    await writeFile(baselinePath, baselineBytes + '\n');
    assert.throws(() => run(), /SHA-256 do arquivo de baseline/);
    await writeFile(baselinePath, baselineBytes);
    await writeFile(planPath, JSON.stringify({ ...visualPlan,
      casos: [{ ...visualPlan.casos[0], visual: 'ausente-do-inventario' }] }));
    assert.throws(() => run(), /no inventário da baseline/);
    assert.deepEqual(await manifest(), approved);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
