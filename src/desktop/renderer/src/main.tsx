import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.js';
import { OverlayApp } from './overlay/OverlayApp.js';
import { TrayMenuApp } from './components/TrayMenuApp.js';
import { LanguageProvider } from './i18n/LanguageContext.js';
import { ThemeProvider } from './theme/ThemeContext.js';
import './index.css';

const currentHash = typeof window !== 'undefined' ? window.location.hash : '';
const isOverlayRoute = currentHash.startsWith('#/overlay');
const isTrayRoute = currentHash.startsWith('#/tray');

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ThemeProvider>
      <LanguageProvider>
        {isOverlayRoute ? <OverlayApp /> : isTrayRoute ? <TrayMenuApp /> : <App />}
      </LanguageProvider>
    </ThemeProvider>
  </React.StrictMode>
);
