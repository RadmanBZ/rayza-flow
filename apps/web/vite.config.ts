import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const api = process.env.API_URL ?? 'http://localhost:4000';

export default defineConfig({
  // Live demo on GitHub Pages is served under /<repo>/.
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), tailwind()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: true,
    proxy: { '/api': { target: api, changeOrigin: false }, '/hooks': api, '/sandbox': api },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router'],
          flow: ['@xyflow/react'],
          charts: ['recharts'],
          motion: ['motion'],
        },
      },
    },
  },
});
