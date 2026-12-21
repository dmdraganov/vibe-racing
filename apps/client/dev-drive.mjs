import { parseArgs } from 'node:util';
import { createServer } from 'vite';
import { parseDriveScenario } from './src/dev-drive-scenario.ts';

const usage =
  'npm run dev:custom -- --time HH:MM --weather ПРОФИЛЬ [--dynamic]';

async function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        time: { type: 'string' },
        weather: { type: 'string' },
        dynamic: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    }));
  } catch (error) {
    console.error(`${error.message}\n${usage}`);
    process.exitCode = 1;
    return;
  }
  if (values.help) {
    console.log(usage);
    return;
  }

  const scenario = parseDriveScenario(
    values.time,
    values.weather,
    values.dynamic
  );
  if (typeof scenario === 'string') {
    console.error(`${scenario}\n${usage}`);
    process.exitCode = 1;
    return;
  }

  const params = new URLSearchParams({
    'drive-time': values.time,
    'drive-weather': values.weather,
    'drive-mode': scenario.mode,
  });
  const path = `/?${params}`;
  process.chdir(import.meta.dirname);
  const server = await createServer({ server: { open: path } });
  await server.listen();
  for (const base of server.resolvedUrls?.local ?? []) {
    console.log(`Свободная езда: ${new URL(path, base)}`);
  }
}

await main();
