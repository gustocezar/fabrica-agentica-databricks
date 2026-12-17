import { assessPowerBI } from '../shared/power-bi-assessment.ts';
import { queryPowerBIReference } from './power-bi-reference.ts';
import { randomUUID } from 'node:crypto';
import { catalogSources } from './catalog-report.ts';
import { selectMeasure, validatePowerBI, validPowerBIReference } from './power-bi-validation.ts';
import type { createPaymentSql } from './payment-sql.ts';
import { execFile } from 'node:child_process';
import { mkdtemp, open, readFile, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { powerBIAnalysis, powerBIMaxFile, type PowerBIInventory } from '../shared/power-bi-migration.ts';

const exec = promisify(execFile);
const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));
const demoSource = fileURLToPath(new URL('../docs/exemplos/power-bi-pagamentos/piloto.pbip', import.meta.url));
const base = '/api/power-bi';
type Route = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>) => void;
type Helpers = {
  json: (res: ServerResponse, status: number, value: unknown) => void;
  readBody: <T>(req: IncomingMessage, limit?: number) => Promise<T>;
  HttpError: new (status: number, message: string) => Error;
};

export function registerPowerBIImport(route: Route, { json, readBody, HttpError }: Helpers,
  sql?: ReturnType<typeof createPaymentSql>) {
  let last: { id: string; inventory: PowerBIInventory; expires: number } | undefined;
  const sources = catalogSources();

  function remember(inventory: PowerBIInventory, demo: boolean, link: boolean, source: string) {
    last = { inventory, id: randomUUID(), expires: Date.now() + 30 * 60 * 1000 };
    const baseline = assessPowerBI(inventory, last.id, source, new Date().toISOString());
    return { id: last.id, baseline, referenciaAutomatica: !!(inventory.origem_remota && process.env.FABRICA_POWERBI_QUERY_TOKEN), ...powerBIAnalysis(inventory, demo, link) };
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
    json(res, 200, { fontes: sql ? sources.map(({ table, label, amount, minimumGroup }) =>
      ({ tabela: table, rotulo: label, coluna: amount.column, minimo: minimumGroup })) : [] });
  });

  route('POST', base + '/validar', async (req, res) => {
    const { id, medida, tabela, referencia, exportarHtml, confirmado, consultarOriginal } = await readBody<{
      id?: unknown; medida?: unknown; tabela?: unknown; referencia?: unknown; exportarHtml?: unknown; confirmado?: unknown; consultarOriginal?: unknown;
    }>(req, 8192);
    if (!last || id !== last.id || last.expires <= Date.now()) throw new HttpError(409, 'Reanalise o relatório para validar a versão atual.');
    const measure = selectMeasure(last.inventory, medida);
    const target = sources.find((source) => source.table === tabela);
    if ((consultarOriginal !== undefined && typeof consultarOriginal !== 'boolean') || confirmado !== true || !measure || !target || !validPowerBIReference(referencia) || typeof exportarHtml !== 'boolean') {
      throw new HttpError(400, 'Escolha uma soma compatível, uma fonte autorizada e um valor decimal de referência válido.');
    }
    if (!sql) throw new HttpError(503, 'Configure a conexão do SQL Warehouse para validar.');
    if (active) throw new HttpError(409, 'Já existe uma análise Power BI em andamento.');
    active = true;
    try {
      const original = consultarOriginal === true && !referencia
        ? await queryPowerBIReference(last.inventory.origem_remota, measure.medida, process.env.FABRICA_POWERBI_QUERY_TOKEN)
        : { valor: referencia || undefined, origem: referencia ? 'Captura informada do Power BI' : 'Sem referência do Power BI' };
      const result = await validatePowerBI(sql, measure, target, original.valor ?? '', exportarHtml, original.origem);
      json(res, 200, result);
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
      return { ...remember(report, true, false, 'Exemplo de pagamentos'), exemplo: { dados: JSON.parse(dados), aibi, html } };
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
