/// <reference types="jest" />
// Adversary (alerts): the README says the CoinGecko credit sits "in Settings beside the other sources" and links
// settings-feature-entry.tsx#L83. The alerts change added an import and <SettingsUiAlerts /> to that file, which
// moved the credit down by two lines, so the link now lands on a different line.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const FILE = 'app/src/features/settings/settings-feature-entry.tsx'
const lines = readFileSync(join(root, FILE), 'utf8').split('\n')

test('the README Settings credit link lands on the line that renders the CoinGecko credit', () => {
  const m =
    /in Settings beside the other sources \(\[[^\]]*\]\(app\/src\/features\/settings\/settings-feature-entry\.tsx#L(\d+)\)/.exec(
      readme,
    )
  if (!m) throw new Error('no README link for the Settings credit')
  expect(lines[Number(m[1]) - 1]).toContain('<CoinGeckoCredit')
})
