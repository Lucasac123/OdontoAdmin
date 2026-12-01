import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Recover cleanly when a PWA session tries to load a lazy chunk from a superseded deploy
window.addEventListener('vite:preloadError', (event) => {
  const reloadKey = 'odonto_chunk_reload_at';
  const lastReload = Number(sessionStorage.getItem(reloadKey) || '0');
  const now = Date.now();
  if (now - lastReload > 15_000) {
    event.preventDefault();
    sessionStorage.setItem(reloadKey, String(now));
    window.location.reload();
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
