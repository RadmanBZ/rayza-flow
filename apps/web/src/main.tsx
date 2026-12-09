import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Toaster, toast } from 'sonner';
import { App } from './App';
import './index.css';
import { IS_DEMO, READ_ONLY_MSG } from './lib/demo';
import { I18nProvider, t } from './lib/i18n';

// In the static demo a refused write is expected, not an error: show it as a notice.
if (IS_DEMO) {
  const error = toast.error;
  toast.error = (msg, opts) => (msg === READ_ONLY_MSG ? toast.info(t(READ_ONLY_MSG), { ...opts, id: 'demo-read-only' }) : error(msg, opts));
}

const qc = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: false,
      retry: (n, e) => n < 2 && (e as { status?: number }).status !== 401,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || undefined}>
        <I18nProvider>
          <App />
        </I18nProvider>
        <Toaster
          theme="dark"
          position="top-right"
          toastOptions={{
            classNames: {
              toast:
                '!bg-ink-850/95 !border-ink-600/60 !backdrop-blur-xl !text-ink-100 !rounded-xl',
            },
          }}
        />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
