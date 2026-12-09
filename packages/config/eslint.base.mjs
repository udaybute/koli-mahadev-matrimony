import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/** Shared ESLint flat config for every workspace package. */
// Design-system guardrails (docs/design-system.md §4): only token classes, no glass effects.
const PALETTE =
  '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)';
const FORBIDDEN_CLASS = String.raw`(?:\b[a-z]+-${PALETTE}-\d{2,3}\b|\[#[0-9a-fA-F]{3,8}\]|\bbackdrop-)`;
const guardrail = (kind) => ({
  selector:
    kind === 'TemplateElement'
      ? `TemplateElement[value.raw=/${FORBIDDEN_CLASS}/]`
      : `${kind}[value=/${FORBIDDEN_CLASS}/]`,
  message:
    'Use design tokens only: no generic palette classes, arbitrary #hex values or backdrop-* (design-system.md).',
});

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/.next/**',
      '**/.turbo/**',
      '**/node_modules/**',
      '**/generated/**',
      '**/coverage/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts', '**/*.test.tsx'],
    rules: {
      'no-restricted-syntax': ['error', guardrail('Literal'), guardrail('TemplateElement')],
    },
  },
  {
    // Command-line scripts may print and use Node globals.
    files: ['**/scripts/**', '**/*.mjs', '**/*.cjs'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly' } },
    rules: { 'no-console': 'off' },
  },
);
