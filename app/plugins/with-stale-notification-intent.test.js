const assert = require('node:assert/strict')
const { test } = require('node:test')

const { addStaleIntentGuard } = require('./with-stale-notification-intent')

const mainActivity = `class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    SplashScreenManager.registerOnActivity(this)
    super.onCreate(null)
  }
}`

test('strips the FCM marker from a restored or Recents-relaunched intent before super.onCreate', () => {
  const out = addStaleIntentGuard(mainActivity)
  const guard = out.indexOf('intent.removeExtra("google.message_id")')
  assert.ok(guard > 0)
  assert.ok(guard < out.indexOf('super.onCreate(null)'))
  assert.match(out, /savedInstanceState != null \|\|/)
  assert.match(out, /FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY\) != 0/)
})

test('applying it twice changes nothing', () => {
  const once = addStaleIntentGuard(mainActivity)
  assert.equal(addStaleIntentGuard(once), once)
})

test('fails the build instead of silently skipping when MainActivity changes shape', () => {
  assert.throws(() => addStaleIntentGuard('class MainActivity {}'), /found 0/)
  assert.throws(() => addStaleIntentGuard(mainActivity + '\nsuper.onCreate(null)'), /found 2/)
})
