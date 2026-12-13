// tsc does not copy .d.ts files. Without this, consumers of dist/index.d.ts lose every API type
// (the import of ./schema.js resolves to nothing and `paths` silently becomes `any`).
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
copyFileSync(join(root, 'src/schema.d.ts'), join(root, 'dist/schema.d.ts'));
