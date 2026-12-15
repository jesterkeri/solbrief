/// <reference types="jest" />
// Alerts on this phone, through the real offer card, Settings switch and sync hook: nothing is sent until the
// user turns them on, the name never leaves the phone, and off means the backend was told.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { AppState } from 'react-native'

const mockDisk: Record<string, string> = {}
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => mockDisk[k],
    set: (k: string, v: string) => void (mockDisk[k] = v),
  }),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({
  useTheme: () => ({ isLight: false, tintColor: '#fff' }),
}))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('heroui-native/card', () => {
  const { Text, View } = require('react-native')
  return { Card: Object.assign(View, { Description: Text, Title: Text }) }
})
const mockRegister = jest.fn()
jest.mock('@/features/brief/push/push-notifications', () => ({
  registerForPushNotifications: (o?: { ask?: boolean }) => mockRegister(o),
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
type Call = { body: { profile?: Record<string, unknown>; token: string }; method: string; url: string }
const calls: Call[] = []
let answer: (c: Call) => Promise<{ ok: boolean; status: number }>
global.fetch = jest.fn(async (url: string, init: { body: string; method: string }) => {
  const call = { body: JSON.parse(init.body), method: init.method, url }
  calls.push(call)
  return answer(call)
}) as unknown as typeof fetch

const { $alerts, syncAlerts, turnOffAlerts, turnOnAlerts, useAlertsSync } = require('@/features/brief/push/alerts')
const { $profile, saveProfile } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')
const { AlertsOffer } = require('@/features/brief/ui/alerts-offer')
const { SettingsUiAlerts } = require('@/features/settings/settings-ui-alerts')

const NAME = 'Adaeze Private'
const ME = {
  ...EMPTY_PROFILE,
  done: true,
  name: NAME,
  region: 'Nigeria',
  skills: ['Video'],
  tokens: ['JUP'],
  watch: { dev: false, market: true, work: true },
}
const OFF = { asked: false, on: false, problem: null, token: null }
const ON = { asked: true, on: true, problem: null, token: 'ExponentPushToken[one]' }
const ok = async () => ({ ok: true, status: 200 })
function Sync() {
  useAlertsSync()
  return null
}
const idle = () => act(async () => void (await new Promise((r) => setTimeout(r, 50))))

beforeEach(() => {
  calls.length = 0
  answer = ok
  mockRegister.mockReset()
  mockRegister.mockResolvedValue({ status: 'granted', token: 'ExponentPushToken[one]' })
  $alerts.set(OFF)
  $profile.set(ME)
})

test('while alerts are off nothing is sent and no permission is asked, even when the answers change', async () => {
  await render(<Sync />)
  await act(async () => saveProfile({ ...ME, tokens: ['BONK'] }))
  await idle()
  expect(calls).toEqual([])
  expect(mockRegister).not.toHaveBeenCalled()
})

test('"Not now" sends nothing and the offer stays away', async () => {
  await render(<AlertsOffer />)
  await fireEvent.press(screen.getByText('Not now'))
  expect(screen.queryByText('Turn on alerts')).toBeNull()
  expect(calls).toEqual([])
  expect(JSON.parse(mockDisk['alerts:v1']!)).toMatchObject({ asked: true, on: false })
})

test('turning on from the offer sends the token and the answers, never the name', async () => {
  await render(<AlertsOffer />)
  await fireEvent.press(screen.getByText('Turn on alerts'))
  await waitFor(() => expect($alerts.get().on).toBe(true))
  expect(calls).toEqual([
    {
      body: {
        profile: { declaredPackages: {}, followedTokens: ['JUP'], region: 'Nigeria', skills: ['Video'] },
        token: 'ExponentPushToken[one]',
      },
      method: 'POST',
      url: 'https://api.example.invalid/devices',
    },
  ])
  expect(JSON.stringify(calls)).not.toContain(NAME)
  expect(screen.queryByText('Turn on alerts')).toBeNull()
})

test.each([
  [503, /Alerts are full right now/],
  [500, /The server answered 500/],
])('a %i from the server leaves alerts off and says why', async (status, text) => {
  answer = async () => ({ ok: false, status })
  await render(<AlertsOffer />)
  await fireEvent.press(screen.getByText('Turn on alerts'))
  expect(await screen.findByText(text)).toBeTruthy()
  expect($alerts.get().on).toBe(false)
})

test('a refused Android permission sends nothing and says why', async () => {
  mockRegister.mockResolvedValue({ message: 'Notifications are turned off for Sol Brief.', status: 'error' })
  await render(<AlertsOffer />)
  await fireEvent.press(screen.getByText('Turn on alerts'))
  expect(await screen.findByText(/Notifications are turned off/)).toBeTruthy()
  expect(calls).toEqual([])
})

// Since Codex alerts r3 F7 a removal that failed is named, and not shown as On.
test('the Settings switch deletes this phone from the server, and does not say Off when that fails', async () => {
  $alerts.set(ON)
  answer = async () => Promise.reject(new TypeError('Network request failed'))
  await render(<SettingsUiAlerts />)
  await fireEvent.press(screen.getByRole('switch'))
  expect(await screen.findByText(/could not reach the server/)).toBeTruthy()
  expect($alerts.get().on).toBe(true)
  expect(screen.getByText('Not off yet')).toBeTruthy()

  answer = ok
  await fireEvent.press(screen.getByRole('switch'))
  expect(await screen.findByText('Off')).toBeTruthy()
  expect(calls.at(-1)).toMatchObject({ body: { token: 'ExponentPushToken[one]' }, method: 'DELETE' })
  expect($alerts.get()).toMatchObject({ on: false, token: null })
})

test('the Settings switch is locked until setup is finished', async () => {
  $profile.set(EMPTY_PROFILE)
  await render(<SettingsUiAlerts />)
  expect(screen.getByRole('switch').props.accessibilityState).toMatchObject({ checked: false, disabled: true })
})

test('changed answers are sent again, without a permission prompt', async () => {
  $alerts.set(ON)
  await render(<Sync />)
  await waitFor(() => expect(calls).toHaveLength(1))
  await act(async () => saveProfile({ ...ME, tokens: ['BONK'] }))
  await waitFor(() => expect(calls).toHaveLength(2))
  expect(calls[1]!.body.profile).toMatchObject({ followedTokens: ['BONK'] })
  expect(mockRegister.mock.calls.every(([o]) => o?.ask === false)).toBe(true)
})

test('a failed update keeps alerts on and says so in Settings, where it can be tried again', async () => {
  $alerts.set(ON)
  answer = async () => ({ ok: false, status: 500 })
  await act(async () => syncAlerts())
  await render(<SettingsUiAlerts />)
  expect(screen.getByText(/The server answered 500/)).toBeTruthy()
  answer = ok
  await fireEvent.press(screen.getByText('Try again'))
  await waitFor(() => expect(screen.queryByText(/The server answered 500/)).toBeNull())
  expect($alerts.get()).toMatchObject({ on: true, problem: null })
})

test('a replaced push token removes the old one', async () => {
  $alerts.set(ON)
  mockRegister.mockResolvedValue({ status: 'granted', token: 'ExponentPushToken[two]' })
  await act(async () => syncAlerts())
  expect(calls.map((c) => [c.method, c.body.token])).toEqual([
    ['POST', 'ExponentPushToken[two]'],
    ['DELETE', 'ExponentPushToken[one]'],
  ])
  expect($alerts.get().token).toBe('ExponentPushToken[two]')
})

test('an update still in flight lands before the delete, so off stays off', async () => {
  $alerts.set(ON)
  const finished: string[] = []
  answer = async (c) => {
    if (c.method === 'POST') await new Promise((r) => setTimeout(r, 60))
    finished.push(c.method)
    return { ok: true, status: 200 }
  }
  await act(async () => {
    const update = syncAlerts()
    while (!calls.length) await new Promise((r) => setTimeout(r, 1)) // the update has left the phone
    await Promise.all([update, turnOffAlerts(), syncAlerts()])
  })
  expect(finished).toEqual(['POST', 'DELETE'])
  expect($alerts.get().on).toBe(false)
})

test('a failed job does not block the next one', async () => {
  mockRegister.mockRejectedValueOnce(new Error('native module crashed'))
  await act(async () => void (await turnOnAlerts(ME).catch(() => undefined)))
  await act(async () => void (await turnOnAlerts(ME)))
  expect($alerts.get().on).toBe(true)
})

test('a removal the server did not confirm is finished when the app is opened again', async () => {
  const held = new Set<string>()
  answer = async (c) => {
    if (c.method === 'POST') held.add(c.body.token)
    throw new TypeError('Network request failed')
  }
  await act(async () => void (await turnOnAlerts(ME)))
  expect(held.size).toBe(1)
  expect(JSON.parse(mockDisk['alerts:v1']!)).toMatchObject({ on: false, stale: ['ExponentPushToken[one]'] })
  answer = async (c) => {
    if (c.method === 'DELETE') held.delete(c.body.token)
    return { ok: true, status: 200 }
  }
  await render(<Sync />)
  await waitFor(() => expect($alerts.get().stale).toEqual([]))
  expect(held.size).toBe(0)
  expect($alerts.get().on).toBe(false)
})

test('an update that failed offline is sent when the app is opened again', async () => {
  const listen = jest.spyOn(AppState, 'addEventListener')
  $alerts.set(ON)
  answer = async () => Promise.reject(new TypeError('Network request failed'))
  await render(<Sync />)
  await waitFor(() => expect($alerts.get().problem).toMatch(/could not reach/))
  answer = ok
  const change = listen.mock.calls.at(-1)![1] as (s: string) => void
  await act(async () => change('active'))
  await waitFor(() => expect($alerts.get().problem).toBeNull())
  expect(calls).toHaveLength(2)
  await act(async () => change('active'))
  await idle()
  expect(calls).toHaveLength(2)
  listen.mockRestore()
})
