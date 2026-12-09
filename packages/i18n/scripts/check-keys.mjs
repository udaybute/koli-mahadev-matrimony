// Fails when a locale is missing a key, has an extra key, or has an empty value.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'messages');
const locales = ['en', 'mr', 'hi'];

function flatten(obj, prefix = '') {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? flatten(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]],
  );
}

const catalogues = Object.fromEntries(
  locales.map((l) => [
    l,
    new Map(flatten(JSON.parse(readFileSync(join(dir, `${l}.json`), 'utf8')))),
  ]),
);
const reference = catalogues.en;
let failed = false;

for (const locale of locales) {
  const cat = catalogues[locale];
  for (const key of reference.keys()) {
    if (!cat.has(key)) {
      console.error(`[${locale}] missing key: ${key}`);
      failed = true;
    }
  }
  for (const [key, value] of cat) {
    if (!reference.has(key)) {
      console.error(`[${locale}] extra key: ${key}`);
      failed = true;
    }
    if (typeof value !== 'string' || value.trim() === '') {
      console.error(`[${locale}] empty value: ${key}`);
      failed = true;
    }
  }
}

if (failed) process.exit(1);
console.log(`i18n OK: ${reference.size} keys in ${locales.join(', ')}`);
