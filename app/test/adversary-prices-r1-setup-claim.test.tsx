/// <reference types="jest" />
// Spec: "Setup says which tokens are watched for pulled liquidity." Only JUP, BONK and SOL have a tracked pool.
// The earlier setup step still promises pulled liquidity for any token the person picks.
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
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')

const wrap = (ui: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}>
    {ui}
  </QueryClientProvider>
)

test('the "what should we watch" step does not promise pulled liquidity for every token the person picks', async () => {
  $profile.set(EMPTY_PROFILE)
  await render(wrap(<BriefFeatureSetup />))
  for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByText('Continue'))
  expect(screen.getByText('Tokens and assets')).toBeTruthy()
  expect(screen.queryByText(/pulled liquidity for tokens you pick/i)).toBeNull()
})
