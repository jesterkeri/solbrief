import type { ConfigContext, ExpoConfig } from 'expo/config'

// google-services.json (Firebase, for Android push via FCM) is not committed.
// On EAS it comes from the file environment variable GOOGLE_SERVICES_JSON; locally from ./google-services.json.
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  android: {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON || './google-services.json',
  },
})
