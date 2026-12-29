// Must stay the first import: initialises Sentry before the rest of the app is evaluated.
import './src/observability/instrument';
// Order matters: tokens, then legacy component rules, then the system layer that restyles them,
// then Tailwind last so utilities win at equal specificity.
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './src/styles/tokens.css';
import './src/styles/legacy.css';
import './src/styles/system.css';
import './src/styles/tailwind.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import * as Sentry from '@sentry/react';
import App from './App';
import { AuthProvider, useAuth } from './src/contexts/AuthContext';
import { FeedbackProvider } from './src/contexts/FeedbackContext';
import { SentryUserSync } from './src/observability/SentryUserSync';

/** The app's crash screen, rendered by Sentry.ErrorBoundary (which also reports the error when Sentry is on). */
function CrashFallback({ error }: { error: unknown }) {
  const err = error instanceof Error ? error : new Error(String(error));
  return (
    <div style={{ padding: 40, fontFamily: 'monospace', color: '#DC3545', background: '#1C2128', minHeight: '100vh' }}>
      <h1 style={{ color: '#FF6B6B' }}>Something went wrong</h1>
      <pre style={{ whiteSpace: 'pre-wrap', color: '#FBBF24', marginTop: 20 }}>
        {err.message}
      </pre>
      <pre style={{ whiteSpace: 'pre-wrap', color: '#8B949E', marginTop: 10, fontSize: 12 }}>
        {err.stack}
      </pre>
      <button
        onClick={() => window.location.reload()}
        style={{ marginTop: 20, padding: '10px 20px', background: '#007BFF', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer' }}
      >
        Reload Page
      </button>
    </div>
  );
}

/**
 * Remounts the whole app when the signed-in user changes. Everything App holds in memory
 * (cases, debtors, notifications, open case, modals) belongs to one session and is dropped with it,
 * so the next person on the same tab never sees the previous user's data, even for a moment.
 */
function SessionScopedApp() {
  const { currentUser } = useAuth();
  return <App key={currentUser?.id ?? 'signed-out'} />;
}

window.addEventListener('vite:preloadError', () => {
  window.location.reload();
});

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <Sentry.ErrorBoundary fallback={({ error }) => <CrashFallback error={error} />}>
      <AuthProvider>
        <SentryUserSync />
        <FeedbackProvider>
          <SessionScopedApp />
        </FeedbackProvider>
      </AuthProvider>
    </Sentry.ErrorBoundary>
  </React.StrictMode>
);
