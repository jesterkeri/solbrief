import { existsSync } from 'node:fs'

import type { ConfigContext, ExpoConfig } from 'expo/config'

// google-services.json (Firebase, for Android push via FCM) is not committed.
// On EAS it comes from the file environment variable GOOGLE_SERVICES_JSON; locally from ./google-services.json.
// Without it a local build still works, with no alerts. An EAS build never goes out like that: it fails instead.
const LOCAL = './google-services.json'
const googleServicesFile =
  process.env.GOOGLE_SERVICES_JSON || (process.env.EAS_BUILD || existsSync(LOCAL) ? LOCAL : undefined)

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  android: {
    ...config.android,
    ...(googleServicesFile ? { googleServicesFile } : {}),
  },
})
