import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'icon.svg',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'screenshot-wide.png',
          'screenshot-narrow.png',
          'og-image.jpg',
          'offline.html',
          'ads.txt',
        ],
        manifest: {
          id: '/',
          name: 'QC VPN',
          short_name: 'QC VPN',
          description:
            'Private WireGuard VPN with ad-blocking Data Saver, split tunneling, and honest plans built for MTN and Orange Cameroon.',
          theme_color: '#0B1320',
          background_color: '#0B1320',
          display: 'standalone',
          display_override: ['window-controls-overlay', 'tabbed', 'standalone'],
          orientation: 'any',
          start_url: '/',
          scope: '/',
          lang: 'en',
          dir: 'ltr',
          categories: ['utilities', 'security'],
          launch_handler: {
            client_mode: ['focus-existing', 'auto'],
          },
          edge_side_panel: {
            preferred_width: 420,
          },
          tab_strip: {
            home_tab: {
              url: '/',
            },
            new_tab_button: {
              url: '/servers',
            },
          },
          shortcuts: [
            {
              name: 'VPN Servers',
              short_name: 'Servers',
              description: 'View live WireGuard server locations',
              url: '/servers',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Plans & 500 GB',
              short_name: 'Plans',
              description: 'Browse VPN and Developer API plans',
              url: '/pricing',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Sign In / Portal',
              short_name: 'Portal',
              description: 'Manage your subscription, trial, and keys',
              url: '/login',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Contact Support',
              short_name: 'Support',
              description: 'Send a message to QC VPN support',
              url: '/contact',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
          protocol_handlers: [
            {
              protocol: 'web+qcvpn',
              url: '/?qcvpn=%s',
            },
          ],
          share_target: {
            action: '/contact',
            method: 'GET',
            params: {
              title: 'title',
              text: 'text',
              url: 'url',
            },
          },
          file_handlers: [
            {
              action: '/login',
              accept: {
                'text/plain': ['.conf'],
              },
            },
          ],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          screenshots: [
            {
              src: '/screenshot-wide.png',
              sizes: '1280x720',
              type: 'image/png',
              form_factor: 'wide',
              label: 'QC VPN WireGuard Fleet & Telemetry Console',
            },
            {
              src: '/screenshot-narrow.png',
              sizes: '720x1280',
              type: 'image/png',
              form_factor: 'narrow',
              label: 'QC VPN Mobile WireGuard App',
            },
          ],
        } as unknown as Partial<import('vite-plugin-pwa').ManifestOptions>,
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/node_modules/**/*', 'src/assets/**/*'],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle React, JSX runtimes, icons, and Workbox packages at boot so lazy
    // discovery with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'workbox-window',
        'workbox-core',
        'workbox-precaching',
        'workbox-routing',
        'workbox-strategies',
        'workbox-cacheable-response',
        'workbox-expiration',
        'workbox-background-sync',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
