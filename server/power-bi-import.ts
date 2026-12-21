import { powerBIFolderLimit, powerBIProjectLimit, powerBIProjectMetadata, safePowerBIPath } from '../shared/power-bi-folder.ts';
import { assessPowerBI } from '../shared/power-bi-assessment.ts';
import { queryPowerBIReference } from './power-bi-reference.ts';
import { randomUUID } from 'node:crypto';
import { catalogSources, readPeriod } from './catalog-report.ts';
import { selectMeasure, validatePowerBI, validPowerBIReference } from './power-bi-validation.ts';
import type { createPaymentSql } from './payment-sql.ts';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { powerBIAnalysis, powerBIMaxFile, normalizePowerBIDecimal, type PowerBIInventory } from '../shared/power-bi-migration.ts';

const exec = promisify(execFile);
const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));
const demoSource = fileURLToPath(new URL('../docs/exemplos/power-bi-pagamentos/piloto.pbip', import.meta.url));
const base = '/api/power-bi';
type Route = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>) => void;
type PeriodResult = {
  from: string;
  to: string;
  referencia: string;
  valor?: string;
  estado: 'Homologado' | 'Divergente' | 'Pendente';
  linhagem: string;
  execucao?: string;
  metadados?: string;
  identidade?: string;
  diagnostico?: { acao: string };
};
type Assessment = {
  source: PowerBIInventory;
  expires: number;
  months?: Record<string, number>;
  checkpoint?: Map<string, PeriodResult>;
};
type Helpers = {
  json: (res: ServerResponse, status: number, value: unknown) => void;
  readBody: <T>(req: IncomingMessage, limit?: number) => Promise<T>;
  HttpError: new (status: number, message: string) => Error;
};

export function registerPowerBIImport(route: Route, { json, readBody, HttpError }: Helpers,
  sql?: ReturnType<typeof createPaymentSql>) {
  const assessments = new Map<string, Assessment>();
  const sources = catalogSources();

  function remember(inventory: PowerBIInventory, demo: boolean, link: boolean, source: string) {
    const timestamp = Date.now();
    for (const [key, entry] of assessments) if (entry.expires <= timestamp) assessments.delete(key);
    if (assessments.size >= powerBIFolderLimit) assessments.delete(assessments.keys().next().value!);
    const id = randomUUID();
    // Only keep the model fields used to validate a measure, not all of the report layouts from a batch.
    assessments.set(id, { source: { ...inventory, paginas: [], linhagem_visual: [], marcadores: [] }, expires: timestamp + 30 * 60 * 1000 });
    const baseline = assessPowerBI(inventory, id, source, new Date(timestamp).toISOString());
    return { id, baseline, referenciaAutomatica: !!(inventory.origem_remota && process.env.FABRICA_POWERBI_QUERY_TOKEN), ...powerBIAnalysis(inventory, demo, link) };
  }
  let active = false;

  async function python(script: string, ...args: string[]) {
    try {
      return (await exec(process.env.FABRICA_POWERBI_PYTHON || 'python3', [join(scripts, script), ...args], {
        maxBuffer: 16 * 1024 * 1024, timeout: 300_000, windowsHide: true,
      })).stdout;
    } catch (err) {
      const error = err as { code?: string; killed?: boolean; stderr?: string };
      const message = error.stderr?.split(/\r?\n/).find((line) => line.startsWith('Falha na leitura: '));
      if (error.code === 'ENOENT') throw new HttpError(503, 'Configure Python 3.10+ para a importação Power BI.');
      if (error.killed) throw new HttpError(504, 'Tempo limite da análise Power BI atingido.');
      throw new HttpError(422, message ?? 'Não foi possível analisar a definição Power BI.');
    }
  }

  async function run<T>(task: (folder: string) => Promise<T>) {
    if (active) throw new HttpError(409, 'Já existe uma análise Power BI em andamento.');
    active = true;
    try {
      const folder = await mkdtemp(join(tmpdir(), 'fabrica-power-bi-'));
      try {
        return await task(folder);
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    } finally {
      active = false;
    }
  }

  async function inventory(source: string, ...flags: string[]): Promise<PowerBIInventory> {
    return JSON.parse(await python('inspecionar-power-bi.py', source, ...flags));
  }

  route('GET', base + '/uc', (_req, res) => {
    json(res, 200, { fontes: sql ? sources.map(({ table, label, amount, minimumGroup, dateKey }) =>
      ({ tabela: table, rotulo: label, coluna: amount.column, minimo: minimumGroup, data: dateKey?.label })) : [] });
  });

  route('POST', base + '/validar', async (req, res) => {
    const { id, medida, tabela, referencia, exportarHtml, confirmado, consultarOriginal } = await readBody<{
      id?: unknown; medida?: unknown; tabela?: unknown; referencia?: unknown; exportarHtml?: unknown; confirmado?: unknown; consultarOriginal?: unknown;
    }>(req, 8192);
    const reference = typeof id === 'string' ? assessments.get(id) : undefined;
    if (!reference || reference.expires <= Date.now()) throw new HttpError(409, 'Reanalise o relatório para validar a versão atual.');
    const measure = selectMeasure(reference.source, medida);
    const target = sources.find((source) => source.table === tabela);
    if ((consultarOriginal !== undefined && typeof consultarOriginal !== 'boolean') || confirmado !== true || !measure || !target || !validPowerBIReference(referencia) || typeof exportarHtml !== 'boolean') {
      throw new HttpError(400, 'Escolha uma soma compatível, uma fonte autorizada e um valor decimal de referência válido.');
    }
    if (!sql) throw new HttpError(503, 'Configure a conexão do SQL Warehouse para validar.');
    if (active) throw new HttpError(409, 'Já existe uma análise Power BI em andamento.');
    active = true;
    try {
      const original = consultarOriginal === true && !referencia
        ? await queryPowerBIReference(reference.source.origem_remota, measure.medida, process.env.FABRICA_POWERBI_QUERY_TOKEN)
        : { valor: referencia || undefined, origem: referencia ? 'Captura informada do Power BI' : 'Sem referência do Power BI' };
      const result = await validatePowerBI(sql, measure, target, original.valor ?? '', exportarHtml, original.origem);
      const origin = reference.source.modelo?.tabelas.find((table) => table.nome === measure.soma?.tabela);
      result.candidatoUC = origin?.objetos_uc_candidatos?.find((object) => object.toLowerCase() === target.table);
      json(res, 200, result);
    } finally {
      active = false;
    }
  });

  route('POST', base + '/homologar-recortes', async (req, res) => {
    const input = await readBody<{ id?: unknown; medida?: unknown; tabela?: unknown; confirmado?: unknown; retomar?: unknown;
      recortes?: { from?: unknown; to?: unknown; referencia?: unknown }[] }>(req, 8192);
    const assessment = typeof input.id === 'string' ? assessments.get(input.id) : undefined;
    if (!assessment || assessment.expires <= Date.now()) throw new HttpError(409, 'Reanalise o relatório para homologar os recortes.');
    const measure = selectMeasure(assessment.source, input.medida);
    const periods = Array.isArray(input.recortes) && input.recortes.length === 2 ? input.recortes.map((item) => {
      const range = readPeriod(item);
      const expected = typeof item?.referencia === 'string' ? normalizePowerBIDecimal(item.referencia) : null;
      return range && expected !== null ? { ...range, referencia: expected } : undefined;
    }) : [];
    const [basePeriod, comparisonPeriod] = periods;
    if (input.confirmado !== true || !measure || !basePeriod || !comparisonPeriod ||
      (basePeriod.from === comparisonPeriod.from && basePeriod.to === comparisonPeriod.to)) {
      throw new HttpError(400, 'Informe dois recortes distintos, as referências do Power BI e confirme o mesmo contexto.');
    }
    const target = sources.find((source) => source.table === input.tabela);
    const connection = sql;
    if (!assessment.months && (!target?.dateKey || !connection)) {
      throw new HttpError(400, 'Selecione uma fonte autorizada com coluna de data configurada.');
    }
    if (active) throw new HttpError(409, 'Já existe uma análise Power BI em andamento.');
    active = true;
    try {
      const plans = [basePeriod, comparisonPeriod].map(period => {
        const month = period.from.slice(0, 7);
        if (assessment.months) {
          const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
          if (period.from !== month + '-01' || period.to !== end || !Object.hasOwn(assessment.months, month)) {
            throw new HttpError(400, 'No exemplo, selecione janeiro ou fevereiro de 2026 completos.');
          }
        }
        const key = JSON.stringify([input.medida, measure.assinatura, target?.table, target?.amount.column,
          target?.dateKey?.column, period.from, period.to, period.referencia]);
        return { period, month, key };
      });
      const previous = input.retomar === true ? assessment.checkpoint : undefined;
      const checkpoint = new Map<string, PeriodResult>();
      for (const { key } of plans) {
        const saved = previous?.get(key);
        if (saved?.estado === 'Homologado') checkpoint.set(key, saved);
      }
      assessment.checkpoint = checkpoint;
      const results = [];
      for (const { period, month, key } of plans) {
        let result = checkpoint.get(key);
        const reutilizado = !!result;
        if (!result && assessment.months) {
          const valor = String(assessment.months[month] / 100);
          result = { ...period, valor, estado: valor === period.referencia ? 'Homologado' : 'Divergente',
            linhagem: 'Fixture local de pagamentos', execucao: 'fixture-pagamentos-' + randomUUID(),
            ...(valor !== period.referencia && { diagnostico: {
              acao: 'A consulta sintética retornou o valor registrado na fixture. Revise a referência e retome este recorte.',
            } }) };
        } else if (!result && target && connection) {
          const observed = await validatePowerBI(connection, measure, target, period.referencia, false, 'Captura informada do Power BI', period);
          const valor = observed.valor;
          const lineage = observed.linhagem.startsWith('Evento visível');
          result = { ...period, valor, linhagem: observed.linhagem, execucao: observed.execucao,
            metadados: observed.metadados, identidade: observed.identidade, diagnostico: observed.diagnostico,
            estado: valor === undefined ? 'Pendente' : normalizePowerBIDecimal(valor) !== period.referencia ? 'Divergente'
              : lineage && observed.execucao && !observed.diagnostico ? 'Homologado' : 'Pendente' };
        }
        if (!result) throw new Error('Fonte de homologação indisponível.');
        if (result.estado === 'Homologado') checkpoint.set(key, result);
        results.push({ ...result, reutilizado });
      }
      json(res, 200, { versao: 1, baseline: input.id, medida: measure.medida, assinatura: measure.assinatura,
        fonte: assessment.months ? 'Fixture sintética' : target?.table, coluna: target?.amount.column, homologado: results.every(row => row.estado === 'Homologado'), recortes: results });
    } finally {
      active = false;
    }
  });

  route('POST', base + '/exemplo', async (_req, res) => {
    const result = await run(async (folder) => {
      const output = join(folder, 'kit');
      const report = await inventory(demoSource);
      await python('reconstruir-power-bi.py', output);
      const [dados, aibi, html] = await Promise.all(['react/dados.json', 'pagamentos.lvdash.json', 'pagamentos.html']
        .map((name) => readFile(join(output, name), 'utf8')));
      const snapshot = JSON.parse(dados);
      const analysis = remember(report, true, false, 'Exemplo de pagamentos');
      assessments.get(analysis.id)!.months = snapshot.porPeriodo;
      return { ...analysis, exemplo: { dados: snapshot, aibi, html } };
    });
    json(res, 200, result);
  });

  route('POST', base + '/arquivo', async (req, res) => {
    const type = /^application\/vnd\.fabrica\.(pbix|pbit|tmdl|zip)$/.exec(req.headers['content-type'] ?? '')?.[1];
    if (!type) throw new HttpError(400, 'Escolha PBIX, PBIT, TMDL ou ZIP de TMDL.');
    if (Number(req.headers['content-length']) > powerBIMaxFile) throw new HttpError(413, 'O limite de upload é 128 MiB.');
    const result = await run(async (folder) => {
      const path = join(folder, 'origem.' + type);
      const file = await open(path, 'wx', 0o600);
      try {
        let bytes = 0;
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          bytes += chunk.byteLength;
          if (bytes > powerBIMaxFile) throw new HttpError(413, 'O limite de upload é 128 MiB.');
          await file.writeFile(chunk);
        }
        if (!bytes) throw new HttpError(400, 'O arquivo selecionado está vazio.');
      } finally {
        await file.close();
      }
      return remember(await inventory(path), false, false, type.toUpperCase());
    });
    json(res, 200, result);
  });

  route('POST', base + '/projeto', async (req, res) => {
    const { entrada, arquivos } = await readBody<{ entrada?: unknown; arquivos?: unknown }>(req, 24 * 1024 * 1024);
    if (!safePowerBIPath(entrada) || !entrada.toLowerCase().endsWith('.pbip') || !Array.isArray(arquivos) ||
        arquivos.length === 0 || arquivos.length > 1000) {
      throw new HttpError(400, 'Informe um projeto PBIP com até 1.000 arquivos de definição.');
    }
    const files = new Map<string, string>();
    let size = 0;
    for (const pair of arquivos) {
      if (!Array.isArray(pair) || pair.length !== 2) throw new HttpError(400, 'Definição do projeto inválida.');
      const [path, content] = pair;
      if (!safePowerBIPath(path) || !powerBIProjectMetadata(path) || typeof content !== 'string' || files.has(path)) {
        throw new HttpError(400, 'O projeto contém um caminho inválido, duplicado ou não suportado.');
      }
      size += Buffer.byteLength(content);
      if (size > powerBIProjectLimit) throw new HttpError(413, 'O projeto excede 16 MiB de metadados.');
      files.set(path, content);
    }
    if (!files.has(entrada)) throw new HttpError(400, 'O manifesto PBIP está ausente.');
    const result = await run(async (folder) => {
      for (const [path, content] of files) {
        const destination = join(folder, path);
        await mkdir(dirname(destination), { recursive: true });
        await writeFile(destination, content, { mode: 0o600, flag: 'wx' });
      }
      return remember(await inventory(join(folder, entrada)), false, false, 'PBIP');
    });
    json(res, 200, result);
  });

  route('POST', base + '/link', async (req, res) => {
    const { link } = await readBody<{ link?: unknown }>(req, 4096);
    if (typeof link !== 'string' || !link.startsWith('https://')) {
      throw new HttpError(400, 'Informe o endereço HTTPS do relatório Power BI ou Fabric.');
    }
    const { FABRICA_FABRIC_TENANT_ID, FABRICA_FABRIC_CLIENT_ID, FABRICA_FABRIC_TOKEN } = process.env;
    const login = !FABRICA_FABRIC_TOKEN && FABRICA_FABRIC_TENANT_ID && FABRICA_FABRIC_CLIENT_ID
      ? ['--login-fabric', FABRICA_FABRIC_TENANT_ID, FABRICA_FABRIC_CLIENT_ID] : [];
    const result = await run(async () => remember(await inventory(link, ...login), false, true, 'Link do Power BI'));
    json(res, 200, result);
  });
}
