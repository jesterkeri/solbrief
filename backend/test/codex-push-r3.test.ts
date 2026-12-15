// Codex push r3 F1: the 30-minute rule is between real sends, not claims. A finished push counts from the
// time read after its Expo request returned; one still claimed (run crashed or still sending) blocks its
// phone for the window plus the longest a run can last.
import {it,expect} from 'vitest';
import {makeD1} from './support/d1';
import {register} from '../src/devices';
import {sendPushes, WINDOW_MS, MAX_RUN_MS} from '../src/push';
import type {Env} from '../src/types';

const token='ExponentPushToken[abcdefghij1234]';
const profile={followedTokens:['JUP'],followedPools:[],holdings:{},skills:[],declaredPackages:{}};
const base=Date.parse('2026-12-13T12:05:00Z');
async function setup(events:[string,number][]){
  const {db,raw}=makeD1();const env={DB:db} as Env;
  await register(env,{token,profile},new Date(base));
  for(const [id,pct] of events) raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id,'price_move',new Date(base).toISOString(),JSON.stringify({token:'JUP'}),JSON.stringify({source:'coingecko',pctMove:pct}),null,null,new Date(base).toISOString());
  return {db,raw,env};
}

// Codex's reproduction. Changed (disclosed): Codex expected the 12:35:00 run to send; it now sends
// nothing (the first request left at 12:05:02), and a run just after 12:35:02 sends. Codex's gap
// assertion is unchanged.
it('a delay after a claim cannot allow two sends under 30 minutes apart',async()=>{
  const {db,raw}=makeD1();let current=base;
  const env={DB:db} as Env;
  await register(env,{token,profile},new Date(base));
  for(const [id,pct] of [['first',16],['second',8]] as const) raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id,'price_move',new Date(base).toISOString(),JSON.stringify({token:'JUP'}),JSON.stringify({source:'coingecko',pctMove:pct}),null,null,new Date(base).toISOString());
  const oldBatch=db.batch.bind(db);let delayed=false;
  (db as any).batch=async (stmts:any[])=>{const result=await oldBatch(stmts as any);if(!delayed && stmts.some(s=>String(s.__b.sql).includes('INSERT OR IGNORE INTO pushes'))){delayed=true;current+=2000;}return result};
  const sends:number[]=[];const fetcher=(async (_url:string,init:RequestInit)=>{sends.push(current);const msgs=JSON.parse(init.body as string);return new Response(JSON.stringify({data:msgs.map(()=>({status:'ok',id:'ticket'}))}));}) as typeof fetch;
  expect(await sendPushes(env,()=>new Date(current),fetcher)).toBe(1);current=base+30*60_000;
  expect(await sendPushes(env,()=>new Date(current),fetcher)).toBe(0);
  current=base+2000+30*60_000+1;
  expect(await sendPushes(env,()=>new Date(current),fetcher)).toBe(1);
  expect(sends).toHaveLength(2);expect(sends[1]!-sends[0]!).toBeGreaterThanOrEqual(30*60_000);
  raw.close();
});

it('a slow Expo request: the next send is at least 30 minutes after the request returned', async()=>{
  const {raw,env}=await setup([['first',16],['second',8]]);let current=base;
  const sends:number[]=[];
  const fetcher=(async (_u:string,init:RequestInit)=>{sends.push(current);current+=60_000;return new Response(JSON.stringify({data:JSON.parse(init.body as string).map(()=>({status:'ok',id:'t'}))}));}) as typeof fetch;
  expect(await sendPushes(env,()=>new Date(current),fetcher)).toBe(1);
  current=base+WINDOW_MS+30_000; // 30 minutes after the claim, inside 30 minutes of the reply
  expect(await sendPushes(env,()=>new Date(current),fetcher)).toBe(0);
  current=base+60_000+WINDOW_MS+1_000;
  expect(await sendPushes(env,()=>new Date(current),fetcher)).toBe(1);
  expect(sends[1]!-sends[0]!).toBeGreaterThanOrEqual(WINDOW_MS);
  raw.close();
});

it('a claim left in flight by a crashed run blocks its phone for the window plus the longest run, then not', async()=>{
  const {raw,env}=await setup([['second',16]]);
  raw.prepare('INSERT INTO pushes (token,event_id,push_id,sent_at,status) VALUES (?,?,?,?,?)').run(token,'first','p',new Date(base).toISOString(),'claimed');
  const ok=(async (_u:string,init:RequestInit)=>new Response(JSON.stringify({data:JSON.parse(init.body as string).map(()=>({status:'ok',id:'t'}))}))) as typeof fetch;
  expect(await sendPushes(env,new Date(base+WINDOW_MS+1_000),ok)).toBe(0);
  expect(await sendPushes(env,new Date(base+WINDOW_MS+MAX_RUN_MS-1_000),ok)).toBe(0);
  expect(await sendPushes(env,new Date(base+WINDOW_MS+MAX_RUN_MS+1_000),ok)).toBe(1);
  raw.close();
});

it('a failed or unanswered Expo request counts from when it returned, like a sent one', async()=>{
  const {raw,env}=await setup([['first',16],['second',8]]);let current=base;
  const down=(async ()=>{current+=120_000;throw new Error('network');}) as unknown as typeof fetch;
  await expect(sendPushes(env,()=>new Date(current),down)).rejects.toThrow();
  const ok=(async (_u:string,init:RequestInit)=>new Response(JSON.stringify({data:JSON.parse(init.body as string).map(()=>({status:'ok',id:'t'}))}))) as typeof fetch;
  expect(await sendPushes(env,new Date(base+WINDOW_MS+60_000),ok)).toBe(0);
  expect(await sendPushes(env,new Date(base+120_000+WINDOW_MS+1_000),ok)).toBe(1);
  raw.close();
});

// Codex push r3 F2 asked for a reachable claim-time race between runs: a second run that selected the
// phone before the first run's claim landed must not send.
it('two overlapping runs that both select the phone send once', async()=>{
  const {db,raw,env}=await setup([['first',16]]);
  const oldBatch=db.batch.bind(db);let raced=false;
  (db as any).batch=async (stmts:any[])=>{
    if(!raced && stmts.some(s=>String(s.__b.sql).includes('INSERT OR IGNORE INTO pushes'))){
      raced=true;raw.prepare('INSERT INTO pushes (token,event_id,push_id,sent_at,status) VALUES (?,?,?,?,?)').run(token,'other','p2',new Date(base).toISOString(),'claimed');
    }
    return oldBatch(stmts as any);
  };
  const sends:number[]=[];
  const ok=(async (_u:string,init:RequestInit)=>{sends.push(1);return new Response(JSON.stringify({data:JSON.parse(init.body as string).map(()=>({status:'ok',id:'t'}))}));}) as typeof fetch;
  expect(await sendPushes(env,new Date(base),ok)).toBe(0);
  expect(sends).toHaveLength(0);
  raw.close();
});

// Codex push r4 F1: a backwards clock reading after the request. Codex's reproduction; changed (disclosed):
// Codex expected the 12:35:00 run to send; the post-request reading (12:04:59) is earlier than the claim
// (12:05:00), so when the request left is unknown and the phone waits as for a crashed run (until claim +
// 45 min): the 12:35:00 run sends nothing, a run at 12:50:01 sends, and the gap assertion is unchanged.
it('a backwards clock read after the request does not shorten real send spacing',async()=>{
 const {db,raw}=makeD1();const env={DB:db} as Env;let real=base;let rollback=false;
 await register(env,{token,profile},new Date(base));for(const [id,pct] of [['first',16],['second',8]] as const) raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id,'price_move',new Date(base).toISOString(),JSON.stringify({token:'JUP'}),JSON.stringify({source:'coingecko',pctMove:pct}),null,null,new Date(base).toISOString());
 const oldBatch=db.batch.bind(db);let delayed=false;(db as any).batch=async(stmts:any[])=>{const result=await oldBatch(stmts as any);if(!delayed&&stmts.some(s=>String(s.__b.sql).includes('INSERT OR IGNORE INTO pushes'))){delayed=true;real+=2000;}return result};
 const sends:number[]=[];const fetcher=(async(_u:string,init:RequestInit)=>{sends.push(real);rollback=true;return new Response(JSON.stringify({data:JSON.parse(init.body as string).map(()=>({status:'ok',id:'t'}))}));}) as typeof fetch;
 const clock=()=>new Date(rollback?base-1000:real);
 expect(await sendPushes(env,clock,fetcher)).toBe(1);rollback=false;real=base+WINDOW_MS;
 expect(await sendPushes(env,clock,fetcher)).toBe(0);
 real=base+WINDOW_MS+MAX_RUN_MS+1_000;
 expect(await sendPushes(env,clock,fetcher)).toBe(1);
 expect(sends.length).toBe(2);expect(sends[1]!-sends[0]!).toBeGreaterThanOrEqual(WINDOW_MS);
 raw.close();
});

it('a post-request reading earlier than the claim reading stores claim + 15 min, status still sent', async()=>{
  const {raw,env}=await setup([['first',16]]);
  // Clock: 12:05:00 at the start, 12:05:30 at the claim, 12:05:10 after the request.
  const reads=[base, base+30_000, base+10_000];let i=0;
  const clock=()=>new Date(reads[Math.min(i++,reads.length-1)]!);
  const ok=(async (_u:string,init:RequestInit)=>new Response(JSON.stringify({data:JSON.parse(init.body as string).map(()=>({status:'ok',id:'t'}))}))) as typeof fetch;
  expect(await sendPushes(env,clock,ok)).toBe(1);
  expect(raw.prepare('SELECT sent_at, status FROM pushes').get()).toEqual({sent_at:new Date(base+30_000+MAX_RUN_MS).toISOString(),status:'sent'});
  raw.close();
});

it('a run that crashes after its request (the status update fails) leaves the phone blocked until claim + 45 min', async()=>{
  const {db,raw,env}=await setup([['first',16],['second',8]]);
  const oldBatch=db.batch.bind(db);
  (db as any).batch=async (stmts:any[])=>{if(stmts.some(s=>String(s.__b.sql).startsWith('UPDATE pushes'))) throw new Error('D1 down');return oldBatch(stmts as any);};
  const ok=(async (_u:string,init:RequestInit)=>new Response(JSON.stringify({data:JSON.parse(init.body as string).map(()=>({status:'ok',id:'t'}))}))) as typeof fetch;
  await expect(sendPushes(env,new Date(base),ok)).rejects.toThrow();
  (db as any).batch=oldBatch;
  expect(await sendPushes(env,new Date(base+WINDOW_MS+MAX_RUN_MS-1_000),ok)).toBe(0);
  expect(await sendPushes(env,new Date(base+WINDOW_MS+MAX_RUN_MS+1_000),ok)).toBe(1);
  raw.close();
});

// Adversary ps11 suspicion: a claim reading earlier than the start reading shows the clock went back;
// the claim's window is checked from that earlier reading, which only blocks more.
it('a claim reading earlier than the start checks the window from the earlier reading', async()=>{
  const {raw,env}=await setup([['second',16]]);
  raw.prepare('INSERT INTO pushes (token,event_id,push_id,sent_at,status) VALUES (?,?,?,?,?)').run(token,'first','p',new Date(base).toISOString(),'sent');
  // Start reads base + 31 min (outside the window), the claim reads base + 25 min (inside it).
  const reads=[base+31*60_000, base+25*60_000];let i=0;
  const clock=()=>new Date(reads[Math.min(i++,reads.length-1)]!);
  const ok=(async (_u:string,init:RequestInit)=>new Response(JSON.stringify({data:JSON.parse(init.body as string).map(()=>({status:'ok',id:'t'}))}))) as typeof fetch;
  expect(await sendPushes(env,clock,ok)).toBe(0);
  raw.close();
});
