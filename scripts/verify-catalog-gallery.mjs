import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readCatalogComparison } from '../server/catalog-report.ts';
import { renderPaymentReport } from '../server/payment-report-html.ts';

const prompt = 'Fechamento financeiro dos pagamentos por tipo';
const spec = {
  source: 'catalog', title: 'Pagamentos sintéticos · galeria', period: 'Janeiro', table: 'exemplo.piloto.pagamentos',
  dimension: { column: 'tipo', label: 'Tipo' }, amount: { column: 'valor', label: 'Valor pago' }, minimumGroup: 2,
  warehouse: { host: 'fixture', warehouseId: 'fixture' }, dateKey: { column: 'dia', label: 'Data' },
  dateRange: { from: '2026-01-01', to: '2026-01-31' }, comparisonRange: { from: '2026-02-01', to: '2026-02-28' },
};
const pending = { version: 1, digest: 'galeria-sintetica', prompt, spec };
const verified = { ...pending, execution: {
  state: 'verified', startedAt: 0, statementId: 'consulta-sintetica',
  comparison: readCatalogComparison([
    ['base', 'A', '2', '12.00'], ['base', 'B', '2', '8.00'],
    ['comparison', 'A', '2', '15.00'], ['comparison', 'B', '2', '6.05'],
    ['comparison', 'C', '2', '0'],
  ], 2),
} };

async function inspectGallery(gallery) {
  const layout = (name) => gallery.getByRole('button', { name: new RegExp(name) });
  const chart = gallery.locator('.catalog-echarts svg');
  const table = gallery.getByRole('table');
  const closing = layout('Fechamento financeiro');
  assert.match(await gallery.locator('.catalog-intro').innerText(), /experimente Fechamento financeiro/);
  assert.equal(await layout('Operação de sinistros').isDisabled(), true);
  assert.equal(await closing.isEnabled(), true);
  await closing.click();
  const impact = gallery.getByRole('region', { name: 'Contribuições para a variação' });
  assert.match(await impact.innerText(), /2 de 3 grupos filtrados/);
  const totals = impact.getByRole('term');
  assert.equal(await totals.count(), 3);
  assert.deepEqual(await impact.getByRole('definition').allTextContents(), ['20', '21,05', '1,05']);
  assert.match(await impact.getByRole('table').innerText(), /-1,95/);
  await chart.locator('path[fill="#bc4234"]').first().waitFor({ state: 'visible' });
  await chart.locator('path[fill="#087e76"]').first().click();
  assert.equal(await gallery.getByLabel(/^Grupo/).inputValue(), 'A');
  assert.deepEqual(await impact.getByRole('definition').allTextContents(), ['12', '15', '3']);
  await gallery.getByLabel(/^Grupo/).selectOption('C');
  assert.match(await impact.getByRole('status').innerText(), /Nenhum grupo filtrado/);
  await gallery.getByLabel('Período exibido').selectOption('base');
  assert.match(await impact.getByRole('status').innerText(), /Exiba ambos os períodos/);
  await gallery.getByRole('button', { name: 'Limpar filtros' }).click();
  await gallery.getByLabel(/^Métrica/).selectOption('amount');
  await layout('Visão executiva').click();
  await gallery.getByRole('region', { name: 'Visualização por grupo' }).waitFor();
  await chart.waitFor({ state: 'visible' });
  await layout('Operacional').click();
  assert.equal(await table.getByRole('row').count(), 4);
  // Synthetic fixture: the base series draws two bars in SVG.
  const bar = chart.locator('path[fill="#375bd2"]').first();
  await bar.click();
  assert.equal(await gallery.getByLabel(/^Grupo/).inputValue(), 'A');
  assert.equal(await table.getByRole('row').count(), 2);
  assert.match(await table.innerText(), /12,00.*15,00.*25%/s);
  assert.match(await gallery.getByRole('definition').first().innerText(), /1/);
  await gallery.getByLabel('Gráfico').selectOption('ranking');
  await chart.locator('path[fill="#375bd2"]').first().waitFor({ state: 'visible' });
  assert.equal(await gallery.getByLabel(/^Grupo/).inputValue(), 'A');
  await gallery.getByLabel('Gráfico').selectOption('lines');
  await chart.waitFor({ state: 'visible' });
  await gallery.getByLabel('Gráfico').selectOption('bars');
  await layout('Reconciliação').click();
  await gallery.getByLabel('Período exibido').selectOption('comparison');
  assert.match(await table.innerText(), /15,00/);
  assert.doesNotMatch(await table.innerText(), /12,00/);
  await layout('Linhagem').click();
  assert.match(await gallery.getByRole('region', { name: 'Linhagem e evidências' }).innerText(), /consulta-sintetica/);
  await gallery.getByRole('button', { name: 'Limpar filtros' }).click();
  await layout('Apresentação').click();
  const story = gallery.getByRole('region', { name: 'Roteiro de apresentação' });
  await story.getByLabel('Modelo de apresentação').selectOption('story');
  await story.getByLabel('Indicador ou grupo').selectOption('A');
  await story.getByLabel('Meta do recorte exibido').fill('14');
  assert.match(await story.innerText(), /Meta atingida/);
  await story.getByLabel('Meta do recorte exibido').fill('16');
  await story.getByLabel('Foco').selectOption('risco');
  assert.match(await story.innerText(), /Meta não atingida/);
  await story.getByRole('button', { name: 'Próximo no roteiro' }).click();
  await story.getByLabel(/Limiar absoluto/).fill('100');
  assert.match(await story.innerText(), /Nenhum grupo atingiu o limiar/);
  await story.getByLabel('Modelo de apresentação').selectOption('technical');
  assert.match(await story.innerText(), /consulta-sintetica/);
  await gallery.getByRole('button', { name: 'Próximo', exact: true }).click();
  await chart.waitFor({ state: 'visible' });
  await closing.click();
}

export async function verifyCatalogGallery(browser, address, output) {
  const react = await browser.newPage({ reducedMotion: 'reduce' });
  const file = join(output, 'galeria-pagamentos.html');
  const context = await browser.newContext({ offline: true, reducedMotion: 'reduce' });
  try {
    react.setDefaultTimeout(8000);
    await react.route('**/api/payment-reports/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/config')) {
        await route.fulfill({ json: { warehouse: null, catalog: [{ table: spec.table, label: 'Pagamentos', dimensions: [spec.dimension] }] } });
      } else if (path.endsWith('/preview') || path.endsWith('/export')) {
        await route.fulfill({ json: { html: renderPaymentReport(verified, route.request().postDataJSON().appearance) } });
      } else {
        await route.fulfill({ json: { id: 'gallery-fixture', revisions: [path.endsWith('/run') ? verified : pending] } });
      }
    });
    await react.goto(address);
    await react.getByRole('navigation').getByRole('button', { name: /Times/ }).click();
    await react.getByRole('button', { name: 'Relatório HTML de dados' }).click();
    await react.getByLabel('Fonte').selectOption('catalog');
    await react.getByLabel('Descreva o que quer analisar').fill(prompt);
    await react.getByRole('button', { name: 'Interpretar pedido' }).click();
    await react.getByRole('button', { name: 'Autorizar e conferir' }).click();
    await inspectGallery(react.getByRole('region', { name: 'Galeria de layouts' }));
    const download = react.waitForEvent('download');
    await react.getByRole('button', { name: 'Baixar HTML com agregados' }).click();
    await (await download).saveAs(file);
    // Reopen with the metric and layout serialized by the real server renderer.
    const offline = await context.newPage();
    await offline.setViewportSize({ width: 390, height: 844 });
    offline.setDefaultTimeout(8000);
    const requests = [];
    const errors = [];
    offline.on('request', (request) => requests.push(request.url()));
    offline.on('pageerror', (error) => errors.push(error.message));
    await offline.goto(pathToFileURL(file).href);
    const offlineGallery = offline.getByRole('region', { name: 'Galeria de layouts' });
    assert.equal(await offlineGallery.getByRole('button', { name: /Fechamento financeiro/ }).getAttribute('aria-pressed'), 'true');
    await inspectGallery(offlineGallery);
    const scrollWidth = await offline.evaluate(() => document.documentElement.scrollWidth);
    assert.equal(scrollWidth, 390);
    assert.deepEqual(errors, []);
    assert.equal(requests.some((url) => /^https?:/.test(url)), false);
    await writeFile(join(output, 'galeria-resultado.json'), JSON.stringify({ modelos: 6, fechamento: true, filtroCruzado: true, offline: true }, null, 2));
    return { modelos: 6, fechamento: true, filtroCruzado: true, offline: true };
  } finally {
    await react.close();
    await context.close();
  }
}
