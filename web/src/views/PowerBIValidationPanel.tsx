import { useEffect, useState } from 'react';
import { normalizePowerBIDecimal, type PowerBIAnalysis, type PowerBIValidation } from '../../../shared/power-bi-migration.ts';
import { api } from '../api.ts';

type Source = { tabela: string; rotulo: string; coluna: string; minimo: number };
type Props = { analysis: PowerBIAnalysis; baixar: (name: string, data: string, type: string) => void };
const base = '/api/power-bi';

export function PowerBIValidationPanel({ analysis, baixar }: Props) {
  const [fontes, setFontes] = useState<Source[]>([]);
  const [medida, setMedida] = useState('');
  const [tabela, setTabela] = useState('');
  const [referencia, setReferencia] = useState('');
  const [exportarHtml, setExportarHtml] = useState(false);
  const [confirmado, setConfirmado] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PowerBIValidation>();
  const [observados, setObservados] = useState<Record<string, string>>({});
  const [acessos, setAcessos] = useState<Record<string, string>>({});
  const medidas = analysis.inventario.modelo?.referencias_dax.flatMap((item, index) =>
    item.soma ? [{ ...item, index }] : []) ?? [];
  const fonte = fontes.find((item) => item.tabela === tabela);
  const selecionada = medidas.find((item) => String(item.index) === medida);

  useEffect(() => {
    api<{ fontes: Source[] }>(base + '/uc').then((response) => setFontes(response.fontes))
      .catch((err: Error) => setError(err.message));
  }, []);

  async function verificar() {
    setBusy(true);
    setError('');
    setResult(undefined);
    setObservados({});
    setAcessos({});
    try {
      setResult(await api<PowerBIValidation>(base + '/validar', {
        body: { id: analysis.id, medida: Number(medida), tabela, referencia: referencia.trim().replace(',', '.'), exportarHtml, confirmado },
      }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const matriz = result?.matriz.map((row) => {
    const observado = observados[row.destino]?.trim().replace(',', '.');
    const normal = observado ? normalizePowerBIDecimal(observado) : null;
    const benchmark = result.referencia ?? result.valor;
    const estado = normal !== null && benchmark !== undefined
      ? normal === normalizePowerBIDecimal(benchmark) ? 'Coincide' : 'Diverge'
      : normal === null && observado ? 'Valor inválido' : 'Pendente';
    return { ...row, observado, estado, testeAcesso: acessos[row.destino] ?? "Pendente" };
  });

  return <section className="form" aria-label="Validar no Unity Catalog">
    <h3>Validar no Unity Catalog</h3>
    <p>Compare uma soma simples no mesmo recorte do Power BI. O painel registra a coluna e o histórico visíveis
      e executa a leitura com a identidade configurada no warehouse.</p>
    {medidas.length === 0 && <p>Nenhuma medida SUM de uma única coluna foi identificada no modelo.</p>}
    {fontes.length === 0 && <p>Configure a conexão do warehouse e as fontes autorizadas para ativar a validação.</p>}
    {medidas.length > 0 && fontes.length > 0 && <>
      <label>Medida SUM
        <select value={medida} disabled={busy} onChange={(event) => { setMedida(event.target.value); setConfirmado(false); setResult(undefined); }}>
          <option value="">Escolher medida</option>
          {medidas.map((item) => <option key={item.index} value={item.index}>{item.tabela} · {item.medida}</option>)}
        </select>
      </label>
      <label>Fonte autorizada
        <select value={tabela} disabled={busy} onChange={(event) => { setTabela(event.target.value); setConfirmado(false); setResult(undefined); }}>
          <option value="">Escolher fonte</option>
          {fontes.map((item) => <option key={item.tabela} value={item.tabela}>{item.rotulo} · {item.tabela}</option>)}
        </select>
      </label>
      {fonte && selecionada?.soma && <p>{selecionada.soma.tabela}[{selecionada.soma.coluna}] → {fonte.tabela}.{fonte.coluna} · mínimo de {fonte.minimo} linhas.</p>}
      <label>Valor de referência do Power BI
        <input value={referencia} inputMode="decimal" placeholder="Opcional, sem separador de milhares" disabled={busy}
          onChange={(event) => { setReferencia(event.target.value); setResult(undefined); }} />
      </label>
      <label><input type="checkbox" checked={confirmado} disabled={busy || !fonte || !selecionada}
        onChange={(event) => setConfirmado(event.target.checked)} /> Confirmo que a coluna e o recorte correspondem à medida original</label>
      <label><input type="checkbox" checked={exportarHtml} disabled={busy}
        onChange={(event) => { setExportarHtml(event.target.checked); setResult(undefined); }} /> Autorizar HTML offline com o agregado deste recorte</label>
      <button type="button" className="btn primary" disabled={busy || !confirmado} onClick={() => void verificar()}>Validar no warehouse</button>
    </>}
    {busy && <p role="status">Consultando o Unity Catalog e o SQL Warehouse.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {result && <>
      <h4>Evidências da validação</h4>
      <ul>
        <li>Mapeamento confirmado na tela · {result.origem} → {result.tabela}.{result.coluna}</li>
        <li>{result.metadados}</li><li>{result.linhagem}</li><li>{result.acesso}</li>
        {result.identidade && <li>Identidade observada · {result.identidade}</li>}
        {result.execucao && <li>Consulta · {result.execucao}</li>}
        <li>{result.comparacao}</li>
      </ul>
      {result.valor && <p>Prévia React · {result.medida} <output>{result.valor}</output></p>}
      <p>Registre o valor observado e o resultado manual do acesso para cada destino. Use os mesmos perfis e recortes do Power BI.</p>
      <div className="payment-table-scroll"><table className="table payment-evidence-table">
        <thead><tr><th>Destino</th><th>Medida</th><th>Visual</th><th>Permissões</th><th>Valor observado</th><th>Comparação</th><th>Teste de acesso</th></tr></thead>
        <tbody>{matriz?.map((row) => <tr key={row.destino}><th scope="row">{row.destino}</th>
          <td>{row.medida}</td><td>{row.visual}</td><td>{row.permissoes}</td>
          <td><input aria-label={'Valor observado em ' + row.destino} inputMode="decimal"
            value={observados[row.destino] ?? ''} onChange={(event) => {
              const value = event.target.value;
              setObservados((previous) => ({ ...previous, [row.destino]: value }));
            }} /></td><td>{row.estado}</td>
          <td><select aria-label={'Teste de acesso em ' + row.destino} value={row.testeAcesso} onChange={(event) => {
            const value = event.target.value;
            setAcessos((previous) => ({ ...previous, [row.destino]: value }));
          }}>
            <option>Pendente</option><option>Comportamento esperado</option><option>Comportamento divergente</option>
          </select></td></tr>)}</tbody>
      </table></div>
      <div className="row wrap">
        <button type="button" className="btn" onClick={() => {
          const { aibi, html, ...evidencia } = result;
          baixar('evidencia-power-bi-uc.json', JSON.stringify({ ...evidencia, matriz }, null, 2), 'application/json');
        }}>Baixar evidência UC</button>
        {result.aibi && <button type="button" className="btn" onClick={() => baixar('medida.lvdash.json', result.aibi!, 'application/json')}>Baixar cartão AI/BI</button>}
        {result.html && <button type="button" className="btn" onClick={() => baixar('medida.html', result.html!, 'text/html')}>Baixar cartão HTML</button>}
      </div>
    </>}
  </section>;
}
