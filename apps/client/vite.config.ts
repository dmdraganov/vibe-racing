import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const { PORT = '2567' } = loadEnv(mode, '../..', 'PORT');
  return {
    server: {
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
