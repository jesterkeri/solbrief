// A release bundle (an EAS build, or `eas update`, which runs `expo export`) takes the backend address from the
// environment the bundler sees, and the address is not part of the runtime version: an update bundled without it
// would still reach every phone, and each would say "This build has no backend address" (Codex updates r2, 2). An EAS
// variable the bundler cannot read (Secret visibility, for one) looks set in `eas env:list` and still comes through
// empty here, so the check is made here, on the value the bundle gets, and stops the bundle when it is not usable.
const HOST_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/

function releaseApiUrlProblem(env) {
  if (env.NODE_ENV !== 'production') return null
  // With EXPO_NO_CLIENT_ENV_VARS on, Expo leaves process.env.EXPO_PUBLIC_API_URL unread in the bundle instead of writing
  // the address into it (@expo/metro-config withExpoSerializers), so the address checked below would never reach the
  // phone (Codex updates r3, 1). Any value but off is refused.
  const noInline = env.EXPO_NO_CLIENT_ENV_VARS
  if (typeof noInline === 'string' && !['', '0', 'false'].includes(noInline.trim().toLowerCase())) {
    return 'EXPO_NO_CLIENT_ENV_VARS is set, so the backend address would not be written into the bundle. Unset it.'
  }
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
  // The URL parser lets characters into a host that no DNS name can have, such as a comma or quote left on the end of a
  // pasted value, or an empty label (adversary updates r19). A host is labels of letters, digits and inner hyphens, or
  // a bracketed IPv6 literal; numeric IPv4 also passes as labels of digits.
  const host = url.hostname
  if (!(/^\[[0-9a-f:.]+\]$/.test(host) || host.split('.').every((l) => HOST_LABEL.test(l)))) {
    return `EXPO_PUBLIC_API_URL has a host no web address can have: ${JSON.stringify(host)}. Check for a stray character.`
  }
  // The Worker answers at the root of its address (backend/src/index.ts): with a path, such as its own /brief link,
  // every request would go to /brief/brief and get a 404 (Codex updates r3, 2).
  if (url.pathname !== '/brief') {
    return `EXPO_PUBLIC_API_URL must be the backend's address alone, with no path: ${JSON.stringify(url.origin)}`
  }
  if (url.href !== `${api}/brief`) {
    return `EXPO_PUBLIC_API_URL must be written as a plain web address, with no spaces: ${JSON.stringify(url.href.slice(0, -'/brief'.length))}`
  }
  return null
}

module.exports = { releaseApiUrlProblem }
