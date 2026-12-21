import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { verifyCatalogGallery } from './verify-catalog-gallery.mjs';

const expected = { todos: 4505, '2026-01': 2000, '2026-02': 2505 };
const sha256 = (content) => createHash('sha256').update(content).digest('hex');
const format = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

async function waitForServer(child, address) {
  if (!child.pid) throw new Error('Não foi possível iniciar o painel de teste.');
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error('O painel de teste encerrou antes de aceitar conexões.');
    const response = await fetch(address + '/api/bootstrap', { signal: AbortSignal.timeout(500) }).catch(() => null);
    if (response?.ok && (await response.json()).build) return;
    await delay(100);
  }
  throw new Error('Tempo limite ao iniciar o painel de teste.');
}

async function download(page, name, path) {
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name, exact: true }).click();
  await (await downloaded).saveAs(path);
  return readFile(path);
}

async function values(period, output) {
  const observed = {};
  for (const [key, cents] of Object.entries(expected)) {
    await period.selectOption(key);
    const text = await output.innerText();
    assert.equal(text.replace(/\s/g, ''), format.format(cents / 100).replace(/\s/g, ''), key);
    observed[key] = Number(text.replace(/^R\$\s*/, '').replace(/\D/g, ''));
  }
  return observed;
}

export async function verifyPayments({ gate, output, env, root, command, port }) {
  const address = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['server/main.ts'], {
    cwd: root, env: { ...env, FABRICA_PORT: String(port) }, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true,
  });
  server.on('error', (error) => console.error(error.message));
  let browser;
  try {
    const baselinePath = join(output, 'baseline-power-bi.json');
    await gate('baseline', async () => {
      await waitForServer(server, address);
      browser = await chromium.launch();
      const page = await browser.newPage();
      page.setDefaultTimeout(12_000);
      await page.goto(address);
      await page.getByRole('navigation').getByRole('button', { name: /Times/ }).click();
      await page.getByRole('button', { name: 'Importar Power BI', exact: true }).click();
      await page.getByRole('button', { name: 'Testar com pagamentos', exact: true }).click();
      const bytes = await download(page, 'Baixar baseline Power BI', baselinePath);
      const { versao, secoes, lacunas } = JSON.parse(bytes);
      const counts = Object.fromEntries(secoes.map(({ id, itens }) => [id, itens.length]));
      assert.equal(versao, 1);
      assert.equal(counts.paginas, 1);
      assert.equal(counts.visuais, 1);
      assert.ok(secoes.find(({ id }) => id === 'medidas').itens.some(({ descricao }) => descricao.includes('Valor Pago')));
      return { sha256: sha256(JSON.stringify({ versao, secoes, lacunas })), contagens: counts };
    });
    const panel = browser.contexts()[0].pages()[0];
    const htmlPath = join(output, 'pagamentos.html');
    const aiBiPath = join(output, 'pagamentos.lvdash.json');
    const kit = join(output, 'kit');
    await gate('reconstrucao', async () => {
      const html = await download(panel, 'Baixar HTML offline', htmlPath);
      const aiBi = await download(panel, 'Baixar Databricks AI/BI', aiBiPath);
      await command(env.FABRICA_POWERBI_PYTHON, ['scripts/reconstruir-power-bi.py', kit], env);
      await command(process.execPath, ['scripts/compilar-power-bi-react.mjs', kit], env);
      assert.deepEqual(html, await readFile(join(kit, 'pagamentos.html')));
      assert.deepEqual(aiBi, await readFile(join(kit, 'pagamentos.lvdash.json')));
      return { htmlSha256: sha256(html), aiBiSha256: sha256(aiBi) };
    });
    await gate('homologacaoLocal', async () => {
      const preview = panel.getByRole('region', { name: 'Prévia React de pagamentos' });
      const react = await values(preview.getByLabel('Período'), preview.locator('output'));
      const offline = await browser.newContext({ offline: true });
      try {
        const page = await offline.newPage();
        await page.goto(pathToFileURL(htmlPath).href);
        const html = await values(page.getByLabel('Período'), page.locator('#valor'));
        assert.deepEqual(react, html);
        const galeria = await verifyCatalogGallery(browser, address, output);
        return { unidade: 'centavos', react, html, galeria, aiBi: 'SQL validado em SQLite pela suíte Python' };
      } finally {
        await offline.close();
      }
    });
    await gate('entregaLocal', async () => {
      const aiBi = JSON.parse(await readFile(aiBiPath, 'utf8'));
      assert.equal(aiBi.pages[0].displayName, 'Pagamentos');
      assert.equal(aiBi.pages[0].layout[0].widget.spec.frame.title, 'Valor Pago');
      await readFile(join(kit, 'react-dist', 'index.html'));
      return { arquivos: ['baseline-power-bi.json', 'pagamentos.html', 'pagamentos.lvdash.json', 'kit/react-dist/index.html'] };
    });
  } finally {
    try {
      await browser?.close();
    } finally {
      if (server.pid && server.exitCode === null && server.signalCode === null) {
        const exited = once(server, 'exit');
        server.kill();
        const timeout = setTimeout(() => server.kill('SIGKILL'), 8000);
        try {
          await exited;
        } finally {
          clearTimeout(timeout);
        }
      }
    }
  }
}
