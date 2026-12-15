// Codex push r6 F1 and F2 (scratch regressions, kept). Changed (disclosed): event.deadline! on the insert, for typecheck; no assertion changed.
import {it,expect} from 'vitest';
import {makeD1} from './support/d1';
import {register} from '../src/devices';
import {sendPushes} from '../src/push';
import {rank} from '../src/ranker';
import type {Env,Event} from '../src/types';
it('a profile changed before the claim is not sent a push based on the stale profile',async()=>{
 const {db,raw}=makeD1();const env={DB:db} as Env;const now=new Date('2026-12-13T12:05:00Z');const token='ExponentPushToken[abcdefghij1234]';
 const old={followedTokens:['JUP'],followedPools:[],holdings:{},skills:[],declaredPackages:{}};const updated={...old,followedTokens:['SOL']};
 await register(env,{token,profile:old},now);const event:Event={id:'jup',type:'price_move',observedAt:now.toISOString(),subject:{token:'JUP'},evidence:{source:'coingecko',pctMove:20}};
 raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)').run(event.id,event.type,event.observedAt,JSON.stringify(event.subject),JSON.stringify(event.evidence),null,null,event.observedAt);
 const batch=db.batch.bind(db);let changed=false;(db as any).batch=async(stmts:any[])=>{if(!changed&&stmts.some(s=>String(s.__b.sql).includes('INSERT OR IGNORE INTO pushes'))){changed=true;await register(env,{token,profile:updated},now);}return batch(stmts as any)};
 const sends:any[]=[];const fetcher=(async(_u:string,init:RequestInit)=>{const msgs=JSON.parse(init.body as string);sends.push(...msgs);return new Response(JSON.stringify({data:msgs.map(()=>({status:'ok',id:'t'}))}));}) as typeof fetch;
 await sendPushes(env,now,fetcher);expect(changed).toBe(true);expect(rank({...updated,pushedEventIds:[]},[event],now).push).toBeUndefined();expect(sends).toEqual([]);
});
it('an opportunity whose deadline is updated to expired before the claim is not sent',async()=>{
 const {db,raw}=makeD1();const env={DB:db} as Env;const now=new Date('2026-12-13T12:05:00Z');const token='ExponentPushToken[abcdefghij1234]';
 const profile={followedTokens:[],followedPools:[],holdings:{},skills:['Rust','Solana'],declaredPackages:{}};await register(env,{token,profile},now);
 const event:Event={id:'op',type:'opportunity',observedAt:now.toISOString(),deadline:new Date(now.getTime()+3600000).toISOString(),subject:{},evidence:{source:'superteam',title:'Job'},requirements:{skills:['Rust','Solana'],region:['Global']}};
 raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)').run(event.id,event.type,event.observedAt,JSON.stringify(event.subject),JSON.stringify(event.evidence),event.deadline!,JSON.stringify(event.requirements),event.observedAt);
 const expired=new Date(now.getTime()-60000).toISOString();const batch=db.batch.bind(db);let changed=false;(db as any).batch=async(stmts:any[])=>{if(!changed&&stmts.some(s=>String(s.__b.sql).includes('INSERT OR IGNORE INTO pushes'))){changed=true;raw.prepare('UPDATE events SET deadline=? WHERE id=?').run(expired,'op');}return batch(stmts as any)};
 const sends:any[]=[];const fetcher=(async(_u:string,init:RequestInit)=>{const msgs=JSON.parse(init.body as string);sends.push(...msgs);return new Response(JSON.stringify({data:msgs.map(()=>({status:'ok',id:'t'}))}));}) as typeof fetch;
 await sendPushes(env,now,fetcher);expect(changed).toBe(true);expect(rank({...profile,pushedEventIds:[]},[{...event,deadline:expired}],now).push).toBeUndefined();expect(sends).toEqual([]);
});

// Added with the fix: the consistency point keeps the phone's place, a deadline passing before the claim
// stops the send, and a profile re-registered unchanged still sends.
const setup = async (profile: object, event: Event) => {
  const { db, raw } = makeD1(); const env = { DB: db } as Env; const token = 'ExponentPushToken[abcdefghij1234]';
  await register(env, { token, profile } as never, new Date('2026-12-13T11:00:00Z'));
  raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(event.id, event.type, event.observedAt, JSON.stringify(event.subject), JSON.stringify(event.evidence), event.deadline ?? null, event.requirements ? JSON.stringify(event.requirements) : null, event.observedAt);
  const sends: any[] = [];
  const fetcher = (async (_u: string, init: RequestInit) => { const msgs = JSON.parse(init.body as string); sends.push(...msgs); return new Response(JSON.stringify({ data: msgs.map(() => ({ status: 'ok', id: 't' })) })); }) as typeof fetch;
  const beforeClaim = (fn: () => Promise<void> | void) => { const batch = db.batch.bind(db); let done = false; (db as any).batch = async (stmts: any[]) => { if (!done && stmts.some((s) => String(s.__b.sql).includes('INSERT OR IGNORE INTO pushes'))) { done = true; await fn(); } return batch(stmts as any); }; };
  return { db, raw, env, token, sends, fetcher, beforeClaim };
};
const base = { followedTokens: ['JUP'], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
// Changed (disclosed, adversary ps14): a failed claim no longer restores checked_at, so the assertion that
// it was restored is removed; the next run still pushes for the new profile.
it('a phone whose claim failed on a changed profile is ranked again on the new profile at its next turn', async () => {
  const now = new Date('2026-12-13T12:05:00Z');
  const jup: Event = { id: 'jup', type: 'price_move', observedAt: now.toISOString(), subject: { token: 'JUP' }, evidence: { source: 'coingecko', pctMove: 20 } };
  const t = await setup(base, jup);
  t.raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run('sol', 'price_move', now.toISOString(), JSON.stringify({ token: 'SOL' }), JSON.stringify({ source: 'coingecko', pctMove: 20 }), null, null, now.toISOString());
  t.beforeClaim(() => register(t.env, { token: t.token, profile: { ...base, followedTokens: ['SOL'] } } as never, now).then(() => undefined));
  expect(await sendPushes(t.env, now, t.fetcher)).toBe(0);
  expect(await sendPushes(t.env, new Date(now.getTime() + 60_000), t.fetcher)).toBe(1);
  expect(t.sends.map((m) => m.data.eventId)).toEqual(['sol']);
});
it('an opportunity whose deadline passes between the load and the claim is not sent', async () => {
  const now = new Date('2026-12-13T12:05:00Z');
  const op: Event = { id: 'op', type: 'opportunity', observedAt: now.toISOString(), deadline: new Date(now.getTime() + 1000).toISOString(), subject: {}, evidence: { source: 'superteam', title: 'Job' }, requirements: { skills: ['Rust'], region: ['Global'] } };
  const t = await setup({ ...base, followedTokens: [], skills: ['Rust'] }, op);
  let reads = 0;
  expect(await sendPushes(t.env, () => new Date(now.getTime() + (reads++ === 0 ? 0 : 2000)), t.fetcher)).toBe(0);
  expect(t.sends).toEqual([]);
});
it('a profile registered again unchanged before the claim still gets its push', async () => {
  const now = new Date('2026-12-13T12:05:00Z');
  const jup: Event = { id: 'jup', type: 'price_move', observedAt: now.toISOString(), subject: { token: 'JUP' }, evidence: { source: 'coingecko', pctMove: 20 } };
  const t = await setup(base, jup);
  t.beforeClaim(() => register(t.env, { token: t.token, profile: base } as never, now).then(() => undefined));
  expect(await sendPushes(t.env, now, t.fetcher)).toBe(1);
  expect(t.sends.map((m) => m.data.eventId)).toEqual(['jup']);
});
