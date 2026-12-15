// Codex push r8 F1, kept as written.
import {it,expect} from 'vitest';
import {makeD1} from './support/d1';
import {register} from '../src/devices';
import {sendPushes} from '../src/push';
import {rank} from '../src/ranker';
import type {Env,Event} from '../src/types';

it('does not send an expired event when the claim waits in D1',async()=>{
  const {db,raw}=makeD1(); const env={DB:db} as Env;
  const start=new Date('2026-12-13T12:05:00.000Z'); let now=start.getTime();
  const profile={followedTokens:['JUP'],followedPools:[],holdings:{},skills:[],declaredPackages:{}};
  await register(env,{token:'ExponentPushToken[abcdefghij1234]',profile},start);
  const e:Event={id:'old',type:'price_move',observedAt:new Date(now-48*3600000+1000).toISOString(),subject:{token:'JUP'},evidence:{source:'coingecko',pctMove:20}};
  raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)').run(e.id,e.type,e.observedAt,JSON.stringify(e.subject),JSON.stringify(e.evidence),null,null,e.observedAt);
  const batch=db.batch.bind(db); let executionTime=0;
  (db as any).batch=async(stmts:any[])=>{if(stmts.some(s=>String(s.__b.sql).includes('INSERT OR IGNORE INTO pushes'))){now+=2000;executionTime=now;} return batch(stmts);};
  let sends=0;
  const fetcher=(async (_u:string,init:RequestInit)=>{const m=JSON.parse(init.body as string);sends+=m.length;return new Response(JSON.stringify({data:m.map(()=>({status:'ok',id:'t'}))}));}) as typeof fetch;
  expect(rank({...profile,pushedEventIds:[]},[e],start).push?.id).toBe('old');
  await sendPushes(env,()=>new Date(now),fetcher);
  expect(executionTime).toBe(start.getTime()+2000);
  expect(rank({...profile,pushedEventIds:[]},[e],new Date(executionTime)).push).toBeUndefined();
  expect(sends).toBe(0);
});

// Added with the fix: delay inside the claim at a deadline, a delay that changes the ranker's choice, and
// a control (a short delay inside the limits still sends, and a released claim does not block the phone).
const H = 3_600_000;
const setup = async (events: Event[], prof: Record<string, unknown>) => {
  const { db, raw } = makeD1(); const env = { DB: db } as Env;
  const start = new Date('2026-12-13T12:05:00.000Z'); const clockState = { now: start.getTime(), delay: 0 };
  await register(env, { token: 'ExponentPushToken[abcdefghij1234]', profile: prof } as never, start);
  for (const e of events) raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(e.id, e.type, e.observedAt, JSON.stringify(e.subject), JSON.stringify(e.evidence), e.deadline ?? null, e.requirements ? JSON.stringify(e.requirements) : null, e.observedAt);
  const batch = db.batch.bind(db);
  (db as any).batch = async (stmts: any[]) => { if (stmts.some((s) => String(s.__b.sql).includes('INSERT OR IGNORE INTO pushes'))) clockState.now += clockState.delay; return batch(stmts); };
  const sent: string[] = [];
  const fetcher = (async (_u: string, init: RequestInit) => { const m = JSON.parse(init.body as string); sent.push(...m.map((x: { data: { eventId: string } }) => x.data.eventId)); return new Response(JSON.stringify({ data: m.map(() => ({ status: 'ok', id: 't' })) })); }) as typeof fetch;
  return { env, raw, start, clockState, sent, fetcher, clock: () => new Date(clockState.now) };
};
const opp = (id: string, start: Date, deadlineIn: number): Event => ({ id, type: 'opportunity', observedAt: new Date(start.getTime() - H).toISOString(), subject: { listingSlug: id },
  deadline: new Date(start.getTime() + deadlineIn).toISOString(), evidence: { source: 'superteam', title: `Listing ${id}` }, requirements: { skills: ['Rust'], region: ['Global'] } } as Event);
const rustProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: ['rust'], declaredPackages: {} };
it('an opportunity whose deadline passes while the claim waits in D1 is not sent, and its claim is taken back', async () => {
  const start = new Date('2026-12-13T12:05:00.000Z');
  const t = await setup([opp('soon', start, 1000)], rustProfile);
  t.clockState.delay = 2000;
  await sendPushes(t.env, t.clock, t.fetcher);
  expect(t.sent).toEqual([]);
  expect((t.raw.prepare('SELECT COUNT(*) AS n FROM pushes').get() as { n: number }).n).toBe(0);
});
it('when the claim delay makes the ranker pick another event, nothing is sent this run and the phone is not blocked', async () => {
  const start = new Date('2026-12-13T12:05:00.000Z');
  const old: Event = { id: 'old', type: 'price_move', observedAt: new Date(start.getTime() - 48 * H + 1000).toISOString(), subject: { token: 'JUP' }, evidence: { source: 'coingecko', pctMove: 80 } };
  const fresh: Event = { id: 'fresh', type: 'price_move', observedAt: new Date(start.getTime() - 30 * H).toISOString(), subject: { token: 'JUP' }, evidence: { source: 'coingecko', pctMove: 12 } };
  const t = await setup([old, fresh], { ...rustProfile, skills: [], followedTokens: ['JUP'] });
  t.clockState.delay = 2000;
  await sendPushes(t.env, t.clock, t.fetcher);
  expect(t.sent).toEqual([]);
  t.clockState.delay = 0; t.clockState.now += 60_000;
  await sendPushes(t.env, t.clock, t.fetcher);
  expect(t.sent).toEqual(['fresh']);
});
it('a claim that waits in D1 but stays inside every limit is sent (control)', async () => {
  const start = new Date('2026-12-13T12:05:00.000Z');
  const t = await setup([opp('later', start, 48 * H)], rustProfile);
  t.clockState.delay = 2000;
  await sendPushes(t.env, t.clock, t.fetcher);
  expect(t.sent).toEqual(['later']);
});
