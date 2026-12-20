// Codex updates r5. Finding 1: an https address whose redirect chain passes through plain http (https -> http -> https)
// was passed, because only the final address was checked; a release APK refuses the http hop. Finding 2: a readable
// brief marked as the demo sample was passed as live.
// The stand-in fetch answers like Node's fetch with redirect: 'manual' (checked against a real local server: status
// 301, the Location header, no follow). The brief is a real saved live answer (test/fixtures/brief-live-jup-work.json).
// Run: cd app && node --test src/features/shell/release/codex-updates-r5.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { releaseApiProblem } from '../../../../scripts/check-release-api.ts'

const LIVE = JSON.parse(
  readFileSync(new URL('../../../../test/fixtures/brief-live-jup-work.json', import.meta.url), 'utf8'),
)
const API = 'https://sol-brief.example.workers.dev'

type Hop = { status: number; location?: string; body?: unknown }

function server(hops: Record<string, Hop>) {
  const asked: { url: string; redirect?: RequestRedirect }[] = []
  const f = (async (url: string, init?: RequestInit) => {
    asked.push({ redirect: init?.redirect, url })
    const h = hops[url] ?? { body: { error: 'not found' }, status: 404 }
    const headers = h.location ? { location: h.location } : undefined
    return new Response(h.status >= 300 && h.status < 400 ? null : JSON.stringify(h.body ?? {}), {
      headers,
      status: h.status,
    })
  }) as unknown as typeof fetch
  return { asked, f }
}

test('a redirect chain through plain http is refused, even when it ends on https', async () => {
  const { asked, f } = server({
    [`${API}/brief`]: { location: 'http://new.example.workers.dev/brief', status: 301 },
    'http://new.example.workers.dev/brief': { location: 'https://new.example.workers.dev/brief', status: 301 },
    'https://new.example.workers.dev/brief': { body: LIVE, status: 200 },
  })
  const problem = await releaseApiProblem({ EXPO_PUBLIC_API_URL: API }, f)
  assert.match(problem ?? '', /redirected to http:\/\/new\.example\.workers\.dev\/brief, which is not https/)
  assert.deepEqual(
    asked.map((a) => a.url),
    [`${API}/brief`],
    'the http hop is never asked',
  )
  assert.equal(asked[0].redirect, 'manual', 'fetch must not follow redirects on its own')
})

test('an https to https redirect is followed and passes, the way the app would follow it', async () => {
  const { asked, f } = server({
    [`${API}/brief`]: { location: '/v2/brief', status: 308 },
    [`${API}/v2/brief`]: { location: 'https://new.example.workers.dev/brief', status: 302 },
    'https://new.example.workers.dev/brief': { body: LIVE, status: 200 },
  })
  assert.equal(await releaseApiProblem({ EXPO_PUBLIC_API_URL: API }, f), null)
  assert.deepEqual(
    asked.map((a) => a.url),
    [`${API}/brief`, `${API}/v2/brief`, 'https://new.example.workers.dev/brief'],
  )
})

test('a redirect loop is refused', async () => {
  const { f } = server({ [`${API}/brief`]: { location: `${API}/brief`, status: 302 } })
  assert.match((await releaseApiProblem({ EXPO_PUBLIC_API_URL: API }, f)) ?? '', /redirected more than 10 times/)
})

test('a 3xx with no Location is a failed answer', async () => {
  const { f } = server({ [`${API}/brief`]: { status: 302 } })
  assert.match((await releaseApiProblem({ EXPO_PUBLIC_API_URL: API }, f)) ?? '', /answered 302/)
})

test('the demo brief, readable but marked sample, is not passed as live', async () => {
  const { f } = server({ [`${API}/brief`]: { body: { ...LIVE, sample: true }, status: 200 } })
  assert.match((await releaseApiProblem({ EXPO_PUBLIC_API_URL: API }, f)) ?? '', /demo brief \(sample\)/)
})
