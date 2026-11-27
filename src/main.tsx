import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { applyStoredAppearance } from './hooks/useSettings';
import './index.css';

applyStoredAppearance();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Installable app + notifications. Only in production so it never caches the dev server.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* the site works fine without it */
    });
  });
}
