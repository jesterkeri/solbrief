import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary round 13. Harness: only react-native-mmkv is stubbed; handled-taps.ts is the real module.
const stubs = `
export const disk = new Map()
export const flaky = { failReads: 0 }
export const createMMKV = () => ({
  getString: (k) => { if (flaky.failReads > 0) { flaky.failReads--; throw new Error('mmkv read failed') } return disk.get(k) },
  set: (k, v) => { disk.set(k, v) },
})
`
const hooks = `
export async function resolve(spec, ctx, next) {
  if (spec === 'react-native-mmkv') return { url: 'stub:mmkv', shortCircuit: true }
  return next(spec, ctx)
}
export async function load(url, ctx, next) {
  if (url === 'stub:mmkv') return { format: 'module', source: ${JSON.stringify(stubs)}, shortCircuit: true }
  return next(url, ctx)
}
`
register('data:text/javascript,' + encodeURIComponent(hooks))
const stubUrl: string = 'stub:mmkv'
const stub = (await import(stubUrl)) as any
const { markHandled, wasHandled } = await import('./handled-taps.ts')

test('a failed read while saving a new tap does not erase the record of older handled taps (spec 2)', () => {
  markHandled('old-launch-tap')
  stub.flaky.failReads = 1 // one transient read failure inside markHandled's load()
  markHandled('newer-tap')
  const stored = JSON.parse(stub.disk.get('handled'))
  assert.ok(stored.includes('old-launch-tap'), `old record lost, disk now holds ${JSON.stringify(stored)}`)
})

test('the handled record stays bounded at 2000 keys', () => {
  stub.disk.clear()
  for (let i = 0; i < 2005; i++) markHandled(`k${i}`)
  const stored = JSON.parse(stub.disk.get('handled'))
  assert.equal(stored.length, 2000)
  assert.ok(wasHandled('k2004'))
})
