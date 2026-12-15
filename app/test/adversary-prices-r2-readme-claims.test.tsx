/// <reference types="jest" />
// Spec 7: "Every README and submission claim about this is true of the code." With prices the app also calls
// GET /coingecko/price (data/prices-api.ts), and the backend prices and serves twelve tokens, not three.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const apiSource = readFileSync(join(root, 'app', 'src', 'features', 'brief', 'data', 'prices-api.ts'), 'utf8')

test('the app does call /coingecko/price', () => {
  expect(apiSource).toContain('/coingecko/price')
})

test('README "Keys" row names every route the app calls on our backend, including /coingecko/price', () => {
  const keys = readme.split('\n').find((l) => l.startsWith('| **Keys**')) ?? ''
  expect(keys).toMatch(/it calls only our own backend/)
  expect(keys).toMatch(/coingecko\/price/)
})

test('README limits no longer say there are three starter tokens when twelve are watched for price moves', () => {
  expect(readme).not.toMatch(/\*\*Three starter tokens and one tracked pool each\.\*\*/)
})
