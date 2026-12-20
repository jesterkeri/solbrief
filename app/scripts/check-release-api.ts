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

// The problem, in words, or null when the address answers a brief the app can read.
export async function releaseApiProblem(
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  // The bundle being checked is a release bundle, whatever this shell's NODE_ENV says.
  const shape: string | null = releaseApiUrlProblem({ ...env, NODE_ENV: 'production' })
  if (shape) return shape
  const api = env.EXPO_PUBLIC_API_URL!.replace(/\/+$/, '')
  let res: Response
  try {
    res = await fetchImpl(`${api}/brief`, {
      headers: { 'cache-control': 'no-cache' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (e) {
    return `${api}/brief did not answer: ${(e as Error)?.message ?? String(e)}`
  }
  // fetch follows redirects on its own. A release APK refuses plain http, so a brief that only an http redirect target
  // served is one the app cannot load (adversary updates r21).
  if (res.url && !res.url.startsWith('https://'))
    return `${api}/brief redirected to ${res.url}, which is not https, so the release app could not load a brief from it.`
  if (!res.ok) return `${api}/brief answered ${res.status}, so the app could not load a brief from it.`
  let body: unknown
  try {
    body = await res.json()
  } catch {
    return `${api}/brief did not answer JSON, so the app could not read it.`
  }
  try {
    parseBrief(body)
  } catch (e) {
    return `${api}/brief answered something the app cannot read: ${(e as Error)?.message ?? String(e)}`
  }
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
