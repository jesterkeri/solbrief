/// <reference types="jest" />
// Setup says "Pick up to 3 tokens". With nine more tokens on the list, a person can tick more than three; the
// screen then says "5 of 3" and saving silently keeps only the first three ticked (parseProfile slices), so the
// token they ticked last is never followed and never shown. Either the fourth tick must be refused, or what is
// saved must be what the screen showed.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'

const { BriefFeatureSetup } = require('@/features/brief/brief-feature-setup')
const { $profile } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE, MAX_SIGNUP_TOKENS } = require('@/features/brief/data/profile')

const wrap = (ui: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}>
    {ui}
  </QueryClientProvider>
)

test('ticking more than the allowed tokens never shows "N of 3" with N above 3, and what is saved is what was ticked', async () => {
  $profile.set(EMPTY_PROFILE)
  await render(wrap(<BriefFeatureSetup />))
  for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByText('Continue'))
  await fireEvent.press(screen.getByText('Tokens and assets'))
  await fireEvent.press(screen.getByText('Continue'))
  for (const s of ['JUP', 'BONK', 'SOL', 'SKR', 'WIF']) await fireEvent.press(screen.getByText(s))
  const shown = screen.queryAllByText(/^✓ /).map((n) => n.props.children.join?.('') ?? String(n.props.children))
  expect(screen.queryByText(`5 of ${MAX_SIGNUP_TOKENS}`)).toBeNull()
  await fireEvent.press(screen.getByText('See my brief'))
  const saved = $profile.get().tokens
  // what the person saw ticked and what was saved agree
  expect([...saved].sort()).toEqual(shown.map((t) => t.replace('✓ ', '')).sort())
})
