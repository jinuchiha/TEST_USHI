/**
 * Imported first in index.tsx so Sentry is initialised before any other application module
 * is evaluated. No-op (no network) unless VITE_SENTRY_DSN was set at build time.
 */
import { initSentry } from './sentry';

initSentry();
