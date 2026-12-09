import base from '@kmm/config/eslint';

export default [
  ...base,
  {
    // Nest dependency injection reads constructor parameter types at runtime
    // (emitDecoratorMetadata), so those imports must stay value imports.
    files: ['**/*.ts'],
    rules: { '@typescript-eslint/consistent-type-imports': 'off' },
  },
];
