import {it,expect,vi} from 'vitest';
import {parsePriceMoves} from '../src/collectors/prices';
import {rank} from '../src/ranker';
import {isSolanaSignature} from '../src/values';
it('a timestamp explicitly null is unreadable, not missing',async()=>{
 const now=new Date();const ev=await parsePriceMoves({bonk:{usd:0.00002,usd_24h_change:12,last_updated_at:null}},now);
 expect(ev).toEqual([]);
});
it('a source timestamp future relative to the run clock is not stored after a forward clock step',async()=>{
 const now=new Date('2026-12-13T12:00:00Z');vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-13T13:00:00Z'));
 try {const ev=await parsePriceMoves({bonk:{usd:0.00002,usd_24h_change:12,last_updated_at:Date.parse('2026-12-13T12:30:00Z')/1000}},now);expect(ev).toEqual([]);}finally{vi.useRealTimers()}
});
it('any base58 representation of exactly 64 bytes passes the structural signature validator',()=>{
 const bytes=new Uint8Array(64);bytes[3]=1;const A='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';let z=0;while(z<bytes.length && bytes[z]===0)z++;let n=0n;for(const b of bytes)n=n*256n+BigInt(b);let out='';while(n>0n){out=A[Number(n%58n)]+out;n/=58n}const encoded='1'.repeat(z)+out;
 expect(encoded.length).toBeLessThan(86);expect(isSolanaSignature(encoded)).toBe(true);
});
it('identical idless liquidity rows with reordered attribute keys count once',async()=>{
 const {parseLiquidity}=await import('../src/collectors/liquidity');const {STARTER_TOKENS}=await import('../src/config');
 const {readFileSync}=await import('node:fs');const f=JSON.parse(readFileSync(new URL('./fixtures/cg_liquidity_events.docs_example.json',import.meta.url),'utf8'));const a=f.data[0];delete a.id;const b={attributes:Object.fromEntries(Object.entries(a.attributes).reverse())};
 const one=await parseLiquidity({data:[a]},STARTER_TOKENS[0]!);const twice=await parseLiquidity({data:[a,b]},STARTER_TOKENS[0]!);
 expect(one).toHaveLength(1);expect(twice[0]!.evidence.amountUsd).toBe(one[0]!.evidence.amountUsd);
});
it('a recent source price is not rejected after a backwards wall-clock step',async()=>{
 const now=new Date('2026-12-13T12:00:00Z');vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-13T11:00:00Z'));
 try {const ev=await parsePriceMoves({bonk:{usd:0.00002,usd_24h_change:12,last_updated_at:Date.parse('2026-12-13T11:55:00Z')/1000}},now);expect(ev).toHaveLength(1);}finally{vi.useRealTimers()}
});

// Codex ranker r7 also asked: absent, null, wrong-type, boundary and future timestamps tested apart, and
// leading-zero encodings.
it('price timestamps: absent means fetch time; null, wrong type, before 2000, and over 5 minutes ahead are skipped; 5 minutes ahead is kept',async()=>{
  const now=new Date('2026-12-13T12:00:00Z');vi.useFakeTimers();vi.setSystemTime(now);
  try {
    const at=(v:unknown)=>parsePriceMoves({bonk:v===undefined?{usd:0.00002,usd_24h_change:12}:{usd:0.00002,usd_24h_change:12,last_updated_at:v}},now);
    expect((await at(undefined))[0]?.observedAt).toBe(now.toISOString());
    for (const v of [null,'1765627200',true,0,946684799,now.getTime()/1000+301]) expect(await at(v),String(v)).toEqual([]);
    expect(await at(now.getTime()/1000+300)).toHaveLength(1);
  } finally {vi.useRealTimers()}
});
it('every count of leading zero bytes in a 64-byte value is accepted; 63 and 65 bytes are not',()=>{
  const A='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const enc=(b:Uint8Array)=>{let z=0;while(z<b.length&&b[z]===0)z++;let n=0n;for(const x of b)n=n*256n+BigInt(x);let o='';while(n>0n){o=A[Number(n%58n)]+o;n/=58n}return '1'.repeat(z)+o;};
  for (let zeros=0;zeros<=64;zeros++){const b=new Uint8Array(64).fill(255);b.fill(0,0,zeros);expect(isSolanaSignature(enc(b)),`zeros=${zeros}`).toBe(true);}
  expect(isSolanaSignature(enc(new Uint8Array(63).fill(255)))).toBe(false);
  expect(isSolanaSignature(enc(new Uint8Array(65).fill(255)))).toBe(false);
});
