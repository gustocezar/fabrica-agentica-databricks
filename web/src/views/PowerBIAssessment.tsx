import { PowerBIBenchmark } from './PowerBIBenchmark.tsx';
import { powerBIBenchmarkKey, type PowerBIBenchmark as Sample } from '../../../shared/power-bi-benchmark.ts';
import { useState } from 'react';
import { assessmentTotal, comparePowerBIBaselines, readPowerBIBaseline,
  type PowerBIBaseline } from '../../../shared/power-bi-assessment.ts';

type Props = { baseline: PowerBIBaseline; previous?: PowerBIBaseline; baixar: (name: string, data: string, type: string) => void };

const provenanceLabels = {
  arquivo: 'Arquivo recebido',
  'definicoes-pbip': 'Definições PBIP recebidas',
  inventario: 'Inventário observado',
};

function Provenance({ provenance }: { provenance: PowerBIBaseline['proveniencia'] }) {
  return provenance
    ? <p>{provenanceLabels[provenance.tipo]} · SHA-256 <code style={{ overflowWrap: 'anywhere' }}>{provenance.sha256}</code></p>
    : null;
}

export function PowerBIAssessment({ baseline, previous, baixar }: Props) {
  const [reference, setReference] = useState<PowerBIBaseline | undefined>(previous);
  const [benchmarks, setBenchmarks] = useState<Sample[]>(baseline.benchmarks ?? []);
  const [error, setError] = useState('');
  const comparison = reference && comparePowerBIBaselines(reference, baseline);

  async function load(file?: File) {
    setError('');
    setReference(undefined);
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      setError('A baseline deve ter até 16 MiB.');
      return;
    }
    try {
      const data = readPowerBIBaseline(JSON.parse(await file.text()));
      if (!data) throw new Error('Formato de baseline incompatível.');
      setReference(data);
    } catch {
      setError('Selecione um JSON de baseline exportado pela Fábrica.');
    }
  }

  return <section aria-label="Assessment e baseline Power BI">
    <h3>Assessment e baseline</h3>
    <p>{baseline.origem} · {new Date(baseline.criadoEm).toLocaleString('pt-BR')}</p>
    <Provenance provenance={baseline.proveniencia} />
    <p>Os totais representam as definições encontradas. A cobertura parcial indica que o formato ou o leitor pode omitir itens.</p>
    <div className="payment-table-scroll"><table className="table payment-evidence-table">
      <thead><tr><th>Indicador do inventário</th><th>Quantidade</th><th>Cobertura</th><th>Itens</th></tr></thead>
      <tbody>{baseline.secoes.map((row) => <tr key={row.id}>
        <th scope="row">{row.titulo}</th><td>{assessmentTotal(row) ?? '—'}</td>
        <td>{row.cobertura === 'declarado' ? 'Declarada' : row.cobertura === 'parcial' ? 'Parcial' : 'Indisponível'}</td>
        <td>{row.itens.length > 0 && <details><summary>Ver itens</summary>
          <ul>{row.itens.map((item, index) => <li key={item.chave + index}>{item.descricao}
            {item.quantidade === undefined ? '' : ' · ' + item.quantidade}</li>)}</ul>
        </details>}</td>
      </tr>)}</tbody>
    </table></div>
    {baseline.propostas && <details>
      <summary>Melhorias propostas</summary>
      <div className="payment-table-scroll"><table className="table payment-evidence-table">
        <thead><tr><th>Área</th><th>Prioridade</th><th>Sinal</th><th>Proposta</th><th>Como validar</th></tr></thead>
        <tbody>{baseline.propostas.map((p) => <tr key={p.area}><th scope="row">{p.area}</th>
          <td>{p.prioridade}</td><td>{p.sinal}</td><td>{p.proposta}</td><td>{p.aceite}</td>
        </tr>)}</tbody>
      </table></div>
    </details>}
    <PowerBIBenchmark baselineId={baseline.id} samples={benchmarks} reference={reference?.benchmarks}
      baixar={baixar} onSave={(sample) => setBenchmarks((previous) => [...previous.filter((row) =>
        row.destino !== sample.destino || powerBIBenchmarkKey(row) !== powerBIBenchmarkKey(sample)).slice(-99), sample])} />
    <div className="row wrap">
      <button type="button" className="btn" onClick={() => baixar('baseline-power-bi.json', JSON.stringify({ ...baseline, benchmarks }, null, 2), 'application/json')}>
        Baixar baseline Power BI
      </button>
      <label>Comparar com baseline anterior
        <input type="file" accept=".json,application/json" onChange={(event) => void load(event.target.files?.[0])} />
      </label>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {reference && comparison && <>
      <h4>Matriz de evolução do inventário</h4>
      <p>Referência {reference.origem} · {new Date(reference.criadoEm).toLocaleString('pt-BR')}</p>
      <Provenance provenance={reference.proveniencia} />
      <div className="payment-table-scroll"><table className="table payment-evidence-table">
        <thead><tr><th>Indicador</th><th>Antes</th><th>Agora</th><th>Novos</th><th>Não encontrados</th><th>Alterados</th><th>Cobertura</th></tr></thead>
        <tbody>{comparison.map((row) => <tr key={row.id}>
          <th scope="row">{row.titulo}</th><td>{row.antes ?? '—'}</td><td>{row.agora ?? '—'}</td>
          {[row.novos, row.naoEncontrados, row.alterados].map((entries, index) => <td key={index}>
            {row.cobertura === 'Indisponível' ? '—' : !entries.length ? '0' : <details>
              <summary>{entries.length}</summary><ul>{entries.map((entry, i) => <li key={i}>{entry}</li>)}</ul>
            </details>}
          </td>)}<td>{row.cobertura}</td>
        </tr>)}</tbody>
      </table></div>
      <button type="button" className="btn" onClick={() => baixar('evolucao-power-bi.json',
        JSON.stringify({ baseline: reference.id, atual: baseline.id, comparacao: comparison }, null, 2), 'application/json')}>
        Baixar matriz de evolução
      </button>
    </>}
  </section>;
}
