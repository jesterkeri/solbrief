// Codex push r7 F1 (scratch regression, kept as written).
import { it, expect } from 'vitest';
import { makeD1 } from './support/d1';
import { register } from '../src/devices';
import { sendPushes } from '../src/push';
import { rank } from '../src/ranker';
import type { Env, Event } from '../src/types';

it('does not send an event that ages past the push limit before claim', async () => {
  const { db, raw } = makeD1();
  const env = { DB: db } as Env;
  const now = new Date('2026-12-13T12:05:00Z');
  const profile = { followedTokens: ['JUP'], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
  await register(env, { token: 'ExponentPushToken[abcdefghij1234]', profile }, now);
  const event: Event = { id: 'jup', type: 'price_move', observedAt: new Date(now.getTime()-48*3600000+1000).toISOString(), subject: {token:'JUP'}, evidence:{source:'coingecko',pctMove:20} };
  raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)').run(event.id,event.type,event.observedAt,JSON.stringify(event.subject),JSON.stringify(event.evidence),null,null,event.observedAt);
  const claimTime = new Date(now.getTime()+2000);
  expect(rank({...profile,pushedEventIds:[]},[event],now).push?.id).toBe('jup');
  expect(rank({...profile,pushedEventIds:[]},[event],claimTime).push).toBeUndefined();
  let reads = 0; const sends: unknown[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => { const messages = JSON.parse(init.body as string); sends.push(...messages); return new Response(JSON.stringify({data:messages.map(()=>({status:'ok',id:'ticket'}))})); }) as typeof fetch;
  await sendPushes(env, () => reads++ === 0 ? now : claimTime, fetcher);
  expect(sends).toEqual([]);
});

// Added with the fix: SDK aging, the other side of each boundary, and a new winner at claim time.
const setup = async (events: Event[], profile: Record<string, unknown>) => {
  const { db, raw } = makeD1();
  const env = { DB: db } as Env;
  await register(env, { token: 'ExponentPushToken[abcdefghij1234]', profile } as never, new Date('2026-12-13T11:00:00Z'));
  for (const e of events) raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(e.id, e.type, e.observedAt, JSON.stringify(e.subject), JSON.stringify(e.evidence), e.deadline ?? null, e.requirements ? JSON.stringify(e.requirements) : null, e.observedAt);
  const sends: { data: { eventId: string } }[] = [];
  const fetcher = (async (_u: string, init: RequestInit) => { const m = JSON.parse(init.body as string); sends.push(...m); return new Response(JSON.stringify({ data: m.map(() => ({ status: 'ok', id: 't' })) })); }) as typeof fetch;
  return { env, sends, fetcher };
};
const start = new Date('2026-12-13T12:05:00Z');
const twoClocks = (later: Date) => { let reads = 0; return () => (reads++ === 0 ? start : later); };
const H = 3_600_000;
const jupProfile = { followedTokens: ['JUP'], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
it('an SDK major that turns 168 hours old between the load and the claim is not sent', async () => {
  const sdk: Event = { id: 'sdk', type: 'sdk_major', observedAt: new Date(start.getTime() - 168 * H + 1000).toISOString(), subject: { pkg: '@solana/kit' }, evidence: { source: 'npm', version: '9.0.0', major: 9 } };
  const t = await setup([sdk], { ...jupProfile, followedTokens: [], declaredPackages: { '@solana/kit': 8 } });
  await sendPushes(t.env, twoClocks(new Date(start.getTime() + 2000)), t.fetcher);
  expect(t.sends).toEqual([]);
});
it('a price move still inside 48 hours at the claim is sent (control)', async () => {
  const jup: Event = { id: 'jup', type: 'price_move', observedAt: new Date(start.getTime() - 48 * H + 3000).toISOString(), subject: { token: 'JUP' }, evidence: { source: 'coingecko', pctMove: 20 } };
  const t = await setup([jup], jupProfile);
  await sendPushes(t.env, twoClocks(new Date(start.getTime() + 2000)), t.fetcher);
  expect(t.sends.map((m) => m.data.eventId)).toEqual(['jup']);
});
it('when the first choice ages out before the claim, the event the ranker picks at the claim time is sent', async () => {
  const old: Event = { id: 'old', type: 'price_move', observedAt: new Date(start.getTime() - 48 * H + 1000).toISOString(), subject: { token: 'JUP' }, evidence: { source: 'coingecko', pctMove: 80 } };
  const fresh: Event = { id: 'fresh', type: 'price_move', observedAt: new Date(start.getTime() - 30 * H).toISOString(), subject: { token: 'JUP' }, evidence: { source: 'coingecko', pctMove: 12 } };
  const t = await setup([old, fresh], jupProfile);
  await sendPushes(t.env, twoClocks(new Date(start.getTime() + 2000)), t.fetcher);
  expect(t.sends.map((m) => m.data.eventId)).toEqual(['fresh']);
});
