// Generates dist/tokens.css from the compiled token source. Run after `tsc`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { buildThemeCss } = require(join(root, 'dist', 'tokens', 'css.js'));

mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist', 'tokens.css'), buildThemeCss());
console.log('wrote dist/tokens.css');
