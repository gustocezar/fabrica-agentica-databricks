import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const [mode, option] = process.argv.slice(2);
const npm = process.env.npm_execpath;
const browserEnv = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: '0' };
const checkoutRevision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout?.trim();
const buildRevision = process.env.FABRICA_VERIFY_REVISION ?? '';
const revision = checkoutRevision || (/^[a-f0-9]{40}$/.test(buildRevision) ? buildRevision : null);

function command(file, args, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: root, env, stdio: 'inherit', windowsHide: true });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${file} ${args.join(' ')} terminou com status ${code ?? signal}.`));
    });
  });
}

function runNpm(args, env) {
  if (!npm) throw new Error('Execute pelo npm: npm run ' + mode);
  return command(process.execPath, [npm, ...args], env);
}

function runtimes() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 23 || (major === 23 && minor < 6)) throw new Error('Instale Node.js 24 LTS (mínimo 23.6).');
  const candidates = process.env.FABRICA_POWERBI_PYTHON
    ? [process.env.FABRICA_POWERBI_PYTHON]
    : process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'];
  for (const python of candidates) {
    const result = spawnSync(python, ['-c', 'import sqlite3, sys; print(sys.version.split()[0]); sys.exit(sys.version_info < (3, 10))'],
      { encoding: 'utf8', timeout: 5000, windowsHide: true });
    if (result.status === 0) return { python, version: result.stdout.trim() };
  }
  throw new Error('Instale Python 3.10+ com sqlite3 ou informe o executável em FABRICA_POWERBI_PYTHON.');
}

// A porta é testada em loopback. O smoke sempre usa uma porta temporária própria.
async function checkPort(port) {
  const socket = createServer();
  socket.listen(port, '127.0.0.1');
  try {
    await once(socket, 'listening');
    return socket.address().port;
  } finally {
    if (socket.listening) await new Promise(resolve => socket.close(resolve));
  }
}

async function doctor(runtime, checkAppPort) {
  const tmux = spawnSync('tmux', ['-V'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
  const tmuxVersion = tmux.status === 0 ? tmux.stdout.trim() : null;
  if (!tmuxVersion && process.env.FABRICA_VERIFY_REQUIRE_TMUX === '1') {
    throw new Error('Instale tmux para executar os testes de terminal exigidos neste ambiente.');
  }
  process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
  const { chromium } = await import('playwright').catch(() => {
    throw new Error('Dependências Node ausentes. Execute npm run bootstrap.');
  });
  const browser = await chromium.launch().catch((error) => {
    throw new Error('Chromium indisponível. Execute npm run bootstrap. No Linux, confira as dependências do navegador.\n' + error.message);
  });
  const browserVersion = browser.version();
  await browser.close();
  if (checkAppPort) {
    const port = Number(process.env.FABRICA_PORT ?? 4777);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('FABRICA_PORT deve ser um inteiro entre 1 e 65535.');
    try {
      await checkPort(port);
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      const available = await checkPort(0);
      throw new Error(`A porta ${port} está ocupada. Defina FABRICA_PORT=${available} ou outra porta livre antes de iniciar.`);
    }
    console.log(`Painel local: http://127.0.0.1:${port} disponível.`);
  }
  const tooling = { node: process.versions.node, python: runtime.version, chromium: browserVersion, tmux: tmuxVersion };
  console.log(JSON.stringify(tooling));
  if (!tmuxVersion) console.log('tmux ausente. Os testes que exigem tmux serão pulados.');
  return tooling;
}

async function verify(runtime) {
  const evidenceRoot = join(root, '.fabrica', 'evidencias');
  await mkdir(evidenceRoot, { recursive: true, mode: 0o700 });
  const output = await mkdtemp(join(evidenceRoot, 'verify-'));
  const temporary = await mkdtemp(join(tmpdir(), 'fabrica-verify-'));
  const evidence = {
    versao: 1, revisao: revision, fixture: 'power-bi-pagamentos',
    gates: Object.fromEntries(['ambiente', 'tipos', 'build', 'testesNode', 'testesPython', 'baseline', 'extracaoPowerBI', 'reconstrucao', 'homologacaoLocal', 'entregaLocal']
      .map((name) => [name, { estado: 'pendente' }])),
    verificacoesExternas: { unityCatalog: 'pendente', powerBIOriginal: 'pendente', perfisDeAcesso: 'pendente', publicacao: 'pendente' },
  };
  const evidencePath = join(output, 'manifesto.json');
  try {
    const env = Object.fromEntries(Object.entries(browserEnv)
      .filter(([name]) => !/^(FABRICA_|DATABRICKS_|CLAUDE_|ANTHROPIC_|OPENAI_|GH_TOKEN$|GITHUB_TOKEN$)/i.test(name)));
    Object.assign(env, {
      HOME: temporary, USERPROFILE: temporary,
      FABRICA_HOME: join(temporary, 'fabrica'), FABRICA_CLAUDE_DIR: join(temporary, 'claude'),
      FABRICA_TMUX_SOCKET: `fabrica-verify-${randomUUID()}`,
      FABRICA_POWERBI_PYTHON: runtime.python, FABRICA_HOST: '127.0.0.1',
    });
    if (process.env.FABRICA_VERIFY_TOM_DLL) {
      env.FABRICA_POWERBI_TOM_DLL = resolve(process.env.FABRICA_VERIFY_TOM_DLL);
    }
    const gate = async (name, verifyStep) => {
      console.log(`\nGate: ${name}`);
      try {
        const result = await verifyStep();
        evidence.gates[name] = { estado: 'aprovado', ...(result && { resultado: result }) };
      } catch (error) {
        evidence.gates[name] = { estado: 'falhou' };
        throw error;
      }
    };
    await gate('ambiente', () => doctor(runtime, false));
    await gate('tipos', () => runNpm(['run', 'typecheck'], env));
    await gate('build', () => runNpm(['run', 'build'], env));
    await gate('testesNode', () => runNpm(['test'], env));
    await gate('testesPython', () => command(runtime.python, ['-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_*.py'], env));
    const { verifyPayments } = await import('./verify-payments.mjs');
    await verifyPayments({ gate, output, env, root, command, port: await checkPort(0) });
  } finally {
    await writeFile(evidencePath, JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
    console.log(`Manifesto: ${evidencePath}`);
    await rm(temporary, { recursive: true, force: true });
  }
}


async function bootstrap(withDeps) {
  await runNpm(['ci'], browserEnv);
  await installBrowser(withDeps);
}
function installBrowser(withDeps) {
  return runNpm(['exec', '--', 'playwright', 'install', '--only-shell', ...(withDeps ? ['--with-deps'] : []), 'chromium'], browserEnv);
}

function openBrowser(address) {
  const [program, ...args] = process.platform === 'darwin' ? ['open', address] :
    process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler', address] : ['xdg-open', address];
  command(program, args).catch(() => console.log('Abra este endereço no navegador: ' + address));
}

async function startLocal(runtime) {
  const requested = Number(process.env.FABRICA_PORT ?? 4777);
  if (!Number.isInteger(requested) || requested < 1 || requested > 65535) {
    throw new Error('FABRICA_PORT deve ser um inteiro entre 1 e 65535.');
  }
  console.log('[1/3] Preparando dependências. A primeira abertura pode levar alguns minutos.');
  const marker = join(root, 'node_modules', '.fabrica-bootstrap');
  const lock = await readFile(join(root, 'package-lock.json'));
  const stamp = createHash('sha256').update(lock).update(process.version + process.platform + process.arch).digest('hex');
  const ready = await Promise.all([
    readFile(marker, 'utf8'), access(join(root, 'node_modules', 'vite', 'package.json')),
    access(join(root, 'node_modules', 'playwright', 'package.json')),
  ]).then(([value]) => value === stamp).catch(() => false);
  if (!ready) {
    await bootstrap(false);
    await writeFile(marker, stamp);
  } else {
    await installBrowser(false);
  }
  console.log('[2/3] Preparando a interface.');
  await runNpm(['run', 'build']);

  const port = await checkPort(requested).catch(error => {
    if (error.code !== 'EADDRINUSE') throw error;
    console.log('A porta ' + requested + ' está ocupada. Vou usar outra porta livre.');
    return checkPort(0);
  });
  const address = 'http://127.0.0.1:' + port;
  const env = { ...process.env, FABRICA_HOST: '127.0.0.1', FABRICA_PORT: String(port),
    FABRICA_POWERBI_PYTHON: runtime.python };
  delete env.FABRICA_ON_APPS;
  delete env.DATABRICKS_APP_PORT;
  console.log('[3/3] Iniciando a Fábrica.');
  const child = spawn(process.execPath, ['server/main.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
  const finished = once(child, 'exit');
  // A abertura depende da confirmação emitida por este processo e da resposta HTTP do painel.
  let output = '';
  let listening = false;
  child.stdout.on('data', buffer => {
    process.stdout.write(buffer);
    if (listening) return;
    output = (output + buffer).slice(-4096);
    listening = output.includes('Fábrica Agêntica rodando em ' + address);
  });
  const stop = () => { if (child.exitCode === null && child.signalCode === null) child.kill(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    let available = false;
    for (let attempt = 0; attempt < 100 && child.exitCode === null && child.signalCode === null; attempt++) {
      if (listening) {
        const response = await fetch(address + '/api/bootstrap', { signal: AbortSignal.timeout(500) }).catch(() => null);
        if (response?.ok && (await response.json().catch(() => null))?.build) {
          available = true;
          break;
        }
      }
      await delay(100);
    }
    if (!available) throw new Error('O painel não ficou pronto. Confira as mensagens de inicialização.');
    console.log('Painel pronto: ' + address);
    console.log('Mantenha esta janela aberta. Para parar, pressione Ctrl+C.');
    if (option !== '--sem-navegador') openBrowser(address);
    const [code] = await finished;
    if (code) process.exitCode = code;
  } finally {
    stop();
    await finished;
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

try {
  if (!['bootstrap', 'doctor', 'verify', 'iniciar'].includes(mode) || process.argv.length > 4 ||
    (option && !(mode === 'bootstrap' && option === '--with-browser-deps' && process.platform === 'linux') &&
      !(mode === 'iniciar' && option === '--sem-navegador'))) {
    throw new Error('Use npm run iniciar, bootstrap, doctor ou verify.');
  }
  const runtime = runtimes();
  if (mode === 'bootstrap') {
    await bootstrap(Boolean(option));
  } else if (mode === 'iniciar') {
    await startLocal(runtime);
  } else if (mode === 'doctor') {
    await doctor(runtime, true);
  } else {
    await verify(runtime);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
