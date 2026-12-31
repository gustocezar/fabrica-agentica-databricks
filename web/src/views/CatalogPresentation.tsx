import { useState } from 'react';
import type { CatalogComparisonRow } from '../../../shared/payment-report.ts';

const formats = {
  executive: 'Executiva',
  mixed: 'Mista',
  technical: 'Técnica',
  story: 'Storytelling do indicador',
  review: 'Diagnóstico e exceções',
} as const;
const display = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 12 });
const percent = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const decimal = (value: string) => {
  const [whole, fractional] = value.split('.');
  return (whole === '-0' ? whole : BigInt(whole).toLocaleString('pt-BR')) + (fractional ? ',' + fractional : '');
};

export function CatalogPresentation({ groups, compared, labels, metric, unit, source }: {
  groups: CatalogComparisonRow[];
  compared: boolean;
  labels: [string, string];
  metric: 'amount' | 'count';
  unit: string;
  source?: { object?: string; baseline?: string; revision?: string; statement?: string; lineage?: string };
}) {
  const [format, setFormat] = useState<keyof typeof formats>('executive');
  const [selected, setSelected] = useState('');
  const [threshold, setThreshold] = useState('20');
  const [goal, setGoal] = useState('');
  const [direction, setDirection] = useState('higher');
  const [page, setPage] = useState(0);
  const [topic, setTopic] = useState('resultado');
  const change = (group: CatalogComparisonRow) => !compared ? null : metric === 'count' ? group.countChange : group.amountChange;
  const ranked = groups.filter(group => change(group) != null)
    .sort((a, b) => Math.abs(change(b)!) - Math.abs(change(a)!) || a.label.localeCompare(b.label, 'pt-BR'));
  const active = groups.find(group => group.label === selected) ?? ranked[0] ?? groups[0];
  const limit = threshold.trim() ? Number(threshold) : NaN;
  const validLimit = Number.isFinite(limit) && limit >= 0;
  const alerts = validLimit ? ranked.filter(group => Math.abs(change(group)!) >= limit) : [];
  const current = active && (compared ? active.comparison : active.base);
  const target = /^-?\d{1,18}(?:[.,]\d{1,12})?$/.test(goal.trim()) ? goal.trim().replace(',', '.') : null;
  const reached = target !== null && current ? compareDecimals(String(current[metric]), target) : null;
  const hit = reached !== null && (direction === 'higher' ? reached >= 0 : reached <= 0);
  const goalSummary = reached === null ? 'Meta pendente para o recorte exibido.' :
    (hit ? 'Meta atingida' : 'Meta não atingida') + ' em relação à meta informada para este recorte.';
  const fmt = (value?: string | number) => value === undefined ? '—' : (typeof value === 'string' ? decimal(value) : display.format(value)) + ' ' + unit;
  const delta = active ? change(active) : null;
  const title = active ? active.label + (delta != null && compared ? ' · ' + percent.format(delta) + '%' : '') : 'Sem dados no recorte';
  const evidence = Object.entries({ Fonte: source?.object, Baseline: source?.baseline, Revisão: source?.revision,
    Consulta: source?.statement, Linhagem: source?.lineage }).filter(([, value]) => value);
  const figures = active && <dl className="catalog-layouts">
    <div><dt>{labels[0]}</dt><dd>{fmt(active.base?.[metric])}</dd></div>
    {compared && <div><dt>{labels[1]}</dt><dd>{fmt(active.comparison?.[metric])}</dd></div>}
    {compared && <div><dt>Variação</dt><dd>{delta == null ? 'Indisponível' : percent.format(delta) + '%'}</dd></div>}
    {target !== null && <div><dt>Meta informada · {labels[compared ? 1 : 0]}</dt><dd>{fmt(target)}</dd></div>}
  </dl>;
  const overview = { title, body: <>{figures}<p>{goalSummary}</p>
    {alerts.length > 0 && <p>{alerts.length} {alerts.length === 1 ? 'grupo atingiu' : 'grupos atingiram'} o limiar de {display.format(limit)}%.</p>}
  </> };
  const signals = { title: 'Variações para investigar', body: <>
    <p>O limiar marca variações relevantes entre recortes. Uma anomalia estatística exige uma série histórica comparável.</p>
    <label>Limiar absoluto da variação (%) <input type="number" min="0" value={threshold} onChange={e => setThreshold(e.target.value)} /></label>
    {!validLimit ? <p role="status">Informe um limiar maior ou igual a zero.</p> : alerts.length ? <ul>{alerts.map(group =>
      <li key={group.label}><button type="button" onClick={() => { setSelected(group.label); setGoal(''); setPage(0); }}>{group.label}</button>{' · '}{percent.format(change(group)!)}%</li>)}</ul> :
      <p>{ranked.length ? 'Nenhum grupo atingiu o limiar.' : 'Não há recortes comparáveis para sinalizar variações.'}</p>}
  </> };
  const trace = { title: 'Evidências e limites', body: <>
    {evidence.length ? <dl>{evidence.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : <p>Evidências de origem indisponíveis nesta captura.</p>}
    <p>Confira unidade, filtros, identidade e atualização antes de comparar com outra fonte. Base zero ou grupo omitido deixa a variação indisponível.</p>
  </> };
  const story = { title: topic === 'risco' ? 'Risco a investigar' : 'Resultado a destacar', body: <>
    <label>Foco <select value={topic} onChange={e => setTopic(e.target.value)}>
      <option value="resultado">Destacar resultado</option><option value="risco">Investigar risco</option>
    </select></label>
    {figures}<p>{goalSummary}</p>
    <p>{topic === 'risco'
      ? 'Valide se a variação se repete e documente seu impacto antes de classificar a gravidade.'
      : 'Para atribuir contribuição ao resultado geral, registre a decomposição da meta e a evidência do efeito deste indicador.'}</p>
  </> };
  const pages = {
    executive: [overview, signals],
    mixed: [overview, signals, trace],
    technical: [trace, overview, signals],
    story: [story, signals, trace],
    review: [signals, overview, trace],
  }[format];
  const slide = pages[page];
  return <section aria-label="Roteiro de apresentação" className="catalog-presentation">
    <div className="row wrap">
      <label>Modelo de apresentação <select value={format} onChange={e => { setFormat(e.target.value as keyof typeof formats); setPage(0); }}>
        {Object.entries(formats).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>Indicador ou grupo <select value={selected} onChange={e => { setSelected(e.target.value); setGoal(''); }}>
        <option value="">Sugerir pela maior variação</option>
        {groups.map(group => <option key={group.label} value={group.label}>{group.label}</option>)}
      </select></label>
      <label>Meta do recorte exibido <input inputMode="decimal" value={goal} onChange={e => setGoal(e.target.value)} /></label>
      <label>Direção da meta <select value={direction} onChange={e => setDirection(e.target.value)}>
        <option value="higher">Maior ou igual</option><option value="lower">Menor ou igual</option>
      </select></label>
    </div>
    <article className="catalog-slide" aria-live="polite"><h4>{slide.title}</h4>{slide.body}</article>
    <nav className="row wrap" aria-label="Navegação do roteiro">
      <button type="button" className="btn" onClick={() => setPage(page - 1)} disabled={!page}>Anterior no roteiro</button>
      <span>{page + 1} de {pages.length}</span>
      <button type="button" className="btn" onClick={() => setPage(page + 1)} disabled={page === pages.length - 1}>Próximo no roteiro</button>
    </nav>
  </section>;
}

function compareDecimals(a: string, b: string) {
  const scale = Math.max(a.split('.')[1]?.length ?? 0, b.split('.')[1]?.length ?? 0);
  const parse = (value: string) => {
    const [whole, fractional = ''] = value.replace(/^-/, '').split('.');
    return BigInt(whole + fractional.padEnd(scale, '0')) * (value.startsWith('-') ? -1n : 1n);
  };
  const diff = parse(a) - parse(b);
  return diff === 0n ? 0 : diff > 0n ? 1 : -1;
}
