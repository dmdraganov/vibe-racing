import { defineConfig } from '@playwright/test';

const clientPort = process.env.E2E_CLIENT_PORT ?? '5174';
const serverPort = process.env.E2E_SERVER_PORT ?? '2568';
const offline = process.env.E2E_OFFLINE === '1';
const visual = process.env.E2E_VISUAL === '1';
const acceptance = process.env.E2E_ACCEPTANCE === '1';
const profiles = process.env.E2E_PROFILES === '1';
if (profiles && !process.env.TEST_DATABASE_URL)
  throw new Error('Для E2E_PROFILES требуется отдельная TEST_DATABASE_URL');
const network =
  /\/(lobby|online-race|online-profiles|room-acceptance|four-cars)\.spec\.ts$/;
const special =
  /\/(online-profiles|room-acceptance|world-acceptance|four-cars|bay-reference|production(-flow)?)\.spec\.ts$/;
const selected = [
  ...(profiles ? ['**/online-profiles.spec.ts'] : []),
  ...(visual || process.env.E2E_LIGHTING === '1'
    ? ['**/bay-circuit.spec.ts']
    : []),
  ...(visual || process.env.E2E_FOUR_CARS === '1'
    ? ['**/four-cars.spec.ts']
    : []),
  ...(acceptance || process.env.E2E_WORLD_ACCEPTANCE === '1'
    ? ['**/world-acceptance.spec.ts']
    : []),
  ...(acceptance || process.env.E2E_ROOM_ACCEPTANCE === '1'
    ? ['**/room-acceptance.spec.ts']
    : []),
  ...(process.env.E2E_BAY_REFERENCE === '1'
    ? ['**/bay-reference.spec.ts']
    : []),
];
const dedicated = selected.length > 0;
const suite = visual
  ? 'visual'
  : acceptance
    ? 'acceptance'
    : dedicated
      ? 'reference'
      : 'regression';

export default defineConfig({
  testDir: `${import.meta.dirname}/tests/e2e`,
  outputDir: `${import.meta.dirname}/test-results/${suite}`,
  reporter: dedicated
    ? [
        ['list'],
        [
          'html',
          {
            open: 'never',
            outputFolder: `${import.meta.dirname}/playwright-report/${suite}`,
          },
        ],
      ]
    : 'list',
  // Only solo tests can run alongside the shared lobby. Never overlap benchmarks.
  workers: dedicated || offline ? 1 : 2,
  projects: dedicated
    ? [
        {
          name: visual ? 'visual' : 'dedicated',
          testMatch: selected,
          testIgnore: offline ? [network] : [],
        },
      ]
    : [
        { name: 'solo', workers: 1, testIgnore: [network, special] },
        ...(!offline
          ? [
              {
                name: 'online',
                workers: 1,
                testMatch: network,
                testIgnore: special,
              },
            ]
          : []),
      ],
  use: {
    baseURL: `http://127.0.0.1:${clientPort}`,
    launchOptions: {
      args:
        process.env.E2E_BAY_GPU === '1' ||
        (!visual && process.env.E2E_LIGHTING === '1')
          ? [
              '--enable-gpu',
              ...(process.platform === 'linux' ? ['--use-angle=gl'] : []),
            ]
          : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: [
    ...(!offline
      ? [
          {
            command: 'node tests/e2e/online-server.ts',
            cwd: import.meta.dirname,
            port: Number(serverPort),
            env: {
              PORT: serverPort,
              DATABASE_URL: profiles
                ? (process.env.TEST_DATABASE_URL ?? '')
                : '',
            },
          },
        ]
      : []),
    {
      command: `npm run dev -w @game/client -- --host 127.0.0.1 --port ${Number(clientPort)} --strictPort --bypass-lock`,
      cwd: import.meta.dirname,
      port: Number(clientPort),
      env: { PORT: serverPort, AFTERLIGHT_E2E: '1' },
    },
  ],
});
