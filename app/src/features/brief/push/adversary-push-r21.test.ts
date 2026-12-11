import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r21. Contract 6: push data cannot make the "Last notification tap" diagnostic show
// something false. An eventId is valid only if it is [A-Za-z0-9_-]{1,64}, so an id holding an
// invisible character is invalid (nothing opens, result "invalid event id"). If the screen shows
// that id like the plain one, a screenshot reads: event id: "abc", result: invalid event id.
// last-tap.ts replaces only some controls and bidi characters, not zero-width or soft-hyphen ones
// nor U+061C (ARABIC LETTER MARK, a bidi control missing from its list).
// 'react' is stubbed so useLastTap() returns the stored snapshot when called outside a component.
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

const INVISIBLE: [string, string][] = [
  ['ZERO WIDTH SPACE', '​'],
  ['ZERO WIDTH NON-JOINER', '‌'],
  ['ZERO WIDTH JOINER', '‍'],
  ['WORD JOINER', '⁠'],
  ['BYTE ORDER MARK', '﻿'],
  ['ARABIC LETTER MARK', '؜'],
  ['SOFT HYPHEN', '­'],
]

for (const [name, ch] of INVISIBLE) {
  test(`an event id holding ${name} is not shown as the plain id`, () => {
    setLastTap({
      action: 'a',
      at: 'T',
      contentKeys: [],
      eventId: `abc${ch}`,
      remoteKeys: [],
      result: 'invalid event id',
      source: 'content.data',
    })
    const shown = useLastTap()?.eventId ?? ''
    assert.ok(/^[\x20-\x7e]*$/.test(shown), `shown ${JSON.stringify(shown)} holds an invisible character`)
  })
}
