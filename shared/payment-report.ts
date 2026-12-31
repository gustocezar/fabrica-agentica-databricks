import type { PaymentReconciliationRow, PaymentSqlSample, PaymentSqlTarget } from './types.ts';

export type ReportSource = 'synthetic' | 'warehouse' | 'catalog';

export interface PaymentReportSpec {
  title: string;
  period: string;
  samples: PaymentSqlSample[];
  focus: 'all' | 'equal-totals';
  metrics: ['expected', 'received', 'differences'];
  grouping: 'batch';
  chart: 'grouped-bars';
  filters: ['batch', 'decision'];
  source: Exclude<ReportSource, 'catalog'>;
  warehouse?: PaymentSqlTarget;
  queryDigest?: string;
}

export interface PaymentReportBatch {
  sample: PaymentSqlSample;
  verdict: 'conforme' | 'bloqueado';
  expectedCents: number;
  receivedCents: number;
  rows: Pick<PaymentReconciliationRow, 'key' | 'expectedCents' | 'observedCents' | 'reason'>[];
}

export interface CatalogReportPeriod {
  from: string;
  to: string;
}

export interface CatalogReportSpec {
  source: 'catalog';
  title: string;
  period: string;
  table: string;
  dimension: { column: string; label: string };
  amount: { column: string; label: string };
  minimumGroup: number;
  dateKey?: { column: string; label: string };
  dateRange?: CatalogReportPeriod;
  comparisonRange?: CatalogReportPeriod;
  warehouse: PaymentSqlTarget;
}

export interface CatalogReportRow {
  label: string;
  count: number;
  amount: string;
}

export interface CatalogComparisonRow {
  label: string;
  base?: CatalogReportRow;
  comparison?: CatalogReportRow;
  countChange: number | null;
  amountChange: number | null;
}

export interface PaymentReportRevision {
  version: number;
  digest: string;
  prompt: string;
  intentDigest?: string;
  approvedIntent?: string;
  spec: PaymentReportSpec | CatalogReportSpec;
  authorizedAt?: number;
  execution?: {
    state: 'sending' | 'pending' | 'verified' | 'blocked';
    startedAt: number;
    checkedAt?: number;
    statementId?: string;
    resultDigest?: string;
    detail?: string;
    batches?: PaymentReportBatch[];
    groups?: CatalogReportRow[];
    comparison?: CatalogComparisonRow[];
  };
  exportedAt?: number;
  documentedAt?: number;
}

export interface PaymentReportRequest {
  id: string;
  revisions: PaymentReportRevision[];
}

export interface PaymentReportDelivery {
  version: 1;
  reportId: string;
  revision: number;
  intent: { digest: string; title: string; source: ReportSource; period: string; comparison?: CatalogReportPeriod };
  evidence: {
    authorization: 'intenção vinculada' | 'revisão legada';
    authorizedAt: number;
    checkedAt: number;
    statementId?: string;
    resultDigest: string;
  };
}
