import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register service worker for offline QR entry pass viewing & PWA installability
if ('serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onOfflineReady() {
      // App assets cached for offline pass viewing
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
