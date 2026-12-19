// The saved chart answer (jup-chart.json, 18 Dec 2026) moved in time so its newest 4-hour candle is the current one,
// as a live answer's is. Prices and volumes are unchanged. Without it the saved answer would be days old by the time a
// test runs, and the screen rightly reads no "now" from a stale chart (adversary r15).
const CANDLE_S = 4 * 3600

export function freshChart<T>(saved: T): T {
  const chart = JSON.parse(JSON.stringify(saved))
  const list: number[][] = chart.data.attributes.ohlcv_list
  const newest = Math.max(...list.map((r) => r[0]!))
  const shift = Math.floor(Date.now() / 1000 / CANDLE_S) * CANDLE_S - newest
  chart.data.attributes.ohlcv_list = list.map((r) => [r[0]! + shift, ...r.slice(1)])
  return chart
}
