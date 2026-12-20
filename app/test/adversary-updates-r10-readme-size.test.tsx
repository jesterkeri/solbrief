/// <reference types="jest" />
// Adversary, updates round 10. Spec: "The README describes this correctly". The README's top table says "about 18,500
// lines of tests". On 370dd26 (before the update work) the repo held about 18,750 lines in test files, so "about
// 18,500" was true. The update work added about 2,000 lines of tests (the 23 adversary-updates-* files and
// app-update*.test.tsx) and left the Size row unchanged, so the row now understates the tests by about 11%.
// Provenance: counted with this test's own walk over the checkout (every .ts or .tsx file under a test folder or named
// *.test.*, newline count, node_modules and .git skipped); 370dd26 measured 18,752 with the same rule, bc77b3c 20,781.
// "About" is allowed 5% either way, which the earlier state passed (1.3%).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')

const SKIP = new Set(['node_modules', '.git', '.claude', '.expo', 'dist', 'android', 'ios', '.wrangler'])
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(name)) out.push(p)
  }
  return out
}
const lines = (p: string) => readFileSync(p, 'utf8').split('\n').length - 1
const isTest = (p: string) => /\.test\.tsx?$/.test(p) || /[\\/]tests?[\\/]/.test(p.slice(root.length))

test('the Size row of the README states the lines of tests to within 5%', () => {
  const row = readme.split('\n').find((l) => l.startsWith('| **Size**'))!
  const m = row.match(/plus about ([\d,]+) lines of tests/)!
  expect(m).not.toBeNull()
  const claimed = Number(m[1].replace(/,/g, ''))
  const actual = walk(root)
    .filter(isTest)
    .reduce((n, p) => n + lines(p), 0)
  expect(Math.abs(claimed - actual) / actual).toBeLessThanOrEqual(0.05)
})
