// A release bundle (an EAS build, or `eas update`, which runs `expo export`) takes the backend address from the
// environment the bundler sees, and the address is not part of the runtime version: an update bundled without it
// would still reach every phone, and each would say "This build has no backend address" (Codex updates r2, 2). An EAS
// variable the bundler cannot read (Secret visibility, for one) looks set in `eas env:list` and still comes through
// empty here, so the check is made here, on the value the bundle gets, and stops the bundle when it is not usable.
function releaseApiUrlProblem(env) {
  if (env.NODE_ENV !== 'production') return null
  const raw = env.EXPO_PUBLIC_API_URL
  if (typeof raw !== 'string' || raw.trim() === '') {
    return 'EXPO_PUBLIC_API_URL is empty where the bundle is made. In EAS, give it Plain text or Sensitive visibility in the environment you publish with, not Secret.'
  }
  // The app sends `${address}/brief` with trailing slashes cut (brief-api.ts), so that is what is checked. It must be
  // a web address exactly as written: a stray space, a bare "?" or a backslash would change where the request goes
  // (adversary updates r17).
  const api = raw.replace(/\/+$/, '')
  let url
  try {
    url = new URL(`${api}/brief`)
  } catch {
    return 'EXPO_PUBLIC_API_URL is not a web address.'
  }
  if (url.protocol !== 'https:' || url.hostname === '' || url.username !== '' || url.password !== '') {
    return 'EXPO_PUBLIC_API_URL must be an https:// address with no user name or password.'
  }
  if (url.search !== '' || url.hash !== '') return 'EXPO_PUBLIC_API_URL must not have a query or a fragment.'
  if (url.href !== `${api}/brief`) {
    return `EXPO_PUBLIC_API_URL must be written as a plain web address, with no spaces: ${JSON.stringify(url.href.slice(0, -'/brief'.length))}`
  }
  return null
}

module.exports = { releaseApiUrlProblem }
