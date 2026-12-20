// The floating tab bar, and Android's back button while the setup has no bar.
import { act, fireEvent, render } from '@testing-library/react-native'
import { BackHandler, Keyboard } from 'react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => {} }) }))
jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-router', () => {
  const { useEffect: mockEffect } = jest.requireActual('react')
  return { useFocusEffect: (f: () => () => void) => mockEffect(f, [f]) }
})

const { ShellUiTabBar } = require('@/features/shell/ui/shell-ui-tab-bar')
const { useHideTabBar } = require('@/features/brief/data/profile-store')
const { BriefFeatureSetup } = require('@/features/brief/brief-feature-setup')

const routes = ['index', 'discover', 'wallet', 'event/[id]', 'settings'].map((name) => ({ key: `${name}-1`, name }))
const bar = (open: string, prevented = false) => {
  const navigateToTab = jest.fn()
  const emit = jest.fn(() => ({ defaultPrevented: prevented }))
  const index = routes.findIndex((r) => r.name === open)
  return {
    emit,
    navigateToTab,
    ui: <ShellUiTabBar emitter={{ emit }} navigateToTab={navigateToTab} state={{ index, routes }} />,
  }
}

test('four tabs, the open one selected, and a tap opens another', async () => {
  const b = bar('index')
  const s = await render(b.ui)
  expect(s.getAllByRole('tab')).toHaveLength(4)
  expect(s.getByRole('tab', { name: 'Brief' })).toBeSelected()
  expect(s.getByRole('tab', { name: 'Settings' })).not.toBeSelected()
  await fireEvent.press(s.getByRole('tab', { name: 'Settings' }))
  expect(b.navigateToTab).toHaveBeenCalledWith('settings-1')
  await fireEvent.press(s.getByRole('tab', { name: 'Discover' }))
  expect(b.navigateToTab).toHaveBeenCalledWith('discover-1')
})

test('a tap on the open tab tells the screen but does not navigate', async () => {
  const b = bar('wallet')
  const s = await render(b.ui)
  await fireEvent.press(s.getByRole('tab', { name: 'Wallet' }))
  expect(b.emit).toHaveBeenCalledWith({ canPreventDefault: true, target: 'wallet-1', type: 'tabPress' })
  expect(b.navigateToTab).not.toHaveBeenCalled()
})

test('a screen that stops the tap keeps the person where they are', async () => {
  const b = bar('index', true)
  const s = await render(b.ui)
  await fireEvent.press(s.getByRole('tab', { name: 'Wallet' }))
  expect(b.navigateToTab).not.toHaveBeenCalled()
})

test('no bar on the event page', async () => {
  const s = await render(bar('event/[id]').ui)
  expect(s.queryAllByRole('tab')).toHaveLength(0)
})

test('no bar over the keyboard', async () => {
  const heard: Record<string, () => void> = {}
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, f) => {
    heard[name] = f as () => void
    return { remove: () => {} } as ReturnType<typeof Keyboard.addListener>
  })
  const s = await render(bar('settings').ui)
  await act(async () => heard.keyboardDidShow!())
  expect(s.queryAllByRole('tab')).toHaveLength(0)
  await act(async () => heard.keyboardDidHide!())
  expect(s.getAllByRole('tab')).toHaveLength(4)
})

test('no bar during setup on the Brief tab, and it is back when setup ends', async () => {
  function InSetup() {
    useHideTabBar()
    return null
  }
  const b = bar('index')
  const s = await render(b.ui)
  const setup = await render(<InSetup />)
  expect(s.queryAllByRole('tab')).toHaveLength(0)
  // Another tab is still reachable and leaves the same way, setup or not.
  await s.rerender(bar('settings').ui)
  expect(s.getAllByRole('tab')).toHaveLength(4)
  await s.rerender(b.ui)
  await act(async () => setup.unmount())
  expect(s.getAllByRole('tab')).toHaveLength(4)
})

test("Android's back button goes one setup step back, and is left alone on the first screen", async () => {
  const handlers: (() => boolean | null | undefined)[] = []
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, f) => {
    handlers.push(f as () => boolean)
    return { remove: () => void handlers.splice(handlers.indexOf(f as () => boolean), 1) }
  })
  const s = await render(<BriefFeatureSetup />)
  const back = async () => {
    expect(handlers).toHaveLength(1)
    let handled: unknown
    await act(async () => void (handled = handlers[0]!()))
    return handled
  }
  expect(await back()).toBe(false)
  await fireEvent.press(s.getByText('Continue'))
  expect(s.getByText("Here's how it works")).toBeTruthy()
  await fireEvent.press(s.getByText('Continue'))
  expect(s.getByText('What should we call you?')).toBeTruthy()
  expect(await back()).toBe(true)
  expect(s.getByText("Here's how it works")).toBeTruthy()
  expect(await back()).toBe(true)
  expect(await back()).toBe(false)
})
