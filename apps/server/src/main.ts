import './env.ts';
import { server } from './app.config.ts';

const port = Number(process.env.PORT ?? 2567);
await server.listen(port);
console.log(`Colyseus: http://localhost:${port}`);
