import { existsSync } from 'node:fs';
import { server } from './app.config.ts';

const envFile = new URL('../../../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const port = Number(process.env.PORT ?? 2567);
await server.listen(port);
console.log(`Colyseus: http://localhost:${port}`);
