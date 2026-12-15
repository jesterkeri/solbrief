/// <reference types="jest" />
// The judge-facing README must not say the backend keeps no user data now that POST /devices stores a push
// token and the ranker answers (backend/src/devices.ts, migrations/0004_push.sql).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const readme = readFileSync(join(__dirname, '..', '..', 'README.md'), 'utf8')

test('README does not claim the backend stores no user data', () => {
  expect(readme).not.toMatch(/stores no user data/i)
  expect(readme).not.toMatch(/never leaves the phone except as the query of one `?GET \/brief`? request/i)
})
