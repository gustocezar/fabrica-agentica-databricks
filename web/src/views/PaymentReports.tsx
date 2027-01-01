import { useEffect, useState } from 'react';
import { PAYMENT_SAMPLES } from '../../../shared/types.ts';
import type { PaymentSqlTarget } from '../../../shared/types.ts';
import type { CatalogReportPeriod, PaymentReportRequest, ReportSource } from '../../../shared/payment-report.ts';
import { CatalogDashboard } from './CatalogDashboard.tsx';
import { catalogAppearance, catalogFocus } from '../../../shared/catalog-gallery.ts';
import { api } from '../api.ts';

const base = '/api/payment-reports';
function download(content: string, type: string, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

const lastReportKey = 'fabrica:last-payment-report';

export function PaymentReports() {
  const [prompt, setPrompt] = useState('');
  const [source, setSource] = useState<ReportSource>('synthetic');
  const [catalog, setCatalog] = useState<{ table: string; label: string; dimensions: { label: string }[] }[]>([]);
  const [warehouse, setWarehouse] = useState<PaymentSqlTarget | null>(null);
  const [record, setRecord] = useState<PaymentReportRequest>();
  const [appearance, setAppearance] = useState(() => catalogAppearance());
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const revision = record?.revisions.at(-1);
  const dirty = revision && (prompt.trim() !== revision.prompt || source !== revision.spec.source);
  const key = revision && { version: revision.version, digest: revision.digest };

  useEffect(() => {
    api<{ warehouse: PaymentSqlTarget | null; catalog?: typeof catalog }>(base + '/config').then((result) => {
      setWarehouse(result.warehouse);
      setCatalog(result.catalog ?? []);
    }).catch(() => {});
  }, []);

  function remember(result: PaymentReportRequest) {
    setRecord(result);
    localStorage.setItem(lastReportKey, result.id);
  }

  async function act(action: 'plan' | 'run' | 'preview' | 'export' | 'documentation' | 'restore' | 'refresh', dateRange?: CatalogReportPeriod, comparisonRange?: CatalogReportPeriod) {
    setBusy(true);
    setError('');
    try {
      if (action === 'restore') {
        const id = localStorage.getItem(lastReportKey);
        if (!id) return;
        const result = await api<PaymentReportRequest>(base + '/' + encodeURIComponent(id));
        const latest = result.revisions.at(-1)!;
        remember(result);
        setPrompt(latest.prompt);
        setSource(latest.spec.source);
        setPreview('');
        return;
      }
      if (action === 'plan' || action === 'refresh') {
        const planned = await api<PaymentReportRequest>(base + '/plan', { body: { ...key, id: record?.id, prompt, source, dateRange, comparisonRange, keepDashboardDates: action === 'refresh' } });
        remember(planned);
        setPreview('');
        if (action === 'refresh') {
          const next = planned.revisions.at(-1)!;
          remember(await api<PaymentReportRequest>(base + '/' + planned.id + '/run', {
            body: { version: next.version, digest: next.digest },
          }));
        }
        return;
      }
      const url = base + '/' + record!.id + '/' + action;
      if (action === 'run') {
        remember(await api<PaymentReportRequest>(url, { body: key }));
        return;
      }
      if (action === 'documentation') {
        const { markdown } = await api<{ markdown: string }>(url, { body: key });
        download(markdown, 'text/markdown', 'evidencia-entrega-v' + revision!.version + '.md');
        return;
      }
      const { html } = await api<{ html: string }>(url, { body: { ...key, appearance } });
      if (action === 'preview') setPreview(html);
      else download(html, 'text/html', 'relatorio-databricks-v' + revision!.version + '.html');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const execution = revision?.execution;
  const verified = !dirty && execution?.state === 'verified';
  return (
    <section className="team new-team" aria-label="Relatório HTML">
      <h2>Relatório HTML</h2>
      <div className="form">
        <label>Descreva o que quer analisar
          <textarea rows={4} value={prompt} maxLength={1600} disabled={busy} onChange={(e) => setPrompt(e.target.value)}
            placeholder="Compare todos os lotes de pagamentos e destaque valores divergentes com o mesmo total." />
        </label>
        <label>Fonte
          <select value={source} disabled={busy} onChange={(e) => setSource(e.target.value as ReportSource)}>
            <option value="synthetic">Pagamentos sintéticos · conferência local</option>
            <option value="warehouse" disabled={!warehouse}>Pagamentos sintéticos · Databricks SQL</option>
            {catalog.length > 0 && <option value="catalog">Tabelas autorizadas · Unity Catalog</option>}
          </select>
        </label>
        {source === 'catalog' && <details open><summary>Fontes e dimensões autorizadas</summary><ul>
          {catalog.map((item) => <li key={item.table}>{item.label} · <code>{item.table}</code> · {item.dimensions.map((d) => d.label).join(', ')}</li>)}
        </ul></details>}
        <div className="row wrap">
          <button type="button" className="btn primary" disabled={busy || !prompt.trim() || (!!revision && !dirty)}
            onClick={() => void act('plan')}>{revision ? 'Planejar nova revisão' : 'Interpretar pedido'}</button>
          {!record && localStorage.getItem(lastReportKey) && <button type="button" className="btn ghost" disabled={busy} onClick={() => void act('restore')}>Restaurar último relatório</button>}
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {dirty && <p role="status">Planeje uma nova revisão para aplicar a edição.</p>}
      {revision && !dirty && (
        <>
          <h3>Revisão {revision.version} · {revision.spec.title}</h3>
          <p>{revision.spec.period}</p>
          {revision.spec.source === 'catalog' && revision.spec.comparisonRange &&
            <p>Comparação · {revision.spec.comparisonRange.from} a {revision.spec.comparisonRange.to} (inclusive)</p>}
          {revision.spec.source === 'catalog' ? (
            <p>Tabela <code>{revision.spec.table}</code> · quantidade e {revision.spec.amount.label} por {revision.spec.dimension.label}.
              Exportação dos grupos com pelo menos {revision.spec.minimumGroup} registros.</p>
          ) : <>
            <p>Lotes · {revision.spec.samples.map((sample) => PAYMENT_SAMPLES[sample]).join(', ')}</p>
            <p>Totais esperados e recebidos, divergências, gráfico por lote e tabela por pagamento.</p>
          </>}
          {revision.spec.warehouse && <p>A consulta de leitura consome a cota do warehouse <code>{revision.spec.warehouse.warehouseId}</code> em {revision.spec.warehouse.host}.</p>}
          <div className="row wrap">
            {(!execution || execution.state === 'pending' || execution.state === 'sending') && (
              <button type="button" className="btn primary" disabled={busy} onClick={() => void act('run')}>
                {execution ? 'Consultar andamento' : 'Autorizar e conferir'}
              </button>
            )}
            {verified && <>
              <button type="button" className="btn" disabled={busy} onClick={() => void act('preview')}>Prévia</button>
              <button type="button" className="btn" disabled={busy} onClick={() => void act('export')}>Baixar HTML com agregados</button>
              <button type="button" className="btn" disabled={busy} onClick={() => void act('documentation')}>Baixar evidência da entrega</button>
            </>}
          </div>
          {execution && <p role="status">
            {execution.state === 'verified' ? 'Execução verificada' : execution.detail ?? 'A consulta aguarda confirmação.'}
          </p>}
          {verified && revision.spec.source === 'catalog' && (execution.groups || execution.comparison) &&
            <CatalogDashboard key={revision.digest} spec={revision.spec} focus={catalogFocus(revision.prompt)} rows={execution.groups ?? []} comparison={execution.comparison} busy={busy}
              updatedAt={execution.checkedAt} source={{ statement: execution.statementId, revision: revision.intentDigest ?? revision.digest }} appearance={appearance} onAppearance={(value) => { setAppearance(value); setPreview(''); }} refresh={(range, comparison) => void act('refresh', range, comparison)} />}
          {verified && preview && (
            <iframe title="Prévia do relatório HTML" srcDoc={preview} sandbox="allow-scripts" allowFullScreen
              style={{ display: 'block', width: '100%', minHeight: '72vh', border: 0, marginTop: '1rem' }} />
          )}
          {!!record && record.revisions.length > 1 && <details>
            <summary>Revisões anteriores</summary>
            <ul>{record.revisions.slice(0, -1).map((item) => (
              <li key={item.version}>Revisão {item.version} · {item.spec.title} · {item.execution?.state === 'verified' ? 'Verificada' : 'Sem aceite'}</li>
            ))}</ul>
          </details>}
        </>
      )}
    </section>
  );
}
