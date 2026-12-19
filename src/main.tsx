import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

interface PeriodicSyncManagerLike {
  register(tag: string, options: { minInterval: number }): Promise<void>;
}

interface SyncManagerLike {
  register(tag: string): Promise<void>;
}

interface EnhancedSWRegistration {
  periodicSync?: PeriodicSyncManagerLike;
  sync?: SyncManagerLike;
}

registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    const reg = registration as unknown as EnhancedSWRegistration | undefined;
    if (!reg) return;

    // Register Periodic Background Sync (every 12h) on supported browsers when permitted
    if (reg.periodicSync) {
      void reg.periodicSync
        .register('qc-vpn-refresh-config', { minInterval: 12 * 60 * 60 * 1000 })
        .catch(() => undefined);
    }

    // Queue a background config refresh whenever the browser regains connectivity
    window.addEventListener('online', () => {
      if (reg.sync) {
        void reg.sync.register('qc-vpn-sync-status').catch(() => undefined);
      }
    });
  },
});

createRoot(document.getElementById('root')!).render(<App />);
