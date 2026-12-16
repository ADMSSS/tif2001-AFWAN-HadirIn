/**
 * Modul Real-Time Error Tracking (Sentry Client Integration)
 * Hardening P14: idempotency guard + sanitasi PII/kredensial sensitif
 */
const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN || '';
const SENSITIVE_KEY_RE = /(password|passwd|token|authorization|secret|cookie|dsn|api[-_]?key)/i;
let sentryInitialized = false;

function sanitizeValue(value, depth = 0) {
  if (depth > 3 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.replace(/https?:\/\/[^@\s]+@[^\s/]+/gi, '[REDACTED_DSN]');
  }
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      clean[k] = SENSITIVE_KEY_RE.test(k) ? '[REDACTED]' : sanitizeValue(v, depth + 1);
    }
    return clean;
  }
  return value;
}

export function initSentry() {
  if (typeof window === 'undefined' || sentryInitialized) return;
  sentryInitialized = true;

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
  const safeMessage = sanitizeValue(error?.message || String(error));
  const payload = {
    timestamp: new Date().toISOString(),
    message: safeMessage,
    stack: sanitizeValue(error?.stack || ''),
    dsnConfigured: Boolean(SENTRY_DSN),
    context: sanitizeValue(context),
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  };

  try {
    const existing = JSON.parse(
      localStorage.getItem('hadirin_sentry_events') || '[]'
    );
    const nextEvents = [payload, ...(Array.isArray(existing) ? existing : [])].slice(0, 25);
    localStorage.setItem('hadirin_sentry_events', JSON.stringify(nextEvents));
  } catch {
    // Abaikan jika storage penuh atau diblokir browser
  }

  if (SENTRY_DSN && SENTRY_DSN.startsWith('https://')) {
    try {
      const url = new URL(SENTRY_DSN);
      const publicKey = url.username;
      const projectId = url.pathname.replace(/\//g, '');
      if (publicKey && projectId) {
        const endpoint = `${url.protocol}//${url.host}/api/${projectId}/store/?sentry_key=${publicKey}&sentry_version=7`;
        fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: payload.message,
            level: 'error',
            platform: 'javascript',
            extra: payload,
          }),
        }).catch(() => undefined);
      }
    } catch {
      // Abaikan jika format DSN belum valid
    }
  }
}
