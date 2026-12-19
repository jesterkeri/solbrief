// Adversary round 27 (token checker). Spec: "never a made-up, rounded-away, impossible or wrongly labelled number".
// checks() says "the 10 largest wallets listed below hold X%, less than the Y% it gives for the top 10" when the listed
// wallets' shares add up to under the summary's. listedShare() adds only the shares that are present, but the message
// (and listedWallets >= 10) counts all ten wallets: with five of the ten rows carrying no percentage, X is the share of
// five wallets, written as the share of "the 10 largest wallets". The real safety answer (JUP, 64.7% in the top 10) then
// loses its warning sign to a "disagree" row built on a number that is not what it says.
// Holder rows use CoinGecko's documented shape (docs-pippin-holders.json), re-addressed to JUP, ten wallets of 6.4735%
// each (the summary's 64.7354% split evenly), five of them with `percentage` null.
// Run: cd app && node --test src/features/token/data/adversary-r27-partial-holder-shares.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, listedShare, listedWalletCount, parseHolders, parseInfo, parseMarket } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-19T00:00:00Z')
const WALLETS = [
  'u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w',
  '28RWPC6XPxSxUVjd27KiNRtcHVxKtd6cjms7eBcxiqdV',
  'PKEzqpwi8GinpsKmUmFFsxhFRa751aZZfJkaN6UjDF2',
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  'So11111111111111111111111111111111111111112',
  'C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg',
  'C1MgLojNLWBKADvu9BHdtgzz1oZX4dZ5zGdGcgvvW8Wz',
  'Et6HnPjetV8AzmxNAfzKJ6ax5VM82ZB7phY465Ns5iZW',
  'Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump',
  'FAqh648xeeaTqL7du49sztp9nfj5PjRQrfvaMccyd9cz',
]

test('ten listed wallets with five shares missing do not make a false "the 10 largest hold 32.4%" row', () => {
  const doc = load('docs-pippin-holders.json')
  const row = doc.data.attributes.holders[0]
  doc.data.id = `solana_${JUP}`
  doc.data.attributes.holders = WALLETS.map((address, i) => ({
    ...row,
    address,
    label: null,
    percentage: i < 5 ? '6.4735' : null,
    rank: i + 1,
    value: '1000',
  }))
  const { holders } = parseHolders(doc, JUP)
  const info = parseInfo(load('jup-info.json'), JUP)
  assert.equal(info.holders?.top10Pct, 64.7354)
  const rows = checks(
    parseMarket(load('jup-token.json'), JUP),
    info,
    NOW,
    undefined,
    listedShare(holders),
    listedWalletCount(holders),
  )
  const held = rows.find((c) => /Holder|wallets|Holdings/.test(c.title))!
  assert.doesNotMatch(
    held.detail,
    /the 10 largest wallets listed below hold 32\.4%/,
    `"${held.title}: ${held.detail}" counts five wallets' shares as the share of ten`,
  )
})
