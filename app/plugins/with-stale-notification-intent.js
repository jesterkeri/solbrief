// Expo config plugin. When Android restores MainActivity after the process was killed, or relaunches
// it from Recents, the activity gets its ORIGINAL launch intent back. If that intent came from
// tapping a notification, expo-notifications' ExpoNotificationLifecycleListener.onCreate reads its
// FCM extras again and reports the old tap as new, which would reopen an old event card.
// MainActivity passes null to super.onCreate, so the library cannot tell a restore from a launch.
// This plugin removes the FCM marker (google.message_id) from such a stale intent before
// super.onCreate, so the library ignores it. A fresh tap is unaffected.
const { withMainActivity } = require('expo/config-plugins')

const MARKER = '// sol-brief: drop stale notification intent'
const ANCHOR = 'super.onCreate(null)'
const GUARD = `${MARKER}
    if (savedInstanceState != null ||
        (intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
      intent.removeExtra("google.message_id")
    }
    `

function addStaleIntentGuard(source) {
  if (source.includes(GUARD + ANCHOR)) {
    return source
  }
  if (source.includes(MARKER)) {
    throw new Error(
      'with-stale-notification-intent: MainActivity has the marker but not the exact guard; run a clean prebuild',
    )
  }
  const count = source.split(ANCHOR).length - 1
  if (count !== 1) {
    throw new Error(`with-stale-notification-intent: expected exactly one "${ANCHOR}" in MainActivity, found ${count}`)
  }
  return source.replace(ANCHOR, GUARD + ANCHOR)
}

function withStaleNotificationIntent(config) {
  return withMainActivity(config, (mod) => {
    if (mod.modResults.language !== 'kt') {
      throw new Error('with-stale-notification-intent: MainActivity must be Kotlin')
    }
    mod.modResults.contents = addStaleIntentGuard(mod.modResults.contents)
    return mod
  })
}

module.exports = withStaleNotificationIntent
module.exports.addStaleIntentGuard = addStaleIntentGuard
