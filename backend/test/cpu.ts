// CPU milliseconds this thread spends running fn, averaged over 5 runs. The Workers Free limit is the
// request's own CPU time. process.cpuUsage would also count V8's background GC and compiler threads
// and other test files' load (it made these tests flaky), so this measures the calling thread only.
// That clock ticks coarsely here (3.9 ms on WSL2), so one run reads 0, 3.9 or 7.8: the average of 5
// gives the real cost to within about 1 ms.
export function cpuMs(fn: () => unknown, runs = 5): number {
  const t0 = process.threadCpuUsage();
  for (let i = 0; i < runs; i++) fn();
  const d = process.threadCpuUsage(t0);
  return (d.user + d.system) / 1000 / runs;
}
