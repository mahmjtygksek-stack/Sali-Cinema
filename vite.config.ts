import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.dirname(fileURLToPath(import.meta.url)),
      },
    },
    // Ağır bağımlılıklar baştan tek pakette hazırlansın: ilk sayfa yüklemesi
    // ortasında "yeni bağımlılık bulundu → yeniden yükleme" döngüsü yaşanmasın.
    optimizeDeps: {
      include: ['react', 'react-dom/client', 'motion/react', 'lucide-react'],
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalized = id.replace(/\\/g, '/');
            if (!normalized.includes('/node_modules/')) return undefined;
            if (/\/node_modules\/(react|react-dom|scheduler)\//.test(normalized)) return 'react-vendor';
            if (/\/node_modules\/(motion|framer-motion|motion-dom|motion-utils)\//.test(normalized)) return 'motion-vendor';
            if (normalized.includes('/node_modules/lucide-react/')) return 'icons-vendor';
            return 'vendor';
          },
        },
      },
    },
    server: {
      // Development uses the same local metadata bridge as the packaged app.
      // Without this proxy /api/tmdb was answered by Vite's HTML fallback and
      // the global search always displayed a connection error.
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:3001',
          changeOrigin: false,
        },
      },
      // Sunucu açılır açılmaz ana modül zinciri arka planda dönüştürülür:
      // kullanıcı sekmeyi açtığında ilk istek sıcak karşılanır.
      warmup: {
        clientFiles: ['./index.html', './src/main.tsx', './src/App.tsx'],
      },
      allowedHosts: [
        ".trycloudflare.com",
        ".loca.lt"
      ],
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Keep file watching quiet during agent edits to prevent UI flicker.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {
        // Yedek klasörleri (onlarca tam kaynak kopyası) izlenmez — Windows'ta
        // chokidar maliyeti ve gereksiz yeniden derlemeler engellenir.
        ignored: ['**/data/**', '**/.cache/**', '**/*backup*/**'],
      },
    },
  };
});
