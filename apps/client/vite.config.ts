import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const { PORT = '2567' } = loadEnv(mode, '../..', 'PORT');
  return {
    server: {
      // A file save during a long race must not reload the test clients.
      hmr: process.env.AFTERLIGHT_E2E !== '1',
      proxy: {
        '/game': {
          target: `http://127.0.0.1:${PORT}`,
          ws: true,
          rewrite: (path) => path.replace(/^\/game/, ''),
        },
      },
    },
  };
});
