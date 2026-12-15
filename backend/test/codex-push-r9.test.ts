// Codex push r9 F1, the reviewer's test. Changed (disclosed): its precondition counted pushCheckTimes'
// times (> 25, the old cap); pushCheckTimes is gone, so it counts the change points (with the millisecond
// on either side) inside the 12 s gap instead: the same more-than-25 times the old check had to rank.
import {it,expect} from 'vitest';
import {makeD1} from './support/d1';
import {register} from '../src/devices';
import {sendPushes} from '../src/push';
import {rank,changePoints} from '../src/ranker';
import type {Env,Event} from '../src/types';

it('a single phone is not indefinitely prevented from receiving a stable winner',async()=>{
 const {db,raw}=makeD1(); const env={DB:db} as Env; const T=Date.parse('2026-12-13T12:05:00.000Z');
 const profile={followedTokens:['JUP'],followedPools:[],holdings:{},skills:['Rust'],declaredPackages:{}};
 await register(env,{token:'ExponentPushToken[abcdefghij1234]',profile},new Date(T-60000));
 const events:Event[]=[{id:'winner',type:'price_move',observedAt:new Date(T).toISOString(),subject:{token:'JUP'},evidence:{source:'coingecko',pctMove:20}}];
 for(let round=0;round<6;round++) for(let i=1;i<=10;i++) events.push({id:`o${round}_${i}`,type:'opportunity',observedAt:new Date(T-3600000).toISOString(),deadline:new Date(T+round*1800000+i*1000).toISOString(),subject:{},evidence:{source:'superteam',title:'Listing'},requirements:{skills:['Rust'],region:['Global']}});
 const ins=raw.prepare('INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)');
 for(const e of events) ins.run(e.id,e.type,e.observedAt,JSON.stringify(e.subject),JSON.stringify(e.evidence),e.deadline??null,e.requirements?JSON.stringify(e.requirements):null,e.observedAt);
 let now=T;const batch=db.batch.bind(db);(db as any).batch=async(stmts:any[])=>{if(stmts.some(s=>String(s.__b.sql).includes('INSERT OR IGNORE INTO pushes')))now+=12000;return batch(stmts);};
 const sent:string[]=[];const f=(async(_u:string,init:RequestInit)=>{const a=JSON.parse(init.body as string);sent.push(...a.map((x:any)=>x.data.eventId));return new Response(JSON.stringify({data:a.map(()=>({status:'ok',id:'ticket'}))}));}) as typeof fetch;
 for(let r=0;r<6;r++){now=T+r*1800000;const cands=events.filter(e=>!e.deadline||Date.parse(e.deadline)>now);expect(new Set(cands.flatMap(e=>changePoints(e)).flatMap(c=>[c-1,c,c+1]).filter(t=>t>now&&t<now+12000)).size).toBeGreaterThan(25);expect(rank({...profile,pushedEventIds:[]},events,new Date(now)).push?.id).toBe('winner');expect(rank({...profile,pushedEventIds:[]},events,new Date(now+12000)).push?.id).toBe('winner');await sendPushes(env,()=>new Date(now),f);}
 expect(sent).toContain('winner');
});
