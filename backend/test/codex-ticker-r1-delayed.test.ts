import {it,expect,vi} from 'vitest';
const calls:string[]=[];
vi.mock('../src/runner',()=>({runCollector:async(_e:unknown,name:string)=>{calls.push(name)}}));
const {Ticker}=await import('../src/ticker');
it('does not skip the next group when an alarm arrives six minutes late',async()=>{
 const T=Date.UTC(2026,11,15);let at:number|null=null;const kv=new Map<string,unknown>();
 const storage={getAlarm:async()=>at,get:async(k:string)=>kv.get(k),put:async(k:string,v:unknown)=>{kv.set(k,v)},setAlarm:async(n:number)=>{at=n}};
 const ticker=new Ticker({storage} as never,{} as never);
 vi.useFakeTimers({now:T-1000}); await ticker.fetch(new Request('https://ticker/ensure'));
 expect(at).toBe(T); at=null;vi.setSystemTime(T+360000);
 await ticker.alarm();expect(calls).toEqual(['prices','liquidity']);
 expect(at).toBeLessThanOrEqual(T+360000);
 await ticker.alarm();expect(calls).toContain('superteam');vi.useRealTimers();
});
