import { defineConfig, type Plugin } from 'vite';
import { readdirSync, readFileSync } from 'node:fs';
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

/** The production CSP from public/_headers, so ite preview runs the build under the same policy. */
function productionCsp(): string | undefined {
  try {
    const text = readFileSync(fileURLToPath(new URL('./public/_headers', import.meta.url)), 'utf8');
    return /^\s*Content-Security-Policy:\s*(.+)$/m.exec(text)?.[1]?.trim().replace(/;\s*upgrade-insecure-requests/, '');
  } catch {
    return undefined;
  }
}
const csp = productionCsp();

export default defineConfig({
  plugins: [audioManifest()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0, // keep everything as files (CSP: no inline data for scripts/styles)
    modulePreload: { polyfill: false },
    // the three.js chunk (~136 kB gzip) is lazy and never part of the first screen
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // three.js gets its own lazily loaded chunk; the first screen never downloads it
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three';
        },
      },
    },
  },
  preview: {
    headers: csp ? { 'Content-Security-Policy': csp } : {},
  },
  server: {
    host: true,
    proxy: {
      // `npx wrangler pages dev` serves the Functions on 8788
      '/api': { target: 'http://127.0.0.1:8788', changeOrigin: false },
    },
  },
});
