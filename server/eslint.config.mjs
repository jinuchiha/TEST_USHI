import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist', 'node_modules', 'coverage'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.jest },
    },
    rules: {
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      // TODO: raise to error once existing violations are fixed
      '@typescript-eslint/no-require-imports': 'warn',
      // TODO: raise to error once existing violations are fixed
      '@typescript-eslint/ban-ts-comment': 'warn',
      // TODO: raise to error once existing violations are fixed
      'no-useless-escape': 'warn',
      // TODO: raise to error once existing violations are fixed
      'no-irregular-whitespace': 'warn',
    },
  },
  {
    // Standalone CommonJS migration scripts (run-*.js)
    files: ['**/*.js', '**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
