// The screens, built to web/dist and served by Express on the same origin,
// so the session cookie works without CORS. In dev, /v1 goes to the API.
// No VITE_ variable holds a secret: the model key never reaches the browser.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    proxy: {
      '/v1': 'http://localhost:3000',
      '/health': 'http://localhost:3000',
      '/version': 'http://localhost:3000',
    },
  },
});
