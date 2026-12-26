import { useState } from 'react';
import { assessmentTotal } from '../../../shared/power-bi-assessment.ts';
import { planPowerBIFolder, powerBIFolderLimit, powerBIProjectLimit, powerBIProjectMetadata,
  resolvePowerBIProjectPath, safePowerBIPath } from '../../../shared/power-bi-folder.ts';
import { powerBIMaxFile, type PowerBIAnalysis } from '../../../shared/power-bi-migration.ts';
import { api } from '../api.ts';

const base = '/api/power-bi';
function packageStatus(type: string, analysis?: PowerBIAnalysis) {
  if (type === 'pbit') return 'Template de relatório';
  if (type === 'pbix' && analysis) return analysis.inventario.modelo_binario_no_arquivo
    ? 'Modelo binário detectado no PBIX' : 'Modelo binário não detectado';
  if (type === 'pbip' || type === 'tmdl') return 'Definições de projeto ou modelo';
}

type Row = { path: string; group: string; key: string; type: string; analysis?: PowerBIAnalysis; error?: string };
type Props = { disabled: boolean; onBusy: (value: boolean) => void; onOpen: (result: PowerBIAnalysis, reference?: PowerBIAnalysis['baseline']) => void;
  baixar: (name: string, data: string, type: string) => void };

async function projectBody(files: Map<string, File>, entry: string) {
  const project = files.get(entry)!;
  if (project.size > powerBIProjectLimit) throw new Error('O manifesto PBIP excede o limite do piloto.');
  const manifest = JSON.parse(await project.text());
  const primary = manifest.artifacts?.filter((artifact: { report?: unknown }) => artifact.report);
  if (primary?.length !== 1) throw new Error('O PBIP deve identificar um relatório.');
  const report = resolvePowerBIProjectPath(entry.split('/').slice(0, -1).join('/'), primary[0].report.path);
  const binding = report && files.get(report + '/definition.pbir');
  if (!report || !binding) throw new Error('Selecione uma pasta que inclua a definição PBIR do projeto.');
  if (binding.size > powerBIProjectLimit) throw new Error('A definição PBIR excede o limite do piloto.');
  const model = resolvePowerBIProjectPath(report, JSON.parse(await binding.text()).datasetReference?.byPath?.path);
  const selected = [...files.keys()].filter((path) => path === entry || (path.startsWith(report + '/') ||
    (model && path.startsWith(model + '/'))) && powerBIProjectMetadata(path));
  if (selected.length > 1000 || selected.reduce((sum, path) => sum + files.get(path)!.size, 0) > powerBIProjectLimit) {
    throw new Error('O projeto excede 1.000 arquivos ou 16 MiB de metadados.');
  }
  return { entrada: entry, arquivos: await Promise.all(selected.map(async (path) => [path, await files.get(path)!.text()])) };
}

export function PowerBIFolder({ disabled, onBusy, onOpen, baixar }: Props) {
  const [selected, setSelected] = useState<File[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [references, setReferences] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const plan = planPowerBIFolder(selected.map((file) => ({ path: file.webkitRelativePath || file.name, file })));

  async function analyze() {
    setRows([]);
    setRunning(true);
    onBusy(true);
    try {
      const files = new Map(selected.map((file) => [file.webkitRelativePath || file.name, file]).filter(([path]) => safePowerBIPath(path)) as [string, File][]);
      for (const { path, file, type, group, key } of plan.candidates) {
        const row: Row = { path, type, group, key };
        try {
          if (file.size > powerBIMaxFile) throw new Error('Arquivo acima de 128 MiB. Use o CLI local.');
          row.analysis = type === 'pbip'
            ? await api<PowerBIAnalysis>(base + '/projeto', { body: await projectBody(files, path) })
            : await api<PowerBIAnalysis>(base + '/arquivo', { body: file.slice(0, file.size, 'application/vnd.fabrica.' + type) });
        } catch (err) {
          row.error = (err as Error).message;
        }
        setRows((previous) => [...previous, row]);
      }
    } finally {
      setRunning(false);
      onBusy(false);
    }
  }

  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(row.key) ?? [];
    group.push(row);
    groups.set(row.key, group);
  }
  return <section aria-label="Importar pasta Power BI">
    <h3>Importar pasta Power BI</h3>
    <div className="form">
      <label>Pasta de relatórios
        <input type="file" {...{ webkitdirectory: '' }} multiple disabled={disabled || running} onChange={(event) => {
          setSelected(Array.from(event.target.files ?? [])); setRows([]); setReferences({});
        }} />
      </label>
      <button type="button" className="btn" disabled={disabled || running || !plan.candidates.length}
        onClick={() => void analyze()}>Analisar pasta</button>
    </div>
    {selected.length > 0 && <p>{plan.candidates.length} candidatos · limite de {powerBIFolderLimit} por lote.
      {plan.ignored > 0 && ' ' + plan.ignored + ' arquivos auxiliares, não elegíveis ou acima do limite do lote.'}</p>}
    {running && <p role="status">Arquivos processados {rows.length} de {plan.candidates.length}.</p>}
    {rows.length > 0 && <>
      <p>{rows.filter((row) => row.analysis).length} analisados · {rows.filter((row) => row.error).length} com erro.
        Os grupos sugerem versões pelo nome da pasta e do arquivo. Confira antes de escolher a referência.</p>
      {[...groups.values()].map((items) => <details open key={items[0].key}>
        <summary>{items[0].group} · {items.length} {items.length === 1 ? 'arquivo' : 'arquivos'}</summary>
        {items.filter((row) => row.analysis?.baseline).length > 1 && <label>Baseline de referência para {items[0].group}
          <select value={references[items[0].key] ?? ''} onChange={(event) => {
            const value = event.target.value;
            setReferences((previous) => ({ ...previous, [items[0].key]: value }));
          }}>
            <option value="">Escolher versão</option>
            {items.filter((row) => row.analysis?.baseline).map((row) => <option key={row.path} value={row.path}>{row.path}</option>)}
          </select>
        </label>}
        <ul>{items.map((row) => <li key={row.path}>
          <strong>{row.path}</strong> · {row.type.toUpperCase()}
          {packageStatus(row.type, row.analysis) && ' · ' + packageStatus(row.type, row.analysis)}
          {row.error && <p>{row.error}</p>}
          {row.analysis?.baseline && <p>{row.analysis.baseline.secoes.filter((section) => ['tabelas','joins','medidas','regras'].includes(section.id))
            .map((section) => section.titulo.split(' · ')[0] + ' ' + (assessmentTotal(section) ?? 'indisponível')).join(' · ')}</p>}
          {row.analysis && <button type="button" className="btn" disabled={disabled || running}
            onClick={() => onOpen(row.analysis!, items.find((item) => item.path === references[row.key] && item !== row)?.analysis?.baseline)}>Abrir assessment de {row.path.split('/').at(-1)}</button>}
        </li>)}</ul>
      </details>)}
      <button type="button" className="btn" disabled={running} onClick={() => baixar('lote-power-bi.json',
        JSON.stringify({ versao: 1, grupos: [...groups.values()].map((items) => ({ grupo: items[0].group,
          arquivos: items.map(({ path, type, analysis, error }) => ({ path, type, baseline: analysis?.baseline, conteudo: packageStatus(type, analysis), error })) })) }, null, 2),
        'application/json')}>Baixar manifesto do lote</button>
    </>}
  </section>;
}
