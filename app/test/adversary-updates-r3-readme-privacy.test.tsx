/// <reference types="jest" />
// Adversary, updates round 3. Spec: "The README describes this correctly". The README's "What leaves your phone" table
// is the app's own account of who sees what. With expo-updates (app.json "updates.url" https://u.expo.dev/...,
// "checkAutomatically": "ON_LOAD") the phone now asks Expo's update server at every start and on each return to the
// app, whether or not alerts are on, and that request carries the runtime version, channel and running update id.
// The table still says Expo only gets the push token and alert text, and only if alerts are on.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const appJson = JSON.parse(readFileSync(join(root, 'app', 'app.json'), 'utf8'))

const section = readme.slice(
  readme.indexOf('<summary><b>What leaves your phone'),
  readme.indexOf('</details>', readme.indexOf('<summary><b>What leaves your phone')),
)

test('the build asks Expo for updates at every start, with no alerts needed', () => {
  expect(appJson.expo.updates.url).toMatch(/^https:\/\/u\.expo\.dev\//)
  expect(appJson.expo.updates.checkAutomatically).toBe('ON_LOAD')
})

test('README "What leaves your phone" says what the update check sends to Expo', () => {
  expect(section).toMatch(/update/i)
})
