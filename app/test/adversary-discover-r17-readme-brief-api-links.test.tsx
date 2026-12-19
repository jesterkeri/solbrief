/// <reference types="jest" />
// Discover adversary r17: README links of the form [name:N](app/...#LN) must land on the line they describe.
// The Discover change added 8 lines to app/src/features/brief/data/brief-api.ts above both lines the README points at
// (getJson gained its `signal` parameter), and moved neither link: "GET /brief ([brief-api.ts:33])" lands on a
// `} finally {` and "[brief-api.ts:18]" (the app's one fetch of our own backend) lands on `what: string,`.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const API = 'app/src/features/brief/data/brief-api.ts'
const lineOf = (n: number) => readFileSync(join(root, API), 'utf8').split('\n')[n - 1] ?? ''
const linkAfter = (near: string) => {
  const m = new RegExp(`${near}[^\\n]*?\\]\\(${API.replace(/[.]/g, '\\.')}#L(\\d+)\\)`).exec(readme)
  if (!m) throw new Error(`no README link to ${API} after "${near}"`)
  return Number(m[1])
}

test('the README link after "GET /brief" lands on the line that requests /brief', () => {
  expect(lineOf(linkAfter('`GET /brief` \\('))).toContain('getJson(`/brief')
})

test('the README key-safety link lands on the line that fetches our backend', () => {
  expect(lineOf(linkAfter('the example settings files hold no keys'))).toContain('await fetch(`${API_URL}${path}`')
})

test('the README Keys row, which lists every route the app calls, names the three Discover routes too', () => {
  const row = readme.split('\n').find((l) => l.startsWith('| **Keys** |')) ?? ''
  expect(row).toContain('GET /brief')
  for (const route of ['/coingecko/trending', '/coingecko/movers', '/discover']) expect(row).toContain(route)
})
