/// <reference types="jest" />
// Spec 3: "A price is never invented." The collector refuses a 24 h move below -100% ("cannot be real", backend
// collectors/prices.ts) and a price at or below zero. The screen must not show such a move as a real number.
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))

const { parsePrices } = require('@/features/brief/data/prices-api')

const at = Math.floor(Date.now() / 1000) - 60

test('a 24 h move below -100% is not passed on as a real move', () => {
  const p = parsePrices({ bonk: { last_updated_at: at, usd: 0.00000179, usd_24h_change: -250 } })
  expect(p.BONK?.change24h ?? null).toBeNull()
})
