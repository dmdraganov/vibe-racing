import { defineConfig } from '@playwright/test';

const port = process.env.E2E_SERVER_PORT ?? '2568';
const baseURL = `http://127.0.0.1:${port}`;
const edgePath = process.env.E2E_EDGE_PATH;
const root = `${import.meta.dirname}/../..`;
const suite = process.env.E2E_SOAK === '1' ? 'soak' : 'perf';

export default defineConfig({
  testMatch: ['**/production.spec.ts', '**/production-flow.spec.ts'],
  workers: 1,
  outputDir: `${root}/test-results/${suite}`,
  reporter: [
    ['list'],
    [
      'html',
      { open: 'never', outputFolder: `${root}/playwright-report/${suite}` },
    ],
  ],
  webServer: {
    cwd: root,
    command: 'npm run build -w @game/client && npm start',
    env: { PORT: port, DATABASE_URL: '' },
    url: baseURL,
    timeout: 120_000,
  },
  use: {
    baseURL,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  },
  projects: [
    { name: 'chrome', use: { channel: 'chrome' } },
    {
      name: 'edge',
      use: edgePath
        ? { launchOptions: { executablePath: edgePath } }
        : { channel: 'msedge' },
    },
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
});
