import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const publicImports = [
  '@game/*/*',
  '**/packages/**',
  '**/apps/**',
  '@game/client',
  '@game/server',
];

function boundaries(files, patterns = [], paths = []) {
  return {
    files,
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { paths, patterns: [...publicImports, ...patterns] },
      ],
    },
  };
}

export default defineConfig(
  {
    ignores: [
      '**/dist/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  {
    files: ['**/*.{js,ts}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  boundaries(['apps/*/src/**/*.ts', 'packages/*/src/**/*.ts']),
  boundaries(['apps/client/src/network/**/*.ts'], ['**/ui/**', '**/scenes/**']),
  boundaries(['packages/game-content/src/**/*.ts'], ['@game/*']),
  boundaries(['packages/protocol/src/**/*.ts'], ['@game/core']),
  boundaries(
    ['packages/game-core/src/**/*.ts'],
    [
      '@game/protocol',
      '@babylonjs/*',
      '@colyseus/*',
      'pg',
      'drizzle-orm',
      'drizzle-orm/*',
    ],
    [{ name: '@game/content', allowTypeImports: true }]
  )
);
