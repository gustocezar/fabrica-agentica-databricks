import { useState } from 'react';
import { catalogAppearance, catalogCharts, catalogLayouts, type CatalogAppearance, type CatalogLayout } from '../../../shared/catalog-gallery.ts';
import type { CatalogComparisonRow, CatalogReportRow } from '../../../shared/payment-report.ts';

const layouts = Object.entries(catalogLayouts) as [CatalogLayout, (typeof catalogLayouts)[CatalogLayout]][];
const format = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const slides = ['Resumo', 'Gráfico', 'Dados'];

export function CatalogGallery({ rows, comparison, amountLabel, appearance, onAppearance }: {
  rows: CatalogReportRow[];
  comparison?: CatalogComparisonRow[];
  amountLabel: string;
  appearance: CatalogAppearance;
  onAppearance: (appearance: CatalogAppearance) => void;
}) {
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState('size');
  const [slide, setSlide] = useState(0);
  const { layout, chart, metric } = appearance;
  const groups = comparison ?? rows.map((row) => ({ label: row.label, base: row, comparison: undefined, countChange: null, amountChange: null }));
  const visible = groups.map((group, index) => ({ group, index }))
    .filter(({ group }) => group.label.toLocaleLowerCase('pt-BR').includes(filter.trim().toLocaleLowerCase('pt-BR')))
    .sort((a, b) => sort === 'name' ? a.group.label.localeCompare(b.group.label, 'pt-BR')
      : (b.group.base?.count ?? 0) - (a.group.base?.count ?? 0));
  const maximum = Math.max(1, ...visible.flatMap(({ group }) =>
    [group.base, group.comparison].map((side) => Math.abs(Number(side?.[metric] ?? 0)))));
  const measure = metric === 'count' ? 'Quantidade' : amountLabel;
  const update = (next: Partial<CatalogAppearance>) => onAppearance(catalogAppearance({ ...appearance, ...next }));
  const move = (step: number) => setSlide((current) => Math.max(0, Math.min(slides.length - 1, current + step)));
  const name = comparison ? 'Base' : measure;
  const value = (side?: CatalogReportRow, key = metric) => side ? format.format(Number(side[key])) : '—';
  const leading = visible[0]?.group;
  return (
    <section className="catalog-gallery" aria-label="Galeria de layouts">
      <h3>Galeria de layouts</h3>
      <div className="catalog-layouts">
        {layouts.map(([id, item]) => (
          <button type="button" className="btn" key={id} aria-pressed={layout === id} onClick={() => { update({ layout: id }); setSlide(0); }}>
            <strong>{item.label}</strong>
            <span>{item.detail}</span>
            <small>{id === 'executive' ? visible.length + ' grupos'
              : id === 'analysis' ? leading?.label ?? 'Sem grupos' : 'Resumo · Gráfico · Dados'}</small>
          </button>
        ))}
      </div>
      <div className="row wrap">
        <label>Buscar grupo <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} /></label>
        <label>Métrica <select value={metric} onChange={(e) => update({ metric: e.target.value === 'amount' ? 'amount' : 'count' })}>
          <option value="count">Quantidade</option><option value="amount">{amountLabel}</option>
        </select></label>
        <label>Gráfico <select value={chart} onChange={(e) => update({ chart: e.target.value === 'dots' ? 'dots' : 'bars' })}>
          {Object.entries(catalogCharts).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label>Ordenar por <select value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="size">Quantidade {comparison ? 'na base' : ''}</option><option value="name">Nome do grupo</option>
        </select></label>
      </div>
      {layout === 'presentation' && <nav className="row wrap" aria-label="Slides" onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          move(event.key === 'ArrowLeft' ? -1 : 1);
        }
      }}>
        <button type="button" className="btn" onClick={() => move(-1)} disabled={slide === 0}>Anterior</button>
        <span aria-live="polite">{slide + 1} / {slides.length} · {slides[slide]}</span>
        <button type="button" className="btn" onClick={() => move(1)} disabled={slide === slides.length - 1}>Próximo</button>
      </nav>}
      {visible.length === 0 ? <p role="status">Nenhum grupo corresponde à seleção.</p> : <>
        {(layout === 'executive' || (layout === 'presentation' && slide === 0)) && <dl className="catalog-layouts">
          <div><dt>Grupos visíveis</dt><dd>{format.format(visible.length)}</dd></div>
          <div><dt>{comparison ? 'Registros na base' : 'Registros nos grupos'}</dt>
            <dd>{visible.reduce((total, { group }) => total + BigInt(group.base?.count ?? 0), 0n).toLocaleString('pt-BR')}</dd></div>
          {comparison && <div><dt>Registros na comparação</dt>
            <dd>{visible.reduce((total, { group }) => total + BigInt(group.comparison?.count ?? 0), 0n).toLocaleString('pt-BR')}</dd></div>}
        </dl>}
        {(layout !== 'presentation' || slide === 1) && <section aria-label="Visualização por grupo">
          <h4>{measure} por grupo</h4>
          <p className="muted small">O gráfico usa a magnitude dos valores. Os rótulos mantêm o sinal.</p>
          <ul className="catalog-chart">
            {visible.map(({ group, index }) => <li key={index}>
              <strong>{group.label}</strong>
              {([[name, group.base], ...(comparison ? [['Comparação', group.comparison]] : [])] as [string, CatalogReportRow | undefined][]).map(([label, side], i) =>
                <div className="catalog-point-row" key={label}>
                  <span>{label}</span>
                  <div className="catalog-track" aria-hidden="true">
                    {side && <span className={chart} data-series={i}
                      style={{ '--position': (100 * Math.abs(Number(side[metric])) / maximum) + '%' } as React.CSSProperties} />}
                  </div>
                  <span>{value(side)}</span>
                </div>)}
            </li>)}
          </ul>
        </section>}
        {(layout === 'analysis' || (layout === 'presentation' && slide === 2)) && <section aria-label="Dados por grupo">
          {comparison && <p className="muted small">A variação usa o valor absoluto da base. Com base zero ou grupo omitido, fica indisponível.</p>}
          <div style={{ overflowX: 'auto' }}><table className="table">
            <caption>{comparison ? measure + ' e variação por grupo' : 'Totais por grupo'}</caption>
            <thead><tr><th scope="col">Grupo</th><th scope="col">{comparison ? 'Base' : 'Quantidade'}</th>
              <th scope="col">{comparison ? 'Comparação' : amountLabel}</th>{comparison && <th scope="col">Variação</th>}</tr></thead>
            <tbody>{visible.map(({ group, index }) => {
              const change = metric === 'count' ? group.countChange : group.amountChange;
              return <tr key={index}><th scope="row">{group.label}</th>
                <td>{value(group.base, comparison ? metric : 'count')}</td>
                <td>{comparison ? value(group.comparison) : value(group.base, 'amount')}</td>
                {comparison && <td>{change === null ? 'Indisponível' : format.format(change) + '%'}</td>}</tr>;
            })}</tbody>
          </table></div>
        </section>}
      </>}
    </section>
  );
}
