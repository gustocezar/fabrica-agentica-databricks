import { useState } from 'react';
import type { CatalogReportRow, CatalogReportSpec } from '../../../shared/payment-report.ts';

export function CatalogDashboard({ spec, rows }: { spec: CatalogReportSpec; rows: CatalogReportRow[] }) {
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<'size' | 'name'>('size');
  const visible = rows.filter((row) => row.label.toLocaleLowerCase('pt-BR').includes(filter.trim().toLocaleLowerCase('pt-BR')))
    .sort((a, b) => sort === 'size' ? b.count - a.count : a.label.localeCompare(b.label, 'pt-BR'));
  const maximum = Math.max(1, ...visible.map((row) => row.count));
  return (
    <section aria-label="Dashboard Unity Catalog">
      <h3>Dashboard interativo</h3>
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
    </section>
  );
}
