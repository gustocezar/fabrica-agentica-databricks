import { useEffect, useRef, useState } from 'react';
import { normalizePowerBIReviewValue, type PowerBIAnalysis, type PowerBIReviewReceipt } from '../../../shared/power-bi-migration.ts';
import { api } from '../api.ts';

type Period = { from: string; to: string; referencia: string | null };
type Result = {
  baseline: string;
  medida: string;
  fonte: string;
  homologado: boolean;
  recibo?: PowerBIReviewReceipt;
  recortes: (Period & { valor?: string | null; estado: string; linhagem: string; execucao?: string;
    metadados?: string; reutilizado: boolean; diagnostico?: { acao: string } })[];
};

const empty = { from: '', to: '', referencia: '' };
const demoPeriods = [
  { from: '2026-01-01', to: '2026-01-31', referencia: '20,00' },
  { from: '2026-02-01', to: '2026-02-28', referencia: '25,05' },
];
const names = ['Recorte base', 'Recorte de comparação'];

export function PowerBITwoPeriods({ analysis, baixar }: {
  analysis: PowerBIAnalysis;
  baixar: (name: string, data: string, type: string) => void;
}) {
  const demo = !!analysis.exemplo;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (demo) heading.current?.focus();
  }, [demo]);
  const measures = analysis.inventario.modelo?.referencias_dax.flatMap((item, index) =>
    item.soma ? [{ ...item, index }] : []) ?? [];
  const [medida, setMedida] = useState(demo && measures.length ? String(measures[0].index) : '');
  const [tabela, setTabela] = useState('');
  const [sources, setSources] = useState<{ tabela: string; rotulo: string; data?: string }[]>([]);
  const [periods, setPeriods] = useState<Period[]>(demo ? demoPeriods : [empty, empty]);
  const [confirmed, setConfirmed] = useState(false);
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [restored, setRestored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result>();
  useEffect(() => {
    if (!demo) api<{ fontes: typeof sources }>('/api/power-bi/uc')
      .then(({ fontes }) => setSources(fontes.filter(item => !!item.data)))
      .catch((err: Error) => setError(err.message));
  }, [demo]);

  useEffect(() => {
    let mounted = true;
    api<{ plano: { medida: number; tabela: string; recortes: Period[] } | null }>(
      '/api/power-bi/homologar-recortes/' + encodeURIComponent(analysis.id ?? ''))
      .then(({ plano }) => {
        if (!mounted || !plano) return;
        setMedida(String(plano.medida));
        setTabela(plano.tabela);
        setPeriods(plano.recortes);
        setStarted(true);
        setRestored(true);
      })
      .catch((err: Error) => { if (mounted) setError(err.message); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [analysis.id]);

  function reset() {
    setResult(undefined);
    setConfirmed(false);
    setError('');
  }
  function edit<K extends keyof Period>(index: number, field: K, value: Period[K]) {
    setPeriods(previous => previous.map((period, i) => i === index ? { ...period, [field]: value } : period));
    reset();
  }
  const recortes = periods.map(period => ({ ...period, referencia: period.referencia === null ? null : period.referencia.trim().replace(',', '.') }));
  const valid = recortes.every(period => period.from && period.to && period.from <= period.to &&
    normalizePowerBIReviewValue(period.referencia) !== undefined) &&
    (recortes[0].from !== recortes[1].from || recortes[0].to !== recortes[1].to);
  async function compare(retomar: boolean) {
    setBusy(true);
    setStarted(true);
    setRestored(false);
    setResult(undefined);
    setError('');
    try {
      setResult(await api<Result>('/api/power-bi/homologar-recortes', {
        body: { id: analysis.id, medida: Number(medida), tabela, confirmado: confirmed, retomar, recortes },
      }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function display(value: string | null | undefined) {
    if (value === null) return 'Em branco';
    if (value === undefined) return '—';
    if (!demo) return value;
    const [whole, fraction = ''] = value.split('.');
    return 'R$ ' + whole + ',' + fraction.padEnd(2, '0');
  }

  return <section aria-label="Homologar dois recortes" className="form power-bi-periods">
    <h3 ref={heading} tabIndex={-1}>Homologar dois recortes</h3>
    {demo ? <p>As datas e os valores esperados de janeiro e fevereiro de 2026 já estão preenchidos. Confira os dados do exemplo para iniciar a validação.</p> :
      <p>Use uma fonte autorizada com chave de data configurada. Informe a referência do Power BI para cada intervalo inclusivo.</p>}
    {(!measures.length || (!demo && !sources.length)) && <p>Para executar, o relatório precisa de uma soma simples e o warehouse de uma fonte autorizada com chave de data.</p>}
    {restored && <p role="status">Plano local recuperado. Confira o contexto e retome a homologação.</p>}
    <fieldset disabled={loading || busy}>
      <legend>Configuração dos recortes</legend>
      <label>Medida da comparação
        <select value={medida} onChange={event => { setMedida(event.target.value); reset(); }}>
          <option value="">Escolha uma medida</option>
          {measures.map(item => <option key={item.index} value={item.index}>{item.tabela} · {item.medida}</option>)}
        </select>
      </label>
      {!demo && <label>Fonte dos recortes
        <select value={tabela} onChange={event => { setTabela(event.target.value); reset(); }}>
          <option value="">Escolha uma fonte</option>
          {sources.map(item => <option key={item.tabela} value={item.tabela}>{item.rotulo} · {item.data}</option>)}
        </select>
      </label>}
      {periods.map((period, index) => <fieldset key={index}>
        <legend>{names[index]}</legend>
        <label>Início<input type="date" value={period.from} max={period.to || undefined} onChange={event => edit(index, 'from', event.target.value)} /></label>
        <label>Fim<input type="date" value={period.to} min={period.from || undefined} onChange={event => edit(index, 'to', event.target.value)} /></label>
        <label>Referência do Power BI<input value={period.referencia ?? ''} disabled={period.referencia === null}
          inputMode="decimal" maxLength={78} onChange={event => edit(index, 'referencia', event.target.value)} /></label>
        <label><input type="checkbox" checked={period.referencia === null}
          onChange={event => edit(index, 'referencia', event.target.checked ? null : '')} /> A referência do Power BI está em branco</label>
      </fieldset>)}
      <label className="period-confirmation"><input type="checkbox" checked={confirmed} onChange={event => { setConfirmed(event.target.checked); setResult(undefined); }} />
        {demo ? 'Conferi os períodos e os valores esperados do exemplo.'
          : 'Confirmo o mapeamento da medida e a equivalência de filtros, unidade, identidade e atualização em cada recorte.'}</label>
      <button type="button" className="btn primary" disabled={!valid || !confirmed || !medida || (!demo && !tabela)}
        onClick={() => void compare(started)}>{started ? 'Retomar homologação' : 'Validar os dois recortes'}</button>
      {started && <button type="button" className="btn" disabled={!valid || !confirmed || !medida || (!demo && !tabela)}
        onClick={() => void compare(false)}>Consultar os dois recortes novamente</button>}
    </fieldset>
    {busy && <p role="status">Homologação em andamento.</p>}
    {error && <p role="alert">{error}</p>}
    {result && <>
      <p role="status">{result.homologado ? 'Dois recortes homologados.' : 'Homologação pendente. Revise os recortes sem aprovação.'}</p>
      <div className="payment-table-scroll">
        <table className="table" aria-label="Matriz dos dois recortes">
          <thead><tr><th>Recorte</th><th>{demo ? 'Valor esperado' : 'Referência do Power BI'}</th><th>{demo ? 'Valor calculado' : 'Valor consultado'}</th><th>Estado</th><th>Evidência</th></tr></thead>
          <tbody>{result.recortes.map((item, index) => <tr key={index}>
            <th scope="row">{names[index]} · {item.from} a {item.to}</th>
            <td>{display(item.referencia)}</td><td>{display(item.valor)}</td><td>{item.estado}</td>
            <td>{item.linhagem}{item.reutilizado && <div>Evidência reaproveitada</div>}{item.execucao && <div>Consulta · {item.execucao}</div>}
              {item.diagnostico && <div>{item.diagnostico.acao}</div>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <button type="button" className="btn" onClick={() => baixar('homologacao-dois-recortes.json', JSON.stringify(result, null, 2), 'application/json')}>
        Baixar evidência dos dois recortes
      </button>
      {result.recibo && <button type="button" className="btn" onClick={() => baixar(
        'aceite-power-bi.json', JSON.stringify({ baseline: result.baseline, medida: result.medida, ...result.recibo }, null, 2), 'application/json')}>
        Baixar aceite da homologação
      </button>}
      <p>Salve a evidência em uma pasta privada fora do Git.</p>
    </>}
  </section>;
}
