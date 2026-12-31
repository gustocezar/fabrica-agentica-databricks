import { createHash } from 'node:crypto';
import { mkdir, readFile, rmdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePowerBIDecimal } from '../shared/power-bi-migration.ts';

import { localOutput, saveLocalJson } from '../server/private-local-output.ts';
export { localOutput } from '../server/private-local-output.ts';

type CaseInput = Record<'id' | 'medida' | 'assinatura' | 'recorte' | 'filtros' | 'unidade' | 'perfil' |
  'atualizacao' | 'workspace' | 'warehouse' | 'objeto' | 'coluna', string>;
type Case = CaseInput & { baseline: string; chave: string };
type Evidence = {
  chave?: string;
  linhagem?: string;
  referencia?: { evidencia: string; valor: string };
  consulta?: { id: string; valor: string };
};
export type Result = Case & { estado: 'pendente' | 'homologado' | 'divergente'; evidencia: Evidence };

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const identifier = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*){2}$/;
const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const decimal = (value: unknown) => typeof value === 'string' ? normalizePowerBIDecimal(value) : null;

export function prepare(plan: { versao: number; relatorio: string; baseline: string; casos: CaseInput[] }): Case[] {
  if (plan?.versao !== 1 || !text(plan.baseline) || !text(plan.relatorio) || !Array.isArray(plan.casos) || !plan.casos.length) {
    throw new Error('Plano inválido. Informe versao, baseline, relatorio e casos.');
  }
  const ids = new Set<string>();
  return plan.casos.map((row) => {
    if (!row || ![row.id, row.medida, row.assinatura, row.recorte, row.filtros, row.unidade, row.perfil,
      row.atualizacao, row.workspace, row.warehouse, row.objeto, row.coluna].every(text) ||
      !identifier.test(row.objeto) || !/^[A-Za-z_]\w*$/.test(row.coluna) || ids.has(row.id)) {
      throw new Error('Caso inválido ou duplicado. Confira contexto e vínculo UC.');
    }
    ids.add(row.id);
    const context = { baseline: plan.baseline, id: row.id, medida: row.medida, assinatura: row.assinatura,
      recorte: row.recorte, filtros: row.filtros, unidade: row.unidade, perfil: row.perfil, atualizacao: row.atualizacao,
      workspace: row.workspace, warehouse: row.warehouse, objeto: row.objeto, coluna: row.coluna };
    return { ...context, chave: digest(context) };
  });
}

export function runMatrix(cases: Case[], previous: Map<string, Result>, evidence: (Evidence & { chave: string })[]): Result[] {
  if (!Array.isArray(evidence)) throw new Error('A evidência deve ser uma lista de observações.');
  const observations = new Map<string, Evidence>();
  const keys = new Set(cases.map((row) => row.chave));
  for (const item of evidence) {
    if (!item || !keys.has(item.chave) || observations.has(item.chave) ||
      (item.linhagem !== undefined && !text(item.linhagem)) ||
      (item.referencia !== undefined && (!text(item.referencia?.evidencia) || decimal(item.referencia.valor) === null)) ||
      (item.consulta !== undefined && (!text(item.consulta?.id) || decimal(item.consulta.valor) === null))) {
      throw new Error('Evidência inválida, duplicada ou fora do contexto atual.');
    }
    observations.set(item.chave, item);
  }
  return cases.map((row) => {
    const old = previous.get(row.chave);
    const update = observations.get(row.chave);
    const observation = { ...old?.evidencia, ...update };
    const expected = decimal(observation.referencia?.valor);
    const actual = decimal(observation.consulta?.valor);
    const estado = !observation.linhagem || expected === null || actual === null ? 'pendente'
      : expected === actual ? 'homologado' : 'divergente';
    return { ...row, estado, evidencia: observation };
  });
}

async function main() {
  const [planFile, destination, evidenceFile, extra] = process.argv.slice(2);
  if (!planFile || !destination || extra) throw new Error('Uso: npm run homologar -- PLANO.json PASTA_LOCAL [EVIDENCIAS.json]');
  const plan = JSON.parse(await readFile(planFile, 'utf8'));
  const cases = prepare(plan);
  const evidence = evidenceFile ? JSON.parse(await readFile(evidenceFile, 'utf8')) : [];
  const output = await localOutput(destination);
  const state = join(output, 'manifesto.json');
  const lock = join(output, '.homologacao-lock');
  await mkdir(lock, { mode: 0o700 });
  try {
    const prior = await readFile(state, 'utf8').then(JSON.parse).catch((error) => {
      if (error.code === 'ENOENT') return { casos: [] };
      throw error;
    });
    if (prior.baseline && prior.baseline !== plan.baseline) throw new Error('Use outra pasta para uma baseline diferente.');
    const previous = new Map<string, Result>((prior.casos as Result[]).map((row) => [row.chave, row]));
    const rows = runMatrix(cases, previous, evidence);
    await saveLocalJson(state, { versao: 1, baseline: plan.baseline, relatorio: plan.relatorio, casos: rows });
    const dataset = rows.map((row) => ({ medida: row.medida, recorte: row.recorte, unidade: row.unidade,
      estado: row.estado, ...(row.estado === 'homologado' && { valor: decimal(row.evidencia.consulta?.valor) }) }));
    await saveLocalJson(join(output, 'dados-homologados.json'), dataset);
    console.log(`${rows.filter((row) => row.estado === 'homologado').length}/${rows.length} casos homologados. Manifesto: ${state}`);
  } finally {
    await rmdir(lock);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
