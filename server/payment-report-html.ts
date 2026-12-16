import { catalogAppearance, catalogCharts, catalogLayouts, type CatalogAppearance } from '../shared/catalog-gallery.ts';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PAYMENT_SAMPLES } from '../shared/types.ts';
import type { PaymentReportRevision } from '../shared/payment-report.ts';

const template = readFileSync(new URL('./payment-report.html', import.meta.url), 'utf8');
const script = template.match(/<script>([\s\S]+)<\/script>/)![1];
const hash = createHash('sha256').update(script).digest('base64');

export function renderPaymentReport(revision: PaymentReportRevision, appearance?: Partial<CatalogAppearance>): string {
  const { spec, execution } = revision;
  const common = {
    title: spec.title, period: spec.period, version: revision.version, digest: revision.digest,
    extractedAt: execution?.checkedAt, statementId: execution?.statementId, truncated: false,
  };
  const data = spec.source === 'catalog' ? {
    ...common, catalog: true, appearance: catalogAppearance(appearance), layouts: catalogLayouts, charts: catalogCharts, source: spec.table, dimension: spec.dimension.label, amount: spec.amount.label,
    warehouse: spec.warehouse.warehouseId, minimumGroup: spec.minimumGroup, groups: execution?.groups, comparison: execution?.comparison, comparisonRange: spec.comparisonRange,
  } : {
    ...common,
    source: spec.warehouse ? 'Databricks SQL · warehouse ' + spec.warehouse.warehouseId : 'Lotes sintéticos · pagamentos-v1',
    queryDigest: spec.queryDigest, samples: spec.samples,
    batches: execution?.batches?.map((batch) => ({ ...batch, label: PAYMENT_SAMPLES[batch.sample] })),
  };
  return template.replace('__SCRIPT_HASH__', () => hash)
    .replace('__REPORT_DATA__', () => JSON.stringify(data).replace(/</g, '\\u003c'));
}
