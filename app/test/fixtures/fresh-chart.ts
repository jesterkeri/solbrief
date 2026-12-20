// The saved chart answer (jup-chart.json, 18 Dec 2026) moved in time so its newest 4-hour candle is the one that closed
// last, as a live answer's newest closed candle is. Prices and volumes are unchanged. Without it the saved answer would be days old by the time a
// test runs, and the screen rightly reads no "now" from a stale chart (adversary r15).
const CANDLE_S = 4 * 3600

export function freshChart<T>(saved: T): T {
  const chart = JSON.parse(JSON.stringify(saved))
  const list: number[][] = chart.data.attributes.ohlcv_list
  const newest = Math.max(...list.map((r) => r[0]!))
  // The newest saved candle becomes the last one closed: the Worker asks for 43 candles, the 42 closed ones of the week
  // and the one still open, which the screen leaves out (Codex token r3, 4). The open one is not invented here.
  const shift = Math.floor(Date.now() / 1000 / CANDLE_S) * CANDLE_S - CANDLE_S - newest
  chart.data.attributes.ohlcv_list = list.map((r) => [r[0]! + shift, ...r.slice(1)])
  return chart
}

// CoinGecko's documented holder history (docs-pippin-holderchart.json, April 2026), re-addressed to `address` and
// moved in time so its newest day is today, as a live answer's is. Counts are unchanged. The screen rightly shows no
// trend from a history that ended long ago (adversary r16).
export function freshHolderChart<T>(saved: T, address: string): T {
  const chart = JSON.parse(JSON.stringify(saved))
  chart.meta.token.address = address
  const list: [string, number][] = chart.data.attributes.token_holders_list
  const newest = Math.max(...list.map((r) => Date.parse(r[0])))
  const today = Math.floor(Date.now() / 86_400_000) * 86_400_000
  chart.data.attributes.token_holders_list = list.map(([t, n]) => [
    new Date(Date.parse(t) + today - newest).toISOString(),
    n,
  ])
  return chart
}

// The token's safety details with the holder count the documented history ends on, so the two answers describe the
// same token, as they do for a real one (adversary r16).
export function infoCounting<T>(saved: T, count: number): T {
  const info = JSON.parse(JSON.stringify(saved))
  info.data.attributes.holders.count = count
  return info
}
