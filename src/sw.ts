import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { BackgroundSyncPlugin } from 'workbox-background-sync';

interface SwExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface SwSyncEvent extends SwExtendableEvent {
  readonly tag: string;
}

interface SwPeriodicSyncEvent extends SwExtendableEvent {
  readonly tag: string;
}

interface SwPushMessageData {
  json(): unknown;
  text(): string;
}

interface SwPushEvent extends SwExtendableEvent {
  readonly data: SwPushMessageData | null;
}

interface SwNotificationLike {
  data?: { url?: string };
  close(): void;
}

interface SwNotificationEvent extends SwExtendableEvent {
  readonly notification: SwNotificationLike;
}

interface SwWindowClient {
  url: string;
  focus(): Promise<SwWindowClient>;
  navigate?(url: string): Promise<SwWindowClient | null>;
  postMessage(message: unknown): void;
}

interface SwClients {
  claim(): Promise<void>;
  matchAll(options?: { type?: 'window' | 'worker' | 'sharedworker' | 'all'; includeUncontrolled?: boolean }): Promise<SwWindowClient[]>;
  openWindow(url: string): Promise<SwWindowClient | null>;
}

interface SwRegistration {
  showNotification(
    title: string,
    options?: {
      body?: string;
      icon?: string;
      badge?: string;
      tag?: string;
      renotify?: boolean;
      data?: { url: string };
    },
  ): Promise<void>;
}

interface SwScope {
  readonly location: Location;
  readonly clients: SwClients;
  readonly registration: SwRegistration;
  __WB_MANIFEST: Array<string | { url: string; revision: string | null }>;
  skipWaiting(): void;
  addEventListener(type: string, listener: (event: Event) => void): void;
}

const sw = self as unknown as SwScope;

const PUBLIC_CONFIG_CACHE = 'qc-vpn-public-config';
const OFFLINE_FALLBACK_URL = '/offline.html';
const PERIODIC_SYNC_TAG = 'qc-vpn-refresh-config';
const BACKGROUND_SYNC_STATUS_TAG = 'qc-vpn-sync-status';

// Take control promptly on updates
sw.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();

// Precache Vite bundle + offline.html + icons (literal self.__WB_MANIFEST required by Workbox)
const wbManifest = (self as unknown as SwScope).__WB_MANIFEST || [];
precacheAndRoute(wbManifest);

// Keep public site & app configuration fresh while resilient on slow 3G/4G connections
registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    (url.pathname === '/api/v1/public/site' || url.pathname === '/api/v1/app/config'),
  new StaleWhileRevalidate({
    cacheName: PUBLIC_CONFIG_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 }),
    ],
  }),
);

// Background Sync: queue offline support/contact submissions and retry automatically on reconnect
const contactSyncPlugin = new BackgroundSyncPlugin('qc-vpn-contact-queue', {
  maxRetentionTime: 24 * 60, // retry for up to 24 hours
});

registerRoute(
  ({ url, request }) =>
    request.method === 'POST' && url.pathname === '/api/v1/public/contact',
  new NetworkOnly({
    plugins: [contactSyncPlugin],
  }),
  'POST',
);

// Cache Google Fonts stylesheets & font files for crisp typography offline
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  }),
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  }),
);

// Offline-capable navigation fallback (excluding API, /.well-known, SEO/AdSense files)
const navigationHandler = new NetworkFirst({
  cacheName: 'qc-vpn-pages',
  networkTimeoutSeconds: 4,
  plugins: [new CacheableResponsePlugin({ statuses: [200] })],
});

registerRoute(
  new NavigationRoute(
    async (options) => {
      if (import.meta.env.DEV) {
        try {
          return await fetch(options.request);
        } catch {
          const fallback = await caches.match(OFFLINE_FALLBACK_URL);
          if (fallback) return fallback;
          return new Response('QC VPN dev server is reconnecting. Please refresh.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      }
      try {
        const response = await navigationHandler.handle(options);
        if (response) return response;
      } catch {
        // Fall through to cached offline fallback page
      }
      const fallback = await caches.match(OFFLINE_FALLBACK_URL);
      if (fallback) return fallback;
      return new Response('QC VPN is currently offline. Please reconnect and try again.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    },
    {
      denylist: [
        /^\/api/,
        /^\/\.well-known/,
        /^\/sitemap\.xml$/,
        /^\/robots\.txt$/,
        /^\/ads\.txt$/,
      ],
    },
  ),
);

async function refreshPublicConfigCache(): Promise<void> {
  const cache = await caches.open(PUBLIC_CONFIG_CACHE);
  const endpoints = ['/api/v1/public/site', '/api/v1/app/config'];
  await Promise.allSettled(
    endpoints.map(async (endpoint) => {
      const response = await fetch(endpoint, { cache: 'no-store' });
      if (response.ok) {
        await cache.put(endpoint, response.clone());
      }
    }),
  );
  const windowClients = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windowClients) {
    client.postMessage({ type: 'QC_VPN_SYNC_COMPLETE', updatedAt: new Date().toISOString() });
  }
}

function toSafeInternalPath(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '/';
  try {
    const parsed = new URL(rawUrl, sw.location.origin);
    if (parsed.origin !== sw.location.origin) return '/';
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/';
  }
}

// Background Sync listener for status/config refreshes queued while offline
sw.addEventListener('sync', (event) => {
  const syncEvent = event as SwSyncEvent;
  if (syncEvent.tag === BACKGROUND_SYNC_STATUS_TAG) {
    syncEvent.waitUntil(refreshPublicConfigCache());
  }
});

// Periodic Background Sync listener (updates public server/plan catalog in the background)
sw.addEventListener('periodicsync', (event) => {
  const periodicEvent = event as SwPeriodicSyncEvent;
  if (periodicEvent.tag === PERIODIC_SYNC_TAG) {
    periodicEvent.waitUntil(refreshPublicConfigCache());
  }
});

// Push Notifications listener (plan expiry reminders, payment approvals, node alerts)
sw.addEventListener('push', (event) => {
  const pushEvent = event as SwPushEvent;
  let title = 'QC VPN';
  let body = 'Open QC VPN to view your latest account or connection update.';
  let targetUrl = '/';
  let tag = 'qc-vpn-alert';

  if (pushEvent.data) {
    try {
      const payload = pushEvent.data.json() as {
        title?: string;
        body?: string;
        url?: string;
        tag?: string;
      };
      if (typeof payload.title === 'string' && payload.title.trim()) title = payload.title.trim();
      if (typeof payload.body === 'string' && payload.body.trim()) body = payload.body.trim();
      if (payload.url) targetUrl = toSafeInternalPath(payload.url);
      if (typeof payload.tag === 'string' && payload.tag.trim()) tag = payload.tag.trim();
    } catch {
      const text = pushEvent.data.text();
      if (text && text.trim()) body = text.trim();
    }
  }

  pushEvent.waitUntil(
    sw.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag,
      renotify: true,
      data: { url: targetUrl },
    }),
  );
});

// Notification click handler: focus existing QC VPN window or open the target route
sw.addEventListener('notificationclick', (event) => {
  const notificationEvent = event as SwNotificationEvent;
  notificationEvent.notification.close();
  const targetUrl = toSafeInternalPath(notificationEvent.notification.data?.url || '/');

  notificationEvent.waitUntil(
    (async () => {
      const windowClients = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if (client.url.startsWith(sw.location.origin)) {
          if (client.navigate) {
            await client.navigate(targetUrl).catch(() => undefined);
          }
          await client.focus();
          return;
        }
      }
      await sw.clients.openWindow(targetUrl);
    })(),
  );
});

sw.addEventListener('message', (event) => {
  const msgEvent = event as MessageEvent<{ type?: string }>;
  if (msgEvent.data?.type === 'SKIP_WAITING') {
    sw.skipWaiting();
  }
});
