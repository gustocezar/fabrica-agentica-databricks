import { useState } from 'react';
import { catalogLayouts } from '../../../shared/catalog-gallery.ts';
import { powerBIMaxFile, type PowerBIAnalysis, type PowerBIValidation } from '../../../shared/power-bi-migration.ts';
import { PowerBIGenieDraft } from './PowerBIGenieDraft.tsx';
import { PowerBIFolder } from './PowerBIFolder.tsx';
import { PowerBIAssessment } from './PowerBIAssessment.tsx';
import { PowerBITwoPeriods } from './PowerBITwoPeriods.tsx';
import { PowerBIValidationPanel } from './PowerBIValidationPanel.tsx';
import { api, downloadUpload } from '../api.ts';

const base = '/api/power-bi';
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function baixar(name: string, data: BlobPart, type: string) {
  const href = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function PowerBIImport() {
  const [link, setLink] = useState('');
  const [original, setOriginal] = useState('');
  const [file, setFile] = useState<File>();
  const [periodo, setPeriodo] = useState('todos');
  const [busy, setBusy] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extraction, setExtraction] = useState<'projeto' | 'definicoes'>();
  const [error, setError] = useState('');
  const [folderBusy, setFolderBusy] = useState(false);
  const [reference, setReference] = useState<PowerBIAnalysis['baseline']>();
  const [validation, setValidation] = useState<PowerBIValidation>();
  const [result, setResult] = useState<PowerBIAnalysis>();
  const exemplo = result?.exemplo;
  const inventario = result?.inventario;
  const fileType = file?.name.toLowerCase().split('.').pop();
  const disabled = busy || extracting || folderBusy;

  async function extrair() {
    if (!file || (fileType !== 'pbix' && fileType !== 'pbit')) return;
    setExtracting(true);
    setExtraction(undefined);
    setError('');
    try {
      if (file.size > powerBIMaxFile) throw new Error('O arquivo excede 128 MiB. Use o CLI local para este arquivo.');
      const response = await downloadUpload(base + '/extrair', file.slice(0, file.size, 'application/vnd.fabrica.' + fileType));
      const editable = response.headers.get('X-Fabrica-PBIP') === '1';
      baixar(editable ? 'projeto-power-bi.zip' : 'definicoes-power-bi.zip', await response.blob(), 'application/zip');
      setExtraction(editable ? 'projeto' : 'definicoes');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExtracting(false);
    }
  }

  async function analisar(origem: 'link' | 'arquivo' | 'exemplo') {
    setBusy(true);
    setResult(undefined);
    setValidation(undefined);
    setReference(undefined);
    setOriginal('');
    setError('');
    setPeriodo('todos');
    try {
      let body: unknown = {};
      if (origem === 'arquivo') {
        const type = file?.name.toLowerCase().split('.').pop();
        if (!file || !type || !['pbix', 'pbit', 'tmdl', 'zip'].includes(type)) throw new Error('Escolha PBIX, PBIT, TMDL ou ZIP de TMDL.');
        if (file.size > powerBIMaxFile) throw new Error('O arquivo excede 128 MiB. Use o CLI local para este arquivo.');
        body = file.slice(0, file.size, 'application/vnd.fabrica.' + type);
      }
      if (origem === 'link') body = { link: link.trim() };
      const analysis = await api<PowerBIAnalysis>(base + '/' + origem, { body });
      if (origem === 'link') setOriginal(link.trim());
      setResult(analysis);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const twoPeriods = !folderBusy && result?.id && <PowerBITwoPeriods key={"dois-recortes-" + result.id} analysis={result} baixar={baixar} />;

  return (
    <section className="team new-team" aria-label="Importar Power BI">
      <h2>Importar Power BI</h2>
      <div className="row wrap">
        <button type="button" className="btn primary" onClick={() => void analisar('exemplo')} disabled={disabled}>Testar com pagamentos</button>
        <span className="muted small">Compare dois períodos com dados fictícios, sem arquivo, login ou warehouse.</span>
      </div>
      {exemplo && twoPeriods}
      <h3>Analisar um relatório</h3>
      <div className="form">
        <label>Link do relatório Power BI
          <input type="url" value={link} onChange={(event) => setLink(event.target.value)} disabled={disabled}
            placeholder="https://app.powerbi.com/groups/…/reports/…" />
        </label>
        <button type="button" className="btn" onClick={() => void analisar('link')} disabled={disabled || !link.trim()}>Analisar link</button>
        <label>Arquivo PBIX, PBIT, TMDL ou ZIP de TMDL
          <input type="file" accept=".pbix,.pbit,.tmdl,.zip" disabled={disabled} onChange={(event) => { setFile(event.target.files?.[0]); setExtraction(undefined); }} />
        </label>
        <div className="row wrap">
          <button type="button" className="btn" onClick={() => void analisar('arquivo')} disabled={disabled || !file}>Analisar arquivo</button>
          <button type="button" className="btn" onClick={() => void extrair()}
            disabled={disabled || (fileType !== 'pbix' && fileType !== 'pbit')}>Extrair e preparar PBIP</button>
        </div>
        <p>Use PBIX ou PBIT para preparar uma cópia editável. Quando houver lacunas, o ZIP inclui as definições disponíveis e o manifesto.</p>
      </div>
      <PowerBIFolder disabled={disabled} onBusy={setFolderBusy} baixar={baixar} onOpen={(analysis, previous) => {
        setOriginal(''); setError(''); setReference(previous); setValidation(undefined); setResult(analysis);
      }} />
      {extracting && <p role="status">Extraindo o relatório e preparando o modelo TMDL.</p>}
      {extraction === 'projeto' && <p role="status">PBIP preparado. Extraia o ZIP e abra projeto/Relatorio.pbip.</p>}
      {extraction === 'definicoes' && <p role="status">Definições baixadas. Consulte o manifesto do ZIP para concluir a preparação do PBIP.</p>}
      {busy && <p role="status">Analisando. Se o Microsoft Entra abrir, conclua o login no navegador.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {result && inventario && <>
        {result.baseline && <PowerBIAssessment key={result.baseline.id + (reference?.id ?? '')} baseline={result.baseline} previous={reference} baixar={baixar} />}
        <h3>Inventário</h3>
        <p>{inventario.paginas.length} páginas · {inventario.linhagem_visual.length} vínculos com campos · {inventario.modelo?.tabelas.length ?? 0} tabelas identificadas</p>
        <details><summary>Páginas e visuais</summary>
          {inventario.paginas.map((pagina, index) => <section key={pagina.id ?? index}>
            <h4>{pagina.nome ?? pagina.id}</h4>
            <ul>{pagina.visuais.map((visual) => <li key={visual.id}>
              {visual.tipo ?? 'Tipo indisponível'} · {visual.id}
              {visual.campos?.map((campo) => ' · ' + campo.tabela + '[' + campo.campo + ']')}
            </li>)}</ul>
          </section>)}
        </details>
        {inventario.modelo && <details><summary>Modelo semântico</summary>
          <p>{inventario.modelo.relacionamentos.length} relacionamentos · {inventario.modelo.papeis.length} papéis</p>
          <ul>{inventario.modelo.tabelas.map((tabela) => <li key={tabela.nome}>
            {tabela.nome} · {tabela.colunas.length} colunas · {tabela.medidas.length} medidas
            {tabela.conectores.length ? ' · ' + tabela.conectores.join(', ') : ''}
          </li>)}</ul>
          {inventario.modelo.papeis.length > 0 && <p>Papéis · {inventario.modelo.papeis.join(', ')}</p>}
          {inventario.modelo.relacionamentos.length > 0 && <ul aria-label="Relacionamentos">
            {inventario.modelo.relacionamentos.map((rel, index) => <li key={index}>
              {String(rel.fromTable ?? '?')}[{String(rel.fromColumn ?? '?')}] → {String(rel.toTable ?? '?')}[{String(rel.toColumn ?? '?')}]
            </li>)}
          </ul>}
        </details>}
        <details open><summary>Lacunas de fidelidade</summary><ul>{inventario.lacunas.map((item, index) => <li key={index}>{item}</li>)}</ul></details>
        <h3>Opções de entrega</h3>
        <p>O padrão é preservar o layout original. As sugestões abaixo se aplicam às saídas HTML e React.</p>
        <details>
          <summary>Ver modelos para HTML e React</summary>
          <ul>{Object.values(catalogLayouts).map(({ label, detail }) => <li key={label}><strong>{label}</strong> · {detail}</li>)}</ul>
          <p>Quando a reconstrução não conseguir reproduzir um visual ou uma interação, registre a adaptação na matriz antes de homologar.</p>
        </details>
        <p>{result.recomendado}</p>
        <div className="payment-table-scroll"><table className="table payment-evidence-table">
          <thead><tr><th>Destino</th><th>Vantagem</th><th>Limite</th><th>Situação</th></tr></thead>
          <tbody>{result.matriz.map((row) => <tr key={row.destino}><th scope="row">{row.destino}</th>
            <td>{row.vantagem}</td><td>{row.limite}</td><td>{row.estado}</td></tr>)}</tbody>
        </table></div>
        <div className="row wrap">
          <button type="button" className="btn" onClick={() => baixar('inventario-power-bi.json', JSON.stringify({ inventario, baseline: result.baseline, recomendado: result.recomendado, matriz: result.matriz }, null, 2), 'application/json')}>Baixar inventário e matriz</button>
          {original && <a className="btn" href={original} rel="noopener noreferrer" target="_blank">Abrir relatório original</a>}
        </div>
      </>}
      {!exemplo && twoPeriods}
      {!folderBusy && result?.id && <PowerBIValidationPanel key={"validacao-" + result.id} analysis={result} baixar={baixar} onValidated={setValidation} />}
      {!folderBusy && result?.baseline && <PowerBIGenieDraft key={"genie-" + result.baseline.id} baseline={result.baseline} baixar={baixar}
        fabrica={validation?.aibi ? { aibi: validation.aibi, indicador: validation.medida, valor: validation.valor,
          origem: validation.tabela, referencia: validation.referencia } : exemplo ? { aibi: exemplo.aibi,
          indicador: exemplo.dados.medida, valor: String(exemplo.dados.totalCentavos / 100),
          referencia: String(exemplo.dados.totalCentavos / 100) } : undefined} />}
      {exemplo && <section aria-label="Prévia React de pagamentos">
        <h3>{exemplo.dados.pagina} · prévia React</h3>
        <label>Período <select value={periodo} onChange={(event) => setPeriodo(event.target.value)}>
          <option value="todos">Todos os períodos</option>
          {Object.keys(exemplo.dados.porPeriodo).map((mes) => <option key={mes}>{mes}</option>)}
        </select></label>
        <h4>{exemplo.dados.medida}</h4>
        <output>{moeda.format((periodo === 'todos' ? exemplo.dados.totalCentavos : exemplo.dados.porPeriodo[periodo]) / 100)}</output>
        <div className="row wrap">
          <button type="button" className="btn" onClick={() => baixar('pagamentos.lvdash.json', exemplo.aibi, 'application/json')}>Baixar Databricks AI/BI</button>
          <button type="button" className="btn" onClick={() => baixar('pagamentos.html', exemplo.html, 'text/html')}>Baixar HTML offline</button>
        </div>
      </section>}
    </section>
  );
}
