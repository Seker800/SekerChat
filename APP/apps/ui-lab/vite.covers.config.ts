// Dedicated loopback preview. The regular UI lab stays independent of the backend.
import { defineConfig, mergeConfig } from 'vite';
import lab from './vite.config.ts';

export default mergeConfig(lab, defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5197,
    strictPort: true,
    proxy: { '^/api/groups(?:/|\\?)': 'http://127.0.0.1:3100' },
  },
  build: { rollupOptions: { input: 'channel-covers.html' } },
}));
