// Zod contract registry -> openapi.json -> src/schema.d.ts (typed paths). Run: pnpm --filter @kmm/api-client generate
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const { buildOpenApiDocument } = require('@kmm/validation');

mkdirSync(join(root, 'src'), { recursive: true });
writeFileSync(join(root, 'openapi.json'), JSON.stringify(buildOpenApiDocument(), null, 2) + '\n');
execFileSync('pnpm', ['exec', 'openapi-typescript', 'openapi.json', '-o', 'src/schema.d.ts'], {
  cwd: root,
  stdio: 'inherit',
});
