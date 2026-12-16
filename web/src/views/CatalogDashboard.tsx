import { useState } from 'react';
import type { CatalogComparisonRow, CatalogReportPeriod, CatalogReportRow, CatalogReportSpec } from '../../../shared/payment-report.ts';
import { CatalogComparison } from './CatalogComparison.tsx';

export function CatalogDashboard({ spec, rows, comparison, busy, updatedAt, refresh }: {
  spec: CatalogReportSpec;
  rows: CatalogReportRow[];
  comparison?: CatalogComparisonRow[];
  busy: boolean;
  updatedAt?: number;
  refresh: (range?: CatalogReportPeriod, comparison?: CatalogReportPeriod) => void;
}) {
  const [from, setFrom] = useState(spec.dateRange?.from ?? '');
  const [to, setTo] = useState(spec.dateRange?.to ?? '');
  const [compare, setCompare] = useState(!!spec.comparisonRange);
  const [compareFrom, setCompareFrom] = useState(spec.comparisonRange?.from ?? '');
  const [compareTo, setCompareTo] = useState(spec.comparisonRange?.to ?? '');
  const invalid = (Boolean(from || to || compare) && (!from || !to || from > to)) ||
    (compare && (!compareFrom || !compareTo || compareFrom > compareTo));
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<'size' | 'name'>('size');
  const visible = rows.filter((row) => row.label.toLocaleLowerCase('pt-BR').includes(filter.trim().toLocaleLowerCase('pt-BR')))
    .sort((a, b) => sort === 'size' ? b.count - a.count : a.label.localeCompare(b.label, 'pt-BR'));
  const maximum = Math.max(1, ...visible.map((row) => row.count));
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
      {comparison && spec.dateRange && spec.comparisonRange
        ? <CatalogComparison rows={comparison} base={spec.dateRange} comparison={spec.comparisonRange} amountLabel={spec.amount.label} />
        : <>
      <div className="form">
        <label>Buscar grupo <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
        <label>Ordenar por <select value={sort} onChange={(e) => setSort(e.target.value === 'name' ? 'name' : 'size')}>
          <option value="size">Quantidade</option><option value="name">Nome do grupo</option>
        </select></label>
      </div>
      <p role="status">{visible.length} grupos · {visible.reduce((sum, row) => sum + row.count, 0).toLocaleString('pt-BR')} registros</p>
      <ul>{visible.map((row, index) => (
        <li key={index}>{row.label} <meter value={row.count} max={maximum} aria-label={row.label + ' · quantidade'} /></li>
      ))}</ul>
      {visible.length > 0 && <div style={{ overflowX: 'auto' }}><table className="table">
        <thead><tr><th>{spec.dimension.label}</th><th>Quantidade</th><th>{spec.amount.label}</th></tr></thead>
        <tbody>{visible.map((row, index) => <tr key={index}>
          <td>{row.label}</td><td>{row.count.toLocaleString('pt-BR')}</td><td>{row.amount.replace('.', ',')}</td>
        </tr>)}</tbody>
      </table></div>}
        </>}
    </section>
  );
}
