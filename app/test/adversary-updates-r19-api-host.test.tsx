/// <reference types="jest" />
// Adversary, updates round 19. Spec (the brief, in-app updates, and README "Updates without a reinstall"): the publish
// steps "keep an update from reaching phones without a usable backend address (a release bundle stops unless the
// address the bundler sees is the backend's plain https address alone, with no path, query or fragment, and Expo will
// write it into the bundle)". A host that no DNS name can have (a stray quote, comma, bracket or semicolon left on the
// end of a pasted value, or an empty label) is not a usable address, yet the check only asks the WHATWG URL parser,
// which lets many such characters through in a host. The phone then sends every request to a name that never resolves,
// and each says "Network request failed" (brief-api.ts builds `${API_URL}/brief`).
// Values are constructed here, each a good address with one stray character, or a host made of empty labels.
const { releaseApiUrlProblem } = require('../scripts/release-api-url')

const GOOD = 'https://solbrief-backend.example.workers.dev'

test('the control: the good address and the same with trailing slashes pass', () => {
  expect(releaseApiUrlProblem({ EXPO_PUBLIC_API_URL: GOOD, NODE_ENV: 'production' })).toBeNull()
  expect(releaseApiUrlProblem({ EXPO_PUBLIC_API_URL: `${GOOD}/`, NODE_ENV: 'production' })).toBeNull()
})

const stray = ['"', "'", ',', ';', ')', '}', '*', '`', '=', '$', '!', '&', '+', '~', '{']
test.each(stray.map((ch) => [ch]))('a release bundle stops when a stray %s is left on the end of the address', (ch) => {
  const raw = `${GOOD}${ch}`
  expect(releaseApiUrlProblem({ EXPO_PUBLIC_API_URL: raw, NODE_ENV: 'production' })).not.toBeNull()
})

test.each([['https://.'], ['https://..'], ['https://a..b'], ['https://-']])(
  'a release bundle stops for the host %s, which has an empty or bare label',
  (raw) => {
    expect(releaseApiUrlProblem({ EXPO_PUBLIC_API_URL: raw, NODE_ENV: 'production' })).not.toBeNull()
  },
)
