import { useState, type FormEvent } from 'react';
import { comparePowerBIBenchmarks, powerBIBenchmarkKey, readPowerBIBenchmark,
  type PowerBIBenchmark as Sample } from '../../../shared/power-bi-benchmark.ts';

type Props = { baselineId: string; samples: Sample[]; reference?: Sample[]; onSave: (sample: Sample) => void;
  baixar: (name: string, data: string, type: string) => void };

export function PowerBIBenchmark({ baselineId, samples, reference, onSave, baixar }: Props) {
  const [metric, setMetric] = useState('execucao');
  const [error, setError] = useState('');
  const results = samples.map((current) => {
    const matches = reference?.filter((row) => powerBIBenchmarkKey(row) === powerBIBenchmarkKey(current)) ?? [];
    const sameDestination = matches.find((row) => row.destino === current.destino);
    const original = sameDestination ?? (matches.length === 1 ? matches[0] : undefined);
    return { current, original, delta: original && comparePowerBIBenchmarks(original, current) };
  });

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fields = Object.fromEntries(data);
    const sample = { ...fields, amostrasMs: String(fields.amostrasMs ?? '').trim().split(/[\s;]+/).map((entry) =>
      entry ? Number(entry.replace(',', '.')) : Number.NaN) };
    if (!readPowerBIBenchmark(sample)) {
      setError('Informe o indicador, o cenário e de 3 a 30 durações válidas em milissegundos.');
      return;
    }
    setError('');
    onSave(sample);
  }

  return <details>
    <summary>Benchmark de execução e abertura dos indicadores</summary>
    <p>Use o mesmo indicador, recorte, perfil, volume e cenário. Separe cache frio de cache quente e mantenha o mesmo ponto de medição.
      Para abertura, meça da ação do usuário até o valor ficar visível.</p>
    <form className="form" onSubmit={save}>
      <label>Indicador<input name="indicador" maxLength={240} required /></label>
      <label>Cenário de medição<input name="contexto" maxLength={240} required placeholder="Mesmo período, perfil, dados e condições" /></label>
      <label>Destino<select name="destino"><option>Power BI</option><option>AI/BI</option><option>React</option><option>HTML</option></select></label>
      <label>Métrica<select name="metrica" value={metric} onChange={(event) => setMetric(event.target.value)}>
        <option value="execucao">Execução da consulta</option><option value="abertura">Abertura do indicador</option>
      </select></label>
      <label>Ponto de medição<select name="metodo" key={metric}>
        {metric === 'execucao' ? <><option value="motor">Tempo no motor</option><option value="api">API até o resultado</option></>
          : <option value="interacao">Ação até o valor visível</option>}
      </select></label>
      <label>Cache<select name="cache"><option value="quente">Quente</option><option value="frio">Frio</option></select></label>
      <label>Durações em ms<input name="amostrasMs" required maxLength={400} placeholder="1000; 970; 1010" /></label>
      <button className="btn" type="submit">Registrar amostras</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {results.length > 0 && <>
      <div className="payment-table-scroll"><table className="table payment-evidence-table">
        <thead><tr><th>Indicador</th><th>Métrica</th><th>Anterior</th><th>Atual</th><th>Ganho</th></tr></thead>
        <tbody>{results.map(({ current, original, delta }) => <tr key={powerBIBenchmarkKey(current) + current.destino}>
          <th scope="row">{current.indicador}</th><td>{current.metrica} · {current.metodo} · cache {current.cache}<br />{current.contexto}</td>
          <td>{delta ? `${original?.destino} · ${delta.anterior} ms` : 'Sem referência comparável'}</td>
          <td>{current.destino} · {comparePowerBIBenchmarks(current, current)?.atual} ms</td>
          <td>{delta && delta.ganhoPercentual !== null ? delta.ganhoPercentual.toFixed(1) + '%' : '—'}</td>
        </tr>)}</tbody>
      </table></div>
      <button className="btn" type="button" onClick={() => baixar('benchmark-power-bi.json',
        JSON.stringify({ baselineId, resultados: results }, null, 2), 'application/json')}>Baixar comparativo de tempos</button>
    </>}
  </details>;
}
