// An https link whose authority a browser can open: a host of dot-separated labels of letters, digits and inner
// hyphens, and at most a port of 1 to 65535, then the end or a /, ? or #. The Worker's httpsUrl in
// backend/src/discover.ts is the same rule, so a link one of them refuses never takes a slot the other fills
// (Codex discover r5, 1).
const LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?'
const HTTPS = new RegExp(`^https://${LABEL}(?:\\.${LABEL})*(?::(\\d{1,5}))?(?:[/?#]|$)`)

export function httpsLink(url: string | undefined): boolean {
  const m = url ? HTTPS.exec(url) : null
  if (!m) return false
  return m[1] === undefined || (Number(m[1]) >= 1 && Number(m[1]) <= 65535)
}
