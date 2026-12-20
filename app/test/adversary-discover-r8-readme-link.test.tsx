/// <reference types="jest" />
// Discover adversary r8: README links of the form [name:N](backend/...#LN) must land on the line they describe.
// The Discover change added 13 lines to backend/src/proxy.ts above takeLease, so the README link that says "a lease in
// D1 lets one Worker instance at a time refresh it ([proxy.ts:120])" no longer lands on the lease code.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const PROXY = 'backend/src/proxy.ts'
const lines = readFileSync(join(root, PROXY), 'utf8').split('\n')

test('the README link after "a lease in D1" lands on the lease code in proxy.ts', () => {
  const m = /a lease in D1[^\n]*?\]\(backend\/src\/proxy\.ts#L(\d+)\)/.exec(readme)
  if (!m) throw new Error('no README link to proxy.ts after "a lease in D1"')
  const n = Number(m[1])
  // the link must land on the function that takes the lease (its comment sits just above it)
  expect(lines.slice(n - 1, n + 1).join('\n')).toMatch(/takeLease|lease/i)
})
