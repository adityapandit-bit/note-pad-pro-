// Copies the static web app into www/ for Capacitor sync (cross-platform).
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'www');
mkdirSync(outDir, { recursive: true });

const files = [
  'index.html',
  'styles.css',
  'app.js',
  'supabase-realtime.js',
  'version.json',
  'sw.js',
  'manifest.webmanifest',
  'icon.svg',
];

for (const f of files) {
  const src = join(root, f);
  if (existsSync(src)) copyFileSync(src, join(outDir, f));
}
console.log(`www/ ready (${files.length} files)`);
