/// <reference types="jest" />
// Adversary, updates round 9. Spec: "The README describes this correctly". The update work added 94 Jest tests, and
// the "Tests" bullet (README line 354) was updated to 312 Jest tests, but the Proof table row at the top still states
// the old total. The two README claims about the same suites must agree: the Proof row total is the passed backend
// tests plus the passed Node tests plus the passed Jest tests of the Tests bullet, and its skipped count is the sum of
// the skips named there. Provenance: counts read from the repo's own README text; the Tests bullet itself was
// verified by running `node --test 'src/**/*.test.ts'` (208) and `npx jest` (312 passed, 1 skipped) on 7456bab.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const readme = readFileSync(join(__dirname, '..', '..', 'README.md'), 'utf8')

test('the Proof row test total equals the suites named in the Tests bullet', () => {
  const bullet = readme.split('\n').find((l) => l.startsWith('- **Tests.**'))!
  const m = bullet.match(
    /Backend: \d+ Vitest files, (\d+) passed and (\d+) skipped\. App: (\d+) Node tests, and (\d+) Jest tests.*passed, (\d+) skipped/,
  )!
  expect(m).not.toBeNull()
  const [backend, backendSkipped, node, jest, jestSkipped] = m.slice(1).map(Number)
  const proof = readme.split('\n').find((l) => l.startsWith('| **Proof**'))!
  const p = proof.match(/(\d+) backend and app tests pass in \[CI\]\([^)]*\) \((\d+) skipped\)/)!
  expect(p).not.toBeNull()
  expect(Number(p[1])).toBe(backend + node + jest)
  expect(Number(p[2])).toBe(backendSkipped + jestSkipped)
})
