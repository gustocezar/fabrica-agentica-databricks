import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { catalogGalleryAssets, renderCatalogGallery } from '../server/catalog-gallery-html.ts';
import { normalizePowerBIDecimal } from '../shared/power-bi-migration.ts';
import { localOutput, matchesVisualBinding, type Result } from './homologar-power-bi.ts';

async function main() {
  const [manifestFile, destination, measure, base, comparison, extra] = process.argv.slice(2);
  if (!manifestFile || !destination || !measure || !base || !comparison || base === comparison || extra) {
    throw new Error('Uso: npm run exportar-galeria -- MANIFESTO.json PASTA_LOCAL MEDIDA RECORTE_BASE RECORTE_COMPARAÇÃO');
  }
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as { versao: number; baseline: string; baselineSha256?: string; relatorio: string; casos: Result[] };
  if (![1, 2].includes(manifest.versao) ||
      (manifest.versao === 2 && !/^[a-f0-9]{64}$/.test(manifest.baselineSha256 ?? '')) || !manifest.baseline || !manifest.relatorio || !Array.isArray(manifest.casos)) {
    throw new Error('Manifesto de homologação inválido.');
  }
  const pair = [base, comparison].map((period) => {
    const entries = manifest.casos.filter(({ medida, recorte }) => medida === measure && recorte === period);
    const row = entries[0];
    const observed = row?.evidencia?.consulta?.valor;
    const original = row?.evidencia?.referencia?.valor;
    const amount = typeof observed === 'string' ? normalizePowerBIDecimal(observed) : null;
    if (entries.length !== 1 || row.estado !== 'homologado' || row.baseline !== manifest.baseline ||
      (manifest.versao === 2 && (row.baselineSha256 !== manifest.baselineSha256 ||
        typeof row.pagina !== 'string' || !row.pagina.trim() || typeof row.visual !== 'string' || !row.visual.trim() ||
        !matchesVisualBinding(row, row.evidencia))) ||
      !row.evidencia.linhagem || amount === null || typeof original !== 'string' ||
      amount !== normalizePowerBIDecimal(original)) {
      throw new Error('Cada recorte precisa de um único caso homologado para a medida.');
    }
    return { row, amount };
  });
  const [first, second] = pair;
  const sameContext = (['unidade', 'assinatura', 'perfil', 'atualizacao', 'workspace', 'warehouse', 'objeto', 'coluna'] as const)
    .every((field) => first.row[field] && first.row[field] === second.row[field]);
  if (manifest.versao === 2 && (first.row.pagina !== second.row.pagina || first.row.visual !== second.row.visual)) {
    throw new Error('Use dois recortes da mesma página e visual da baseline.');
  }
  if (!sameContext) throw new Error('Os recortes precisam usar a mesma definição, fonte, identidade, unidade e atualização.');

  const scale = Math.max(...pair.map(({ amount }) => amount.split('.')[1]?.length ?? 0));
  const units = (amount: string) => {
    const [whole, fraction = ''] = amount.replace(/^-/, '').split('.');
    return BigInt(whole + fraction.padEnd(scale, '0')) * (amount.startsWith('-') ? -1n : 1n);
  };
  const a = units(first.amount);
  const delta = (units(second.amount) - a) * 10_000n;
  const denominator = a < 0n ? -a : a;
  const amountChange = denominator === 0n ? null
    : Number(((delta < 0n ? -delta : delta) * 2n + denominator) / (2n * denominator)) * (delta < 0n ? -1 : 1) / 100;
  const gallery = {
    title: manifest.relatorio,
    subtitle: measure + ' · ' + manifest.baseline,
    snapshot: 'Captura local dos recortes homologados.',
    amountLabel: first.row.unidade,
    amountOnly: true,
    appearance: { layout: 'reconciliation', chart: 'bars', metric: 'amount' },
    rows: [],
    periodLabels: [base, comparison],
    comparison: [{
      label: measure, base: { label: measure, count: 0, amount: first.amount },
      comparison: { label: measure, count: 0, amount: second.amount },
      amountChange, countChange: null,
    }],
    source: { object: first.row.objeto + '.' + first.row.coluna, baseline: [manifest.baseline, manifest.baselineSha256, first.row.pagina, first.row.visual].filter(Boolean).join(' · '), period: base + ' · ' + comparison,
      statement: pair.map(({row}) => row.evidencia.consulta?.id).join(' · '),
      lineage: pair.map(({row}) => row.evidencia.linhagem).join(' · ') },
  };

  const assets = catalogGalleryAssets();
  const inline = renderCatalogGallery(gallery);
  const external = renderCatalogGallery(gallery, 'external');
  const output = await mkdtemp(join(await localOutput(destination), 'galeria-'));
  const react = join(output, 'react');
  await mkdir(react, { mode: 0o700 });
  await Promise.all([
    writeFile(join(output, 'painel-offline.html'), inline, { mode: 0o600 }),
    writeFile(join(react, 'index.html'), external, { mode: 0o600 }),
    writeFile(join(react, 'gallery.js'), assets.js, { mode: 0o600 }),
    writeFile(join(react, 'gallery.css'), assets.css, { mode: 0o600 }),
  ]);
  console.log(output);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
