// Codex updates r4, 1: the publish check must prove the address the bundle gets answers a brief the app can read, not
// only /health. A Worker whose database migrations were not applied answers /health 200 and /brief 500.
// The brief here is a real saved live answer (test/fixtures/brief-live-jup-work.json); only the status is set for the
// failing cases. Run: cd app && node --test src/features/shell/release/release-api-check.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { releaseApiProblem } from '../../../../scripts/check-release-api.ts'

const LIVE = JSON.parse(
  readFileSync(new URL('../../../../test/fixtures/brief-live-jup-work.json', import.meta.url), 'utf8'),
)
const API = 'https://sol-brief.example.workers.dev'

function backend(routes: Record<string, { status: number; body?: unknown }>) {
  const asked: string[] = []
  const f = (async (url: string) => {
    asked.push(url)
    const a = routes[new URL(url).pathname] ?? { body: { error: 'not found' }, status: 404 }
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status })
  }) as unknown as typeof fetch
  return { asked, f }
}

test('a backend whose /health is fine but whose /brief fails is not passed', async () => {
  const { asked, f } = backend({
    '/brief': { body: { error: 'no such table' }, status: 500 },
    '/health': { body: { ok: true }, status: 200 },
  })
  const problem = await releaseApiProblem({ EXPO_PUBLIC_API_URL: API }, f)
  assert.match(problem ?? '', /\/brief answered 500/)
  assert.deepEqual(asked, [`${API}/brief`])
})

test('a live brief the app can read passes, asked for the way the app asks (trailing slash cut)', async () => {
  const { asked, f } = backend({ '/brief': { body: LIVE, status: 200 } })
  assert.equal(await releaseApiProblem({ EXPO_PUBLIC_API_URL: `${API}/` }, f), null)
  assert.deepEqual(asked, [`${API}/brief`])
})

test('a 200 the app cannot read is not passed', async () => {
  const { f } = backend({ '/brief': { body: { ok: true }, status: 200 } })
  assert.match((await releaseApiProblem({ EXPO_PUBLIC_API_URL: API }, f)) ?? '', /cannot read/)
})

test('an address the bundler would refuse is refused before any request, whatever NODE_ENV the shell has', async () => {
  const { asked, f } = backend({ '/brief': { body: LIVE, status: 200 } })
  assert.match(
    (await releaseApiProblem({ EXPO_PUBLIC_API_URL: `${API}/brief`, NODE_ENV: 'development' }, f)) ?? '',
    /no path/,
  )
  assert.match((await releaseApiProblem({}, f)) ?? '', /EXPO_PUBLIC_API_URL is empty/)
  assert.deepEqual(asked, [])
})

test('a backend that does not answer is not passed', async () => {
  const f = (async () => {
    throw new TypeError('fetch failed')
  }) as unknown as typeof fetch
  assert.match((await releaseApiProblem({ EXPO_PUBLIC_API_URL: API }, f)) ?? '', /did not answer: fetch failed/)
})
