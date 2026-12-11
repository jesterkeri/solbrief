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
  const expected = [
    '    if (savedInstanceState != null ||',
    '        (intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {',
    '      intent.removeExtra("google.message_id")',
    '    }',
    '    super.onCreate(null)',
  ].join('\n')
  // The whole conditional, exactly, directly before super.onCreate: an unconditional strip would
  // swallow fresh launch taps, and a guard after super.onCreate would run too late.
  assert.ok(out.includes(expected), out)
  assert.equal(out.split('intent.removeExtra(').length - 1, 1)
})

test('a MainActivity with the marker but an edited or missing guard fails the build', () => {
  const marked = mainActivity.replace(
    'super.onCreate(null)',
    '// sol-brief: drop stale notification intent\n    super.onCreate(null)',
  )
  assert.throws(() => addStaleIntentGuard(marked), /marker but not the exact guard/)
  const unconditional = addStaleIntentGuard(mainActivity).replace('savedInstanceState != null ||', 'true ||')
  assert.throws(() => addStaleIntentGuard(unconditional), /marker but not the exact guard/)
})

test('applying it twice changes nothing', () => {
  const once = addStaleIntentGuard(mainActivity)
  assert.equal(addStaleIntentGuard(once), once)
})

test('fails the build instead of silently skipping when MainActivity changes shape', () => {
  assert.throws(() => addStaleIntentGuard('class MainActivity {}'), /found 0/)
  assert.throws(() => addStaleIntentGuard(mainActivity + '\nsuper.onCreate(null)'), /found 2/)
})
