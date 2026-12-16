import { useState } from 'react';
import type { CatalogComparisonRow, CatalogReportPeriod } from '../../../shared/payment-report.ts';

const format = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const rangeLabel = ({ from, to }: CatalogReportPeriod) => from + ' a ' + to;

export function CatalogComparison({ rows, base, comparison, amountLabel }: {
  rows: CatalogComparisonRow[];
  base: CatalogReportPeriod;
  comparison: CatalogReportPeriod;
  amountLabel: string;
}) {
  const [filter, setFilter] = useState('');
  const [metric, setMetric] = useState<'count' | 'amount'>('count');
  const visible = rows.filter((row) => row.label.toLocaleLowerCase('pt-BR').includes(filter.trim().toLocaleLowerCase('pt-BR')));
  const maximum = Math.max(1, ...rows.flatMap((row) =>
    [row.base, row.comparison].map((value) => Math.abs(Number(value?.[metric] ?? 0)))));
  const measure = metric === 'count' ? 'Quantidade' : amountLabel;
  return (
    <section aria-label="Comparação entre períodos">
      <h3>Comparação entre períodos</h3>
      <p>Base · {rangeLabel(base)}<br />Comparação · {rangeLabel(comparison)}</p>
      <div className="row wrap">
        <label>Buscar grupo <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
        <label>Métrica <select value={metric} onChange={(e) => setMetric(e.target.value === 'amount' ? 'amount' : 'count')}>
          <option value="count">Quantidade</option>
          <option value="amount">{amountLabel}</option>
        </select></label>
      </div>
      <p className="muted small">As barras mostram a magnitude. A variação divide a diferença pelo valor absoluto da base. Sem base, com base zero ou com grupo omitido, a variação fica indisponível.</p>
      {visible.length === 0 ? <p role="status">Nenhum grupo corresponde à seleção.</p> : (
        <div style={{ overflowX: 'auto' }}><table className="table">
          <caption>{measure} por grupo</caption>
          <thead><tr><th scope="col">Grupo</th><th scope="col">Base</th><th scope="col">Comparação</th><th scope="col">Variação</th></tr></thead>
          <tbody>{visible.map((row) => {
            const change = metric === 'count' ? row.countChange : row.amountChange;
            return <tr key={rows.indexOf(row)}><th scope="row">{row.label}</th>
              {([['Base', row.base], ['Comparação', row.comparison]] as const).map(([label, value]) =>
                <td key={label}>{value ? <>
                  <meter value={Math.abs(Number(value[metric]))} max={maximum} aria-label={row.label + ' · ' + label} />
                  {' '}{format.format(Number(value[metric]))}
                </> : '—'}</td>)}
              <td>{change === null ? 'Indisponível' : format.format(change) + '%'}</td>
            </tr>;
          })}</tbody>
        </table></div>
      )}
    </section>
  );
}
