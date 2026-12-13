import { it, expect, vi } from 'vitest';
import { makeD1 } from './support/d1';
import { register } from '../src/devices';
import worker from '../src/index';
import type { Env, Event } from '../src/types';
it('a late scheduled run cannot send within 30 minutes of the next run',async()=>{
  const t=new Date('2026-12-13T12:05:00Z');const {db,raw}=makeD1();const env={DB:db} as Env;
  const token='ExponentPushToken[abcdefghij1234]';const profile={followedTokens:['JUP'],followedPools:[],holdings:{},skills:[],declaredPackages:{}};
  await register(env,{token,profile},t);
  for (const [id,pct] of [['first',16],['second',8]] as const) {const e:Event={id,type:'price_move',observedAt:t.toISOString(),subject:{token:'JUP'},evidence:{source:'coingecko',pctMove:pct}};raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)').run(e.id,e.type,e.observedAt,JSON.stringify(e.subject),JSON.stringify(e.evidence),null,null,e.observedAt);}
  const times:number[]=[];vi.useFakeTimers();
  vi.stubGlobal('fetch',async (_url:string,init:RequestInit)=>{times.push(Date.now());const messages=JSON.parse(init.body as string);return new Response(JSON.stringify({data:messages.map(()=>({status:'ok',id:'ticket'}))}));});
  try {
    let waits:Promise<unknown>[]=[];const context={waitUntil:(p:Promise<unknown>)=>waits.push(p)} as unknown as ExecutionContext;
    vi.setSystemTime(t.getTime()+29*60_000);await worker.scheduled({cron:'5,35 * * * *',scheduledTime:t.getTime()} as ScheduledController,env,context);await Promise.all(waits);
    waits=[];vi.setSystemTime(t.getTime()+30*60_000);await worker.scheduled({cron:'5,35 * * * *',scheduledTime:t.getTime()+30*60_000} as ScheduledController,env,context);await Promise.all(waits);
    // Changed when kept (disclosed): Codex's assertion expected both runs to send, 30 minutes apart. Under the
    // rolling real-time window Codex recommended, the 12:35 run, one minute after a real send at 12:34, sends
    // nothing; a third run at 13:05 then sends, 31 minutes after the first. Every gap between real sends is
    // at least 30 minutes.
    expect(times).toHaveLength(1);
    waits=[];vi.setSystemTime(t.getTime()+60*60_000);await worker.scheduled({cron:'5,35 * * * *',scheduledTime:t.getTime()+60*60_000} as ScheduledController,env,context);await Promise.all(waits);
    expect(times).toHaveLength(2);expect(times[1]!-times[0]!).toBeGreaterThanOrEqual(30*60_000);
  } finally {vi.unstubAllGlobals();vi.useRealTimers();raw.close();}
});

it('normal jitter: a phone pushed at 12:05:03 is skipped at 12:35:01 and pushed at 13:05:02, never within 30 minutes',async()=>{
  const t=new Date('2026-12-13T12:05:00Z');const {db,raw}=makeD1();const env={DB:db} as Env;
  const token='ExponentPushToken[abcdefghij1234]';const profile={followedTokens:['JUP'],followedPools:[],holdings:{},skills:[],declaredPackages:{}};
  await register(env,{token,profile},t);
  for (const [id,pct] of [['first',16],['second',8],['third',7]] as const) {raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id,'price_move',t.toISOString(),JSON.stringify({token:'JUP'}),JSON.stringify({source:'coingecko',pctMove:pct}),null,null,t.toISOString());}
  const times:number[]=[];vi.useFakeTimers();
  vi.stubGlobal('fetch',async (_url:string,init:RequestInit)=>{times.push(Date.now());const messages=JSON.parse(init.body as string);return new Response(JSON.stringify({data:messages.map(()=>({status:'ok',id:'ticket'}))}));});
  try {
    for (const [sched,real] of [[0,3_000],[30*60_000,30*60_000+1_000],[60*60_000,60*60_000+2_000]]) {
      const waits:Promise<unknown>[]=[];const context={waitUntil:(p:Promise<unknown>)=>waits.push(p)} as unknown as ExecutionContext;
      vi.setSystemTime(t.getTime()+real!);await worker.scheduled({cron:'5,35 * * * *',scheduledTime:t.getTime()+sched!} as ScheduledController,env,context);await Promise.all(waits);
    }
    expect(times.map((x)=>x-t.getTime())).toEqual([3_000,60*60_000+2_000]);
  } finally {vi.unstubAllGlobals();vi.useRealTimers();raw.close();}
});

it('a run whose clock starts inside the window of a finished push skips the phone; one starting at its boundary sends, and the stored time is read after Expo answered',async()=>{
  const { sendPushes } = await import('../src/push');
  const t=new Date('2026-12-13T12:05:00Z');const {db,raw}=makeD1();const env={DB:db} as Env;
  const token='ExponentPushToken[abcdefghij1234]';const profile={followedTokens:['JUP'],followedPools:[],holdings:{},skills:[],declaredPackages:{}};
  await register(env,{token,profile},t);
  for (const [id,pct] of [['first',16],['second',8]] as const) {raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id,'price_move',t.toISOString(),JSON.stringify({token:'JUP'}),JSON.stringify({source:'coingecko',pctMove:pct}),null,null,t.toISOString());}
  const ok=(async (_u:string,init:RequestInit)=>new Response(JSON.stringify({data:JSON.parse(init.body as string).map(()=>({status:'ok',id:'x'}))}))) as typeof fetch;
  expect(await sendPushes(env,t,ok)).toBe(1);
  expect(raw.prepare('SELECT sent_at FROM pushes').get()).toEqual({sent_at:t.toISOString()});
  // A clock that reads 12:34:59 at the start and the claim: inside the window, nothing is sent.
  expect(await sendPushes(env,()=>new Date(t.getTime()+30*60_000-1_000),ok)).toBe(0);
  // A clock read at 12:35:00 at the start, 12:35:05 at the claim, 12:35:10 after the claim returned and
  // 12:35:15 after Expo answered: the stored time is the last (Codex push r3 F1; was the claim's time before).
  // Changed by the caller (disclosed): since Codex push r8 F1 the clock is also read after the claim returns,
  // so the reading after Expo answered is the fourth (12:35:15), not the third.
  let reads=0;const clock=()=>new Date(t.getTime()+30*60_000+(reads++)*5_000);
  expect(await sendPushes(env,clock,ok)).toBe(1);
  expect(raw.prepare("SELECT sent_at FROM pushes WHERE event_id='second'").get()).toEqual({sent_at:new Date(t.getTime()+30*60_000+15_000).toISOString()});
  raw.close();
});
