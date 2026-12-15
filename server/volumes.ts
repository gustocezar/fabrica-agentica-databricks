// Pastas de trabalho no Databricks Apps: a pasta da pessoa no container e os Volumes do Unity Catalog.
//
// O container do Apps não monta /Volumes. Um Volume escolhido como pasta de trabalho vira um espelho
// local (~/volumes/<catálogo>/<schema>/<volume>/…): a Fábrica baixa a pasta quando o agente sobe e
// sincroniza alterações pela Files API com a identidade da pessoa. A versão do download
// protege alterações concorrentes no arquivo remoto.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import { basename, join, resolve, dirname, sep } from 'node:path';
import { FABRICA_HOME, HOME } from './config.ts';
import { gatewayToken, spCredential, workspaceUrl } from './gateway.ts';
import type { VolumeChange, VolumeReview } from '../shared/types.ts';

export const MIRROR_ROOT = join(HOME, 'volumes');
export const MAX_FILES = 2000;
export const MAX_BYTES = 500 * 1024 * 1024;
/** Fica fora do espelho (nos dois sentidos): config local do Claude, dependências, git e temporários. */
const REVIEW_DIR = '.fabrica-volume-conflitos';
const IGNORE = [/(^|\/)\.claude(\/|$)/, /(^|\/)node_modules(\/|$)/, /(^|\/)\.git(\/|$)/, /(^|\/)__pycache__(\/|$)/, /(^|\/)\.venv(\/|$)/, /\.sw[po]$/, /~$/, /(^|\/)\.DS_Store$/];
export const ignored = (rel: string) => rel.split('/').includes(REVIEW_DIR) || IGNORE.some((r) => r.test(rel));

export interface BrowseEntry {
  name: string;
  path: string;
  kind: 'dir' | 'catalog' | 'schema' | 'volume' | 'file';
}
export interface BrowseResult {
  path: string;
  parent: string | null;
  /** Pode ser usada como pasta de trabalho (a sua pasta, ou dentro de um Volume). */
  selectable: boolean;
  /** Aviso para a pessoa (ex.: lista parcial porque falta um escopo). */
  aviso?: string;
  entries: BrowseEntry[];
}

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

type RequestOptions = { method?: string; body?: Buffer | string; headers?: Record<string, string>; token?: string };

async function call(path: string, init: RequestOptions = {}, origin = workspaceUrl(), redirect: RequestRedirect = 'follow'): Promise<Response> {
  let body: BodyInit | undefined;
  if (Buffer.isBuffer(init.body)) {
    const { buffer, byteOffset, byteLength } = init.body;
    body = buffer instanceof ArrayBuffer
      ? new Uint8Array(buffer, byteOffset, byteLength)
      : new Uint8Array(init.body);
  } else {
    body = init.body;
  }
  return fetch(`${origin}${path}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${init.token ?? (await gatewayToken())}`, ...(init.headers ?? {}) },
    body,
    redirect,
    signal: AbortSignal.timeout(120_000),
  });
}

async function callJson<T>(path: string, token?: string): Promise<T> {
  const r = await call(path, { token });
  if (!r.ok) throw new Error(`${path.split('?')[0]}: HTTP ${r.status} ${(await r.text()).slice(0, 160)}`);
  return (await r.json()) as T;
}

export function isVolumePath(p: string): boolean {
  return /^\/Volumes\/[^/]+\/[^/]+\/[^/]+(\/|$)/.test(p);
}

/** "/Volumes/cat/sch/vol/a" → "~/volumes/cat/sch/vol/a" (nunca fora de ~/volumes). */
export function mirrorDirFor(volumePath: string): string {
  const rel = volumePath.replace(/^\/Volumes\/?/, '').replace(/\/+$/, '');
  const local = resolve(MIRROR_ROOT, rel);
  if (!local.startsWith(MIRROR_ROOT + sep)) throw new Error('caminho de Volume inválido');
  return local;
}

/** Caminho local dentro da pasta da pessoa (aceita ~), nunca fora dela. */
export function localPath(p: string): string {
  const abs = resolve(p.replace(/^~(?=$|\/)/, HOME));
  if (abs !== HOME && !abs.startsWith(HOME + sep)) throw new Error('só pastas dentro da sua pasta no app');
  return abs;
}

// ---------------- navegação (seletor de pastas) ----------------

export async function browse(path: string): Promise<BrowseResult> {
  const p = (path ?? '').trim().replace(/\/+$/, '');
  if (!p) {
    return {
      path: '',
      parent: null,
      selectable: false,
      entries: [
        { name: 'Minha pasta no app', path: HOME, kind: 'dir' },
        { name: 'Volumes do Unity Catalog', path: '/Volumes', kind: 'dir' },
      ],
    };
  }
  if (p === '/Volumes' || p.startsWith('/Volumes/')) {
    const parts = p.split('/').filter(Boolean); // Volumes, catálogo, schema, volume, …
    const parent = parts.length === 1 ? '' : '/' + parts.slice(0, -1).join('/');
    if (parts.length <= 3) {
      // Catálogos → schemas → volumes, com paginação (a API do Unity Catalog devolve em páginas).
      const [url, key, kind] =
        parts.length === 1
          ? ['/api/2.1/unity-catalog/catalogs?max_results=1000', 'catalogs', 'catalog' as const]
          : parts.length === 2
            ? [`/api/2.1/unity-catalog/schemas?catalog_name=${encodeURIComponent(parts[1])}&max_results=1000`, 'schemas', 'schema' as const]
            : [`/api/2.1/unity-catalog/volumes?catalog_name=${encodeURIComponent(parts[1])}&schema_name=${encodeURIComponent(parts[2])}&max_results=1000`, 'volumes', 'volume' as const];
      const list = async (token?: string) => {
        const names: string[] = [];
        let pageToken = '';
        do {
          const j = await callJson<Record<string, unknown>>(pageToken ? `${url}&page_token=${encodeURIComponent(pageToken)}` : url, token);
          for (const it of (j[key] as { name: string }[] | undefined) ?? []) names.push(it.name);
          pageToken = String(j.next_page_token ?? '');
        } while (pageToken && names.length < 5000);
        return names;
      };
      let names: string[];
      let aviso: string | undefined;
      try {
        names = await list();
      } catch (err) {
        // A API de volumes exige o escopo `unity-catalog`, que apps não podem pedir. Com o escopo `sql` da
        // pessoa, SHOW VOLUMES no warehouse do app lista os volumes que ela enxerga; senão, os do app.
        if (!/required scopes/i.test((err as Error).message) || kind !== 'volume') throw err;
        const viaSql = await showVolumes(parts[1], parts[2]).catch(() => null);
        if (viaSql) names = viaSql;
        else {
          names = await list((await spCredential()).token);
          aviso = 'Lista parcial (só os volumes que o app enxerga). Você pode digitar o caminho do Volume no campo: /Volumes/catálogo/schema/volume/…';
        }
      }
      const entries = names
        .filter((n) => !(kind === 'schema' && n === 'information_schema'))
        .map((n) => ({ name: n, path: `${p}/${n}`, kind }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return { path: p, parent, selectable: false, entries, aviso };
    }
    const entries: BrowseEntry[] = [];
    let pageToken = '';
    do {
      const q = pageToken ? `?page_token=${encodeURIComponent(pageToken)}` : '';
      const j = await callJson<{ contents?: { path: string; is_directory: boolean; name?: string }[]; next_page_token?: string }>(`/api/2.0/fs/directories${enc(p)}${q}`);
      for (const c of j.contents ?? []) {
        const name = c.name ?? c.path.split('/').pop() ?? c.path;
        entries.push({ name, path: c.path.replace(/\/+$/, ''), kind: c.is_directory ? 'dir' : 'file' });
      }
      pageToken = j.next_page_token ?? '';
    } while (pageToken && entries.length < 1000);
    entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1));
    return { path: p, parent, selectable: true, entries };
  }
  const abs = localPath(p);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new Error(`pasta não existe: ${abs}`);
  const entries = readdirSync(abs, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => ({ name: e.name, path: join(abs, e.name), kind: 'dir' as const }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { path: abs, parent: abs === HOME ? '' : dirname(abs), selectable: true, entries };
}

/** Cria uma pasta (na sua pasta ou num Volume). */
export async function makeDir(path: string): Promise<string> {
  const p = path.trim().replace(/\/+$/, '');
  if (isVolumePath(p)) {
    const r = await call(`/api/2.0/fs/directories${enc(p)}`, { method: 'PUT' });
    if (!r.ok) throw new Error(`não consegui criar ${p}: HTTP ${r.status} ${(await r.text()).slice(0, 160)}`);
    return p;
  }
  const abs = localPath(p);
  mkdirSync(abs, { recursive: true });
  return abs;
}

/** Volumes de um schema por SQL (SHOW VOLUMES), com a identidade da pessoa, no warehouse do app. */
async function showVolumes(catalog: string, schema: string): Promise<string[] | null> {
  const warehouse = process.env.FABRICA_SQL_WAREHOUSE_ID;
  if (!warehouse) return null;
  const q = (n: string) => '`' + n.replace(/`/g, '``') + '`';
  const r = await call('/api/2.0/sql/statements', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ warehouse_id: warehouse, statement: `SHOW VOLUMES IN ${q(catalog)}.${q(schema)}`, wait_timeout: '30s', format: 'JSON_ARRAY', disposition: 'INLINE' }),
  });
  if (!r.ok) return null;
  const j = (await r.json()) as { status?: { state?: string }; manifest?: { schema?: { columns?: { name: string }[] } }; result?: { data_array?: string[][] } };
  if (j.status?.state !== 'SUCCEEDED') return null;
  const idx = (j.manifest?.schema?.columns ?? []).findIndex((c) => /volume/i.test(c.name));
  return (j.result?.data_array ?? []).map((row) => row[idx >= 0 ? idx : row.length - 1]).filter(Boolean);
}

// ---------------- espelho de um Volume ----------------

export interface SyncStatus {
  agentId: string;
  volume: string;
  local: string;
  downloaded: { files: number; bytes: number };
  uploaded: number;
  deleted: number;
  pending: number;
  lastSyncAt: number | null;
  errors: string[];
  changes: VolumeChange[];
}

type Base = { kind: 'file'; digest: string; etag: string | null } | { kind: 'directory' | 'unknown' };
type Remote = { kind: 'file'; etag: string | null } | { kind: 'directory' | 'missing' };
type Local = { kind: 'file'; digest: string; body: Buffer } | { kind: 'directory' | 'missing' };
type Downloaded = SyncStatus['downloaded'];
type Snapshot = { downloaded: Downloaded; entries: [string, Base][] };
type Review = { id: string; remote: Remote };

interface Mirror {
  volume: string;
  local: string;
  manifest: string;
  downloaded: Downloaded;
  base: Map<string, Base>;
  uploaded: number;
  deleted: number;
  lastSyncAt: number | null;
  errors: string[];
  agents: Set<string>;
  dirty: Set<string>;
  changes: Map<string, VolumeChange>;
  reviews: Map<string, Review>;
  queue: Promise<unknown>;
  watcher?: FSWatcher;
  timer?: NodeJS.Timeout;
}

const mirrors = new Map<string, Mirror>();
const pulls = new Map<string, Promise<Mirror>>();
const byAgent = new Map<string, Mirror>();
const volumeError = (status: number, message: string) => Object.assign(new Error(message), { status });
const digest = (body: Buffer | string) => createHash('sha256').update(body).digest('hex');
const strongETag = (r: Response) => {
  const value = r.headers.get('etag');
  return value && /^"[\x21\x23-\x7e]+"$/.test(value) ? value : null;
};

function filesV3Origin(): string | undefined {
  const host = process.env.FABRICA_FILES_V3_HOST?.trim();
  if (!host) return undefined;
  if (!/^[0-9]+\.storage\.[a-z0-9-]+\.(?:cloud\.databricks\.com|gcp\.databricks\.com|azuredatabricks\.net)$/i.test(host)) {
    throw new Error('host regional da Files API 3.0 inválido');
  }
  const workspaceId = process.env.DATABRICKS_WORKSPACE_ID;
  if (workspaceId && !host.startsWith(workspaceId + '.')) throw new Error('o host regional não pertence a este workspace');
  return 'https://' + host;
}

function filesRequest(kind: 'files' | 'directories', path: string, options?: RequestOptions, query = ''): Promise<Response> {
  const origin = filesV3Origin();
  const endpoint = '/api/' + (origin ? '3.0' : '2.0') + '/fs/' + kind + enc(path) + query;
  return origin ? call(endpoint, options, origin, 'error') : call(endpoint, options);
}

function validRelative(rel: string): boolean {
  return rel.split('/').every((part) => part && part !== '.' && part !== '..' && !part.includes('\0') && !part.includes('\\'));
}

function checkedPath(root: string, rel: string): string {
  if (!validRelative(rel)) throw volumeError(400, 'Caminho inválido no espelho.');
  if (root !== MIRROR_ROOT && !root.startsWith(MIRROR_ROOT + sep)) throw new Error('Raiz do espelho inválida.');
  const parents = root === MIRROR_ROOT ? [] : root.slice(MIRROR_ROOT.length + 1).split(sep);
  let at = MIRROR_ROOT;
  if (lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('O diretório de espelhos é um link simbólico.');
  for (const part of [...parents, ...rel.split('/')]) {
    at = join(at, part);
    if (lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('O espelho não sincroniza links simbólicos.');
  }
  return at;
}

function localVersion(s: Mirror, rel: string): Local {
  const path = checkedPath(s.local, rel);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return { kind: 'missing' };
  if (stat.isDirectory()) return { kind: 'directory' };
  if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Somente arquivos regulares de até 500 MiB podem ser sincronizados.');
  const body = readFileSync(path);
  return { kind: 'file', body, digest: digest(body) };
}

function sameLocal(local: Local, base: Base | undefined): boolean {
  if (!base) return local.kind === 'missing';
  if (base.kind === 'directory') return local.kind === 'directory';
  return base.kind === 'file' && local.kind === 'file' && base.digest === local.digest;
}

function localPaths(local: string, at = ''): string[] {
  const paths: string[] = [];
  const dir = at ? checkedPath(local, at) : checkedPath(MIRROR_ROOT, local.slice(MIRROR_ROOT.length + 1).split(sep).join('/'));
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const rel = at ? at + '/' + ent.name : ent.name;
    if (ignored(rel) || !validRelative(rel)) continue;
    paths.push(rel);
    if (ent.isDirectory()) paths.push(...localPaths(local, rel));
  }
  return paths;
}

async function readVolumeFile(response: Response): Promise<Buffer> {
  if (Number(response.headers.get('content-length')) > MAX_BYTES) {
    await response.body?.cancel();
    throw new Error('O arquivo remoto excede 500 MiB.');
  }
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, bytes);
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) {
        await reader.cancel();
        throw new Error('O arquivo remoto excede 500 MiB.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

function emptyMirror(volume: string, local: string): Mirror {
  const manifest = join(FABRICA_HOME, 'volume-mirrors', digest(workspaceUrl() + '\n' + volume) + '.json');
  return {
    volume, local, manifest, downloaded: { files: 0, bytes: 0 }, base: new Map(), queue: Promise.resolve(),
    uploaded: 0, deleted: 0, lastSyncAt: null, errors: [], agents: new Set(), dirty: new Set(),
    changes: new Map(), reviews: new Map(),
  };
}

function persist(s: Mirror): void {
  const snapshot: Snapshot = { downloaded: s.downloaded, entries: [...s.base] };
  mkdirSync(dirname(s.manifest), { recursive: true, mode: 0o700 });
  const temp = s.manifest + '.tmp';
  writeFileSync(temp, JSON.stringify(snapshot), { mode: 0o600 });
  renameSync(temp, s.manifest);
}

function restore(s: Mirror): boolean {
  if (!existsSync(s.manifest) || !existsSync(s.local)) return false;
  const snapshot = JSON.parse(readFileSync(s.manifest, 'utf8')) as Snapshot;
  s.downloaded = snapshot.downloaded;
  s.base = new Map(snapshot.entries);
  for (const rel of new Set([...s.base.keys(), ...localPaths(s.local)])) {
    try {
      const local = localVersion(s, rel);
      if (!sameLocal(local, s.base.get(rel))) {
        s.changes.set(rel, { path: rel, kind: 'unverified', message: 'Alteração local recuperada. Confira o Volume para sincronizar.' });
      }
    } catch (err) {
      s.changes.set(rel, { path: rel, kind: 'unverified', message: (err as Error).message });
    }
  }
  return true;
}

function queue<T>(s: Mirror, fn: () => Promise<T>): Promise<T> {
  const result = s.queue.then(fn);
  s.queue = result.catch(() => {});
  return result;
}

async function listTree(root: string, at: string, files: { path: string; size: number }[], dirs: string[]): Promise<void> {
  let pageToken = '';
  do {
    const query = pageToken ? '?page_token=' + encodeURIComponent(pageToken) : '';
    const response = await filesRequest('directories', at, {}, query);
    if (!response.ok) throw new Error('listagem do Volume: HTTP ' + response.status);
    const data = await response.json() as { contents?: { path: string; is_directory: boolean; file_size?: number }[]; next_page_token?: string };
    for (const entry of data.contents ?? []) {
      const path = entry.path.replace(/\/+$/, '');
      if (dirname(path) !== at || !validRelative(path.slice(root.length + 1))) throw new Error('Caminho inesperado na listagem do Volume.');
      if (ignored(path.slice(root.length + 1))) continue;
      if (entry.is_directory) {
        dirs.push(path);
        await listTree(root, path, files, dirs);
      } else {
        files.push({ path, size: entry.file_size ?? 0 });
        if (files.length > MAX_FILES) throw new Error('a pasta do Volume tem mais de ' + MAX_FILES + ' arquivos — escolha uma subpasta');
      }
    }
    pageToken = data.next_page_token ?? '';
  } while (pageToken);
}

async function initialize(s: Mirror): Promise<Mirror> {
  if (restore(s)) return s;
  mkdirSync(s.local, { recursive: true });
  const existing = localPaths(s.local);
  const head = await filesRequest('directories', s.volume, { method: 'HEAD' });
  if (head.status === 404) {
    const created = await filesRequest('directories', s.volume, { method: 'PUT' });
    if (!created.ok) throw new Error('criação da pasta: HTTP ' + created.status);
  } else if (!head.ok) throw new Error('sem acesso à pasta do Volume: HTTP ' + head.status);
  const files: { path: string; size: number }[] = [];
  const dirs: string[] = [];
  await listTree(s.volume, s.volume, files, dirs);
  const bytes = files.reduce((total, f) => total + f.size, 0);
  if (bytes > MAX_BYTES) throw new Error('a pasta do Volume excede o limite de 500 MiB — escolha uma subpasta');

  for (const dir of dirs) {
    const rel = dir.slice(s.volume.length + 1);
    try {
      const local = checkedPath(s.local, rel);
      if (!existsSync(local)) mkdirSync(local, { recursive: true });
      s.base.set(rel, { kind: lstatSync(local).isDirectory() ? 'directory' : 'unknown' });
    } catch (err) {
      if (!existing.some((path) => rel === path || rel.startsWith(path + '/'))) throw err;
      s.base.set(rel, { kind: 'unknown' });
    }
  }
  let next = 0;
  const worker = async () => {
    while (next < files.length) {
      const file = files[next++];
      const rel = file.path.slice(s.volume.length + 1);
      const response = await filesRequest('files', file.path);
      if (!response.ok) throw new Error('download de ' + rel + ': HTTP ' + response.status);
      const body = await readVolumeFile(response);
      const hash = digest(body);
      let local: string;
      try { local = checkedPath(s.local, rel); }
      catch (err) {
        if (!existing.some((path) => rel === path || rel.startsWith(path + '/'))) throw err;
        s.base.set(rel, { kind: 'unknown' });
        continue;
      }
      mkdirSync(dirname(local), { recursive: true });
      try { writeFileSync(local, body, { flag: 'wx' }); }
      catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err; }
      const current = localVersion(s, rel);
      s.base.set(rel, current.kind === 'file' && current.digest === hash
        ? { kind: 'file', etag: strongETag(response), digest: hash }
        : { kind: 'unknown' });
    }
  };
  const workers = await Promise.allSettled(Array.from({ length: Math.min(6, files.length) }, worker));
  for (const result of workers) if (result.status === 'rejected') throw result.reason;
  for (const rel of existing) if (!s.base.has(rel)) s.base.set(rel, { kind: 'unknown' });
  for (const [path, base] of s.base) if (base.kind === 'unknown') {
    s.changes.set(path, { path, kind: 'unverified', message: 'O arquivo local foi preservado. A versão de origem precisa ser verificada.' });
  }
  s.downloaded = { files: files.length, bytes };
  persist(s);
  return s;
}

export async function pullVolume(volumePath: string): Promise<{ local: string; files: number; bytes: number }> {
  const volume = volumePath.replace(/\/+$/, '');
  if (!isVolumePath(volume) || !validRelative(volume.slice(1))) throw new Error('escolha uma pasta dentro de um Volume válido');
  const local = mirrorDirFor(volume);
  mkdirSync(MIRROR_ROOT, { recursive: true });
  if (lstatSync(MIRROR_ROOT).isSymbolicLink()) throw new Error('O diretório de espelhos é um link simbólico.');
  checkedPath(MIRROR_ROOT, volume.slice('/Volumes/'.length));

  let s = mirrors.get(volume);
  if (!s) {
    for (const other of [...mirrors.keys(), ...pulls.keys()]) {
      if (volume.startsWith(other + '/') || other.startsWith(volume + '/')) {
        throw new Error('Já existe um espelho para uma pasta sobreposta. Use a mesma raiz do Volume.');
      }
    }
    let pull = pulls.get(volume);
    if (!pull) {
      pull = initialize(emptyMirror(volume, local)).then((mirror) => {
        mirrors.set(volume, mirror);
        return mirror;
      }).finally(() => pulls.delete(volume));
      pulls.set(volume, pull);
    }
    s = await pull;
  }
  return { local: s.local, ...s.downloaded };
}

async function remoteVersion(s: Mirror, rel: string): Promise<Remote> {
  const path = s.volume + '/' + rel;
  const file = await filesRequest('files', path, { method: 'HEAD' });
  if (file.ok) return { kind: 'file', etag: strongETag(file) };
  if (file.status !== 404) throw new Error('Não foi possível conferir a versão remota (HTTP ' + file.status + ').');
  const dir = await filesRequest('directories', path, { method: 'HEAD' });
  if (dir.ok) return { kind: 'directory' };
  if (dir.status === 404) return { kind: 'missing' };
  throw new Error('Não foi possível conferir o caminho remoto (HTTP ' + dir.status + ').');
}

function saveBase(s: Mirror, rel: string, base: Base | undefined): void {
  const previous = s.base.get(rel);
  if (base) s.base.set(rel, base);
  else s.base.delete(rel);
  try { persist(s); }
  catch (err) {
    if (previous) s.base.set(rel, previous);
    else s.base.delete(rel);
    throw err;
  }
}

const conflict = () => volumeError(409, 'O arquivo mudou no Volume. Concilie as duas versões antes de sincronizar.');
const unavailable = () => new Error('A versão remota exige um ETag forte da Files API 3.0 para alterar ou excluir o arquivo.');

async function checkVersion(s: Mirror, rel: string, base: Base | undefined, remote: Remote): Promise<void> {
  if (!base && remote.kind === 'missing') return;
  if (base?.kind === 'directory' && remote.kind === 'directory') return;
  if (base?.kind !== 'file' || remote.kind !== 'file') throw conflict();
  if (!filesV3Origin() || !remote.etag) throw unavailable();
  if (base.etag === remote.etag) return;
  if (base.etag) throw conflict();

  // Espelhos antigos (2.0) anotam o hash do download. Ao migrar, só aceite
  // um ETag se sua versão ainda tiver exatamente os bytes daquela base.
  const copy = await filesRequest('files', s.volume + '/' + rel, { headers: { 'If-Match': remote.etag } });
  if (copy.status === 412 || copy.status === 404) throw conflict();
  if (!copy.ok || strongETag(copy) !== remote.etag) throw unavailable();
  if (digest(await readVolumeFile(copy)) !== base.digest) throw conflict();
}

async function applyChange(s: Mirror, rel: string, local: Local, remote: Remote): Promise<void> {
  const path = s.volume + '/' + rel;
  const v3 = Boolean(filesV3Origin());
  let next: Base | undefined;
  let mutation: 'put' | 'delete' | undefined;
  let response: Response | undefined;
  if (local.kind === 'directory') {
    if (remote.kind === 'file') throw conflict();
    if (remote.kind === 'missing') response = await filesRequest('directories', path, { method: 'PUT' });
    next = { kind: 'directory' };
  } else if (local.kind === 'file') {
    if (remote.kind === 'directory') throw conflict();
    if (remote.kind === 'file' && (!v3 || !remote.etag)) throw unavailable();
    const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream', 'Content-Length': String(local.body.length) };
    if (v3) {
      if (remote.kind === 'file' && remote.etag) headers['If-Match'] = remote.etag;
      else headers['If-None-Match'] = '*';
    }
    response = await filesRequest('files', path, { method: 'PUT', headers, body: local.body }, v3 ? '' : '?overwrite=false');
    mutation = 'put';
    next = { kind: 'file', etag: strongETag(response), digest: local.digest };
  } else if (remote.kind === 'directory') {
    throw new Error('A pasta remota foi preservada. Exclua a pasta no Volume e tente novamente.');
  } else if (remote.kind === 'file') {
    if (!v3 || !remote.etag) throw unavailable();
    response = await filesRequest('files', path, { method: 'DELETE', headers: { 'If-Match': remote.etag } });
    mutation = 'delete';
  }

  if (response && !response.ok) {
    if ([404, 409, 412].includes(response.status)) throw conflict();
    throw new Error('Não foi possível sincronizar (HTTP ' + response.status + ').');
  }
  saveBase(s, rel, next);
  if (mutation === 'put') s.uploaded++;
  if (mutation === 'delete') s.deleted++;
}

async function syncPath(s: Mirror, rel: string, reviewed?: Remote): Promise<void> {
  try {
    const local = localVersion(s, rel);
    const base = s.base.get(rel);
    if (reviewed || !sameLocal(local, base)) {
      const remote = await remoteVersion(s, rel);
      if (reviewed) {
        if (reviewed.kind !== remote.kind || (reviewed.kind === 'file' && (remote.kind !== 'file' || reviewed.etag !== remote.etag))) throw conflict();
      } else if (!(local.kind === 'missing' && remote.kind === 'missing')) {
        await checkVersion(s, rel, base, remote);
      }
      await applyChange(s, rel, local, remote);
    }
    s.changes.delete(rel);
    s.reviews.delete(rel);
  } catch (err) {
    const kind = (err as { status?: number }).status === 409 ? 'conflict' : 'unverified';
    s.changes.set(rel, { path: rel, kind, message: (err as Error).message });
    s.reviews.delete(rel);
  }
  s.lastSyncAt = Date.now();
}

function flush(s: Mirror, scan = false): Promise<void> {
  if (s.timer) clearTimeout(s.timer);
  s.timer = undefined;
  return queue(s, async () => {
    const batch = new Set(s.dirty);
    s.dirty.clear();
    if (scan) {
      for (const rel of [...s.base.keys(), ...localPaths(s.local)]) batch.add(rel);
    } else {
      for (const rel of [...batch]) {
        // Uma árvore movida para dentro ou para fora pode gerar só um evento na raiz.
        try {
          const local = checkedPath(s.local, rel);
          if (lstatSync(local, { throwIfNoEntry: false })?.isDirectory()) {
            for (const child of localPaths(s.local, rel)) batch.add(child);
          }
        } catch { /* syncPath registra o erro por caminho */ }
        for (const child of s.base.keys()) if (child.startsWith(rel + '/')) batch.add(child);
      }
    }
    for (const rel of [...batch].sort()) if (!s.changes.has(rel)) await syncPath(s, rel);
  });
}

export function startSync(agentId: string, volumePath: string, local: string, _downloaded: Downloaded): void {
  const s = mirrors.get(volumePath.replace(/\/+$/, ''));
  if (!s || s.local !== local) throw new Error('Espelho do Volume não inicializado.');
  byAgent.set(agentId, s);
  s.agents.add(agentId);
  if (s.watcher) return;
  s.watcher = watch(s.local, { recursive: true }, (_event, name) => {
    if (!name) return;
    const rel = String(name).split(sep).join('/');
    if (!validRelative(rel) || ignored(rel) || s.changes.has(rel)) return;
    s.dirty.add(rel);
    s.timer ??= setTimeout(() => void flush(s), 2000);
  });
  s.watcher.on('error', (err) => { s.errors = [...s.errors.slice(-9), err.message]; });
  void flush(s, true).catch((err) => { s.errors = [...s.errors.slice(-9), (err as Error).message]; });
}

function knownMirror(agentId: string, volumePath?: string): Mirror | undefined {
  const known = byAgent.get(agentId);
  if (known || !volumePath) return known;
  const volume = volumePath.replace(/\/+$/, '');
  if (pulls.has(volume)) return undefined;
  const s = mirrors.get(volume) ?? emptyMirror(volume, mirrorDirFor(volume));
  if (!mirrors.has(volume) && !restore(s)) return undefined;
  mirrors.set(volume, s);
  byAgent.set(agentId, s);
  return s;
}

export async function stopSync(agentId: string, flushPending = true): Promise<void> {
  const s = byAgent.get(agentId);
  if (!s) return;
  s.agents.delete(agentId);
  if (!s.agents.size) {
    s.watcher?.close();
    s.watcher = undefined;
  }
  if (flushPending) await flush(s, !s.agents.size);
  else if (!s.agents.size && s.timer) {
    clearTimeout(s.timer);
    s.timer = undefined;
  }
  if (!s.changes.size && !s.dirty.size) byAgent.delete(agentId);
}

export function syncStatus(agentId: string, volumePath?: string): SyncStatus | null {
  const s = knownMirror(agentId, volumePath);
  if (!s) return null;
  return {
    agentId, volume: s.volume, local: s.local, downloaded: s.downloaded, uploaded: s.uploaded,
    deleted: s.deleted, pending: s.dirty.size + s.changes.size,
    lastSyncAt: s.lastSyncAt, errors: s.errors, changes: [...s.changes.values()].sort((a, b) => a.path.localeCompare(b.path)),
  };
}

export async function changeVolumeSync(agentId: string, volume: string | undefined, rel: string, action: string, reviewId?: string): Promise<VolumeReview | undefined> {
  const s = knownMirror(agentId, volume);
  if (!s || !validRelative(rel) || ignored(rel)) throw volumeError(404, 'Alteração pendente não encontrada.');
  return queue(s, async () => {
    if (!s.changes.has(rel)) throw volumeError(404, 'Alteração pendente não encontrada.');
    if (action === 'retry') {
      await syncPath(s, rel);
      return;
    }
    if (action === 'apply') {
      const review = s.reviews.get(rel);
      if (!review || review.id !== reviewId) throw volumeError(409, 'Confira novamente a versão remota antes de enviar.');
      await syncPath(s, rel, review.remote);
      return;
    }
    if (action !== 'review') throw volumeError(400, 'Ação inválida.');
    const remote = await remoteVersion(s, rel);
    if (remote.kind === 'directory') throw volumeError(409, 'O caminho remoto é uma pasta. Concilie diretamente no Volume.');
    const id = randomUUID();
    let copy: string | undefined;
    if (remote.kind === 'file') {
      if (!filesV3Origin() || !remote.etag) throw volumeError(409, unavailable().message);
      const response = await filesRequest('files', s.volume + '/' + rel, { headers: { 'If-Match': remote.etag } });
      if (!response.ok || strongETag(response) !== remote.etag) throw conflict();
      const body = await readVolumeFile(response);
      copy = REVIEW_DIR + '/' + id + '/' + basename(rel);
      const dest = checkedPath(s.local, copy);
      mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
      writeFileSync(dest, body, { flag: 'wx', mode: 0o600 });
    }
    s.reviews.set(rel, { id, remote });
    return { id, path: rel, copy };
  });
}

export async function flushAllSyncs(): Promise<void> {
  await Promise.all([...mirrors.values()].map((s) => flush(s)));
}
