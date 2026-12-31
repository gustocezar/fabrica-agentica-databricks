import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { verifyCatalogGallery } from './verify-catalog-gallery.mjs';

const contractBytes = await readFile(new URL('../docs/exemplos/power-bi-pagamentos/contrato-semantico.json', import.meta.url));
const contract = JSON.parse(contractBytes);
const currentId = 'valor-pago';
const previousId = 'valor-pago-mes-anterior';
const monthly = Object.fromEntries(Object.entries(contract.recortes).map(([key, row]) => [key, row[currentId]]));
const expected = { todos: Object.values(monthly).reduce((total, cents) => total + cents, 0), ...monthly };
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

async function verifyEvolution(browser, offline, address, directory) {
  const observed = {};
  for (const variant of ['baseline', 'alterado', 'revertido']) {
    const page = await browser.newPage();
    const offlinePage = await offline.newPage();
    try {
      await page.route(address + '/evolucao/**', route => {
        const file = new URL(route.request().url()).pathname.slice('/evolucao/'.length) || 'index.html';
        return route.fulfill({ path: join(directory, variant, 'react-dist', file) });
      });
      await page.goto(address + '/evolucao/');
      await offlinePage.goto(pathToFileURL(join(directory, variant, 'pagamentos.html')).href);
      const valuesByPeriod = {};
      for (const [period, original] of Object.entries(monthly)) {
        const previousCents = contract.recortes[period][previousId];
        const previous = previousCents === null ? '—' : format.format(previousCents / 100);
        for (const [target, selector] of [[page, 'p.valor'], [offlinePage, '#valor']]) {
          await target.getByLabel('Período').selectOption(period);
          assert.equal(await target.locator(selector).first().innerText(), format.format(original / 100));
          const card = target.getByRole('heading', { name: contract.indicadores[previousId].nome, exact: true });
          assert.equal(await card.count(), variant === 'alterado' ? 1 : 0);
          if (variant === 'alterado') assert.equal(await target.locator('#valor-anterior').innerText(), previous);
        }
        valuesByPeriod[period] = { valorPagoCentavos: original,
          ...(variant === 'alterado' && { mesAnteriorCentavos: previousCents }) };
      }
      observed[variant] = valuesByPeriod;
    } finally {
      await page.close();
      await offlinePage.close();
    }
  }
  assert.deepEqual(observed.baseline, observed.revertido);
  return { coberturaPowerBI: 'Estrutural; execução DAX pendente', recortes: observed };
}

async function stopServer(server) {
  if (!server?.pid || server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, 'exit');
  server.kill();
  const timeout = setTimeout(() => server.kill('SIGKILL'), 8000);
  try {
    await exited;
  } finally {
    clearTimeout(timeout);
  }
}

async function openPayments(browser, address, options) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(12_000);
  await page.goto(address);
  const navigation = page.getByRole('navigation');
  assert.equal(await navigation.getByRole('button', { name: 'Agentes', exact: true }).getAttribute('aria-current'), 'page');
  const floor = navigation.getByRole('button', { name: 'Chão de fábrica', exact: true });
  await floor.click();
  await page.getByLabel(/Chão de fábrica com .* agentes/).waitFor();
  await navigation.getByRole('button', { name: 'Times', exact: true }).click();
  await page.getByRole('button', { name: 'Importar Power BI', exact: true }).click();
  await page.getByRole('button', { name: 'Testar com pagamentos', exact: true }).click();
  const heading = page.getByRole('heading', { name: 'Homologar dois recortes' });
  await page.waitForFunction(() => document.activeElement?.textContent === 'Homologar dois recortes');
  await heading.waitFor();
  return page;
}

export async function verifyPayments({ gate, output, env, root, command, port }) {
  const address = `http://127.0.0.1:${port}`;
  const startServer = () => {
    const child = spawn(process.execPath, ['server/main.ts'], {
      cwd: root, env: { ...env, FABRICA_PORT: String(port) }, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true,
    });
    child.on('error', (error) => console.error(error.message));
    return child;
  };
  let server = startServer();
  let panel;
  let browser;
  try {
    const baselinePath = join(output, 'baseline-power-bi.json');
    await gate('baseline', async () => {
      await waitForServer(server, address);
      browser = await chromium.launch();
      panel = await openPayments(browser, address);
      await panel.getByText('Ver modelos para HTML e React', { exact: true }).click();
      await panel.getByText('Visão executiva', { exact: true }).waitFor();
      await panel.getByText('Reconciliação', { exact: true }).waitFor();
      const bytes = await download(panel, 'Baixar baseline Power BI', baselinePath);
      const { versao, secoes, lacunas, proveniencia } = JSON.parse(bytes);
      const counts = Object.fromEntries(secoes.map(({ id, itens }) => [id, itens.length]));
      assert.equal(versao, 1);
      assert.equal(proveniencia.tipo, 'inventario');
      assert.match(proveniencia.sha256, /^[a-f0-9]{64}$/);
      await panel.getByText(proveniencia.sha256, { exact: true }).waitFor();
      assert.equal(counts.paginas, 1);
      assert.equal(counts.visuais, 1);
      assert.ok(secoes.find(({ id }) => id === 'medidas').itens.some(({ descricao }) => descricao.includes('Valor Pago')));
      assert.equal(counts.particoes, 2);
      const partitionRow = panel.getByRole('row', { name: /Consultas por partição/ });
      await partitionRow.getByText('Ver itens', { exact: true }).click();
      assert.match(await partitionRow.innerText(), /Pagamentos · Atual/);
      assert.match(await partitionRow.innerText(), /Pagamentos · Historico/);
      const partitions = secoes.find(({ id }) => id === 'particoes').itens;
      assert.deepEqual(partitions.map(({ chave }) => JSON.parse(chave)), [['Pagamentos', 'Atual'], ['Pagamentos', 'Historico']]);
      assert.match(partitions[0].descricao, /directQuery.*exemplo\.piloto\.pagamentos_atuais/);
      assert.match(partitions[1].descricao, /import.*exemplo\.piloto\.pagamentos_historicos/);
      assert.ok(secoes.find(({ id }) => id === 'vinculos').itens.some(({ chave }) =>
        JSON.parse(chave).slice(2, 4).join('/') === 'Pagamentos/Valor Pago'));
      assert.doesNotMatch(bytes.toString(), /example\.invalid|Databricks\.Catalogs\(/);
      return { sha256: sha256(JSON.stringify({ versao, secoes, lacunas })), contagens: counts };
    });
    await gate('extracaoPowerBI', async () => {
      const source = join(output, 'pagamentos-sintetico.pbix');
      const archive = join(output, 'definicoes-power-bi.zip');
      const fixture = join(root, 'docs/exemplos/power-bi-pagamentos/piloto.SemanticModel/model.bim');
      await command(env.FABRICA_POWERBI_PYTHON, ['-c', [
        'from zipfile import ZipFile',
        'from sys import argv',
        'with ZipFile(argv[1], "w") as z:',
        '    z.write(argv[2], "DataModelSchema")',
        `    z.writestr("Report/Layout", '{"sections":[]}')`,
        '    z.writestr("DataModel", "cache-sintetico-que-deve-ser-omitido")',
      ].join('\n'), source, fixture], env);
      const sourceBytes = await readFile(source);
      const bootstrap = await panel.request.get(address + '/api/bootstrap');
      assert.ok(bootstrap.ok());
      const { token } = await bootstrap.json();
      const imported = await panel.request.post(address + '/api/power-bi/arquivo', {
        data: sourceBytes, headers: { 'Content-Type': 'application/vnd.fabrica.pbix', 'X-Fabrica-Token': token },
      });
      assert.equal(imported.status(), 200);
      assert.deepEqual((await imported.json()).baseline.proveniencia, { tipo: 'arquivo', sha256: sha256(sourceBytes) });
      await panel.getByLabel('Arquivo PBIX, PBIT, TMDL ou ZIP de TMDL').setInputFiles(source);
      await download(panel, 'Extrair e preparar PBIP', archive);
      await command(env.FABRICA_POWERBI_PYTHON, ['-c', [
        'from zipfile import ZipFile',
        'from sys import argv',
        'import json',
        'with ZipFile(argv[1]) as z:',
        '    manifest = json.loads(z.read("manifesto.json"))',
        '    assert manifest["modelo"] in ("TMSL/JSON", "TMDL")',
        '    assert manifest["projetoPBIP"] is None',
        '    assert manifest["relatorio"] == "layout legado"',
        '    assert {"manifesto.json", "modelo/DataModelSchema", "relatorio/Report/Layout"} <= set(z.namelist())',
        '    assert "DataModel" not in z.namelist()',
      ].join('\n'), archive], env);
      await panel.getByText('Definições baixadas.', { exact: false }).waitFor();
      if (!env.FABRICA_POWERBI_TOM_DLL) {
        return { formatoRelatorio: 'layout legado', projetoPBIP: false, cacheExportado: false };
      }
      const compatible = join(output, 'pagamentos-compativel.pbit');
      await command(env.FABRICA_POWERBI_PYTHON, ['-c', [
        'from pathlib import Path',
        'from sys import argv, path',
        'path.insert(0, "tests")',
        'from test_extrair_power_bi import synthetic_package',
        'synthetic_package(Path(argv[1]))',
      ].join('\n'), compatible], env);
      await panel.getByLabel('Arquivo PBIX, PBIT, TMDL ou ZIP de TMDL').setInputFiles(compatible);
      const project = join(output, 'projeto-power-bi.zip');
      await download(panel, 'Extrair e preparar PBIP', project);
      await panel.getByText('PBIP preparado.', { exact: false }).waitFor();
      await command(env.FABRICA_POWERBI_PYTHON, ['-c', [
        'from zipfile import ZipFile',
        'from sys import argv',
        'import json',
        'with ZipFile(argv[1]) as source, ZipFile(argv[2]) as result:',
        '    manifest = json.loads(result.read("manifesto.json"))',
        '    assert manifest["projetoPBIP"] == "projeto/Relatorio.pbip"',
        '    assert manifest["modelo"] == "TMDL"',
        '    for name in source.namelist():',
        '        if name.startswith("Report/"):',
        '            assert result.read(name.replace("Report/", "projeto/Relatorio.Report/", 1)) == source.read(name)',
      ].join('\n'), compatible, project], env);
      return { formatoModelo: 'TMDL', formatoRelatorio: 'PBIR', cacheExportado: false, layoutPreservado: true };
    });
    const htmlPath = join(output, 'pagamentos.html');
    const aiBiPath = join(output, 'pagamentos.lvdash.json');
    const kit = join(output, 'kit');
    const evolution = join(output, 'evolucao');
    await gate('reconstrucao', async () => {
      const html = await download(panel, 'Baixar HTML offline', htmlPath);
      const aiBi = await download(panel, 'Baixar Databricks AI/BI', aiBiPath);
      await command(env.FABRICA_POWERBI_PYTHON, ['scripts/reconstruir-power-bi.py', kit], env);
      await command(process.execPath, ['scripts/compilar-power-bi-react.mjs', kit], env);
      assert.deepEqual(html, await readFile(join(kit, 'pagamentos.html')));
      assert.deepEqual(aiBi, await readFile(join(kit, 'pagamentos.lvdash.json')));
      await command(env.FABRICA_POWERBI_PYTHON, ['scripts/evoluir-power-bi.py', evolution], env);
      const semanticEvidence = { id: contract.id, versao: contract.versao, sha256: sha256(contractBytes) };
      const readSemanticEvidence = async (directory) => JSON.parse(await readFile(join(directory, 'evidencia-semantica.json')));
      assert.deepEqual(await readSemanticEvidence(kit), { ...semanticEvidence, indicadores: [currentId] });
      for (const variant of ['baseline', 'alterado', 'revertido']) {
        const directory = join(evolution, variant);
        assert.deepEqual(await readSemanticEvidence(directory), {
          ...semanticEvidence, indicadores: variant === 'alterado' ? [currentId, previousId] : [currentId],
        });
        await command(process.execPath, ['scripts/compilar-power-bi-react.mjs', directory], env);
      }
      return { htmlSha256: sha256(html), aiBiSha256: sha256(aiBi), contratoSemantico: semanticEvidence };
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
        let recortes = panel.getByRole('region', { name: 'Homologar dois recortes' });
        let confirm = recortes.getByRole('checkbox', { name: /Conferi os períodos/ });
        const run = recortes.getByRole('button', { name: 'Validar os dois recortes' });
        let resume = recortes.getByRole('button', { name: 'Retomar homologação' });
        let matrix = recortes.getByRole('table', { name: 'Matriz dos dois recortes' });
        let february = recortes.getByRole('group', { name: 'Recorte de comparação' }).getByLabel('Referência do Power BI', { exact: true });
        await february.fill('25,04');
        assert.equal(await run.isDisabled(), true);
        await confirm.check();
        await run.click();
        await matrix.waitFor();
        assert.match(await matrix.getByRole('row').nth(2).innerText(), /25,04.*25,05.*Divergente/s);
        const readEvidence = async (name) => JSON.parse(await download(panel, 'Baixar evidência dos dois recortes', join(output, name)));
        const initial = await readEvidence('homologacao-divergencia.json');
        assert.equal(initial.homologado, false);
        const receiptButton = recortes.getByRole('button', { name: 'Baixar aceite da homologação' });
        assert.equal(initial.recibo, undefined);
        assert.equal(await receiptButton.count(), 0);
        assert.deepEqual(initial.recortes.map(({ valor, estado, reutilizado }) => [valor, estado, reutilizado]),
          [['20', 'Homologado', false], ['25.05', 'Divergente', false]]);
        const savedPath = join(env.FABRICA_HOME, 'power-bi', 'homologacao-recortes.json');
        const checkpoint = JSON.parse(await readFile(savedPath, 'utf8'));
        assert.deepEqual(checkpoint.aprovados.map(({ resultado }) => resultado.execucao), [initial.recortes[0].execucao]);
        if (process.platform !== 'win32') assert.equal((await stat(savedPath)).mode & 0o777, 0o600);

        await panel.context().close();
        await stopServer(server);
        server = startServer();
        await waitForServer(server, address);
        panel = await openPayments(browser, address);
        recortes = panel.getByRole('region', { name: 'Homologar dois recortes' });
        await recortes.getByText('Plano local recuperado.', { exact: false }).waitFor();
        confirm = recortes.getByRole('checkbox', { name: /Conferi os períodos/ });
        resume = recortes.getByRole('button', { name: 'Retomar homologação' });
        matrix = recortes.getByRole('table', { name: 'Matriz dos dois recortes' });
        february = recortes.getByRole('group', { name: 'Recorte de comparação' }).getByLabel('Referência do Power BI', { exact: true });
        assert.equal(await february.inputValue(), '25.04');
        assert.equal(await confirm.isChecked(), false);
        assert.equal(await resume.isDisabled(), true);
        await confirm.check();
        await resume.click();
        await matrix.waitFor();
        const repeated = await readEvidence('homologacao-reconsulta.json');
        assert.equal(repeated.homologado, false);
        assert.notEqual(repeated.baseline, initial.baseline);
        assert.deepEqual(repeated.recortes.map(({ reutilizado }) => reutilizado), [true, false]);
        assert.equal(repeated.recortes[0].execucao, initial.recortes[0].execucao);
        assert.notEqual(repeated.recortes[1].execucao, initial.recortes[1].execucao);
        assert.equal(repeated.recortes[1].estado, 'Divergente');
        await february.fill('25,05');
        assert.equal(await matrix.count(), 0);
        assert.equal(await resume.isDisabled(), true);
        await confirm.check();
        await resume.click();
        await matrix.waitFor();
        assert.match(await matrix.getByRole('row').nth(1).innerText(), /Homologado.*Evidência reaproveitada/s);
        const final = await readEvidence('homologacao-dois-recortes.json');
        assert.equal(final.homologado, true);
        assert.equal(final.recibo.escopo, 'dois-recortes');
        for (const key of ['intencaoSha256', 'resultadoSha256']) assert.match(final.recibo[key], /^[a-f0-9]{64}$/);
        const receipt = JSON.parse(await download(panel, 'Baixar aceite da homologação', join(output, 'aceite-power-bi.json')));
        assert.equal(receipt.intencaoSha256, final.recibo.intencaoSha256);
        assert.equal(receipt.resultadoSha256, final.recibo.resultadoSha256);
        assert.deepEqual(final.recortes.map(({ valor, estado, reutilizado }) => [valor, estado, reutilizado]),
          [['20', 'Homologado', true], ['25.05', 'Homologado', false]]);
        assert.equal(final.recortes[0].execucao, initial.recortes[0].execucao);
        assert.notEqual(final.recortes[1].execucao, repeated.recortes[1].execucao);

        await recortes.getByRole('button', { name: 'Consultar os dois recortes novamente' }).click();
        await matrix.waitFor();
        const refreshed = await readEvidence('homologacao-nova-consulta.json');
        assert.equal(refreshed.homologado, true);
        for (const [index, item] of refreshed.recortes.entries()) {
          assert.equal(item.reutilizado, false);
          assert.notEqual(item.execucao, final.recortes[index].execucao);
        }
        assert.equal(refreshed.recibo.intencaoSha256, final.recibo.intencaoSha256);
        assert.notEqual(refreshed.recibo.resultadoSha256, final.recibo.resultadoSha256);
        await recortes.getByRole('group', { name: 'Recorte de comparação' })
          .getByRole('checkbox', { name: 'A referência do Power BI está em branco' }).check();
        await confirm.check();
        await resume.click();
        await matrix.waitFor();
        assert.match(await matrix.getByRole('row').nth(2).innerText(), /Em branco.*25,05.*Divergente/s);
        assert.equal(await recortes.getByRole('button', { name: 'Baixar aceite da homologação' }).count(), 0);
        const narrow = await openPayments(browser, address, { viewport: { width: 390, height: 844 } });
        try {
          const review = narrow.getByRole('region', { name: 'Homologar dois recortes' });
          await review.getByText('Plano local recuperado.', { exact: false }).waitFor();
          const comparison = review.getByRole('group', { name: 'Recorte de comparação' });
          await comparison.getByRole('checkbox', { name: 'A referência do Power BI está em branco' }).uncheck();
          await comparison.getByLabel('Referência do Power BI', { exact: true }).fill('25,05');
          await review.getByRole('checkbox', { name: /Conferi os períodos/ }).check();
          await review.getByRole('button', { name: 'Retomar homologação' }).click();
          await review.getByText('Dois recortes homologados.').waitFor();
          const rows = await review.getByRole('table').getByRole('row').allTextContents();
          assert.match(rows[1], /R\$ 20,00.*R\$ 20,00.*Homologado/s);
          assert.match(rows[2], /R\$ 25,05.*R\$ 25,05.*Homologado/s);
        } finally {
          await narrow.close();
        }
        const galeria = await verifyCatalogGallery(browser, address, output);
        const evolucaoPowerBI = await verifyEvolution(browser, offline, address, evolution);
        return { unidade: 'centavos', react, html, galeria, evolucaoPowerBI, doisRecortes: {
          reinicioServidor: true,
          divergencia: initial.recortes.map(({ estado }) => estado),
          retomada: final.recortes.map(({ estado, reutilizado }) => ({ estado, reutilizado })),
        }, aiBi: 'SQL validado em SQLite pela suíte Python' };
      } finally {
        await offline.close();
      }
    });
    await gate('entregaLocal', async () => {
      const aiBi = JSON.parse(await readFile(aiBiPath, 'utf8'));
      assert.equal(aiBi.pages[0].displayName, 'Pagamentos');
      assert.equal(aiBi.pages[0].layout[0].widget.spec.frame.title, 'Valor Pago');
      await readFile(join(kit, 'react-dist', 'index.html'));
      const deliveryPanel = await browser.newPage();
      try {
        await deliveryPanel.goto(address);
        await deliveryPanel.getByRole('navigation').getByRole('button', { name: /Times/ }).click();
        await deliveryPanel.getByRole('button', { name: 'Relatório HTML de dados' }).click();
        await deliveryPanel.getByLabel('Descreva o que quer analisar').fill('Compare os lotes sintéticos de pagamentos.');
        await deliveryPanel.getByRole('button', { name: 'Interpretar pedido', exact: true }).click();
        const documentButton = deliveryPanel.getByRole('button', { name: 'Baixar evidência da entrega' });
        await deliveryPanel.getByRole('button', { name: 'Autorizar e conferir', exact: true }).waitFor();
        assert.equal(await documentButton.count(), 0);
        await deliveryPanel.getByRole('button', { name: 'Autorizar e conferir', exact: true }).click();
        const html = (await download(deliveryPanel, 'Baixar HTML com agregados', join(output, 'relatorio-aprovado.html'))).toString();
        const document = (await download(deliveryPanel, 'Baixar evidência da entrega', join(output, 'evidencia-entrega.md'))).toString();
        for (const name of ['fabrica-intencao', 'fabrica-resultado']) {
          const match = html.match(new RegExp('<meta name="' + name + '" content="([a-f0-9]{64})">'));
          assert.ok(match);
          assert.ok(document.includes(match[1]));
        }
        const offlineDelivery = await browser.newContext({ offline: true });
        try {
          const dashboard = await offlineDelivery.newPage();
          dashboard.setDefaultTimeout(8000);
          await dashboard.goto(pathToFileURL(join(output, 'relatorio-aprovado.html')).href);
          assert.equal(await dashboard.locator('#chart .chart-row').count(), 5);
          await dashboard.locator('#batch').selectOption('compensado');
          assert.equal(await dashboard.locator('#chart .chart-row').count(), 1);
          assert.match(await dashboard.locator('#insight').innerText(), /Mesmo total, pagamentos divergentes/);
          await dashboard.getByRole('button', { name: 'Modo apresentação' }).click();
          await dashboard.getByRole('button', { name: 'Próximo', exact: true }).click();
          assert.equal(await dashboard.locator('#slide-count').innerText(), '2 / 4');
          await dashboard.getByRole('heading', { name: 'Esperado e recebido por lote' }).waitFor();
        } finally {
          await offlineDelivery.close();
        }
        await deliveryPanel.getByLabel('Descreva o que quer analisar').fill('Mostre a reconciliação dos pagamentos.');
        assert.equal(await documentButton.count(), 0);
      } finally {
        await deliveryPanel.close();
      }
      return { arquivos: ['baseline-power-bi.json', 'pagamentos.html', 'pagamentos.lvdash.json', 'kit/evidencia-semantica.json', 'kit/react-dist/index.html', 'relatorio-aprovado.html', 'evidencia-entrega.md'], intencaoVinculada: true, dashboardOffline: true, apresentacao: true };
    });
  } finally {
    try {
      await browser?.close();
    } finally {
      await stopServer(server);
    }
  }
}
