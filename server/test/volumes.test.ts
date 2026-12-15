// Volume do UC como pasta de trabalho: caminhos seguros, espelho (download) e devolução das mudanças,
// contra um "workspace" falso que imita /oidc/v1/token e a Files API.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, unlinkSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HOME = mkdtempSync(join(tmpdir(), 'fabrica-vol-'));
process.env.HOME = HOME;
process.env.FABRICA_HOME = join(HOME, '.fabrica');
process.env.DATABRICKS_CLIENT_ID = 'sp-teste';
process.env.DATABRICKS_CLIENT_SECRET = 'segredo-teste';

// Volume falso: caminho → conteúdo (diretórios terminam em '/').
const store = new Map<string, Buffer | null>();
const calls: { method?: string; path: string; match?: string; noneMatch?: string; overwrite: string | null }[] = [];
const failHead = new Set<string>();
const withoutETag = new Set<string>();
const racing = new Map<string, Buffer>();
const v3Host = '123456789.storage.us-west-2.cloud.databricks.com';
let server: Server;
let vol: typeof import('../volumes.ts');

const dirOf = (p: string) => p.replace(/\/[^/]+$/, '');
const tag = (bytes: Buffer) => '"' + createHash('sha256').update(bytes).digest('hex') + '"';
function children(dir: string) {
  const out: { path: string; is_directory: boolean; file_size?: number; name: string }[] = [];
  for (const [p, v] of store) {
    if (dirOf(p) !== dir) continue;
    out.push({ path: p, is_directory: v === null, file_size: v?.length, name: p.split('/').pop()! });
  }
  return out;
}

before(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (url.pathname === '/oidc/v1/token') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ access_token: 'tok', expires_in: 3600 }));
      }
      const m = /^\/api\/(2|3)\.0\/fs\/(files|directories)(\/Volumes\/.*)$/.exec(decodeURIComponent(url.pathname));
      if (!m) return res.writeHead(404).end();
      const [, version, kind, path] = m;
      const match = req.headers['if-match'];
      const noneMatch = req.headers['if-none-match'];
      const overwrite = url.searchParams.get('overwrite');
      calls.push({ method: req.method, path, match, noneMatch, overwrite });
      if (kind === 'directories') {
        if (req.method === 'PUT') {
          if (store.get(path)) return res.writeHead(409).end();
          store.set(path, null);
          return res.writeHead(200).end();
        }
        if (req.method === 'DELETE') {
          store.delete(path);
          return res.writeHead(200).end();
        }
        if (!store.has(path)) return res.writeHead(404).end();
        if (req.method === 'HEAD') return res.writeHead(200).end();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ contents: children(path) }));
      }
      if (req.method === 'HEAD' && failHead.has(path)) return res.writeHead(503).end();
      const raceKey = `${req.method} ${path}`;
      const racingEdit = racing.get(raceKey);
      if (racingEdit) {
        store.set(path, racingEdit);
        racing.delete(raceKey);
      }
      const current = store.get(path);
      if (version === '3' && ((match && (!current || tag(current) !== match)) || (noneMatch === '*' && store.has(path)))) {
        return res.writeHead(412).end();
      }
      if (req.method === 'PUT') {
        if (store.has(path) && (overwrite === 'false' || current === null)) return res.writeHead(409).end();
        const body = Buffer.concat(chunks);
        store.set(path, body);
        return version === '3' ? res.writeHead(200, { ETag: tag(body) }).end() : res.writeHead(204).end();
      }
      if (req.method === 'DELETE') {
        if (!current) return res.writeHead(version === '3' ? 204 : 404).end();
        store.delete(path);
        return res.writeHead(204).end();
      }
      if (!current) return res.writeHead(404).end();
      res.setHeader('Content-Length', current.length);
      if (version === '3' && !withoutETag.has(path)) res.setHeader('ETag', tag(current));
      res.writeHead(200).end(req.method === 'HEAD' ? undefined : current);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  process.env.DATABRICKS_HOST = `http://127.0.0.1:${port}`;
  process.env.FABRICA_FILES_V3_HOST = v3Host;
  const originalFetch = globalThis.fetch;
  mock.method(globalThis, 'fetch', (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== v3Host) return originalFetch(input, init);
    return originalFetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, init);
  });
  vol = await import('../volumes.ts');
});

after(() => {
  mock.restoreAll();
  server.close();
  rmSync(HOME, { recursive: true, force: true });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mutations = (root: string) => calls.filter((call) => call.path.startsWith(root + '/') && (call.method === 'PUT' || call.method === 'DELETE'));

function seed(name: string, files: Record<string, string>): string {
  const root = '/Volumes/cat/sch/vol/' + name;
  store.set(root, null);
  for (const [path, body] of Object.entries(files)) store.set(root + '/' + path, Buffer.from(body));
  return root;
}

test('caminhos: Volume vira espelho em ~/volumes e não escapa de lá nem da pasta da pessoa', () => {
  assert.equal(vol.isVolumePath('/Volumes/cat/sch/vol'), true);
  assert.equal(vol.isVolumePath('/Volumes/cat/sch/vol/a/b'), true);
  assert.equal(vol.isVolumePath('/Volumes/cat/sch'), false);
  assert.equal(vol.isVolumePath('/tmp/x'), false);
  assert.equal(vol.mirrorDirFor('/Volumes/cat/sch/vol/a'), join(HOME, 'volumes', 'cat', 'sch', 'vol', 'a'));
  assert.throws(() => vol.mirrorDirFor('/Volumes/../../../etc'), /inválido/);
  assert.equal(vol.localPath('~/proj'), join(HOME, 'proj'));
  assert.throws(() => vol.localPath('/etc'), /só pastas dentro/);
  assert.throws(() => vol.localPath('~/../outra-pessoa'), /só pastas dentro/);
  assert.equal(vol.ignored('.claude/settings.local.json'), true);
  assert.equal(vol.ignored('app/node_modules/x/index.js'), true);
  assert.equal(vol.ignored('src/main.py'), false);
});

test('espelho: baixa a pasta do Volume e devolve o que o agente cria, altera e apaga', async () => {
  const root = '/Volumes/cat/sch/vol/projeto';
  store.set('/Volumes/cat/sch/vol', null);
  store.set(root, null);
  store.set(`${root}/README.md`, Buffer.from('# oi'));
  store.set(`${root}/dados`, null);
  store.set(`${root}/dados/a.csv`, Buffer.from('x,y\n1,2\n'));
  store.set(`${root}/.claude`, null);
  store.set(`${root}/.claude/settings.local.json`, Buffer.from('{}'));

  const pulled = await vol.pullVolume(root);
  assert.equal(pulled.local, join(HOME, 'volumes', 'cat', 'sch', 'vol', 'projeto'));
  assert.equal(pulled.files, 2, 'baixa README e a.csv, ignora .claude');
  assert.equal(readFileSync(join(pulled.local, 'dados', 'a.csv'), 'utf8'), 'x,y\n1,2\n');
  assert.equal(existsSync(join(pulled.local, '.claude', 'settings.local.json')), false);

  vol.startSync('ag-1', root, pulled.local, pulled);
  await sleep(300);
  writeFileSync(join(pulled.local, 'novo.txt'), 'criado pelo agente');
  writeFileSync(join(pulled.local, 'README.md'), '# alterado');
  unlinkSync(join(pulled.local, 'dados', 'a.csv'));
  mkdirSync(join(pulled.local, 'node_modules'), { recursive: true });
  writeFileSync(join(pulled.local, 'node_modules', 'lixo.js'), 'nao sobe');

  const t0 = Date.now();
  while (Date.now() - t0 < 8000 && !(store.get(`${root}/novo.txt`) && !store.has(`${root}/dados/a.csv`))) await sleep(200);
  assert.equal(store.get(`${root}/novo.txt`)?.toString(), 'criado pelo agente');
  assert.equal(store.get(`${root}/README.md`)?.toString(), '# alterado');
  assert.equal(store.has(`${root}/dados/a.csv`), false, 'apagado no Volume');
  assert.equal(store.has(`${root}/node_modules/lixo.js`), false, 'node_modules não sobe');

  const st = vol.syncStatus('ag-1');
  assert.ok(st && st.uploaded >= 2 && st.deleted >= 1, JSON.stringify(st));

  // Última mudança antes de encerrar: o stopSync grava o pendente.
  writeFileSync(join(pulled.local, 'ultimo.txt'), 'antes de encerrar');
  await sleep(100);
  await vol.stopSync('ag-1');
  assert.equal(store.get(`${root}/ultimo.txt`)?.toString(), 'antes de encerrar');
  assert.equal(vol.syncStatus('ag-1'), null);
});

test('espelho: pasta nova no Volume é criada; pasta grande demais é recusada', async () => {
  store.set('/Volumes/cat/sch/vol', null);
  const pulled = await vol.pullVolume('/Volumes/cat/sch/vol/nova');
  assert.equal(pulled.files, 0);
  assert.equal(store.get('/Volumes/cat/sch/vol/nova'), null, 'criada no Volume');

  const big = '/Volumes/cat/sch/vol/grande';
  store.set(big, null);
  for (let i = 0; i <= vol.MAX_FILES; i++) store.set(`${big}/f${i}.txt`, Buffer.from('x'));
  await assert.rejects(() => vol.pullVolume(big), /mais de 2000 arquivos/);
});


test('mudanças remotas em edição, exclusão e criação preservam os dois lados sem PUT nem DELETE', async () => {
  const root = seed('divergencias', { 'editar.txt': 'antigo', 'apagar.txt': 'antigo' });
  const pulled = await vol.pullVolume(root);
  vol.startSync('divergencias', root, pulled.local, pulled);
  const other = await vol.pullVolume(root);
  assert.equal(other.local, pulled.local);
  vol.startSync('mesmo-espelho', root, other.local, other);

  store.set(root + '/editar.txt', Buffer.from('edicao de outra sessao'));
  store.set(root + '/apagar.txt', Buffer.from('edicao antes da exclusao'));
  store.set(root + '/novo.txt', Buffer.from('criado remotamente'));
  writeFileSync(join(pulled.local, 'editar.txt'), 'edicao local');
  writeFileSync(join(pulled.local, 'novo.txt'), 'criado localmente');
  unlinkSync(join(pulled.local, 'apagar.txt'));
  await vol.stopSync('mesmo-espelho');
  await vol.stopSync('divergencias');

  assert.deepEqual(mutations(root), []);
  assert.equal(store.get(root + '/editar.txt')?.toString(), 'edicao de outra sessao');
  assert.equal(store.get(root + '/apagar.txt')?.toString(), 'edicao antes da exclusao');
  assert.equal(store.get(root + '/novo.txt')?.toString(), 'criado remotamente');
  assert.equal(readFileSync(join(pulled.local, 'editar.txt'), 'utf8'), 'edicao local');
  assert.equal(readFileSync(join(pulled.local, 'novo.txt'), 'utf8'), 'criado localmente');
  assert.equal(existsSync(join(pulled.local, 'apagar.txt')), false);
  const status = vol.syncStatus('divergencias');
  assert.equal(status?.pending, 3);
  assert.deepEqual(status?.changes.map(({ path, kind }) => [path, kind]), [
    ['apagar.txt', 'conflict'], ['editar.txt', 'conflict'], ['novo.txt', 'conflict'],
  ]);
});

test('ETags protegem o intervalo entre a conferência e o PUT ou DELETE', async () => {
  const root = seed('race', { 'alterado.txt': 'base', 'apagado.txt': 'base' });
  const pulled = await vol.pullVolume(root);
  vol.startSync('race', root, pulled.local, pulled);
  writeFileSync(join(pulled.local, 'alterado.txt'), 'local');
  unlinkSync(join(pulled.local, 'apagado.txt'));
  writeFileSync(join(pulled.local, 'criado.txt'), 'novo local');
  for (const key of ['PUT alterado.txt', 'DELETE apagado.txt', 'PUT criado.txt']) {
    const [method, file] = key.split(' ');
    racing.set(method + ' ' + root + '/' + file, Buffer.from('mudanca concorrente'));
  }
  await vol.stopSync('race');

  assert.deepEqual(mutations(root).map(({ method, path, match, noneMatch }) => [method, path.slice(root.length + 1), match, noneMatch]), [
    ['PUT', 'alterado.txt', tag(Buffer.from('base')), undefined],
    ['DELETE', 'apagado.txt', tag(Buffer.from('base')), undefined],
    ['PUT', 'criado.txt', undefined, '*'],
  ]);
  for (const file of ['alterado.txt', 'apagado.txt', 'criado.txt']) {
    assert.equal(store.get(root + '/' + file)?.toString(), 'mudanca concorrente');
  }
  assert.equal(vol.syncStatus('race')?.changes.filter((change) => change.kind === 'conflict').length, 3);
});

test('falha na conferência ou falta de ETag mantém o arquivo pendente até uma nova tentativa', async () => {
  const root = seed('retry', { 'arquivo.txt': 'base' });
  const remote = root + '/arquivo.txt';
  const pulled = await vol.pullVolume(root);
  vol.startSync('retry', root, pulled.local, pulled);
  failHead.add(remote);
  writeFileSync(join(pulled.local, 'arquivo.txt'), 'versao local');
  await vol.stopSync('retry');
  assert.deepEqual(mutations(root), []);
  assert.match(vol.syncStatus('retry')?.changes[0].message ?? '', /HTTP 503/);

  failHead.delete(remote);
  withoutETag.add(remote);
  await vol.changeVolumeSync('retry', root, 'arquivo.txt', 'retry');
  assert.deepEqual(mutations(root), []);
  assert.match(vol.syncStatus('retry')?.changes[0].message ?? '', /ETag/);

  withoutETag.delete(remote);
  await vol.changeVolumeSync('retry', root, 'arquivo.txt', 'retry');
  assert.equal(store.get(remote)?.toString(), 'versao local');
  assert.equal(vol.syncStatus('retry')?.pending, 0);
});

test('a conciliação preserva uma cópia remota e exige nova conferência se a versão mudar', async () => {
  const root = seed('conciliar', { 'arquivo.txt': 'base' });
  const remote = root + '/arquivo.txt';
  const pulled = await vol.pullVolume(root);
  vol.startSync('conciliar', root, pulled.local, pulled);
  store.set(remote, Buffer.from('versao remota'));
  writeFileSync(join(pulled.local, 'arquivo.txt'), 'versao local');
  await vol.stopSync('conciliar');

  await assert.rejects(vol.changeVolumeSync('conciliar', root, '../arquivo.txt', 'review'), { status: 404 });
  await assert.rejects(vol.changeVolumeSync('conciliar', root, 'arquivo.txt', 'apply', 'desconhecido'), { status: 409 });
  const review = await vol.changeVolumeSync('conciliar', root, 'arquivo.txt', 'review');
  assert.ok(review?.copy);
  assert.equal(readFileSync(join(pulled.local, review.copy), 'utf8'), 'versao remota');
  assert.ok(vol.ignored(review.copy));

  store.set(remote, Buffer.from('versao remota mais nova'));
  await vol.changeVolumeSync('conciliar', root, 'arquivo.txt', 'apply', review.id);
  assert.deepEqual(mutations(root), []);
  assert.equal(vol.syncStatus('conciliar')?.changes[0].kind, 'conflict');

  const latest = await vol.changeVolumeSync('conciliar', root, 'arquivo.txt', 'review');
  assert.ok(latest?.copy);
  assert.equal(readFileSync(join(pulled.local, latest.copy), 'utf8'), 'versao remota mais nova');
  writeFileSync(join(pulled.local, 'arquivo.txt'), 'versoes conciliadas');
  await vol.changeVolumeSync('conciliar', root, 'arquivo.txt', 'apply', latest.id);
  assert.equal(store.get(remote)?.toString(), 'versoes conciliadas');
  assert.equal(vol.syncStatus('conciliar')?.pending, 0);
});

test('a retomada recupera o espelho e sua base, mantendo a edição local pendente', async () => {
  const root = seed('reinicio', { 'arquivo.txt': 'base' });
  const pulled = await vol.pullVolume(root);
  writeFileSync(join(pulled.local, 'arquivo.txt'), 'recuperada');
  store.set(root + '/arquivo.txt', Buffer.from('remota após a base'));

  const restarted: typeof vol = await import(new URL('../volumes.ts?reinicio', import.meta.url).href);
  await restarted.pullVolume(root);
  assert.equal(readFileSync(join(pulled.local, 'arquivo.txt'), 'utf8'), 'recuperada');
  const status = restarted.syncStatus('reinicio', root);
  assert.equal(status?.changes[0].path, 'arquivo.txt');
  await restarted.changeVolumeSync('reinicio', root, 'arquivo.txt', 'retry');
  assert.equal(restarted.syncStatus('reinicio')?.changes[0].kind, 'conflict');
  assert.deepEqual(mutations(root), []);
});

test('na Files API 2.0 só cria arquivos com overwrite=false e preserva arquivos existentes', async (t) => {
  delete process.env.FABRICA_FILES_V3_HOST;
  t.after(() => { process.env.FABRICA_FILES_V3_HOST = v3Host; });
  const root = seed('v2', { 'alterar.txt': 'base', 'apagar.txt': 'base' });
  const pulled = await vol.pullVolume(root);
  vol.startSync('v2', root, pulled.local, pulled);
  writeFileSync(join(pulled.local, 'alterar.txt'), 'edicao');
  unlinkSync(join(pulled.local, 'apagar.txt'));
  writeFileSync(join(pulled.local, 'novo.txt'), '');
  await vol.stopSync('v2');
  assert.equal(store.get(root + '/alterar.txt')?.toString(), 'base');
  assert.equal(store.get(root + '/apagar.txt')?.toString(), 'base');
  assert.equal(store.get(root + '/novo.txt')?.length, 0);
  assert.deepEqual(mutations(root).map(({ method, overwrite }) => [method, overwrite]), [['PUT', 'false']]);
  assert.equal(vol.syncStatus('v2')?.changes.length, 2);
});


test('migração para a API 3.0 confere o conteúdo da base 2.0 antes de obter um ETag', async (t) => {
  delete process.env.FABRICA_FILES_V3_HOST;
  t.after(() => { process.env.FABRICA_FILES_V3_HOST = v3Host; });
  const root = seed('upgrade', { 'igual.txt': 'base', 'mudou.txt': 'base' });
  const pulled = await vol.pullVolume(root);
  vol.startSync('upgrade', root, pulled.local, pulled);
  writeFileSync(join(pulled.local, 'igual.txt'), 'alteracao local');
  writeFileSync(join(pulled.local, 'mudou.txt'), 'outra alteracao local');
  await vol.stopSync('upgrade');
  assert.equal(vol.syncStatus('upgrade')?.pending, 2);

  process.env.FABRICA_FILES_V3_HOST = v3Host;
  store.set(root + '/mudou.txt', Buffer.from('versao de outra sessao'));
  await vol.changeVolumeSync('upgrade', root, 'igual.txt', 'retry');
  await vol.changeVolumeSync('upgrade', root, 'mudou.txt', 'retry');
  assert.equal(store.get(root + '/igual.txt')?.toString(), 'alteracao local');
  assert.equal(store.get(root + '/mudou.txt')?.toString(), 'versao de outra sessao');
  assert.deepEqual(mutations(root).map(({ path, match }) => [path, match]), [[root + '/igual.txt', tag(Buffer.from('base'))]]);
  assert.equal(vol.syncStatus('upgrade')?.changes[0].kind, 'conflict');
});

test('a primeira abertura preserva arquivos locais de um espelho anterior sem base', async () => {
  const root = seed('antigo', { 'arquivo.txt': 'remota' });
  const local = vol.mirrorDirFor(root);
  mkdirSync(local, { recursive: true });
  writeFileSync(join(local, 'arquivo.txt'), 'edicao anterior');
  writeFileSync(join(local, 'novo.txt'), 'trabalho anterior');

  const pulled = await vol.pullVolume(root);
  vol.startSync('antigo', root, pulled.local, pulled);
  await vol.stopSync('antigo');
  assert.equal(readFileSync(join(local, 'arquivo.txt'), 'utf8'), 'edicao anterior');
  assert.equal(readFileSync(join(local, 'novo.txt'), 'utf8'), 'trabalho anterior');
  assert.deepEqual(mutations(root), []);
  assert.equal(vol.syncStatus('antigo')?.changes.length, 2);
});

test('trocar uma subpasta local por um link não exporta arquivos de fora do espelho', async () => {
  const root = seed('links', { 'dados/exemplo.txt': 'base remota' });
  store.set(root + '/dados', null);
  const pulled = await vol.pullVolume(root);
  vol.startSync('links', root, pulled.local, pulled);
  const outside = join(HOME, 'fora-do-espelho');
  mkdirSync(outside);
  writeFileSync(join(outside, 'exemplo.txt'), 'bytes de fora do espelho');
  rmSync(join(pulled.local, 'dados'), { recursive: true });
  symlinkSync(outside, join(pulled.local, 'dados'));
  await vol.stopSync('links');

  assert.deepEqual(mutations(root), []);
  assert.equal(store.get(root + '/dados/exemplo.txt')?.toString(), 'base remota');
  assert.match(vol.syncStatus('links')?.changes[0].message ?? '', /links simbólicos/);
});
