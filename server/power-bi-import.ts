import { powerBIFolderLimit, powerBIProjectLimit, powerBIProjectMetadata, safePowerBIPath } from '../shared/power-bi-folder.ts';
import { assessPowerBI, type PowerBIProvenance } from '../shared/power-bi-assessment.ts';
import { queryPowerBIReference } from './power-bi-reference.ts';
import { createHash, randomUUID } from 'node:crypto';
import { catalogSources, readPeriod } from './catalog-report.ts';
import { selectMeasure, validatePowerBI, validPowerBIReference } from './power-bi-validation.ts';
import type { createPaymentSql } from './payment-sql.ts';
import { execFile } from 'node:child_process';
import { lstat, mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { FABRICA_HOME } from './config.ts';
import { localOutput, saveLocalJson } from './private-local-output.ts';
import { powerBIAnalysis, powerBIMaxFile, normalizePowerBIReviewValue, type PowerBIInventory, type PowerBIReviewReceipt } from '../shared/power-bi-migration.ts';

const exec = promisify(execFile);
const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));
const demoSource = fileURLToPath(new URL('../docs/exemplos/power-bi-pagamentos/piloto.pbip', import.meta.url));
const base = '/api/power-bi';
type Route = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse, params: string[]) => void | Promise<void>) => void;
type Period = { from: string; to: string; referencia: string | null };
type PeriodResult = Period & {
  valor?: string | null;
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
  signature: string;
};
type Checkpoint = {
  versao: 1;
  contexto: string;
  medida: number;
  tabela: string;
  recortes: Period[];
  aprovados: { chave: string; resultado: PeriodResult }[];
};

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function checkpointPath() {
  const folder = await localOutput(join(FABRICA_HOME, 'power-bi'));
  if (process.platform !== 'win32' && ((await lstat(folder)).mode & 0o077)) throw new Error('Diretório compartilhado.');
  return join(folder, 'homologacao-recortes.json');
}

async function readCheckpoint(path: string): Promise<Checkpoint | undefined> {
  const file = await lstat(path).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (!file) return;
  if (!file.isFile() || file.size > 32_768 || (process.platform !== 'win32' && (file.mode & 0o077))) {
    throw new Error('Checkpoint fora das condições de armazenamento privado.');
  }
  const saved: Checkpoint | null = JSON.parse(await readFile(path, 'utf8'));
  if (saved?.versao === 1 && typeof saved.contexto === 'string' && typeof saved.tabela === 'string' &&
      Number.isSafeInteger(saved.medida) && Array.isArray(saved.recortes) && saved.recortes.length === 2 &&
      saved.recortes.every(period => readPeriod(period) && period.referencia !== undefined &&
        normalizePowerBIReviewValue(period.referencia) === period.referencia) &&
      Array.isArray(saved.aprovados) && saved.aprovados.length <= 2 &&
      saved.aprovados.every(entry => typeof entry?.chave === 'string' && entry.resultado?.estado === 'Homologado' &&
        normalizePowerBIReviewValue(entry.resultado.valor) !== undefined && typeof entry.resultado.execucao === 'string' &&
        typeof entry.resultado.linhagem === 'string')) return saved;
}

type Helpers = {
  json: (res: ServerResponse, status: number, value: unknown) => void;
  readBody: <T>(req: IncomingMessage, limit?: number) => Promise<T>;
  HttpError: new (status: number, message: string) => Error;
};

export function registerPowerBIImport(route: Route, { json, readBody, HttpError }: Helpers,
  sql?: ReturnType<typeof createPaymentSql>) {
  const assessments = new Map<string, Assessment>();
  const sources = catalogSources();

  function remember(inventory: PowerBIInventory, demo: boolean, link: boolean, source: string, origin?: string, inputHash?: PowerBIProvenance) {
    const timestamp = Date.now();
    for (const [key, entry] of assessments) if (entry.expires <= timestamp) assessments.delete(key);
    if (assessments.size >= powerBIFolderLimit) assessments.delete(assessments.keys().next().value!);
    const id = randomUUID();
    // Only keep the model fields used to validate a measure, not all of the report layouts from a batch.
    assessments.set(id, { source: { ...inventory, paginas: [], linhagem_visual: [], marcadores: [] }, expires: timestamp + 30 * 60 * 1000, signature: digest([inventory, origin]) });
    const baseline = assessPowerBI(inventory, id, source, new Date(timestamp).toISOString(),
      inputHash ?? { tipo: 'inventario', sha256: digest(inventory) });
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
      const matchingPartitions = origin?.particoes?.filter(partition =>
        partition.objeto_uc_candidato?.toLowerCase() === target.table);
      if (matchingPartitions?.length) result.particoesCandidatasUC = matchingPartitions.map(partition => partition.nome);
      json(res, 200, result);
    } finally {
      active = false;
    }
  });

  function checkpointContext(assessment: Assessment, table: string) {
    if (assessment.months) return digest(['fixture', assessment.signature, assessment.months]);
    const target = sources.find(source => source.table === table);
    if (sql && target?.dateKey) {
      return digest(['warehouse', assessment.signature, sql.checkpointScope, target.table, target.amount,
        target.dateKey.column, target.minimumGroup]);
    }
  }

  function checkpointError() {
    return new HttpError(503, 'Não foi possível usar o checkpoint privado. Verifique as permissões e mantenha FABRICA_HOME fora do Git. Para substituir um checkpoint ilegível, inicie uma nova homologação.');
  }

  route('GET', base + '/homologar-recortes/:id', async (_req, res, [id]) => {
    const assessment = assessments.get(id);
    if (!assessment || assessment.expires <= Date.now()) throw new HttpError(409, 'Reanalise o relatório para retomar a homologação.');
    try {
      const saved = await readCheckpoint(await checkpointPath());
      const plan = saved && saved.contexto === checkpointContext(assessment, saved.tabela) &&
        selectMeasure(assessment.source, saved.medida)
        ? { medida: saved.medida, tabela: saved.tabela, recortes: saved.recortes } : null;
      json(res, 200, { plano: plan });
    } catch {
      throw checkpointError();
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
      const expected = normalizePowerBIReviewValue(item?.referencia);
      return range && expected !== undefined ? { ...range, referencia: expected } : undefined;
    }) : [];
    const [basePeriod, comparisonPeriod] = periods;
    if (input.confirmado !== true || !measure || !basePeriod || !comparisonPeriod ||
      (basePeriod.from === comparisonPeriod.from && basePeriod.to === comparisonPeriod.to)) {
      throw new HttpError(400, 'Informe dois recortes distintos, as referências do Power BI e confirme o mesmo contexto.');
    }
    const target = sources.find((source) => source.table === input.tabela);
    const connection = sql;
    const table = assessment.months ? '' : target?.table ?? '';
    const context = checkpointContext(assessment, table);
    if (!context || typeof input.medida !== 'number') {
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
        const key = digest([context, input.medida, measure.assinatura, period]);
        return { period, month, key };
      });
      let path: string;
      let previous: Checkpoint | undefined;
      try {
        path = await checkpointPath();
        if (input.retomar === true) previous = await readCheckpoint(path);
      } catch {
        throw checkpointError();
      }
      const checkpoint = new Map<string, PeriodResult>();
      if (previous?.contexto === context) {
        for (const { key, period } of plans) {
          const saved = previous.aprovados.find(entry => entry.chave === key)?.resultado;
          if (saved && saved.from === period.from && saved.to === period.to && saved.referencia === period.referencia &&
              normalizePowerBIReviewValue(saved.valor) === period.referencia) checkpoint.set(key, saved);
        }
      }
      const measureIndex = input.medida;
      const saveCheckpoint = async () => {
        const snapshot: Checkpoint = { versao: 1, contexto: context, medida: measureIndex, tabela: table,
          recortes: plans.map(({ period }) => period), aprovados: [...checkpoint].map(([chave, resultado]) => ({ chave, resultado })) };
        try {
          await saveLocalJson(path, snapshot);
        } catch {
          throw checkpointError();
        }
      };
      // Record the active plan before the first query and each approval before the next query.
      await saveCheckpoint();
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
          const observed = await validatePowerBI(connection, measure, target, period.referencia ?? '', false, 'Captura informada do Power BI', period);
          const valor = observed.valorEmBranco ? null : normalizePowerBIReviewValue(observed.valor);
          const lineage = observed.linhagem.startsWith('Evento visível');
          result = { ...period, valor, linhagem: observed.linhagem, execucao: observed.execucao,
            metadados: observed.metadados, identidade: observed.identidade, diagnostico: observed.diagnostico,
            estado: valor === undefined ? 'Pendente' : valor !== period.referencia ? 'Divergente'
              : lineage && observed.execucao && !observed.diagnostico ? 'Homologado' : 'Pendente' };
        }
        if (!result) throw new Error('Fonte de homologação indisponível.');
        if (!reutilizado && result.estado === 'Homologado') {
          checkpoint.set(key, result);
          await saveCheckpoint();
        }
        results.push({ ...result, reutilizado });
      }
      const homologado = results.every(row => row.estado === 'Homologado');
      const recibo: PowerBIReviewReceipt | undefined = homologado ? {
        versao: 1, escopo: 'dois-recortes',
        intencaoSha256: digest([context, measureIndex, measure.assinatura, plans.map(({ period }) => period)]),
        resultadoSha256: digest(results.map(({ reutilizado: _reutilizado, ...evidencia }) => evidencia)),
      } : undefined;
      json(res, 200, { versao: 1, baseline: input.id, medida: measure.medida, assinatura: measure.assinatura,
        fonte: assessment.months ? 'Fixture sintética' : target?.table, coluna: target?.amount.column,
        homologado, recibo, recortes: results });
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

  async function uploaded<T>(req: IncomingMessage, types: readonly string[],
    use: (path: string, type: string, fingerprint: string, folder: string) => Promise<T>) {
    const type = /^application\/vnd\.fabrica\.(pbix|pbit|tmdl|zip)$/.exec(req.headers['content-type'] ?? '')?.[1];
    if (!type || !types.includes(type)) throw new HttpError(400, 'Escolha um arquivo ' + types.join(', ').toUpperCase() + '.');
    if (Number(req.headers['content-length']) > powerBIMaxFile) throw new HttpError(413, 'O limite de upload é 128 MiB.');
    return run(async (folder) => {
      const path = join(folder, 'origem.' + type);
      const file = await open(path, 'wx', 0o600);
      const fingerprint = createHash('sha256');
      try {
        let bytes = 0;
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          bytes += chunk.byteLength;
          if (bytes > powerBIMaxFile) throw new HttpError(413, 'O limite de upload é 128 MiB.');
          fingerprint.update(chunk);
          await file.writeFile(chunk);
        }
        if (!bytes) throw new HttpError(400, 'O arquivo selecionado está vazio.');
      } finally {
        await file.close();
      }
      return use(path, type, fingerprint.digest('hex'), folder);
    });
  }

  route('POST', base + '/arquivo', async (req, res) => {
    const result = await uploaded(req, ['pbix', 'pbit', 'tmdl', 'zip'], async (path, type, fingerprint) =>
      remember(await inventory(path), false, false, type.toUpperCase(), fingerprint, { tipo: 'arquivo', sha256: fingerprint }));
    json(res, 200, result);
  });

  route('POST', base + '/extrair', async (req, res) => {
    const { archive, editable } = await uploaded(req, ['pbix', 'pbit'], async (path, _type, _fingerprint, folder) => {
      const output = join(folder, 'definicoes.zip');
      const result = JSON.parse(await python('extrair-power-bi.py', path, output));
      return { archive: await readFile(output), editable: result.projetoPBIP === true };
    });
    const name = editable ? 'projeto-power-bi.zip' : 'definicoes-power-bi.zip';
    res.writeHead(200, {
      'Content-Type': 'application/zip', 'Content-Length': archive.length, 'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename="${name}"`, 'X-Fabrica-PBIP': editable ? '1' : '0',
    });
    res.end(archive);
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
      const fingerprint = digest([entrada, [...files.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)]);
      return remember(await inventory(join(folder, entrada)), false, false, 'PBIP', fingerprint,
        { tipo: 'definicoes-pbip', sha256: fingerprint });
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
    const result = await run(async () => remember(await inventory(link, ...login), false, true, 'Link do Power BI', link));
    json(res, 200, result);
  });
}
