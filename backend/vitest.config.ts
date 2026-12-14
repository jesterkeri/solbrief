import { defineConfig } from "vitest/config";

// The fuzz suites run tens of thousands of cases; on a small CI runner some take longer than
// vitest's 5 s default (adversary-br2: 3.5 s locally, 6.8 s on GitHub, 2026-12-14).
export default defineConfig({
  test: { testTimeout: 30_000 },
});
