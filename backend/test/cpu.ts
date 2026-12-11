// CPU milliseconds spent by this test process running fn. The Workers Free limit is CPU time, and
// vitest runs each file in its own forked process, so this excludes time spent waiting for a core
// while other test files run in parallel (wall time does not).
export function cpuMs(fn: () => unknown): number {
  const t0 = process.cpuUsage();
  fn();
  const d = process.cpuUsage(t0);
  return (d.user + d.system) / 1000;
}
