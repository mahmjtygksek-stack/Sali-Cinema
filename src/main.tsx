import {StrictMode, Suspense} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {AppErrorBoundary} from './components/AppErrorBoundary.tsx';
import {installNetworkTimeout} from './services/networkTimeout.ts';
import {primeInterfaceCatalogs} from './services/catalogStore.ts';
import './index.css';

installNetworkTimeout();

const renderApp = () => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppErrorBoundary>
        <Suspense fallback={<div className="min-h-screen bg-black" aria-label="İçerik yükleniyor" />}>
          <App />
        </Suspense>
      </AppErrorBoundary>
    </StrictMode>,
  );
};

// Yerel katalog normalde birkaç milisaniyede gelir. Dosya bozuk/erişilemezse
// uygulama yine açılır; başlangıç ekranı sonsuza kadar beklemez.
void Promise.race([
  Promise.all([
    primeInterfaceCatalogs(),
    import('./components/FilmSeriesSalonPlan.tsx')
  ]).then(() => undefined),
  new Promise<void>((resolve) => window.setTimeout(resolve, 900))
]).catch((error) => {
  console.warn('Interface catalog warmup failed', error);
}).finally(renderApp);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js");
  });
}
