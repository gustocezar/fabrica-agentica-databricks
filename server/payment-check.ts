import { createHash } from 'node:crypto';
import type { PaymentEvidence, PaymentPlanRevision, PaymentReconciliationRow, PaymentSqlSample } from '../shared/types.ts';

type Sample = PaymentPlanRevision['sample'];
type Payment = { pagamento_id: string; centavos: number };
interface SampleData {
  columns: readonly string[];
  rows: readonly Record<string, unknown>[];
}

export const PAYMENT_CONTRACT = 'pagamentos-v1';
const VERIFIER = 'conferencia-pagamentos-v1';
const requiredColumns = ['pagamento_id', 'centavos'] as const;
const expected = new Map([['A', 1200], ['B', 800]]);

function lot(...payments: [string, number][]): SampleData {
  return {
    columns: requiredColumns,
    rows: payments.map(([pagamento_id, centavos]) => ({ pagamento_id, centavos })),
  };
}

const fixtures: Record<Sample, SampleData | undefined> = {
  saudavel: lot(['A', 1200], ['B', 800]),
  duplicata: lot(['A', 1200], ['A', 1200], ['B', 800]),
  compensado: lot(['A', 1100], ['B', 900]),
  chave_extra: lot(['A', 1200], ['C', 800]),
  vazio: lot(),
  esquema_invalido: { columns: ['pagamento_id'], rows: [{ pagamento_id: 'A' }] },
  tipo_incompativel: {
    columns: requiredColumns,
    rows: [{ pagamento_id: 'A', centavos: '1200' }, { pagamento_id: 'B', centavos: 800 }],
  },
  coluna_opcional: {
    columns: [...requiredColumns, 'lote'],
    rows: [{ pagamento_id: 'A', centavos: 1200, lote: 'exemplo' }, { pagamento_id: 'B', centavos: 800 }],
  },
  indisponivel: undefined,
};

/** Entradas sintéticas já validadas pelo contrato dos cenários SQL. */
export function paymentSqlFixture(sample: PaymentSqlSample) {
  return {
    expected: [...expected],
    received: (fixtures[sample]!.rows as readonly Payment[]).map(({ pagamento_id, centavos }) => [pagamento_id, centavos] as const),
  };
}

export function paymentInputDigest(sample: Sample): string {
  const input = [PAYMENT_CONTRACT, requiredColumns, [...expected], sample, fixtures[sample] ?? null];
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}

function schemaIssues(input: SampleData): string[] {
  const missing = requiredColumns.filter((column) => !input.columns.includes(column));
  if (missing.length) return missing.map((column) => `Coluna obrigatória ausente (${column}).`);
  return input.rows.flatMap((row, index) => {
    const issues: string[] = [];
    if (typeof row.pagamento_id !== 'string' || !row.pagamento_id.trim()) issues.push(`Linha ${index + 1} sem identificador válido.`);
    if (!Number.isSafeInteger(row.centavos)) issues.push(`Linha ${index + 1} sem valor inteiro em centavos.`);
    return issues;
  });
}

function reconcile(input: readonly Payment[]): NonNullable<PaymentEvidence['reconciliation']> {
  const observed = new Map<string, { cents: number; lines: number[] }>();
  for (const [index, row] of input.entries()) {
    const entry = observed.get(row.pagamento_id) ?? { cents: 0, lines: [] };
    entry.cents += row.centavos;
    entry.lines.push(index + 1);
    observed.set(row.pagamento_id, entry);
  }
  const keys = new Set([...expected.keys(), ...observed.keys()]);
  const rows: PaymentReconciliationRow[] = [];
  for (const key of keys) {
    const target = expected.get(key);
    const actual = observed.get(key);
    let reason: PaymentReconciliationRow['reason'] = 'ok';
    if (target === undefined) reason = 'inesperado';
    else if (!actual) reason = 'ausente';
    else if (actual.lines.length > 1) reason = 'duplicado';
    else if (actual.cents !== target) reason = 'valor_divergente';
    rows.push({
      key,
      lines: actual?.lines ?? [],
      expectedCents: target ?? null,
      observedCents: actual?.cents ?? null,
      reason,
    });
  }
  return {
    expectedTotalCents: [...expected.values()].reduce((sum, cents) => sum + cents, 0),
    observedTotalCents: input.reduce((sum, row) => sum + row.centavos, 0),
    rows,
  };
}

export function checkPaymentSample(sample: Sample, revision: number, attemptId: string): PaymentEvidence {
  const metadata = { revision, attemptId, verifier: VERIFIER, inputDigest: paymentInputDigest(sample), checkedAt: Date.now() };
  const input = fixtures[sample];
  if (!input) {
    return {
      ...metadata,
      verdict: 'indisponivel',
      schema: { status: 'indisponivel', issues: ['A entrada do lote está indisponível.'] },
    };
  }
  const issues = schemaIssues(input);
  if (issues.length) return { ...metadata, verdict: 'bloqueado', schema: { status: 'incompativel', issues } };
  // schemaIssues já conferiu os campos obrigatórios em todas as linhas lidas.
  const reconciliation = reconcile(input.rows as readonly Payment[]);
  return {
    ...metadata,
    verdict: reconciliation.rows.every((row) => row.reason === 'ok') ? 'conforme' : 'bloqueado',
    schema: { status: 'compativel', issues: [] },
    reconciliation,
  };
}
