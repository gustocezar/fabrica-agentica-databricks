import type { PaymentReconciliationRow, PaymentSqlSample, PaymentSqlTarget } from './types.ts';

export type ReportSource = 'synthetic' | 'warehouse';

export interface PaymentReportSpec {
  title: string;
  period: string;
  samples: PaymentSqlSample[];
  focus: 'all' | 'equal-totals';
  metrics: ['expected', 'received', 'differences'];
  grouping: 'batch';
  chart: 'grouped-bars';
  filters: ['batch', 'decision'];
  source: ReportSource;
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

export interface PaymentReportRevision {
  version: number;
  digest: string;
  prompt: string;
  spec: PaymentReportSpec;
  authorizedAt?: number;
  execution?: {
    state: 'sending' | 'pending' | 'verified' | 'blocked';
    startedAt: number;
    checkedAt?: number;
    statementId?: string;
    detail?: string;
    batches?: PaymentReportBatch[];
  };
  exportedAt?: number;
}

export interface PaymentReportRequest {
  id: string;
  revisions: PaymentReportRevision[];
}
