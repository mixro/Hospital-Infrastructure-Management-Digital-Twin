import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './app/App';
import './index.css';
import TwinProvider from './store/TwinProvider';
import { source } from './store/twinStore';

source.start();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <TwinProvider>
        <App />
      </TwinProvider>
    </BrowserRouter>
  </StrictMode>,
);

// Register the service worker in production builds so phones install the
// site as a standalone app rather than a browser shortcut.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
