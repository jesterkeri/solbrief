import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Pins the diagnostic behaviours adversary r22's mutants showed no test covered: the 20-key cap,
// the cleanup of result text, and the "(N chars)" marker on shortened values. Harness from
// adversary-push-r21.test.ts ('react' stubbed so useLastTap() returns the stored snapshot).
const hooks = `
export async function resolve(spec, ctx, next) {
  if (spec === 'react') return { url: 'stub:react', shortCircuit: true }
  return next(spec, ctx)
}
export async function load(url, ctx, next) {
  if (url === 'stub:react') return { format: 'module', source: 'export const useSyncExternalStore = (sub, get) => get()', shortCircuit: true }
  return next(url, ctx)
}
`
register('data:text/javascript,' + encodeURIComponent(hooks))
const { setLastTap, useLastTap } = await import('./last-tap.ts')

const report = { action: 'a', at: 'T', contentKeys: [], eventId: 'e', remoteKeys: [], result: 'r', source: 'none' }

test('at most 20 data keys are shown, then a count of the rest', () => {
  const keys = Array.from({ length: 25 }, (_, i) => `k${i}`)
  setLastTap({ ...report, contentKeys: keys, remoteKeys: keys.slice(0, 20) })
  const shown = useLastTap()
  assert.equal(shown?.contentKeys.length, 21)
  assert.equal(shown?.contentKeys[19], '"k19"')
  assert.equal(shown?.contentKeys[20], '(+5 more)')
  assert.equal(shown?.remoteKeys.length, 20, 'exactly 20 keys get no count')
})

test('result text cannot hold a line break or any character outside printable ASCII', () => {
  setLastTap({ ...report, result: 'navigation failed: a\nresult: opened event card​' })
  assert.equal(useLastTap()?.result, 'navigation failed: a?result: opened event card?')
})

test('a long value is shortened to 80 characters and says how long it was', () => {
  setLastTap({ ...report, eventId: 'x'.repeat(81) })
  assert.equal(useLastTap()?.eventId, `"${'x'.repeat(80)}"... (81 chars)`)
  setLastTap({ ...report, eventId: 'x'.repeat(80) })
  assert.equal(useLastTap()?.eventId, `"${'x'.repeat(80)}"`)
})
