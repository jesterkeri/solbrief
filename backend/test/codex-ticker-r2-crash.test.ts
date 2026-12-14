import {it,expect,vi} from 'vitest';
const ran:string[]=[]; let interrupt=true;
vi.mock('../src/runner',()=>({runCollector:async(_e:unknown,name:string)=>{if(interrupt){interrupt=false;throw new Error('simulated interruption before collector starts')}ran.push(name)}}));
const {Ticker,TICK_MS}=await import('../src/ticker');
it('recovers the interrupted due group after restart',async()=>{
 const t=Date.UTC(2026,11,15,0,5);let alarm:number|null=t;const kv=new Map<string,unknown>([['due',t]]);
 const storage={getAlarm:async()=>alarm,get:async(k:string)=>kv.get(k),put:async(k:string,v:unknown)=>{kv.set(k,v)},setAlarm:async(n:number)=>{alarm=n}};
 vi.useFakeTimers({now:t});
 const a=new Ticker({storage} as never,{} as never);alarm=null;
 await expect(a.alarm()).rejects.toThrow('simulated interruption');
 // Author's change (disclosed): Codex's repro asserted here that 'due' had advanced, the buggy state it
 // demonstrated. After the fix the interrupted tick stays stored until its group finishes.
 expect(kv.get('due')).toBe(t);
 expect(alarm).toBe(t+TICK_MS);
 vi.setSystemTime(t+TICK_MS);
 await new Ticker({storage} as never,{} as never).alarm();
 expect(ran).toContain('superteam');vi.useRealTimers();
});
