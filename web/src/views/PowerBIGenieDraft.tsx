import { useState, type FormEvent } from 'react';
import type { PowerBIBaseline } from '../../../shared/power-bi-assessment.ts';
import { compareGenieDraft, inspectAIBIDraft, planPowerBIGenie, type AIBIDraftInventory,
  type AIBIRouteEvidence } from '../../../shared/power-bi-genie.ts';

type Props = {
  baseline: PowerBIBaseline;
  fabrica?: { aibi: string; indicador?: string; valor?: string; origem?: string; referencia?: string };
  baixar: (name: string, data: string, type: string) => void;
};

function factoryDraft(text?: string) {
  if (!text) return undefined;
  try { return inspectAIBIDraft(JSON.parse(text)); } catch { return undefined; }
}

export function PowerBIGenieDraft({ baseline, fabrica, baixar }: Props) {
  const [format, setFormat] = useState<'pbit' | 'tmdl'>('pbit');
  const [path, setPath] = useState('');
  const [schema, setSchema] = useState('');
  const [indicator, setIndicator] = useState('');
  const [expected, setExpected] = useState('');
  const [genieDraft, setGenieDraft] = useState<AIBIDraftInventory>();
  const [genieValue, setGenieValue] = useState('');
  const [genieSource, setGenieSource] = useState('');
  const [error, setError] = useState('');
  const [prepared, setPrepared] = useState<ReturnType<typeof planPowerBIGenie>>();
  const selected = indicator || fabrica?.indicador || '';
  const reference = expected || fabrica?.referencia || '';
  const factory: AIBIRouteEvidence = { draft: factoryDraft(fabrica?.aibi),
    valor: selected.trim() === fabrica?.indicador ? fabrica?.valor : undefined, fonte: fabrica?.origem };
  const genie: AIBIRouteEvidence = { draft: genieDraft, valor: genieValue || undefined, fonte: genieSource.trim() || undefined };
  const rows = compareGenieDraft(baseline, selected.trim(), reference, factory, genie);
  const plan = () => planPowerBIGenie(baseline, { path, schema, indicator: selected, source: fabrica?.origem, format });

  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setPrepared(undefined);
    try {
      const request = plan();
      baixar('genie-code-baseline.json', JSON.stringify({ ...request, baseline }, null, 2), 'application/json');
      setPrepared(request);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function importDraft(file?: File) {
    setGenieValue('');
    setGenieSource('');
    setGenieDraft(undefined);
    setError('');
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setError('O rascunho excede o limite de 4 MiB.');
      return;
    }
    try {
      setGenieDraft(inspectAIBIDraft(JSON.parse(await file.text())));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return <details>
    <summary>Gerar rascunho com Genie Code</summary>
    <p>Prepare o comando e a referência da importação. Execute no Genie Code do workspace autorizado e importe de volta a definição AI/BI exportada.
      O PBIT gera relatório e metric views. O TMDL gera apenas o modelo.</p>
    <form className="form" onSubmit={(event) => void download(event)}>
      <label>Formato para o Genie Code<select value={format} onChange={(event) => setFormat(event.target.value === 'tmdl' ? 'tmdl' : 'pbit')}>
        <option value="pbit">PBIT · relatório e modelo</option><option value="tmdl">TMDL · modelo</option>
      </select></label>
      <label>Arquivo em Volume do Unity Catalog<input value={path} onChange={(event) => setPath(event.target.value)}
        placeholder="Opcional. Anexe o arquivo no Genie Code se ficar vazio" maxLength={768} /></label>
      <label>Catálogo e esquema de destino<input value={schema} onChange={(event) => setSchema(event.target.value)}
        placeholder="Opcional, como catalogo.homologacao" maxLength={140} /></label>
      <label>Indicador para comparar<input value={indicator} onChange={(event) => { setIndicator(event.target.value); setGenieValue(''); setGenieSource(''); }}
        placeholder={fabrica?.indicador ?? 'Nome do indicador da baseline'} maxLength={240} /></label>
      <button className="btn" type="submit">Baixar pacote para Genie Code</button>
    </form>
    <p><a href="https://docs.databricks.com/aws/en/dashboards/manage/import-bi" target="_blank" rel="noreferrer">Abrir instruções do Genie Code</a></p>
    {prepared && <>
      <p role="status">Pacote preparado. Execute o comando no Genie Code do workspace autorizado.</p>
      <button className="btn" type="button" onClick={() => baixar('comando-importBI.txt', prepared.prompt, 'text/plain')}>Baixar comando /importBI</button>
    </>}
    {error && <p role="alert">{error}</p>}
    <div className="form">
      <label>Rascunho exportado pelo Genie Code<input type="file" accept=".json,application/json"
        onChange={(event) => void importDraft(event.target.files?.[0])} /></label>
      <label>Valor de referência da baseline<input value={expected} inputMode="decimal" maxLength={80}
        onChange={(event) => setExpected(event.target.value)} placeholder={fabrica?.referencia ?? 'No mesmo recorte e unidade'} /></label>
      {genieDraft && <>
        <label>Valor observado no Genie Code<input value={genieValue} inputMode="decimal" maxLength={80}
          onChange={(event) => setGenieValue(event.target.value)} /></label>
        <label>Referência da evidência observada<input value={genieSource} maxLength={500}
          onChange={(event) => setGenieSource(event.target.value)} placeholder="Identificador da consulta ou do rascunho" /></label>
      </>}
    </div>
    <h4>Matriz de rotas AI/BI</h4>
    <p>As contagens do rascunho são lidas da definição. O valor da rota Genie depende da observação no workspace.</p>
    <div className="payment-table-scroll"><table className="table payment-evidence-table">
      <thead><tr><th>Critério</th><th>Baseline</th><th>Fábrica</th><th>Genie Code</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.criterio}><th scope="row">{row.criterio}</th>
        <td>{row.baseline ?? '—'}</td><td>{row.fabrica ?? '—'}</td><td>{row.genie ?? '—'}</td></tr>)}</tbody>
    </table></div>
    <button className="btn" type="button" onClick={() => baixar('comparacao-ai-bi.json', JSON.stringify({
      versao: 1, baselineId: baseline.id, indicador: selected, fabrica: factory, genie, comparacao: rows,
    }, null, 2), 'application/json')}>Baixar matriz de rotas</button>
  </details>;
}
