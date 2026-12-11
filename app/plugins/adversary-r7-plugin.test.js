const assert = require('node:assert/strict')
const { test } = require('node:test')
const { addStaleIntentGuard } = require('./with-stale-notification-intent')

// Adversary round 7. Its second test (an unconditional strip passed the old shape assertions) tested
// the plugin's own test, not the plugin; that test now asserts the exact guard instead.

test('a MainActivity carrying only the marker comment (no guard) must not be accepted silently', () => {
  const src = `class MainActivity {\n  override fun onCreate(b: Bundle?) {\n    // sol-brief: drop stale notification intent\n    super.onCreate(null)\n  }\n}`
  let out
  try {
    out = addStaleIntentGuard(src)
  } catch {
    return
  }
  assert.match(
    out,
    /removeExtra\("google\.message_id"\)/,
    'marker present but guard body absent, build proceeds without guard',
  )
})
