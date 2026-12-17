import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: 'http://127.0.0.1:5174' },
  webServer: [
    { command: 'npm run dev -w @game/server', port: 2568, env: { PORT: '2568' } },
    {
      command: 'npm run dev -w @game/client -- --host 127.0.0.1 --port 5174 --strictPort',
      port: 5174,
      env: { PORT: '2568' },
    },
  ],
});
