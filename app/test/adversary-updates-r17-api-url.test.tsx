/// <reference types="jest" />
// Adversary, updates round 17. Spec (README "Updates without a reinstall" and the brief): the publish steps "keep an
// update from reaching phones without a usable backend address (a release bundle stops unless the address the bundler
// sees is https)". A value the bundler check lets through must give the app requests it can send: the app builds them
// as `${API_URL}/brief` (brief-api.ts), where API_URL is the variable as bundled, trailing slashes cut.
const { releaseApiUrlProblem } = require('../scripts/release-api-url')

const bundled = (raw: string) => {
  let api = ''
  jest.isolateModules(() => {
    process.env.EXPO_PUBLIC_API_URL = raw
    api = require('@/features/brief/data/brief-api').API_URL
  })
  return api
}

// What an EAS variable pasted with a stray space, or typed with a typo, looks like. Each is https and has a host.
const values = ['https://backend.example.com ', 'https://backend.example.com?']

test.each(values)('a bundle with EXPO_PUBLIC_API_URL %j is stopped, or its requests reach the same backend', (raw) => {
  const problem = releaseApiUrlProblem({ EXPO_PUBLIC_API_URL: raw, NODE_ENV: 'production' })
  if (problem) return
  const request = `${bundled(raw)}/brief`
  // A request the phone can send: a web address whose path is /brief on the host that was checked.
  const sent = new URL(request)
  expect(sent.protocol).toBe('https:')
  expect(sent.hostname).toBe('backend.example.com')
  expect(sent.pathname).toBe('/brief')
  expect(sent.search).toBe('')
})
