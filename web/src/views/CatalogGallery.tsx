import './catalog-gallery.css';

import { useCallback, useMemo, useState } from 'react';
import { catalogAppearance, catalogCharts, catalogLayouts, type CatalogAppearance, type CatalogFocus, type CatalogLayout } from '../../../shared/catalog-gallery.ts';
import type { CatalogComparisonRow, CatalogReportRow } from '../../../shared/payment-report.ts';
import { CatalogChart } from './CatalogChart.tsx';
import { CatalogPresentation } from './CatalogPresentation.tsx';

const format = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const chartType = { bars: 'bar', ranking: 'bar', dots: 'scatter', lines: 'line' } as const;
const previews: Record<CatalogLayout | 'claims', string> = {
  executive: 'kpis', analysis: 'bars', closing: 'delta', reconciliation: 'grid',
  lineage: 'flow', presentation: 'slides', claims: 'heatmap',
};
const topics = [
  { title: 'Decisão e comunicação', models: ['executive', 'presentation'] },
  { title: 'Operação e finanças', models: ['analysis', 'closing', 'claims'] },
  { title: 'Conferência e governança', models: ['reconciliation', 'lineage'] },
] satisfies { title: string; models: (CatalogLayout | 'claims')[] }[];
const slides = ['Resumo', 'Gráfico', 'Dados'];
const compact = (value: string | number) => {
  if (typeof value === 'number') return format.format(value);
  const [whole, fraction] = value.split('.');
  return /^-?\d+$/.test(whole) ? (whole.startsWith('-') && BigInt(whole) === 0n ? '-0' : BigInt(whole).toLocaleString('pt-BR')) +
    (fraction ? ',' + fraction : '') : value;
};

function decimalTotal(values: (string | number)[]) {
  const decimals = values.map(String);
  const scale = Math.max(0, ...decimals.map(value => value.split('.')[1]?.length ?? 0));
  const units = decimals.reduce((total, value) => {
    const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
    return total + (value.startsWith('-') ? -1n : 1n) * BigInt(whole + fraction.padEnd(scale, '0'));
  }, 0n);
  const sign = units < 0n ? '-' : '';
  const digits = (units < 0n ? -units : units).toString().padStart(scale + 1, '0');
  const fraction = scale ? digits.slice(-scale).replace(/0+$/, '') : '';
  return sign + (scale ? digits.slice(0, -scale) : digits) + (fraction ? '.' + fraction : '');
}

function difference(base: string | number, compared: string | number) {
  const start = String(base);
  return decimalTotal([compared, start.startsWith('-') ? start.slice(1) : '-' + start]);
}

export type GalleryData = {
  focus?: CatalogFocus;
  rows: CatalogReportRow[];
  comparison?: CatalogComparisonRow[];
  amountLabel: string;
  source?: { object?: string; statement?: string; baseline?: string; revision?: string; extractedAt?: number; period?: string; lineage?: string };
  periodLabels?: [string, string];
  amountOnly?: boolean;
};

export function CatalogGallery({ rows, comparison, amountLabel, appearance, onAppearance, source, periodLabels,
  amountOnly, focus = 'analysis' }: GalleryData & { appearance: CatalogAppearance; onAppearance: (appearance: CatalogAppearance) => void }) {
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState('');
  const [period, setPeriod] = useState('both');
  const [sort, setSort] = useState('size');
  const [slide, setSlide] = useState(0);
  const { chart } = appearance;
  const metric = amountOnly ? 'amount' : appearance.metric;
  const baseLabel = comparison ? periodLabels?.[0] ?? 'Base' : 'Dados';
  const comparisonLabel = periodLabels?.[1] ?? 'Comparação';
  const sides = useMemo(() => [
    ...(!comparison || period !== 'comparison' ? [{ key: 'base' as const, label: baseLabel }] : []),
    ...(comparison && period !== 'base' ? [{ key: 'comparison' as const, label: comparisonLabel }] : []),
  ], [period, comparison, baseLabel, comparisonLabel]);
  const groups: CatalogComparisonRow[] = useMemo(() => comparison ?? rows.map((row) => ({
    label: row.label, base: row, countChange: null, amountChange: null,
  })), [comparison, rows]);
  const visible = useMemo(() => groups.filter((group) => (!selected || selected === group.label) &&
    group.label.toLocaleLowerCase('pt-BR').includes(filter.trim().toLocaleLowerCase('pt-BR')))
    .sort((a, b) => sort === 'name' ? a.label.localeCompare(b.label, 'pt-BR')
      : Number(b.base?.[metric] ?? b.comparison?.[metric] ?? 0) - Number(a.base?.[metric] ?? a.comparison?.[metric] ?? 0)),
  [groups, selected, filter, sort, metric]);
  const paired = groups.some(group => group.base && group.comparison);
  const closingAvailable = Boolean(comparison && paired && !amountOnly);
  const layout = appearance.layout === 'closing' && !closingAvailable ? 'analysis' : appearance.layout;
  const recommended = focus === 'claims' || focus === 'closing' && !closingAvailable ? 'analysis' : focus;
  const showClosing = layout === 'closing';
  const closingGroups = showClosing && sides.length === 2
    ? visible.flatMap((group, index) => group.base && group.comparison ? [{
      label: group.label, index, base: group.base[metric], compared: group.comparison[metric],
      delta: difference(group.base[metric], group.comparison[metric]),
    }] : [])
    : [];
  const measure = metric === 'count' ? 'Quantidade' : amountLabel;
  const update = (next: Partial<CatalogAppearance>) => onAppearance(catalogAppearance({ ...appearance, ...next }));
  const move = (step: number) => setSlide((current) => Math.max(0, Math.min(slides.length - 1, current + step)));
  const pick = useCallback((index: number) => {
    const label = visible[index]?.label;
    if (label !== undefined) setSelected((value) => value === label ? '' : label);
  }, [visible]);
  const option = useMemo(() => {
    const horizontal = chart === 'ranking';
    const zoom = visible.length > 8;
    const category = {
      type: 'category', data: visible.map(({ label }) => label), inverse: horizontal,
      axisLine: { lineStyle: { color: '#a7b6cb' } }, axisTick: { show: false },
      axisLabel: { color: '#43546d', width: 92, overflow: 'truncate' },
    };
    const numeric = {
      type: 'value', axisLabel: { color: '#43546d', formatter: (value: number) => format.format(value) },
      splitLine: { lineStyle: { color: '#e0e8f3', type: 'dashed' } },
    };
    return {
      animationDuration: 420,
      aria: { enabled: true, label: { description: measure + ' por grupo. Use o seletor de grupo para filtrar pelo teclado.' } },
      tooltip: { trigger: 'axis', renderMode: 'richText', confine: true, backgroundColor: '#172c49',
        textStyle: { color: '#fff' }, borderWidth: 0, axisPointer: { type: chartType[chart] === 'bar' ? 'shadow' : 'line' },
        valueFormatter: (value: unknown) => typeof value === 'number' ? format.format(value) : 'Sem valor' },
      legend: { show: sides.length > 1, type: 'scroll', top: 0, textStyle: { color: '#354b68' } },
      grid: { top: sides.length > 1 ? 44 : 16, left: horizontal ? 104 : 60,
        right: horizontal && zoom ? 42 : 20, bottom: !horizontal && zoom ? 72 : 44 },
      xAxis: horizontal ? numeric : category,
      yAxis: horizontal ? category : numeric,
      dataZoom: zoom ? [{ type: 'slider', ...(horizontal
        ? { yAxisIndex: 0, right: 0, top: 46, bottom: 44, width: 18 }
        : { xAxisIndex: 0, bottom: 4, height: 20 }), startValue: 0, endValue: 7,
        showDetail: false, brushSelect: false, fillerColor: 'rgba(68,104,225,.18)' }] : [],
      color: ['#375bd2', '#087e76'],
      series: sides.map(({ key, label }) => ({
        name: label, type: chartType[chart], emphasis: { focus: 'series' },
        ...(chartType[chart] === 'bar' && { barMaxWidth: 34 }),
        ...(chart === 'lines' && { symbol: 'circle', symbolSize: 9, lineStyle: { width: 3 },
          areaStyle: sides.length === 1 ? { opacity: 0.16 } : undefined }),
        ...(chart === 'dots' && { symbolSize: 13 }),
        data: visible.map((row) => row[key] ? Number(row[key][metric]) : null),
      })),
    };
  }, [visible, metric, chart, measure, sides]);
  const closingOption = showClosing && closingGroups.length ? {
    animationDuration: 480,
    aria: { enabled: true, label: { description: 'Variação assinada por grupo. A tabela abaixo contém os valores exatos.' } },
    tooltip: { trigger: 'item', renderMode: 'richText', confine: true, valueFormatter: (value: unknown) => format.format(Number(value)) },
    grid: { left: 102, right: closingGroups.length > 8 ? 42 : 24, top: 18, bottom: 34 },
    xAxis: { type: 'value', axisLabel: { formatter: (value: number) => format.format(value) } },
    yAxis: { type: 'category', inverse: true, data: closingGroups.map(({ label }) => label),
      axisLabel: { width: 85, overflow: 'truncate' } },
    dataZoom: closingGroups.length > 8 ? [{ type: 'slider', yAxisIndex: 0, right: 0, width: 18,
      startValue: 0, endValue: 7, brushSelect: false }] : [],
    series: [{ type: 'bar', name: 'Variação', barMaxWidth: 28, data: closingGroups.map(({ delta }) => ({
      value: Number(delta), itemStyle: { color: delta.startsWith('-') ? '#bc4234' : '#087e76' },
    })) }],
  } : undefined;
  const showCards = layout === 'executive' || layout === 'reconciliation' || layout === 'analysis' || layout === 'presentation' && slide === 0;
  const showChart = !showClosing && layout !== 'lineage' && (layout !== 'presentation' || slide === 1);
  const showTable = layout === 'analysis' || layout === 'reconciliation' || layout === 'presentation' && slide === 2;
  const value = (row?: CatalogReportRow) => row ? compact(row[metric]) : '—';

  return (
    <section className="catalog-gallery" aria-label="Galeria de layouts">
      <div className="catalog-intro">
        <h3>Modelos de relatório</h3>
        <p>Para este pedido, experimente <strong>{catalogLayouts[recommended].label}</strong>.</p>
        {focus === 'claims' && <p>O pedido de sinistros exige dados aprovados de etapa e idade.</p>}
        {focus === 'closing' && !closingAvailable && <p>O fechamento exige grupos comparáveis nos dois períodos.</p>}
      </div>
      {topics.map(({ title, models }) => (
        <section className="catalog-shelf" key={title} aria-label={title}>
          <h4>{title}</h4>
          <div className="catalog-templates">
            {models.map(id => {
              const claims = id === 'claims';
              const item = claims ? { label: 'Operação de sinistros', detail: 'Requer etapa e idade da fila na fonte autorizada' } : catalogLayouts[id];
              const unavailable = claims || id === 'closing' && !closingAvailable;
              return <button type="button" className="catalog-template" key={id} aria-pressed={layout === id}
                disabled={unavailable} onClick={() => {
                  if (id !== 'claims') update({ layout: id, ...(id === 'closing' && { metric: 'amount' }) });
                  setSlide(0);
                }}>
                <span className="catalog-preview" data-shape={previews[id]} aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>
                <strong>{item.label}</strong>
                <span>{id === 'closing' && unavailable ? 'Requer grupos comparáveis nos dois períodos' : item.detail}</span>
              </button>;
            })}
          </div>
        </section>
      ))}
      <div className="row wrap catalog-controls">
        <label>Buscar grupo <input type="search" value={filter} onChange={(e) => { setSelected(''); setFilter(e.target.value); }} /></label>
        <label>Grupo <select value={selected} onChange={(e) => { setFilter(''); setSelected(e.target.value); }}>
          <option value="">Todos os grupos</option>
          {groups.map(({label}) => <option key={label}>{label}</option>)}
        </select></label>
        {comparison && <label>Período exibido <select value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="both">Ambos os períodos</option><option value="base">{baseLabel}</option><option value="comparison">{comparisonLabel}</option>
        </select></label>}
        {!amountOnly && <label>Métrica <select value={metric} onChange={(e) => update({ metric: e.target.value === 'amount' ? 'amount' : 'count' })}>
          <option value="count">Quantidade</option><option value="amount">{amountLabel}</option>
        </select></label>}
        {!showClosing && <label>Gráfico <select value={chart} onChange={(e) => update(catalogAppearance({ ...appearance, chart: e.target.value }))}>
          {Object.entries(catalogCharts).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>}
        <label>Ordenar por <select value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="size">Valor da métrica</option><option value="name">Nome do grupo</option>
        </select></label>
        {(selected || filter || period !== 'both') && <button type="button" className="btn" onClick={() => { setSelected(''); setFilter(''); setPeriod('both'); }}>Limpar filtros</button>}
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
      {layout === 'presentation' && slide === 0 && visible.length > 0 &&
        <CatalogPresentation key={metric + ':' + period + ':' + selected + ':' + filter}
          groups={period === 'comparison' ? visible.map(group => ({ ...group, base: group.comparison, countChange: null, amountChange: null })) : visible}
          compared={!!comparison && sides.length === 2} labels={[sides[0].label, comparisonLabel]}
          metric={metric} unit={measure} source={source} />}
      {visible.length === 0 ? <p role="status">Nenhum grupo corresponde à seleção.</p> : <>
        {showCards && <dl className="catalog-layouts" aria-label="Indicadores filtrados" aria-live="polite">
          <div><dt>Grupos visíveis</dt><dd>{visible.length}</dd></div>
          {sides.map(({key, label}) => {
            const side = visible.flatMap(group => group[key] ? [group[key]] : []);
            const detail = !side.length ? '—' : amountOnly ? value(side[0])
              : compact(decimalTotal(side.map((row) => row[metric])));
            return <div key={key}><dt>{measure} · {label}</dt><dd>{detail}</dd></div>;
          })}
        </dl>}
        {showClosing && <section className="catalog-chart-panel catalog-closing" aria-label="Contribuições para a variação">
          <h4>O que explica a variação</h4>
          {sides.length !== 2 ? <p role="status">Exiba ambos os períodos para calcular as contribuições.</p>
            : !closingGroups.length ? <p role="status">Nenhum grupo filtrado tem valor nos dois períodos.</p>
            : <>
              <p>Comparação de {measure} em {closingGroups.length} de {visible.length} grupos filtrados.
                {' '}Grupos sem valor em um dos períodos ficam fora dos subtotais.</p>
              <dl className="catalog-layouts" aria-label="Subtotais dos grupos comparáveis" aria-live="polite">
                <div><dt>{baseLabel}</dt><dd>{compact(decimalTotal(closingGroups.map(row => row.base)))}</dd></div>
                <div><dt>{comparisonLabel}</dt><dd>{compact(decimalTotal(closingGroups.map(row => row.compared)))}</dd></div>
                <div><dt>Variação líquida</dt><dd>{compact(decimalTotal(closingGroups.map(row => row.delta)))}</dd></div>
              </dl>
              {closingOption && <CatalogChart option={closingOption} onGroup={index => {
                const group = closingGroups[index];
                if (group) pick(group.index);
              }} />}
              <div className="catalog-table"><table className="table">
                <caption>Contribuições por grupo</caption>
                <thead><tr><th scope="col">Grupo</th><th scope="col">{baseLabel}</th><th scope="col">{comparisonLabel}</th>
                  <th scope="col">Variação</th></tr></thead>
                <tbody>{closingGroups.map(row => <tr key={row.index}>
                  <th scope="row"><button type="button" className="btn" onClick={() => pick(row.index)}>{row.label}</button></th>
                  <td>{compact(row.base)}</td><td>{compact(row.compared)}</td><td>{compact(row.delta)}</td>
                </tr>)}</tbody>
              </table></div>
            </>}
        </section>}
        {showChart && <section className="catalog-chart-panel" aria-label="Visualização por grupo">
          <h4>{measure} por grupo</h4>
          <p className="muted small">Clique no gráfico ou use o seletor de grupo para filtrar os outros visuais.{visible.length > 8 && ' Use o controle de zoom para explorar todos os grupos.'}</p>
          <CatalogChart option={option} onGroup={pick} />
        </section>}
        {showTable && <section aria-label="Dados por grupo">
          {layout === 'reconciliation' && !comparison && <p role="status">Selecione dois períodos para comparar.</p>}
          <div className="catalog-table"><table className="table">
            <caption>{measure} por grupo</caption>
            <thead><tr><th scope="col">Grupo</th>{sides.map(({key,label}) => <th scope="col" key={key}>{comparison ? label : measure}</th>)}
              {!comparison && !amountOnly && <th scope="col">{metric === 'count' ? amountLabel : 'Quantidade'}</th>}
              {layout === 'reconciliation' && sides.length === 2 && <th scope="col">Diferença</th>}
              {comparison && sides.length === 2 && <th scope="col">Variação</th>}</tr></thead>
            <tbody>{visible.map((row) => {
              const change = metric === 'count' ? row.countChange : row.amountChange;
              return <tr key={row.label}><th scope="row"><button type="button" className="btn" onClick={() => setSelected(selected === row.label ? '' : row.label)}>{row.label}</button></th>
                {sides.map(({key}) => <td key={key}>{value(row[key])}</td>)}
                {!comparison && !amountOnly && <td>{row.base ? compact(row.base[metric === 'count' ? 'amount' : 'count']) : '—'}</td>}
                {layout === 'reconciliation' && sides.length === 2 && <td>{row.base && row.comparison ?
                  compact(difference(row.base[metric], row.comparison[metric])) : '—'}</td>}
                {comparison && sides.length === 2 && <td>{change == null ? 'Indisponível' : format.format(change) + '%'}</td>}
              </tr>;
            })}</tbody>
          </table></div>
        </section>}
        {layout === 'lineage' && <section aria-label="Linhagem e evidências">
          <h4>Linhagem e evidências</h4>
          <dl>{Object.entries({ Fonte: source?.object, Consulta: source?.statement, Linhagem: source?.lineage, Baseline: source?.baseline, Revisão: source?.revision, Recorte: source?.period, Extração: source?.extractedAt ? new Date(source.extractedAt).toLocaleString('pt-BR') : undefined })
            .map(([key, text]) => <div key={key}><dt>{key}</dt><dd>{text ?? 'Evidência indisponível'}</dd></div>)}</dl>
          <ol className="catalog-lineage" aria-label="Fluxo da evidência">
            <li>Fonte registrada</li><li>Consulta ou snapshot</li><li>Grupos exibidos</li>
          </ol>
          <p className="muted small">A consulta identifica o agregado exibido. A linhagem de coluna exige evidência do catálogo.</p>
          <ul>{visible.map(({label}) => <li key={label}>{label}</li>)}</ul>
        </section>}
      </>}
    </section>
  );
}
