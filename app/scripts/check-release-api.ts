// The check before `eas update`: the backend address the bundle will get answers a brief the app can read.
// A healthy /health is not enough: a Worker whose database tables are missing answers /health and fails /brief, and an
// update would move every phone on the channel to it (Codex updates r4, 1). So the address is checked by the bundler's
// own rule, then asked for a live brief exactly as the app asks (fetchBrief, brief-api.ts), and the answer is read
// with the app's own parser (parseBrief).
//
// Run it with the environment the update is published with, so it reads the same value the bundle gets:
//   cd app && eas env:exec preview 'node scripts/check-release-api.ts'
import { parseBrief } from '../src/features/brief/data/brief-types.ts'
import { releaseApiUrlProblem } from './release-api-url.js'

// The app gives a request this long (brief-api.ts TIMEOUT_MS).
const TIMEOUT_MS = 15_000
// OkHttp, which the app's requests use on Android, gives up after 20; fewer is enough for a backend address.
const MAX_REDIRECTS = 10

// The problem, in words, or null when the address answers a brief the app can read.
export async function releaseApiProblem(
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  // The bundle being checked is a release bundle, whatever this shell's NODE_ENV says.
  const shape: string | null = releaseApiUrlProblem({ ...env, NODE_ENV: 'production' })
  if (shape) return shape
  const api = env.EXPO_PUBLIC_API_URL!.replace(/\/+$/, '')
  // Redirects are followed here, one hop at a time, because every hop must be one the release app can make: a release
  // APK refuses plain http, so an http hop anywhere in the chain (https -> http -> https included) is a brief the app
  // cannot load, even when the last address is https (adversary updates r21, Codex updates r5, 1).
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let url = `${api}/brief`
  let res: Response
  try {
    for (let hops = 0; ; hops++) {
      res = await fetchImpl(url, { headers: { 'cache-control': 'no-cache' }, redirect: 'manual', signal })
      const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (location === null) break
      if (hops >= MAX_REDIRECTS) return `${api}/brief redirected more than ${MAX_REDIRECTS} times.`
      let next: URL
      try {
        next = new URL(location, url)
      } catch {
        return `${api}/brief redirected to an address that is not valid (${location}).`
      }
      if (next.protocol !== 'https:')
        return `${api}/brief redirected to ${next.href}, which is not https, so the release app could not load a brief from it.`
      url = next.href
    }
  } catch (e) {
    return `${api}/brief did not answer: ${(e as Error)?.message ?? String(e)}`
  }
  // A fetch that followed redirects on its own reports where it ended.
  if (res.url && !res.url.startsWith('https://'))
    return `${api}/brief redirected to ${res.url}, which is not https, so the release app could not load a brief from it.`
  if (!res.ok) return `${api}/brief answered ${res.status}, so the app could not load a brief from it.`
  let body: unknown
  try {
    body = await res.json()
  } catch {
    return `${api}/brief did not answer JSON, so the app could not read it.`
  }
  let brief: ReturnType<typeof parseBrief>
  try {
    brief = parseBrief(body)
  } catch (e) {
    return `${api}/brief answered something the app cannot read: ${(e as Error)?.message ?? String(e)}`
  }
  // The demo brief is readable but not live: the app would label it as a sample (Codex updates r5, 2).
  if (brief.sample) return `${api}/brief answered the demo brief (sample), not a live one.`
  return null
}

if (process.argv[1]?.endsWith('check-release-api.ts')) {
  releaseApiProblem(process.env).then(
    (problem) => {
      if (problem) {
        console.error(`Do not publish: ${problem}`)
        process.exitCode = 1
      } else {
        console.log(
          `OK: ${process.env.EXPO_PUBLIC_API_URL!.replace(/\/+$/, '')}/brief answered a brief the app can read.`,
        )
      }
    },
    (e: unknown) => {
      console.error(`Do not publish: the check failed: ${(e as Error)?.message ?? String(e)}`)
      process.exitCode = 1
    },
  )
}
