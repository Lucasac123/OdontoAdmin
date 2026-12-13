import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ command }) => {
  const isBuild = command === 'build';
  return {
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(''),
    },
    plugins: [
      react(),
      tailwindcss(),
      ...(isBuild
        ? [
            VitePWA({
              registerType: 'autoUpdate',
              injectRegister: null,
              devOptions: {
                enabled: false,
              },
              // Dynamic HTTPS manifest is served by /api/pwa-manifest (with brand icon & white-label support)
              manifest: false,
              workbox: {
                cleanupOutdatedCaches: true,
                clientsClaim: true,
                skipWaiting: true,
                maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
                globIgnores: ['models/**', '**/*.wasm'],
                navigateFallbackDenylist: [/^\/api\//, /^\/__\//],
                runtimeCaching: [
                  {
                    urlPattern: ({ url }) => url.pathname.startsWith('/api/') || url.pathname.startsWith('/__/'),
                    handler: 'NetworkOnly',
                  },
                  {
                    urlPattern: ({ url }) =>
                      url.hostname.endsWith('googleapis.com') ||
                      url.hostname.endsWith('firebaseapp.com') ||
                      url.hostname.endsWith('firebaseio.com'),
                    handler: 'NetworkOnly',
                  },
                ],
              },
            }),
          ]
        : [
            {
              name: 'dev-pwa-register-stub',
              resolveId(id) {
                if (id === 'virtual:pwa-register') return '\0virtual:pwa-register';
              },
              load(id) {
                if (id === '\0virtual:pwa-register') {
                  return 'export function registerSW() { return () => Promise.resolve(); }';
                }
              },
            },
          ]),
    ],
    resolve: {
      dedupe: ['react', 'react-dom', 'react-router', 'react-router-dom'],
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    optimizeDeps: {
      noDiscovery: true,
      exclude: ['onnxruntime-web'],
      esbuildOptions: {
        sourcemap: false,
      },
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-is',
        'react-router',
        'react-router-dom',
        'lucide-react',
        'motion/react',
        'recharts',
        'react-markdown',
        'remark-gfm',
        'react-easy-crop',
        'three',
        'three/examples/jsm/loaders/STLLoader.js',
        '@react-three/fiber',
        '@react-three/drei/core/OrbitControls',
        '@react-three/drei/core/Stage',
        'daikon',
        'partial-json',
        '@vercel/blob/client',
        '@capacitor/core',
        '@codetrix-studio/capacitor-google-auth',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        'firebase/storage',
        'date-fns',
        'date-fns/locale/pt-BR',
        'clsx',
        'tailwind-merge',
      ],
    },
    server: {
      hmr: false,
    },
    build: {
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three') || id.includes('node_modules/@react-three')) {
              return 'three';
            }
            if (id.includes('node_modules/recharts')) {
              return 'recharts';
            }
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'firebase';
            }
            if (id.includes('node_modules/motion') || id.includes('node_modules/framer-motion')) {
              return 'motion';
            }
          }
        }
      }
    },
  };
});
