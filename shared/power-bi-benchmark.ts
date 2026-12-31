export type PowerBIBenchmark = {
  indicador: string;
  metrica: 'execucao' | 'abertura';
  contexto: string;
  cache: 'frio' | 'quente';
  metodo: 'motor' | 'api' | 'interacao';
  destino: 'Power BI' | 'AI/BI' | 'React' | 'HTML';
  amostrasMs: number[];
};

export function readPowerBIBenchmark(value: unknown): value is PowerBIBenchmark {
  if (!value || typeof value !== 'object') return false;
  const input = value as PowerBIBenchmark;
  const label = (x: unknown) => typeof x === 'string' && x.trim().length > 0 && x.length <= 240;
  return label(input.indicador) && label(input.contexto) &&
    ['Power BI', 'AI/BI', 'React', 'HTML'].includes(input.destino) &&
    ['frio', 'quente'].includes(input.cache) &&
    ((input.metrica === 'abertura' && input.metodo === 'interacao') ||
      (input.metrica === 'execucao' && ['motor', 'api'].includes(input.metodo))) &&
    Array.isArray(input.amostrasMs) && input.amostrasMs.length >= 3 && input.amostrasMs.length <= 30 &&
    input.amostrasMs.every((ms) => Number.isFinite(ms) && ms >= 0 && ms <= 3600000);
}

export function powerBIBenchmarkKey(row: PowerBIBenchmark) {
  return JSON.stringify([row.indicador.trim(), row.metrica, row.contexto.trim(), row.cache, row.metodo]);
}

export function comparePowerBIBenchmarks(before: PowerBIBenchmark, after: PowerBIBenchmark) {
  if (!readPowerBIBenchmark(before) || !readPowerBIBenchmark(after) ||
      powerBIBenchmarkKey(before) !== powerBIBenchmarkKey(after)) return undefined;
  const median = (samples: number[]) => {
    const sorted = samples.toSorted((a, b) => a - b);
    return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
  };
  const anterior = median(before.amostrasMs);
  const atual = median(after.amostrasMs);
  return { anterior, atual, delta: anterior - atual, ganhoPercentual: anterior > 0 ? (anterior - atual) / anterior * 100 : null };
}
