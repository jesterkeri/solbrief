import {it,expect,vi} from 'vitest';
import {makeD1} from './support/d1';
import {collectNpm} from '../src/collectors/npm';
import {WATCHED_PACKAGES} from '../src/config';
import type {Env} from '../src/types';
it('one failed event id must not advance that package past its unrecorded major',async()=>{
  const {db,raw}=makeD1();const env={DB:db} as Env;
  for(const pkg of WATCHED_PACKAGES) raw.prepare('INSERT INTO packages (name,version,major,release_url,checked_at) VALUES (?,?,?,?,?)').run(pkg,'8.0.0',8,'https://example.com','2026-01-01T00:00:00Z');
  vi.stubGlobal('fetch',async(u:string)=>u.includes('/-/v1/search')?new Response(JSON.stringify({objects:[]})):new Response(JSON.stringify({version:'9.0.0'})));
  const original=crypto.subtle.digest.bind(crypto.subtle);let calls=0;
  const spy=vi.spyOn(crypto.subtle,'digest').mockImplementation((...args)=>{if(++calls===1)return Promise.reject(new Error('transient digest failure'));return original(...args)});
  try {
    // Changed by the caller (disclosed): since adversary rk50c a run with a failing package is a partial run.
    await expect(collectNpm(env)).rejects.toThrow(/^npm partly failed \(4 stored\): .+: internal error$/);
    await collectNpm(env);
    const rows=raw.prepare("SELECT subject FROM events WHERE type='sdk_major'").all() as {subject:string}[];
    expect(rows.map(r=>JSON.parse(r.subject).pkg)).toContain(WATCHED_PACKAGES[0]);
  } finally {spy.mockRestore();vi.unstubAllGlobals();raw.close();}
});

// Codex ranker r6 also asked: one failed package alongside successful ones, then a retry, asserting each
// package's own event and stored state.
it('one failed package keeps its old major; the others advance with their events; the retry completes it', async () => {
  const {db,raw}=makeD1();const env={DB:db} as Env;
  for(const pkg of WATCHED_PACKAGES) raw.prepare('INSERT INTO packages (name,version,major,release_url,checked_at) VALUES (?,?,?,?,?)').run(pkg,'8.0.0',8,'https://example.com','2026-01-01T00:00:00Z');
  vi.stubGlobal('fetch',async(u:string)=>u.includes('/-/v1/search')?new Response(JSON.stringify({objects:[]})):new Response(JSON.stringify({version:'9.0.0'})));
  const original=crypto.subtle.digest.bind(crypto.subtle);let calls=0;
  const spy=vi.spyOn(crypto.subtle,'digest').mockImplementation((...args)=>{if(++calls===1)return Promise.reject(new Error('transient digest failure'));return original(...args)});
  const state=()=>Object.fromEntries((raw.prepare('SELECT name, major FROM packages').all() as {name:string;major:number}[]).map(r=>[r.name,r.major]));
  const withEvent=()=>(raw.prepare("SELECT subject FROM events WHERE type='sdk_major'").all() as {subject:string}[]).map(r=>JSON.parse(r.subject).pkg).sort();
  try {
    // Changed by the caller (disclosed): since adversary rk50c a run with a failing package is a partial run.
    await expect(collectNpm(env)).rejects.toThrow(/^npm partly failed \(4 stored\): .+: internal error$/);
    const [failed,...ok]=WATCHED_PACKAGES;
    expect(state()[failed!]).toBe(8);
    for(const p of ok) expect(state()[p]).toBe(9);
    expect(withEvent()).toEqual([...ok].sort());
    await collectNpm(env);
    for(const p of WATCHED_PACKAGES) expect(state()[p]).toBe(9);
    expect(withEvent()).toEqual([...WATCHED_PACKAGES].sort());
  } finally {spy.mockRestore();vi.unstubAllGlobals();raw.close();}
});
