import { defineConfig } from 'vitest/config';

/** Contract tests: a running server checked over HTTP and WebSockets. */
export default defineConfig({
  test: {
    root: './',
    include: ['test/contract/**/*.spec.ts'],
    // One file, run in order: the fan signed up first is used by later tests.
    sequence: { concurrent: false },
    fileParallelism: false,
    testTimeout: 30_000,
    // Realtime tests wait for the next ball (up to 3 s); only slower than that is worth flagging.
    slowTestThreshold: 4_000,
    hookTimeout: 15_000,
  },
});
