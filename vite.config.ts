import { defineConfig, type Plugin } from 'vite';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from "node:url";

/** /audio/manifest.json lists the narration files that exist, so missing ones are never requested. */
function audioManifest(): Plugin {
  const list = () => {
    try {
      return readdirSync(fileURLToPath(new URL("./public/audio", import.meta.url)))
        .filter((f) => f.toLowerCase().endsWith('.mp3') && !f.startsWith('quran-'))
        .map((f) => f.slice(0, -4))
        .sort();
    } catch {
      return [];
    }
  };
  return {
    name: 'audio-manifest',
    configureServer(server) {
      server.middlewares.use('/audio/manifest.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(list()));
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'audio/manifest.json', source: JSON.stringify(list()) });
    },
  };
}

export default defineConfig({
  plugins: [audioManifest()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0, // keep everything as files (CSP: no inline data for scripts/styles)
    modulePreload: { polyfill: false },
  },
  server: {
    host: true,
    proxy: {
      // `npx wrangler pages dev` serves the Functions on 8788
      '/api': { target: 'http://127.0.0.1:8788', changeOrigin: false },
    },
  },
});
