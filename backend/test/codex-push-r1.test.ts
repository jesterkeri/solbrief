import { it, expect } from 'vitest';
import { makeD1 } from './support/d1';
import { register } from '../src/devices';
import { sendPushes } from '../src/push';
import { rank } from '../src/ranker';
import { runCollector } from '../src/runner';
import type { Env, Event } from '../src/types';
const now = new Date('2026-12-13T12:05:00Z');
const token = 'ExponentPushToken[abcdefghij1234]';
const profile = { followedTokens: ['JUP'], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
const event = (id:string, pct:number, at:Date):Event => ({ id, type:'price_move', observedAt:at.toISOString(), subject:{token:'JUP'}, evidence:{source:'coingecko',pctMove:pct} });
const row=(env:Env)=>env.DB.prepare("SELECT ok, error FROM collector_runs WHERE collector = 'push'").first();
function setup() {
  const { db, raw }=makeD1();
  const env={DB:db} as Env;
  const add=(e:Event)=>raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)').run(e.id,e.type,e.observedAt,JSON.stringify(e.subject),JSON.stringify(e.evidence),null,null,e.observedAt);
  const calls:any[]=[];
  const fetcher=(async (_url:string, init:RequestInit)=>{ const msgs=JSON.parse(init.body as string);calls.push(msgs);return new Response(JSON.stringify({data:msgs.map(()=>({status:'ok',id:'ticket'}))})); }) as typeof fetch;
  return {env,add,calls,fetcher,raw};
}
it('the window boundary: 29:59 sends nothing, exactly 30:00 sends', async()=>{
  const {env,add,calls,fetcher}=setup(); await register(env,{token,profile},now); add(event('first',16,now)); add(event('second',8,now));
  expect(await sendPushes(env,now,fetcher)).toBe(1);
  expect(await sendPushes(env,new Date(now.getTime()+30*60_000-1000),fetcher)).toBe(0);
  expect(await sendPushes(env,new Date(now.getTime()+30*60_000),fetcher)).toBe(1);
  expect(calls).toHaveLength(2);
});
it('the full 30 minute interval is enforced', async()=>{
  const {env,add,calls,fetcher}=setup(); await register(env,{token,profile},now); add(event('first',16,now)); add(event('second',8,now));
  expect(await sendPushes(env,now,fetcher)).toBe(1);
  expect(await sendPushes(env,new Date(now.getTime()+29*60_000),fetcher)).toBe(0);
  expect(calls).toHaveLength(1);
});
// Changed when kept (disclosed): Codex offered two fixes for F2, a sound bounded selection or an explicit
// guarantee with the degradation surfaced. The second was taken (the ranker's score depends on each
// profile, so SQL cannot order candidates as rank() would). So instead of asserting that 'strong' is sent,
// this asserts the run is reported as partial, naming the capped kind, while it still sends.
it('the top ranker result is not discarded silently at the candidate cap', async()=>{
  const {env,add,calls,fetcher}=setup(); await register(env,{token,profile},now);
  const top=event('strong',16,new Date(now.getTime()-60_000)); const events:Event[]=[top];add(top);
  for(let i=0;i<1000;i++){const e=event(`weak${i}`,8,now); events.push(e);add(e);}
  expect(rank({...profile,pushedEventIds:[]},events,now).push?.id).toBe('strong');
  await expect(sendPushes(env,now,fetcher)).rejects.toThrow('candidates capped at 1000: market');
  expect(calls).toHaveLength(1);
  await runCollector(env,'push',()=>sendPushes(env,new Date(now.getTime()+30*60_000),fetcher));
  await expect(row(env)).resolves.toMatchObject({ok:0,error:'candidates capped at 1000: market'});
});
it('1,000 already-pushed candidates hiding an unpushed one are reported, not hidden', async()=>{
  const {env,add,fetcher,raw}=setup(); await register(env,{token,profile},now);
  for(let i=0;i<1000;i++){add(event(`old${i}`,16,now)); raw.prepare("INSERT INTO pushes (token,event_id,push_id,sent_at,status) VALUES (?,?,?,?,?)").run(token,`old${i}`,'p','2026-12-12T00:00:00.000Z','sent');}
  add(event('fresh',16,new Date(now.getTime()-60_000)));
  await expect(sendPushes(env,now,fetcher)).rejects.toThrow('candidates capped');
});
it('at the cap exactly nothing is reported', async()=>{
  const {env,add,fetcher}=setup(); await register(env,{token,profile},now);
  for(let i=0;i<1000;i++) add(event(`w${i}`,8,now));
  await expect(sendPushes(env,now,fetcher)).resolves.toBe(1);
});
it('a response containing no valid ticket is an upstream error', async()=>{
  const {env,add}=setup(); await register(env,{token,profile},now); add(event('first',16,now));
  const bad=(async()=>new Response(JSON.stringify({data:[null]}))) as typeof fetch;
  await expect(sendPushes(env,now,bad)).rejects.toThrow('upstream');
});
it('mixed tickets: a valid one counts, an invalid one is recorded as such', async()=>{
  const {env,add,raw}=setup();
  const t2='ExponentPushToken[zyxwvutsrq9876]';
  await register(env,{token,profile},now); await register(env,{token:t2,profile},now); add(event('first',16,now));
  const mixed=(async()=>new Response(JSON.stringify({data:[{status:'ok',id:'t1'},{status:'weird'}]}))) as typeof fetch;
  await expect(sendPushes(env,now,mixed)).resolves.toBe(1);
  expect(raw.prepare("SELECT status, ticket FROM pushes ORDER BY status").all()).toEqual([{status:'failed',ticket:'invalid ticket'},{status:'sent',ticket:'t1'}]);
});
it('an Expo error ticket is a usable reply: the run is not an error run', async()=>{
  const {env,add}=setup(); await register(env,{token,profile},now); add(event('first',16,now));
  const err=(async()=>new Response(JSON.stringify({data:[{status:'error',message:'x',details:{error:'MessageRateExceeded'}}]}))) as typeof fetch;
  await expect(sendPushes(env,now,err)).resolves.toBe(0);
});
