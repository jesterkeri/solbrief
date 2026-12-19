/// <reference types="jest" />
// Adversary, updates round 9. Spec: "every command in [the README section] works as written". The section tells the
// reader to run `eas update ...` from app/. `eas` is the EAS CLI (npm package eas-cli). It is not in app/package.json
// (no `eas` in app/node_modules/.bin) and the README never says to install it, unlike its other tools, which it runs
// through npx (`npx wrangler`, `npx expo-updates`). A reader who follows the README on a fresh machine gets
// "eas: command not found". Either the README must name the install (or use `npx eas-cli`), or the package must be a
// dependency.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const readme = readFileSync(join(__dirname, '..', '..', 'README.md'), 'utf8')
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'))

test('the `eas update` command in the README can be run by a reader who followed it', () => {
  const section = readme.slice(
    readme.indexOf('### Updates without a reinstall'),
    readme.indexOf('## Designed, not built yet'),
  )
  const bare = section.split('\n').some((l) => /^eas\s/.test(l.trim()))
  expect(bare).toBe(true)
  const installed = Boolean(pkg.dependencies?.['eas-cli'] ?? pkg.devDependencies?.['eas-cli'])
  const documented = /eas-cli/.test(readme)
  expect(installed || documented).toBe(true)
})
