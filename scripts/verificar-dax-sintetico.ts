import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executePowerBIDax } from '../server/power-bi-reference.ts';
import { normalizePowerBIDecimal } from '../shared/power-bi-migration.ts';

const fixture = new URL('../docs/exemplos/power-bi-pagamentos/evolucao/', import.meta.url);
const phases = ['baseline', 'alterado', 'revertido'] as const;
type Phase = typeof phases[number];

function decimal(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return normalizePowerBIDecimal(String(value));
  return typeof value === 'string' ? normalizePowerBIDecimal(value.trim().replace(',', '.')) : null;
}

export async function verifyDaxFixture(phase: Phase, workspace: string, dataset: string, token: string, transport = fetch) {
  const changed = phase === 'alterado';
  const query = await readFile(new URL(changed ? 'validar.dax' : 'validar-base.dax', fixture), 'utf8');
  const rows = await executePowerBIDax({ workspace, dataset }, query, token, transport);
  const expected = [
    { period: '2026-01', current: '20', previous: null },
    { period: '2026-02', current: '25.05', previous: '20' },
  ];
  if (rows.length !== expected.length || expected.some(({ period, current, previous }, index) => {
    const row = rows[index] as Record<string, unknown> | null;
    if (row?.['[Recorte]'] !== period || decimal(row['[Valor Pago]']) !== current) return true;
    const key = '[Valor Pago no Mês Anterior]';
    if (!changed) return Object.hasOwn(row, key);
    return previous === null ? row[key] !== null : decimal(row[key]) !== previous;
  })) throw new Error('A resposta DAX divergiu dos resultados esperados para os dois recortes sintéticos.');
  return { fase: phase, recortes: expected.length, resultado: 'aprovado' };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [phase, ...args] = process.argv.slice(2);
  const { FABRICA_POWERBI_WORKSPACE_ID: workspace, FABRICA_POWERBI_DATASET_ID: dataset,
    FABRICA_POWERBI_QUERY_TOKEN: token } = process.env;
  if (args.length || !phases.includes(phase as Phase) || !workspace || !dataset || !token) {
    console.error('Use npm run verify:powerbi-dax -- baseline|alterado|revertido com as variáveis do workspace sintético.');
    process.exitCode = 2;
  } else {
    try {
      console.log(JSON.stringify(await verifyDaxFixture(phase as Phase, workspace, dataset, token)));
    } catch (error) {
      console.error(error instanceof Error && /^(?:Power BI Execute Queries retornou HTTP [0-9]{3}|A resposta DAX divergiu dos resultados esperados para os dois recortes sintéticos\.)$/.test(error.message)
        ? error.message : 'Não foi possível validar os recortes no Power BI. Confira o destino e as permissões.');
      process.exitCode = 1;
    }
  }
}
