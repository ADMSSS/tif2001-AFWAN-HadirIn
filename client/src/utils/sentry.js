import * as Sentry from '@sentry/react';

/**
 * Modul Real-Time Error Tracking menggunakan SDK resmi @sentry/react.
 * Nilai DSN dibaca eksklusif dari variabel lingkungan VITE_SENTRY_DSN
 * (tidak pernah di-hardcode di kode sumber).
 */
const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN || '';
let initialized = false;

export function initSentry() {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;

  if (SENTRY_DSN) {
    Sentry.init({
      dsn: SENTRY_DSN,
      environment: import.meta.env.MODE || 'production',
      release: 'hadirin-client@1.0.0',
      integrations: [Sentry.browserTracingIntegration()],
      tracesSampleRate: 0.2,
      sendDefaultPii: false,
    });
  }

  window.addEventListener('error', (event) => {
    captureException(event.error || new Error(event.message), {
      source: 'window.onerror',
      filename: event.filename,
      lineno: event.lineno,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    captureException(
      event.reason instanceof Error
        ? event.reason
        : new Error(String(event.reason)),
      { source: 'unhandledrejection' }
    );
  });
}

export function captureException(error, context = {}) {
  const errObj = error instanceof Error ? error : new Error(String(error));

  if (SENTRY_DSN) {
    Sentry.captureException(errObj, {
      extra: context,
      tags: { module: 'hadirin-client-pwa' },
    });
  }

  return {
    captured: Boolean(SENTRY_DSN),
    message: errObj.message,
  };
}

export function triggerControlledTestError(source = 'qa-verification') {
  const testErr = new Error(
    `[HadirIn QA Test] Simulasi runtime exception terkendali (${source})`
  );
  captureException(testErr, { source, controlled: true });
  throw testErr;
}
