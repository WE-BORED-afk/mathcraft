import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeManifestIcons: false,
      manifest: {
        name: 'MathCraft — เครื่องคิดเลขคณิตศาสตร์',
        short_name: 'MathCraft',
        description: 'เครื่องคิดเลขคณิตศาสตร์เชิงสัญลักษณ์ ออฟไลน์ 100% แสดงวิธีทำภาษาไทยและกราฟ 2 มิติ',
        theme_color: '#f5f6f8',
        background_color: '#f5f6f8',
        display: 'standalone',
        lang: 'th',
        start_url: '/',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/icons/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 32 * 1024 * 1024,
        globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,woff,woff2,ttf,wasm,zip,json,whl}'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/pyodide/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'mathcraft-pyodide-offline',
              expiration: {
                maxEntries: 64,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/mathlive/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'mathcraft-mathlive-fonts',
              expiration: {
                maxEntries: 64,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  optimizeDeps: {
    exclude: ['pyodide'],
  },
  worker: {
    format: 'es',
  },
  server: {
    port: 5174,
  },
  preview: {
    port: 4174,
    strictPort: true,
  },
});
