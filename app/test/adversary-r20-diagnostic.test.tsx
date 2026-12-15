/// <reference types="jest" />
// Adversary r20. The "Last notification tap" diagnostic must not be made false by push data.
// Data keys come from the push. The screen joins them with ', ', so ONE key named 'b, c' is shown
// exactly like TWO keys 'b' and 'c'.
import { render, screen } from '@testing-library/react-native'

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({}) }))
jest.mock('@/features/brief/push/push-notifications', () => ({ registerForPushNotifications: jest.fn() }))
jest.mock('@/features/shell/ui/shell-ui-page', () => ({
  ShellUiPage: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock('@/features/tools/ui/tools-ui-status-alert', () => ({ ToolsUiStatusAlert: () => null }))
jest.mock('heroui-native/button', () => {
  const { Text } = jest.requireActual('react-native')
  return { Button: ({ children }: { children: React.ReactNode }) => <Text>{children}</Text> }
})
jest.mock('heroui-native/card', () => {
  const { Text, View } = jest.requireActual('react-native')
  const Card = ({ children }: { children: React.ReactNode }) => <View>{children}</View>
  Card.Title = ({ children }: { children: React.ReactNode }) => <Text>{children}</Text>
  Card.Description = ({ children }: { children: React.ReactNode }) => <Text>{children}</Text>
  return { Card }
})

import { BriefFeaturePushTest } from '@/features/brief/brief-feature-push-test'
import { setLastTap } from '@/features/brief/push/last-tap'
import { describeResponse } from '@/features/brief/push/notification-event-id'

const shown = async (data: Record<string, unknown>) => {
  setLastTap({
    ...describeResponse({ notification: { request: { content: { data } } } }),
    at: 'T',
    eventId: 'x',
    result: 'invalid event id',
    source: 'none',
  })
  await render(<BriefFeaturePushTest />)
  const m = /data keys: (.*)/.exec(JSON.stringify(screen.toJSON()).replace(/\\n/g, '\n'))
  const out = m?.[1].split('\n')[0]
  screen.unmount()
  return out
}

test('one hostile key is not shown the same as two real keys', async () => {
  expect(await shown({ a: 1, b: 1, c: 1 })).not.toBe(await shown({ a: 1, 'b, c': 1 }))
})
