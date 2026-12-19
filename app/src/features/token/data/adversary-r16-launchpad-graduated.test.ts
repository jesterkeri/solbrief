// Adversary round 16 (token checker). Spec: "sees one report: price, 24 h change, liquidity, top pools, pool age, mint and
// freeze authority, honeypot flag, holder concentration, buyers and sellers in 24 h, launchpad state, CoinGecko's score,
// then a verdict." Launchpad state is only ever written when it is bad (still on the curve) or unreadable. A token that
// has graduated from its launchpad (launchpad_details.completed = true) gets no line about its launchpad at all, so the
// report is silent on one of the items the spec lists, and a person cannot tell "graduated" from "never on a launchpad".
// Real saved answers jup-token.json and jup-info.json (2026-12-18); only launchpad_details is added to the safety
// details, with the one field parseInfo reads (completed: true). No saved CoinGecko answer has a launchpad block.
// Run: cd app && node --test src/features/token/data/adversary-r16-launchpad-graduated.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, parseInfo, parseMarket } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-18T22:30:00Z')

test('a token that graduated from its launchpad has a line saying so in the report', () => {
  const info = load('jup-info.json')
  info.data.attributes.launchpad_details = { completed: true }
  const cs = checks(parseMarket(load('jup-token.json'), JUP), parseInfo(info, JUP), NOW)
  const line = cs.find((c) => /launchpad|graduat|bonding curve/i.test(`${c.title} ${c.detail}`))
  assert.ok(line, `no line about the launchpad among: ${cs.map((c) => c.title).join(' | ')}`)
})
