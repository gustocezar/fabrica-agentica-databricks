import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { createPaymentSql } from '../server/payment-sql.ts';
import { executePowerBIDax } from '../server/power-bi-reference.ts';
import type { PowerBIReviewReceipt } from '../shared/power-bi-migration.ts';
import { localOutput, saveLocalJson } from '../server/private-local-output.ts';
import contract from '../docs/exemplos/power-bi-pagamentos/contrato-semantico.json' with { type: 'json' };

const fixture = new URL('../docs/exemplos/power-bi-pagamentos/', import.meta.url);
const current = 'valor-pago';
const previous = 'valor-pago-mes-anterior';
const periods = Object.keys(contract.recortes);
const columns = ['periodo', 'valor_pago_centavos', 'mes_anterior_centavos'];
const routes = ['Power BI', 'Databricks SQL', 'Genie Code', 'Genie Agent'] as const;
type Route = typeof routes[number];
type Observation = { rows: unknown[][]; modo: 'API' | 'Captura manual'; execucoes?: string[] };
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const resourceId = /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;

function cents(value: unknown, unit: 'centavos' | 'BRL' = 'centavos') {
  if (value === null) return null;
  if (typeof value !== 'number' && typeof value !== 'string') throw new Error('Valor ausente.');
  const raw = String(value);
  const pattern = unit === 'BRL' ? /^(-?\d+)(?:[.,](\d{1,2}))?$/ : /^(-?\d+)$/;
  const parts = pattern.exec(raw);
  if (!parts) throw new Error('Valor fora da unidade esperada.');
  const amount = unit === 'BRL'
    ? (raw.startsWith('-') ? -1 : 1) * (Math.abs(Number(parts[1])) * 100 + Number((parts[2] ?? '').padEnd(2, '0')))
    : Number(parts[1]);
  if (!Number.isSafeInteger(amount)) throw new Error('Valor fora da faixa.');
  return amount;
}

export function paymentParity(observed: Partial<Record<Route, Observation>>) {
  const comparisons = routes.map(destino => {
    const evidence = observed[destino];
    const shape = evidence?.rows.every(row => Array.isArray(row) && row.length === columns.length && periods.includes(row[0] as string));
    return {
      destino, modo: evidence?.modo, execucoes: evidence?.execucoes,
      recortes: Object.entries(contract.recortes).map(([periodo, expected]) => {
        const matches = shape ? evidence?.rows.filter(row => row[0] === periodo) : undefined;
        const source = matches?.length === 1 ? matches[0] : undefined;
        return { periodo, medidas: ([current, previous] as const).map((indicador, index) => {
          const referencia = expected[indicador];
          try {
            if (!source) throw new Error('Recorte indisponível.');
            const valor = cents(source[index + 1], destino === 'Power BI' ? 'BRL' : 'centavos');
            return { indicador, referencia, valor, estado: valor === referencia ? 'Coincide' : 'Diverge' };
          } catch {
            return { indicador, referencia, estado: 'Pendente' };
          }
        }) };
      }),
    };
  });
  const states = comparisons.flatMap(item => item.recortes.flatMap(row => row.medidas.map(cell => cell.estado)));
  const proof = comparisons.every(entry => entry.execucoes?.some(id => id.trim()));
  const estado = states.includes('Diverge') ? 'Diverge' : states.includes('Pendente') || !proof ? 'Pendente' : 'Coincide';
  const recibo: PowerBIReviewReceipt | undefined = estado === 'Coincide' ? {
    versao: 1, escopo: 'paridade-genie',
    intencaoSha256: fingerprint([contract, routes]),
    resultadoSha256: fingerprint(comparisons),
  } : undefined;
  return { fixture: contract.id, versaoContrato: contract.versao, unidade: 'centavos', comparacoes: comparisons, estado, recibo };
}

export async function paritySql() {
  const payments = (await readFile(new URL('pagamentos.sql', new URL('./power-bi/', import.meta.url)), 'utf8')).trim();
  return `WITH mensal AS (\n${payments}\n), recortes AS (
  SELECT '2026-01' AS periodo, '2025-12' AS periodo_anterior
  UNION ALL SELECT '2026-02', '2026-01'
)
SELECT recorte.periodo, atual.valor_centavos AS valor_pago_centavos, anterior.valor_centavos AS mes_anterior_centavos
FROM recortes AS recorte
LEFT JOIN mensal AS atual ON atual.periodo = recorte.periodo
LEFT JOIN mensal AS anterior ON anterior.periodo = recorte.periodo_anterior
ORDER BY recorte.periodo`;
}

export async function queryGeniePayment(config: { host: string; space: string; token: string }, period: string,
  transport = fetch, pause: (milliseconds: number) => Promise<void> = wait) {
  const { host, space, token } = config;
  if (!/^https:\/\/[a-z0-9-]+\.(?:cloud\.databricks\.com|azuredatabricks\.net|gcp\.databricks\.com)$/.test(host) ||
      !resourceId.test(space) || !periods.includes(period) || !token.trim()) throw new Error('Configure o Genie Agent sintético.');
  const base = host + '/api/2.0/genie/spaces/' + space;
  async function request(path: string, body?: { content: string }) {
    const response = await transport(base + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw new Error('A API do Genie retornou HTTP ' + response.status + '.');
    return response.json();
  }
  const started = await request('/start-conversation', {
    content: `No piloto de pagamentos sintéticos, qual foi o Valor Pago em ${period} e no mês civil anterior? Use a definição governada, sem trocar valor em branco por zero. Retorne uma linha com periodo (AAAA-MM), valor_pago_centavos e mes_anterior_centavos, em centavos inteiros.`,
  });
  const conversation = started.conversation_id ?? started.conversation?.conversation_id;
  const message = started.message_id ?? started.message?.message_id;
  if (typeof conversation !== 'string' || typeof message !== 'string' ||
      !resourceId.test(conversation) || !resourceId.test(message)) throw new Error('O Genie não confirmou a conversa.');
  const path = '/conversations/' + conversation + '/messages/' + message;
  let status = started.message ?? {};
  for (let attempt = 0; attempt < 20 && status.status !== 'COMPLETED'; attempt++) {
    if (['FAILED', 'CANCELLED', 'QUERY_RESULT_EXPIRED'].includes(status.status)) break;
    await pause(2000);
    status = await request(path);
  }
  const queries = status.status === 'COMPLETED' && Array.isArray(status.attachments)
    ? status.attachments.filter((item: { query?: { query?: string } }) => typeof item.query?.query === 'string') : [];
  const attachment = queries[0]?.attachment_id;
  if (queries.length !== 1 || typeof attachment !== 'string' || !resourceId.test(attachment)) {
    throw new Error('O Genie não entregou um único resultado SQL para comparação.');
  }
  const response = await request(path + '/attachments/' + attachment + '/query-result');
  const result = response.statement_response;
  const names = result?.manifest?.schema?.columns;
  const rows = result?.result?.data_array;
  if (result?.status?.state !== 'SUCCEEDED' || result?.manifest?.truncated !== false ||
      result?.result?.next_chunk_index != null || result?.result?.next_chunk_internal_link ||
      result?.result?.external_links?.length || result?.manifest?.total_row_count !== 1 ||
      !Array.isArray(names) || names.length !== columns.length || !columns.every((name, index) => names[index]?.name === name) ||
      !Array.isArray(rows) || rows.length !== 1 || !Array.isArray(rows[0]) || rows[0].length !== columns.length ||
      rows[0][0] !== period) throw new Error('Resultado Genie incompleto ou incompatível com o recorte.');
  return { row: rows[0] as unknown[], evidence: message, sqlSha256: createHash('sha256').update(queries[0].query.query).digest('hex') };
}

async function run(output: string, codeEvidence?: string) {
  const directory = await localOutput(output);
  const env = process.env;
  const sql = createPaymentSql(env);
  const observed: Partial<Record<Route, Observation>> = {};
  const pending: Partial<Record<Route, string>> = {};
  const evidenceGenie: { mensagem: string; sqlSha256: string }[] = [];
  async function collect(route: Route, action: () => Promise<Observation | undefined>) {
    try {
      const result = await action();
      if (result) observed[route] = result;
      else pending[route] = 'Configuração ou captura da rota ausente.';
    } catch {
      pending[route] = 'Falha de acesso ou retorno incompatível. Confira o ambiente sintético e as permissões.';
    }
  }
  await collect('Power BI', async () => {
    const { FABRICA_POWERBI_WORKSPACE_ID: workspace, FABRICA_POWERBI_DATASET_ID: dataset, FABRICA_POWERBI_QUERY_TOKEN: token } = env;
    if (!workspace || !dataset || !token) return;
    const dax = await readFile(new URL('evolucao/validar.dax', fixture), 'utf8');
    const rows = await executePowerBIDax({ workspace, dataset }, dax, token);
    const names = ['Recorte', contract.indicadores[current].nome, contract.indicadores[previous].nome];
    return { modo: 'API', execucoes: ['consulta-sha256:' + fingerprint([workspace, dataset, dax])],
      rows: rows.map(row => names.map(name => (row as Record<string, unknown> | null)?.['[' + name + ']'])) };
  });
  await collect('Databricks SQL', async () => {
    if (!sql) return;
    const result = await sql.runPowerBI(await paritySql(), [], columns, 3);
    if (result.status !== 'complete' || !result.rows || !result.statementId) throw new Error('SQL incompleto.');
    return { modo: 'API', rows: result.rows, execucoes: [result.statementId] };
  });
  await collect('Genie Code', async () => {
    if (!codeEvidence) return;
    const capture = JSON.parse(await readFile(codeEvidence, 'utf8'));
    if (capture?.fixture !== contract.id || typeof capture.referenciaRascunho !== 'string' ||
        !capture.referenciaRascunho.trim() || !Array.isArray(capture.recortes)) throw new Error('Captura incompatível.');
    return { modo: 'Captura manual', rows: capture.recortes,
      execucoes: [createHash('sha256').update(capture.referenciaRascunho).digest('hex')] };
  });
  await collect('Genie Agent', async () => {
    const host = env.FABRICA_PILOTO_SQL_HOST?.trim().replace(/\/$/, '');
    const space = env.FABRICA_GENIE_AGENT_ID?.trim();
    const token = env.FABRICA_GENIE_TOKEN?.trim() || env.FABRICA_PILOTO_SQL_TOKEN?.trim();
    if (!host || !space || !token) return;
    const rows = [];
    for (const period of periods) {
      try {
        const result = await queryGeniePayment({ host, space, token }, period);
        rows.push(result.row);
        evidenceGenie.push({ mensagem: result.evidence, sqlSha256: result.sqlSha256 });
      } catch {
        pending['Genie Agent'] = 'Um ou mais recortes ficaram sem resultado SQL comparável.';
      }
    }
    return { modo: 'API', rows, execucoes: evidenceGenie.map(entry => entry.mensagem) };
  });
  const matrix = paymentParity(observed);
  await saveLocalJson(join(directory, 'matriz-paridade-genie.json'), { ...matrix, pendencias: pending, evidenciasGenie: evidenceGenie });
  console.log(JSON.stringify({ estado: matrix.estado, arquivo: 'matriz-paridade-genie.json' }));
  if (matrix.estado !== 'Coincide') process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [output, codeEvidence, ...extra] = process.argv.slice(2);
  if (!output || extra.length) {
    console.error('Use npm run verify:genie -- /pasta-privada/saida [/pasta-privada/captura-genie-code.json].');
    process.exitCode = 2;
  } else {
    try {
      await run(output, codeEvidence);
    } catch {
      console.error('Não foi possível gravar a matriz. Use uma pasta local fora do Git.');
      process.exitCode = 2;
    }
  }
}
