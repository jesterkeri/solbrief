/// <reference types="jest" />
// Adversary (cgattr): README links of the form [name:N](app/...#LN) must land on the line they describe.
// The change inserted 4 lines into describe-event.ts (the CoinGecko credit constants), so the README link
// that says "a link to the transaction on Solscan (describe-event.ts:205)" now lands on a different line.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const lineOf = (file: string, n: number) => readFileSync(join(root, file), 'utf8').split('\n')[n - 1] ?? ''
const linkTo = (file: string, near: string) => {
  const re = new RegExp(`${near}[^\\n]*?\\]\\(${file.replace(/[.]/g, '\\.')}#L(\\d+)\\)`)
  const m = re.exec(readme)
  if (!m) throw new Error(`no README link to ${file} after "${near}"`)
  return Number(m[1])
}

const DESCRIBE = 'app/src/features/brief/data/describe-event.ts'

test('the README Solscan link points at the line that builds the Solscan proof', () => {
  const n = linkTo(DESCRIBE, 'a link to the transaction on Solscan')
  expect(lineOf(DESCRIBE, n)).toMatch(/Solscan/)
})

test('the README credit text and link point at the line that holds the credit URL', () => {
  const n = linkTo(DESCRIBE, 'text and link in')
  // "text and link": the line must carry the credit URL (the text constant is the line above it).
  expect(lineOf(DESCRIBE, n)).toContain('https://www.coingecko.com/en/api/')
})
