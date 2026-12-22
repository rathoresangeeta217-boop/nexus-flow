import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { AuthProvider } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';

// Recover cleanly from stale Vite chunk/preload mismatches after updates
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    try {
      const key = 'srk_preload_reload_at';
      const last = Number(window.sessionStorage.getItem(key) || 0);
      if (Date.now() - last > 15_000) {
        window.sessionStorage.setItem(key, String(Date.now()));
        window.location.reload();
      }
    } catch {
      // Ignore storage access errors inside restricted iframes
    }
  });
}

// Safely manage PWA service worker updates without crashing inside restricted/sandboxed iframes
if (typeof window !== 'undefined') {
  try {
    const isTopLevelWindow = window.self === window.top;
    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
    if (sw && isTopLevelWindow) {
      let refreshing = false;
      sw.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });

      if (import.meta.env.PROD) {
        window.addEventListener('load', () => {
          try {
            sw.register('/sw.js', { scope: '/' }).catch(() => {});
          } catch {
            // Ignore service worker registration errors
          }
        });
      }

      sw.getRegistrations()
        .then((registrations) => {
          registrations.forEach((reg) => {
            reg.update().catch(() => {});
          });
        })
        .catch(() => {});
    }
  } catch {
    // Accessing navigator.serviceWorker can throw SecurityError in cross-origin/sandboxed iframes
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <AuthProvider>
        <App />
      </AuthProvider>
    </ErrorBoundary>
  </StrictMode>,
);
