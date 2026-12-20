/// <reference types="jest" />
// Adversary, updates round 14. The CI job runs `npx jest --runInBand` (.github/workflows/ci.yml) and waits for the
// process to end. The kept round 13 test (adversary-updates-r13-screens-under-card.test.tsx, commit 228305e) renders the
// event page under a QueryClient it never clears, so React Query's 5 minute gc timer keeps the Node process alive:
// the tests finish in under a second and the process then waits about 5 minutes (measured: `time npx jest --runInBand
// test/adversary-updates-r13-screens-under-card.test.tsx` real 5m1s, "Jest did not exit one second after the test run
// has completed"). The same suite without the update tests ends in 41 s. A test file must let the run end.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const app = join(__dirname, '..')

test('the round 13 test file lets a --runInBand jest run end promptly', () => {
  const run = spawnSync(
    process.execPath,
    [
      join(app, 'node_modules', 'jest', 'bin', 'jest.js'),
      '--runInBand',
      'test/adversary-updates-r13-screens-under-card.test.tsx',
    ],
    { cwd: app, encoding: 'utf8', killSignal: 'SIGKILL', timeout: 40_000 },
  )
  // A run still alive after 40 s is killed, and spawnSync reports ETIMEDOUT.
  expect((run.error as NodeJS.ErrnoException | undefined)?.code).toBeUndefined()
  expect(run.status).toBe(0)
}, 60_000)
