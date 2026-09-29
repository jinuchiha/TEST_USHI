/**
 * Must be the first import in main.ts: the Sentry Node SDK has to initialise before
 * express/http/pg are loaded so its instrumentation can hook them.
 *
 * ConfigModule loads server/.env later, during AppModule init — too late here — so the
 * same .env file is loaded now. dotenv never overrides variables already set in the
 * real environment, and ConfigModule behaves the same, so the result is identical.
 */
import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { initSentry } from './sentry';

const enabled = initSentry();
// Never print the DSN.
new Logger('Sentry').log(enabled ? 'Error monitoring enabled (SENTRY_DSN set)' : 'Error monitoring disabled (SENTRY_DSN not set)');
