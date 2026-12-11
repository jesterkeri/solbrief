import { defineConfig } from "vitest/config";

// Test files run one at a time: several tests measure CPU time against the Workers 10 ms budget,
// and files running in parallel on the same machine make those measurements noisy.
export default defineConfig({ test: { fileParallelism: false } });
