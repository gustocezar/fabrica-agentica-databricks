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

export function registerPowerBIImport(route: Route, { json, readBody, HttpError }: Helpers) {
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

  route('POST', base + '/exemplo', async (_req, res) => {
    const result = await run(async (folder) => {
      const output = join(folder, 'kit');
      const report = await inventory(demoSource);
      await python('reconstruir-power-bi.py', output);
      const [dados, aibi, html] = await Promise.all(['react/dados.json', 'pagamentos.lvdash.json', 'pagamentos.html']
        .map((name) => readFile(join(output, name), 'utf8')));
      return { ...powerBIAnalysis(report, true, false), exemplo: { dados: JSON.parse(dados), aibi, html } };
    });
    json(res, 200, result);
  });

  route('POST', base + '/arquivo', async (req, res) => {
    const type = /^application\/vnd\.fabrica\.(pbix|pbit)$/.exec(req.headers['content-type'] ?? '')?.[1];
    if (type !== 'pbix' && type !== 'pbit') throw new HttpError(400, 'Escolha um arquivo PBIX ou PBIT.');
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
      return powerBIAnalysis(await inventory(path), false, false);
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
    const result = await run(async () => powerBIAnalysis(await inventory(link, ...login), false, true));
    json(res, 200, result);
  });
}
