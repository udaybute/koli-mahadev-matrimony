// Creates .env from .env.example and fills the secret placeholders with fresh random keys.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const target = join(root, '.env');

if (existsSync(target)) {
  console.log('.env already exists; leaving it unchanged.');
  process.exit(0);
}

const key = () => randomBytes(32).toString('base64');
const out = readFileSync(join(root, '.env.example'), 'utf8')
  .replace('CHANGE_ME_ENCRYPTION_KEY', key())
  .replace('CHANGE_ME_BLIND_INDEX_KEY', key());

writeFileSync(target, out, { mode: 0o600 });
console.log('Created .env with freshly generated local secrets.');
