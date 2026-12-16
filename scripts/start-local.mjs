import { spawn } from 'node:child_process';
import { portaLivre } from '../apps/router.mjs';

const first = Number(process.env.FABRICA_PORT ?? 4777);
if (!Number.isInteger(first) || first < 1 || first > 65535) throw new Error('FABRICA_PORT deve estar entre 1 e 65535.');

let child;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child?.kill(signal));
for (let start = first; start <= Math.min(first + 199, 65535);) {
  const port = await portaLivre(start, Math.min(first + 200, 65536) - start);
  child = spawn(process.execPath, ['server/main.ts'], {
    env: { ...process.env, FABRICA_HOST: '127.0.0.1', FABRICA_PORT: String(port), FABRICA_RETRY_PORT: '1' },
    stdio: 'inherit',
  });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (exitCode) => resolve(exitCode));
  });
  if (code !== 98) {
    process.exitCode = code ?? 0;
    break;
  }
  start = port + 1;
  if (start > Math.min(first + 199, 65535)) throw new Error('Nenhuma porta livre para o painel local.');
}
