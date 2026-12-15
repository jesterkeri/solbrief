/// <reference types="jest" />
// Adversary (alerts r5): the README says the CoinGecko credit sits "under every live CoinGecko card in the feed" and
// links brief-feature-feed.tsx#L56. The alerts change added three lines to that file above the credit, so the credit
// is now on line 57 and the link lands on the closing </Pressable> of the card.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const FILE = 'app/src/features/brief/brief-feature-feed.tsx'
const lines = readFileSync(join(root, FILE), 'utf8').split('\n')

test('the README feed credit link lands on the line that renders the CoinGecko credit', () => {
  const m =
    /under every live CoinGecko card in the feed \(\[[^\]]*\]\(app\/src\/features\/brief\/brief-feature-feed\.tsx#L(\d+)\)/.exec(
      readme,
    )
  if (!m) throw new Error('no README link for the feed credit')
  expect(lines[Number(m[1]) - 1]).toContain('<CoinGeckoCredit')
})
