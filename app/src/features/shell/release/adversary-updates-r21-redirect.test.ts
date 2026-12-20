// Adversary, updates round 21. Spec (README "Updates without a reinstall" step 2 and the brief's SPEC): the publish
// check "passes only when that address answers a live brief the app can read". A release APK cannot read a brief
// served over plain http: usesCleartextTraffic is true only in android/app/src/debug and debugOptimized manifests that
// `expo prebuild -p android` writes, never in the main (release) one. Node's fetch follows redirects without being
// asked, so an https address that answers 301 to http://... and an http server holding a real brief is passed by the
// check, and every phone on the channel would then show the brief as unreachable.
// Provenance: a real fetch (Node 22.23.2) over two local http servers gives `redirected: true` and the final `url`
// (the redirect target) on the Response; the stand-in below sets exactly those two fields on a real Response that
// carries the saved live brief (test/fixtures/brief-live-jup-work.json).
// Run: cd app && node --test src/features/shell/release/adversary-updates-r21-redirect.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { releaseApiProblem } from '../../../../scripts/check-release-api.ts'

const LIVE = readFileSync(new URL('../../../../test/fixtures/brief-live-jup-work.json', import.meta.url), 'utf8')
const API = 'https://sol-brief.example.workers.dev'

test('an https address that redirects to plain http is not passed, the release app cannot connect there', async () => {
  const asked: string[] = []
  const f = (async (url: string) => {
    asked.push(url)
    const res = new Response(LIVE, { status: 200 })
    Object.defineProperty(res, 'redirected', { value: true })
    Object.defineProperty(res, 'url', { value: 'http://backend.example.invalid/brief' })
    return res
  }) as unknown as typeof fetch
  const problem = await releaseApiProblem({ EXPO_PUBLIC_API_URL: API }, f)
  assert.deepEqual(asked, [`${API}/brief`])
  assert.notEqual(problem, null, 'the check passed a brief that only a plain http redirect target served')
})
