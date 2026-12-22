import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The page is built into ../viewer/dist, which viewer.py serves; the built files are committed
// so people using the plugin need only Python. `npm run dev` serves the page with hot reload and
// forwards everything else to a running viewer.py (start it first; --port changes VIEWER).
const VIEWER = process.env.VIEWER || 'http://127.0.0.1:8765';
const API = /^\/(events|chat|ask|stop|new|cwd|resume|sessions|projects|skills|clear|image|pick-folder|workspace|codex)(\/|\?|$)/;

export default defineConfig({
  plugins: [react()],
  // three.js is bundled with the 3D office (~540 kB) instead of coming from a CDN: fine for a local page
  build: { outDir: '../viewer/dist', emptyOutDir: true, chunkSizeWarningLimit: 700 },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      [API.source]: {
        target: VIEWER,
        changeOrigin: true,
        configure(proxy) {
          // viewer.py only accepts requests from its own page. Vouch for this dev page's
          // requests, and only those: other sites' requests keep their Origin and are refused.
          proxy.on('proxyReq', (req, incoming) => {
            const origin = incoming.headers.origin;
            if (origin === 'http://localhost:5173' || origin === 'http://127.0.0.1:5173') {
              req.setHeader('origin', VIEWER);
            }
          });
        },
      },
    },
  },
});
