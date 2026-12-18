import { defineConfig } from '@playwright/test';

const clientPort = process.env.E2E_CLIENT_PORT ?? '5174';
const serverPort = process.env.E2E_SERVER_PORT ?? '2568';
const offline = process.env.E2E_OFFLINE === '1';

export default defineConfig({
  testDir: './tests/e2e',
  // The lobby count is global, and one room can already render four scenes.
  workers: 1,
  testIgnore: [
    ...(offline || process.env.E2E_FOUR_CARS !== '1'
      ? ['**/four-cars.spec.ts']
      : []),
    ...(process.env.E2E_BAY_REFERENCE !== '1'
      ? ['**/bay-reference.spec.ts']
      : []),
    ...(offline ? ['**/lobby.spec.ts', '**/online-race.spec.ts'] : []),
    ...(offline || process.env.E2E_ROOM_ACCEPTANCE !== '1'
      ? ['**/room-acceptance.spec.ts']
      : []),
    ...(process.env.E2E_WORLD_ACCEPTANCE !== '1'
      ? ['**/world-acceptance.spec.ts']
      : []),
  ],
  use: {
    baseURL: `http://127.0.0.1:${clientPort}`,
    launchOptions: {
      args:
        process.env.E2E_BAY_GPU === '1' || process.env.E2E_LIGHTING === '1'
          ? ['--enable-gpu', '--use-angle=gl']
          : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: [
    ...(!offline
      ? [
          {
            command: 'node tests/e2e/online-server.ts',
            port: Number(serverPort),
            env: { PORT: serverPort },
          },
        ]
      : []),
    {
      command: `npm run dev -w @game/client -- --host 127.0.0.1 --port ${Number(clientPort)} --strictPort --bypass-lock`,
      port: Number(clientPort),
      env: { PORT: serverPort, AFTERLIGHT_E2E: '1' },
    },
  ],
});
