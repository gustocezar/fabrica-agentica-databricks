import { useState } from 'react';
import type { CatalogComparisonRow, CatalogReportPeriod, CatalogReportRow, CatalogReportSpec } from '../../../shared/payment-report.ts';
import { CatalogGallery } from './CatalogGallery.tsx';
import type { CatalogAppearance, CatalogFocus } from '../../../shared/catalog-gallery.ts';

export function CatalogDashboard({ spec, focus, rows, comparison, busy, updatedAt, refresh, appearance, onAppearance, source }: {
  spec: CatalogReportSpec;
  focus: CatalogFocus;
  rows: CatalogReportRow[];
  comparison?: CatalogComparisonRow[];
  busy: boolean;
  updatedAt?: number;
  source?: { statement?: string; revision?: string };
  appearance: CatalogAppearance;
  onAppearance: (value: CatalogAppearance) => void;
  refresh: (range?: CatalogReportPeriod, comparison?: CatalogReportPeriod) => void;
}) {
  const [from, setFrom] = useState(spec.dateRange?.from ?? '');
  const [to, setTo] = useState(spec.dateRange?.to ?? '');
  const [compare, setCompare] = useState(!!spec.comparisonRange);
  const [compareFrom, setCompareFrom] = useState(spec.comparisonRange?.from ?? '');
  const [compareTo, setCompareTo] = useState(spec.comparisonRange?.to ?? '');
  const invalid = (Boolean(from || to || compare) && (!from || !to || from > to)) ||
    (compare && (!compareFrom || !compareTo || compareFrom > compareTo));
  return (
    <section aria-label="Dashboard Unity Catalog">
      <h3>Dashboard interativo</h3>
      {updatedAt && <p className="muted small">Última atualização · {new Date(updatedAt).toLocaleString('pt-BR')}</p>}
      <div className="form">
        {spec.dateKey && <fieldset disabled={busy}>
          <legend>{spec.dateKey.label}</legend>
          <div className="row wrap">
            <label>Data inicial <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>Data final <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
            {(from || to) && <button type="button" className="btn ghost" onClick={() => { setFrom(''); setTo(''); }}>Limpar período</button>}
          </div>
          <label><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> Comparar com outro período</label>
          {compare && <div className="row wrap">
            <label>Início da comparação <input type="date" value={compareFrom} max={compareTo || undefined} onChange={(e) => setCompareFrom(e.target.value)} /></label>
            <label>Fim da comparação <input type="date" value={compareTo} min={compareFrom || undefined} onChange={(e) => setCompareTo(e.target.value)} /></label>
          </div>}
          {invalid && <p role="status">Informe as duas datas em ordem.</p>}
        </fieldset>}
        <div className="row wrap">
          <button type="button" className="btn primary" disabled={busy || invalid}
            onClick={() => refresh(from && to ? { from, to } : undefined, compare ? { from: compareFrom, to: compareTo } : undefined)}>Atualizar dados</button>
          <span className="muted small">Autoriza uma nova consulta ao warehouse com as datas selecionadas.</span>
        </div>
      </div>
      <CatalogGallery focus={focus} source={{ object: spec.table, ...source, period: spec.period }}
        periodLabels={spec.comparisonRange ? [spec.period, spec.comparisonRange.from + ' a ' + spec.comparisonRange.to] : undefined} rows={rows} comparison={comparison} amountLabel={spec.amount.label} appearance={appearance} onAppearance={onAppearance} />
    </section>
  );
}
