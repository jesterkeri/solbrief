/// <reference types="jest" />
// Spec 2: "A missing, malformed or undated price is never shown". The collector drops a reading stamped more than
// 5 minutes ahead of its own clock (backend/src/collectors/prices.ts); the app's parsePrices has no such check.
const { parsePrices } = require('@/features/brief/data/prices-api')

test('a reading dated two days in the future is not shown as a price', () => {
  const future = Math.floor(Date.now() / 1000) + 2 * 86400
  const out = parsePrices({ bonk: { last_updated_at: future, usd: 0.00000179, usd_24h_change: -4.2 } })
  expect(out.BONK).toBeUndefined()
})
