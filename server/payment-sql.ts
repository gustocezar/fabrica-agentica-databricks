import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PAYMENT_SQL_SAMPLES, type PaymentEvidence, type PaymentSqlComparison, type PaymentSqlSample, type PaymentSqlTarget } from '../shared/types.ts';

const endpoint = '/api/2.0/sql/statements';
const columns = ['lote', 'pagamento_id', 'ocorrencias', 'esperado_centavos', 'recebido_centavos', 'motivo', 'decisao_lote'];
type Outcome = Pick<PaymentSqlComparison, 'status' | 'statementId' | 'detail'>;

interface StatementResponse {
  statement_id?: string;
  status?: { state?: string };
  manifest?: { format?: string; truncated?: boolean; total_chunk_count?: number; total_row_count?: number; schema?: { columns?: { name?: string }[] } };
  result?: { data_array?: unknown[]; next_chunk_index?: number; next_chunk_internal_link?: string; external_links?: unknown[] };
}

export function isPaymentSqlSample(sample: string): sample is PaymentSqlSample {
  return PAYMENT_SQL_SAMPLES.some((value) => value === sample);
}

function expectedRows(sample: PaymentSqlSample, evidence: PaymentEvidence) {
  return evidence.reconciliation?.rows.map((row) => [
    sample, row.key, String(row.lines.length),
    row.expectedCents === null ? null : String(row.expectedCents),
    row.observedCents === null ? null : String(row.observedCents),
    row.reason, evidence.verdict,
  ]);
}

function resultOutcome(response: StatementResponse, expected: unknown[] | undefined): Outcome {
  const statementId = response?.statement_id;
  if (typeof statementId !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(statementId)) {
    return { status: 'indisponivel', detail: 'O Databricks não confirmou o identificador da consulta.' };
  }
  const state = response.status?.state;
  if (state === 'PENDING' || state === 'RUNNING') return { status: 'pendente', statementId };
  if (state !== 'SUCCEEDED') return { status: 'indisponivel', statementId, detail: 'O warehouse não concluiu a consulta.' };
  const { manifest, result } = response;
  const rows = result?.data_array;
  const names = manifest?.schema?.columns;
  if (manifest?.format !== 'JSON_ARRAY' || manifest.truncated !== false || manifest.total_chunk_count !== 1 ||
      result?.next_chunk_index != null || result?.next_chunk_internal_link || result?.external_links?.length ||
      !Array.isArray(names) || names.length !== columns.length || !columns.every((name, index) => names[index]?.name === name) ||
      !Array.isArray(rows) || rows.length !== manifest.total_row_count ||
      !rows.every((row) => Array.isArray(row) && row.length === columns.length && row.every((value) => value === null || typeof value === 'string'))) {
    return { status: 'indisponivel', statementId, detail: 'O Databricks retornou um resultado incompleto ou incompatível.' };
  }
  const stableRows = (value: unknown[]) => value.map((row) => JSON.stringify(row)).sort();
  const equal = expected && JSON.stringify(stableRows(rows)) === JSON.stringify(stableRows(expected));
  return equal
    ? { status: 'coincide', statementId }
    : { status: 'diverge', statementId, detail: 'A quantidade de linhas ou o resultado por pagamento diverge da evidência local.' };
}

export function createPaymentSql(env: NodeJS.ProcessEnv = process.env, transport = fetch) {
  const host = env.FABRICA_PILOTO_SQL_HOST?.trim().replace(/\/$/, '');
  const warehouseId = env.FABRICA_PILOTO_SQL_WAREHOUSE?.trim();
  const token = env.FABRICA_PILOTO_SQL_TOKEN?.trim();
  if (!host || !/^https:\/\/[a-z0-9-]+\.cloud\.databricks\.com$/.test(host) ||
      !warehouseId || !/^[a-zA-Z0-9_-]{1,64}$/.test(warehouseId) || !token) return undefined;
  const target: PaymentSqlTarget = { host, warehouseId };
  const example = readFileSync(new URL('../docs/exemplos/pagamentos.sql', import.meta.url), 'utf8');
  const query = `SELECT * FROM (\n${example.trim().replace(/;$/, '')}\n) AS pagamentos WHERE lote = :lote ORDER BY pagamento_id`;
  const queryDigest = createHash('sha256').update(query).digest('hex');

  type Parameter = { name: string; value: string; type: 'STRING' };
  async function execute(statement: string, parameters: Parameter[], expected: unknown[] | undefined, rowLimit: number, statementId?: string): Promise<Outcome> {
    const path = statementId ? `${endpoint}/${encodeURIComponent(statementId)}` : endpoint;
    try {
      const response = await transport(target.host + path, {
        method: statementId ? 'GET' : 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: statementId ? undefined : JSON.stringify({
          warehouse_id: target.warehouseId,
          statement,
          parameters,
          format: 'JSON_ARRAY',
          disposition: 'INLINE',
          wait_timeout: '15s',
          on_wait_timeout: 'CONTINUE',
          row_limit: rowLimit,
          byte_limit: 16384,
        }),
        signal: AbortSignal.timeout(22000),
        redirect: 'error',
      });
      if (!response.ok) {
        const detail = response.status === 401 || response.status === 403
          ? 'Confira o token OAuth e o acesso ao warehouse.'
          : `A consulta ao Databricks retornou HTTP ${response.status}.`;
        const retryStatus = [401, 403, 429].includes(response.status) || response.status >= 500;
        return { status: statementId && retryStatus ? 'pendente' : 'indisponivel', statementId, detail };
      }
      const result = await response.json() as StatementResponse;
      if (statementId && result?.statement_id !== statementId) {
        return { status: 'indisponivel', statementId, detail: 'O identificador retornado diverge da consulta registrada.' };
      }
      return resultOutcome(result, expected);
    } catch {
      return statementId
        ? { status: 'pendente', statementId, detail: 'Falha ao consultar o estado. Consulte novamente para recuperar o resultado.' }
        : { status: 'indisponivel', detail: 'O envio não foi confirmado. Consulte o histórico do warehouse antes de criar outra versão.' };
    }
  }

  function check(sample: PaymentSqlSample, evidence: PaymentEvidence, statementId?: string) {
    return execute(query, [{ name: 'lote', value: sample, type: 'STRING' }], expectedRows(sample, evidence), 10, statementId);
  }

  function reportQuery(samples: PaymentSqlSample[]) {
    const placeholders = samples.map((_, index) => ':lote' + index).join(', ');
    return `SELECT * FROM (\n${example.trim().replace(/;$/, '')}\n) AS pagamentos WHERE lote IN (${placeholders}) ORDER BY lote, pagamento_id`;
  }

  function reportDigest(samples: PaymentSqlSample[]) {
    return createHash('sha256').update(JSON.stringify([reportQuery(samples), samples])).digest('hex');
  }

  function checkReport(entries: { sample: PaymentSqlSample; evidence: PaymentEvidence }[], statementId?: string) {
    const samples = entries.map(({ sample }) => sample);
    const parameters = samples.map((value, index) => ({ name: 'lote' + index, value, type: 'STRING' as const }));
    const expected = entries.flatMap(({ sample, evidence }) => expectedRows(sample, evidence) ?? []);
    return execute(reportQuery(samples), parameters, expected, 25, statementId);
  }

  return { target, queryDigest, check, reportDigest, checkReport };
}
