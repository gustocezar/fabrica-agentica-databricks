import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const asset = (name: string) => readFileSync(new URL('../web/dist/gallery/' + name, import.meta.url), 'utf8');
const hash = (value: string) => createHash('sha256').update(value).digest('base64');

export function renderCatalogGallery(data: object, format: 'inline' | 'external' = 'inline') {
  const serialized = JSON.stringify(data).replace(/</g, '\\u003c');
  const script = format === 'inline' ? asset('gallery.js').replace(/<\/script/gi, '<\\/script') : '';
  const css = format === 'inline' ? asset('gallery.css') : '';
  const scriptSource = format === 'inline' ? `'sha256-${hash(script)}'` : "'self'";
  const style = format === 'inline' ? `<style>${css}</style>` : '<link rel="stylesheet" href="./gallery.css">';
  const body = format === 'inline' ? `<script>${script}</script>` : '<script defer src="./gallery.js"></script>';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${scriptSource}; style-src 'self' 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>Galeria de relatórios</title>${style}</head><body><div id="root"></div>
<script id="gallery-data" type="application/json">${serialized}</script>${body}</body></html>`;
}

export const catalogGalleryAssets = () => ({ js: asset('gallery.js'), css: asset('gallery.css') });
