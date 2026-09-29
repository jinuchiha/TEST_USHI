import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Unmount rendered trees between tests (vitest runs without globals, so RTL cannot register this itself).
afterEach(() => cleanup());
