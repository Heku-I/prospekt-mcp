import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.live.test.ts"],
    exclude: [],
    environment: "node",
    globals: false,
    // Live tests hit real portal endpoints over the network. Default test
    // timeout must accommodate that — individual `it()` cases can still set
    // their own per-test timeout for tighter bounds.
    testTimeout: 30_000,
  },
});
