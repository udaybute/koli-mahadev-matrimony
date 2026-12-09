// Proves the architecture rules can fail: plants deliberate violations and expects errors.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const planted = join(root, 'apps/api/src/modules/system/application/__arch_violation.ts');
const otherModule = join(root, 'apps/api/src/modules/__probe');

function run() {
  try {
    execFileSync(
      'npx',
      ['depcruise', '--config', '.dependency-cruiser.cjs', 'apps', 'packages', '--no-progress'],
      { cwd: root, stdio: 'pipe' },
    );
    return { ok: true, out: '' };
  } catch (e) {
    return { ok: false, out: String(e.stdout) + String(e.stderr) };
  }
}

function expectViolation(label, ruleName) {
  const r = run();
  if (r.ok || !r.out.includes(ruleName)) {
    console.error(`SELF-TEST FAILED: "${label}" was not caught by rule ${ruleName}.\n${r.out}`);
    process.exitCode = 1;
  } else {
    console.log(`ok: ${label} -> ${ruleName}`);
  }
}

try {
  if (!run().ok) throw new Error('Repository must be clean before the self-test.');

  // 1) Prisma used outside a data layer.
  writeFileSync(
    planted,
    "import { PrismaClient } from '../../../generated/prisma/client.js';\nexport const x = PrismaClient;\n",
  );
  expectViolation('Prisma imported from application layer', 'prisma-only-in-data-layer');
  rmSync(planted);

  // 2) A module reaching into another module's internals instead of its facade.
  mkdirSync(otherModule, { recursive: true });
  writeFileSync(
    join(otherModule, 'probe.ts'),
    "import { CryptoService } from '../system/application/crypto.service.js';\nexport const y = CryptoService;\n",
  );
  expectViolation(
    "module importing another module's internals",
    'modules-only-through-public-facade',
  );
} finally {
  rmSync(planted, { force: true });
  rmSync(otherModule, { recursive: true, force: true });
}
