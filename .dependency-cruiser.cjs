/** Architecture rules (docs/architecture.md §6, docs/module-map.md). Run: pnpm check:arch */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment:
        'Circular imports make modules impossible to reason about. Generated code is not ours to judge.',
      from: { pathNot: '^apps/api/src/generated/' },
      to: { circular: true },
    },
    {
      name: 'modules-only-through-public-facade',
      severity: 'error',
      comment: 'A module may import another module only through its index.ts facade.',
      from: { path: '^apps/api/src/modules/([^/]+)/' },
      to: {
        path: '^apps/api/src/modules/([^/]+)/',
        pathNot: ['^apps/api/src/modules/$1/', '^apps/api/src/modules/[^/]+/index\\.ts$'],
      },
    },
    {
      name: 'prisma-only-in-data-layer',
      severity: 'error',
      comment: 'Only a module data/ folder, infra/ and the generated client may use Prisma.',
      from: {
        path: '^apps/api/src',
        pathNot: ['/data/', '^apps/api/src/infra/', '^apps/api/src/generated/'],
      },
      to: {
        path: ['^apps/api/src/generated/prisma', '^apps/api/src/infra/prisma/prisma\\.service'],
      },
    },
    {
      name: 'controllers-do-not-touch-data',
      severity: 'error',
      comment: 'api/ (controllers) -> application/ -> data/. Never skip the application layer.',
      from: { path: '^apps/api/src/modules/[^/]+/api/' },
      to: { path: '^apps/api/src/modules/[^/]+/data/' },
    },
    {
      name: 'web-and-api-are-independent',
      severity: 'error',
      comment: 'The apps share code only through packages/*.',
      from: { path: '^apps/web/' },
      to: { path: '^apps/api/' },
    },
    {
      name: 'api-does-not-import-web',
      severity: 'error',
      from: { path: '^apps/api/' },
      to: { path: '^apps/web/' },
    },
    {
      name: 'packages-do-not-import-apps',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'ui-package-stays-presentational',
      severity: 'error',
      comment: 'packages/ui must not depend on the API or i18n runtime.',
      from: { path: '^packages/ui/src' },
      to: { path: ['^packages/i18n', '^packages/validation', '^apps/'] },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: {
      path: [
        '/dist/',
        '/\\.next/',
        '/\\.turbo/',
        '/coverage/',
        '/test/',
        '\\.test\\.tsx?$',
        '/e2e/',
        '\\.config\\.(ts|mjs|cjs)$',
      ],
    },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'apps/api/tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.js', '.mjs'],
    },
  },
};
