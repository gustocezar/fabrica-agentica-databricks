import { createRequire } from 'node:module';
import { access, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'vite';

const [pasta] = process.argv.slice(2);
if (!pasta) {
  console.error('Uso: node scripts/compilar-power-bi-react.mjs <pasta-do-kit>');
  process.exit(2);
}
const require = createRequire(import.meta.url);
const kit = await realpath(pasta);
const root = join(kit, 'react');
const outDir = join(kit, 'react-dist');
try {
  await access(outDir);
  throw new Error('Use um kit novo. A pasta react-dist já existe.');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
await build({
  configFile: false,
  root,
  base: './',
  resolve: {
    alias: {
      react: require.resolve('react'),
      'react-dom/client': require.resolve('react-dom/client'),
    },
  },
  build: { outDir, emptyOutDir: false },
});
