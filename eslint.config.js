import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['**/dist/**', 'coverage/**', 'playwright-report/**', 'test-results/**'] },
  {
    files: ['**/*.{js,ts}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  {
    files: ['packages/game-core/src/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [{ name: '@game/content', allowTypeImports: true }],
          patterns: [
            '@game/client',
            '@game/server',
            '@game/protocol',
            '@babylonjs/*',
            '@colyseus/*',
            'pg',
            'drizzle-orm',
            'drizzle-orm/*',
          ],
        },
      ],
    },
  },
);
