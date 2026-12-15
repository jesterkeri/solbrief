/// <reference types="jest" />
// Adversary (alerts): with alerts on, the app calls POST and DELETE /devices (push/alerts.ts) and the backend keeps
// the push token and the answers. Two README sentences written before alerts still say otherwise.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const appReadme = readFileSync(join(root, 'app', 'README.md'), 'utf8')

test('README "Keys" row does not say the app only ever calls GET /brief', () => {
  expect(readme).not.toMatch(/The app only ever calls `GET \/brief`/)
})

test('app/README does not say the profile is stored on the phone only', () => {
  expect(appReadme).not.toMatch(/stores the profile on the phone only/i)
})
