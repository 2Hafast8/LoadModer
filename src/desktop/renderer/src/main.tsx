import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { LanguageProvider } from './i18n/LanguageContext.js';
import { ThemeProvider } from './theme/ThemeContext.js';
import './index.css';

const App = React.lazy(() => import('./App.js'));
const OverlayApp = React.lazy(() =>
  import('./overlay/OverlayApp.js').then((m) => ({ default: m.OverlayApp }))
);
const TrayMenuApp = React.lazy(() =>
  import('./components/TrayMenuApp.js').then((m) => ({ default: m.TrayMenuApp }))
);

const currentHash = typeof window !== 'undefined' ? window.location.hash : '';
const isOverlayRoute = currentHash.startsWith('#/overlay');
const isTrayRoute = currentHash.startsWith('#/tray');

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ThemeProvider>
      <LanguageProvider>
        <Suspense fallback={null}>
          {isOverlayRoute ? <OverlayApp /> : isTrayRoute ? <TrayMenuApp /> : <App />}
        </Suspense>
      </LanguageProvider>
    </ThemeProvider>
  </React.StrictMode>
);
