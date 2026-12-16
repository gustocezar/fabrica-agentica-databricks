import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { PAYMENT_SQL_SAMPLES } from '../shared/types.ts';
import type { PaymentReportRequest, PaymentReportRevision, PaymentReportSpec } from '../shared/payment-report.ts';
import { kvGet, kvPut, kvReplace } from './db.ts';
import { checkPaymentSample, paymentInputDigest } from './payment-check.ts';
import { createPaymentSql } from './payment-sql.ts';
import { renderPaymentReport } from './payment-report-html.ts';

const ns = 'payment-reports';
const base = '/api/payment-reports';
type Sql = ReturnType<typeof createPaymentSql>;
type Route = (method: string, path: string, fn: (req: IncomingMessage, res: ServerResponse, params: string[]) => void | Promise<void>) => void;
type Helpers = {
  json: (res: ServerResponse, status: number, value: unknown) => void;
  readBody: <T>(req: IncomingMessage, limit?: number) => Promise<T>;
  HttpError: new (status: number, message: string) => Error;
};

export function interpretPaymentReport(prompt: string, source: PaymentReportSpec['source'], sql?: Sql): PaymentReportSpec | string {
  const text = prompt.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  if (/\b(?:producao|clientes reais|dados reais|cpf|cnpj|[a-z_]\w*\.[a-z_]\w*\.[a-z_]\w*)\b/.test(text)) {
    return 'Fonte fora do piloto. Use somente os lotes sintéticos de pagamentos.';
  }
  if (/\b(?:ontem|hoje|semana|mes|trimestre|ano|\d{4}|periodo|mensal|diario|semanal)\b/.test(text)) {
    return 'Os lotes sintéticos não têm datas. Reformule o pedido como uma comparação por cenário.';
  }
  if (!/\b(?:pagamentos?|lotes?|reconciliacao)\b/.test(text) ||
      /\b(?:receita|margem|lucro|atraso|regiao|clientes?|inadimplencia|fraude|previsao)\b/.test(text)) {
    return 'Indique uma análise de pagamentos por lote, como totais, duplicatas, ausências ou valores divergentes.';
  }

  const matches = {
    saudavel: /\b(?:saudavel|conforme|normal)\b/.test(text),
    duplicata: /\bduplica\w*/.test(text),
    compensado: /\bcompensad\w*|(?:total|totais) (?:igual|iguais|bate|batem|confere|conferem|correto)|(?:mesmo|igual) total|total (?:que bate|e igual)/.test(text),
    chave_extra: /\b(?:inesperad\w*|chaves? extras?)\b/.test(text),
    vazio: /\b(?:vazios?|sem recebimentos?)\b/.test(text),
  };
  const focus = matches.compensado ? 'equal-totals' : 'all';
  const all = /\b(?:todos|todas|geral|panorama|visao completa)\b/.test(text) ||
    (focus === 'equal-totals' && /\blotes\b/.test(text) && /\bdestaqu\w*\b/.test(text) &&
      !/\b(?:apenas|somente|so)\b/.test(text));
  const selected = PAYMENT_SQL_SAMPLES.filter((sample) => matches[sample]);
  if (source === 'warehouse' && !sql) return 'Configure o warehouse de desenvolvimento antes de escolher Databricks SQL.';
  const samples = !all && selected.length ? selected : [...PAYMENT_SQL_SAMPLES];
  return {
    title: focus === 'equal-totals' ? 'Pagamentos com totais iguais' : 'Reconciliação de pagamentos',
    period: 'Captura dos cenários sintéticos, sem período de calendário',
    samples, focus, metrics: ['expected', 'received', 'differences'],
    grouping: 'batch', chart: 'grouped-bars', filters: ['batch', 'decision'], source,
    ...(source === 'warehouse' && sql ? { warehouse: sql.target, queryDigest: sql.reportDigest(samples) } : {}),
  };
}

function digest(spec: PaymentReportSpec): string {
  return createHash('sha256').update(JSON.stringify([spec, spec.samples.map(paymentInputDigest)])).digest('hex');
}

export function registerPaymentReports(route: Route, { json, readBody, HttpError }: Helpers, sql: Sql = createPaymentSql()) {
  const conflict = () => new HttpError(409, 'O relatório mudou. Confira a revisão atual.');
  const read = (id: string) => {
    const value = kvGet<PaymentReportRequest>(ns, id);
    if (!value) throw new HttpError(404, 'Relatório não encontrado.');
    return value;
  };
  const current = (id: string, input: { version?: number; digest?: string }) => {
    const record = read(id);
    const revision = record.revisions.at(-1)!;
    if (revision.version !== input.version || revision.digest !== input.digest || digest(revision.spec) !== revision.digest) throw conflict();
    return { record, revision };
  };
  const update = (record: PaymentReportRequest, revisions: PaymentReportRevision[]) => {
    const next = { ...record, revisions };
    if (!kvReplace(ns, record.id, record, next)) throw conflict();
    return next;
  };
  const replace = (record: PaymentReportRequest, revision: PaymentReportRevision) => update(record, [...record.revisions.slice(0, -1), revision]);

  route('GET', base + '/config', (_req, res) => json(res, 200, { warehouse: sql?.target ?? null }));
  route('GET', base + '/:id', (_req, res, [id]) => json(res, 200, read(id)));
  route('POST', base + '/plan', async (req, res) => {
    const input = await readBody<{ id?: string; version?: number; digest?: string; prompt?: unknown; source?: unknown }>(req, 8192);
    const { prompt, source } = input;
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 1600 || (source !== 'synthetic' && source !== 'warehouse')) {
      throw new HttpError(400, 'Informe um pedido e escolha uma fonte.');
    }
    const record = input.id ? current(input.id, input).record : { id: randomUUID(), revisions: [] };
    const execution = record.revisions.at(-1)?.execution;
    if (execution?.state === 'sending' || execution?.state === 'pending') {
      throw new HttpError(409, 'Consulte o resultado da execução atual antes de criar outra revisão.');
    }
    const spec = interpretPaymentReport(prompt, source, sql);
    if (typeof spec === 'string') throw new HttpError(422, spec);
    const revision = { version: record.revisions.length + 1, digest: digest(spec), spec, prompt: prompt.trim() };
    const revisions = [...record.revisions, revision];
    if (input.id) return json(res, 201, update(record, revisions));
    const created = { ...record, revisions };
    kvPut(ns, created.id, created);
    json(res, 201, created);
  });

  route('POST', base + '/:id/run', async (req, res, [id]) => {
    const input = await readBody<{ version?: number; digest?: string }>(req, 1024);
    let { record, revision } = current(id, input);
    const previous = revision.execution;
    if (previous?.state === 'verified' || previous?.state === 'blocked') return json(res, 200, record);
    if (previous?.state === 'sending') {
      if (Date.now() - previous.startedAt < 30_000) return json(res, 200, record);
      return json(res, 200, replace(record, { ...revision, execution: { ...previous, state: 'blocked',
        detail: 'O envio ficou sem confirmação. Confira o histórico do warehouse antes de criar uma nova revisão.' } }));
    }
    const { spec } = revision;
    if (spec.source === 'warehouse' && (!sql || spec.queryDigest !== sql.reportDigest(spec.samples) ||
        spec.warehouse?.host !== sql.target.host || spec.warehouse?.warehouseId !== sql.target.warehouseId)) throw conflict();

    const startedAt = previous?.startedAt ?? Date.now();
    const entries = spec.samples.map((sample) => ({ sample, evidence: checkPaymentSample(sample, revision.version, id) }));
    if (!previous && spec.source === 'warehouse') {
      revision = { ...revision, authorizedAt: startedAt, execution: { state: 'sending', startedAt } };
      record = replace(record, revision);
    }
    const result = spec.source === 'warehouse' ? await sql!.checkReport(entries, previous?.statementId) : undefined;
    if (result) {
      ({ record, revision } = current(id, input));
      if (revision.execution?.state === 'verified' || revision.execution?.state === 'blocked') return json(res, 200, record);
    }
    if (result && result.status !== 'coincide') {
      const state = result.status === 'pendente' ? 'pending' : 'blocked';
      return json(res, 200, replace(record, { ...revision, execution: { state, startedAt, statementId: result.statementId,
        detail: result.detail ?? 'A consulta aguarda conclusão no warehouse.' } }));
    }
    const batches = entries.map(({ sample, evidence }) => {
      const data = evidence.reconciliation!;
      return { sample, verdict: evidence.verdict === 'conforme' ? 'conforme' as const : 'bloqueado' as const,
        expectedCents: data.expectedTotalCents, receivedCents: data.observedTotalCents,
        rows: data.rows.map(({ key, expectedCents, observedCents, reason }) => ({ key, expectedCents, observedCents, reason })) };
    });
    json(res, 200, replace(record, { ...revision, authorizedAt: revision.authorizedAt ?? startedAt,
      execution: { state: 'verified', startedAt, checkedAt: Date.now(), statementId: result?.statementId, batches } }));
  });

  for (const action of ['preview', 'export'] as const) {
    route('POST', base + '/:id/' + action, async (req, res, [id]) => {
      const input = await readBody<{ version?: number; digest?: string }>(req, 1024);
      const { record, revision } = current(id, input);
      if (revision.execution?.state !== 'verified' || !revision.execution.batches) {
        throw new HttpError(409, 'Aguarde uma execução verificada para gerar o HTML.');
      }
      const html = renderPaymentReport(revision);
      if (action === 'export' && !revision.exportedAt) replace(record, { ...revision, exportedAt: Date.now() });
      json(res, 200, { html });
    });
  }
}
