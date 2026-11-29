import test from 'node:test';
import assert from 'node:assert/strict';
import {createPoller} from '../app/lib/polling.js';
import {recordId,requestJSON,stableValue} from '../app/lib/http.js';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function scheduler(){let next=0;const scheduled=new Map();return {scheduled,setTimer(fn,ms){const id=++next;scheduled.set(id,{fn,ms});return id;},clearTimer(id){scheduled.delete(id);},run(){const [id,timer]=scheduled.entries().next().value;scheduled.delete(id);timer.fn();}};}
test('slow polling never overlaps, pause aborts, resume recovers without duplicate timers',async()=>{
 const timers=scheduler();let requests=0,signal,finish;
 const poller=createPoller(s=>{requests++;signal=s;return new Promise(resolve=>{finish=resolve;});},{...timers,interval:100});
 poller.resume();poller.resume();poller.refresh();assert.equal(requests,1);assert.equal(timers.scheduled.size,0);
 poller.pause();assert.equal(signal.aborted,true);poller.resume();assert.equal(requests,1);
 finish(true);await flush();assert.equal(timers.scheduled.size,1);assert.equal([...timers.scheduled.values()][0].ms,0);
 timers.run();assert.equal(requests,2);finish(true);await flush();assert.equal(timers.scheduled.size,1);
 poller.pause();assert.equal(timers.scheduled.size,0);
});
test('poll failures back off, refresh and successful recovery restore cadence',async()=>{
 const timers=scheduler();let success=false;
 const poller=createPoller(async()=>success,{...timers,interval:100,maxDelay:500});
 poller.resume();await flush();assert.equal([...timers.scheduled.values()][0].ms,200);
 timers.run();await flush();assert.equal([...timers.scheduled.values()][0].ms,400);
 timers.run();await flush();assert.equal([...timers.scheduled.values()][0].ms,500);
 success=true;poller.refresh();await flush();assert.equal([...timers.scheduled.values()][0].ms,100);
 poller.pause();
});
test('unmounted poll does not schedule late completion',async()=>{
 const timers=scheduler();let finish;
 const poller=createPoller(()=>new Promise(resolve=>{finish=resolve;}),timers);
 poller.resume();poller.pause();finish(true);await flush();assert.equal(timers.scheduled.size,0);
});
test('manual record IDs work without secure-context randomUUID',()=>{
 assert.equal(recordId({randomUUID:()=> 'secure-id'}),'secure-id');
 const ids=Array.from({length:100},()=>recordId(null));assert.equal(new Set(ids).size,100);
 const id=recordId({getRandomValues:array=>{array.fill(171);return array;}});assert.equal(id,'ab'.repeat(16));
});
test('unchanged telemetry keeps its reference and changed telemetry updates',()=>{
 const initial={history:[],online:false};assert.equal(stableValue(initial,{history:[],online:false}),initial);
 assert.notEqual(stableValue(initial,{history:[],online:true}),initial);
});
test('JSON requests use a real abort deadline without AbortSignal.any/timeout',async()=>{
 const original=globalThis.fetch;let guard;
 globalThis.fetch=async(_path,{signal})=>new Promise((resolve,reject)=>{
   guard=setTimeout(()=>reject(new Error('test guard')),300);
   signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});
 });
 try{await assert.rejects(requestJSON('/mock',{timeoutMs:20}),{name:'AbortError'});}finally{clearTimeout(guard);globalThis.fetch=original;}
});
test('navigation cancellation propagates to the in-flight fetch',async()=>{
 const original=globalThis.fetch,controller=new AbortController();
 globalThis.fetch=async(_path,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
 try{const request=requestJSON('/mock',{signal:controller.signal});controller.abort();await assert.rejects(request,{name:'AbortError'});}finally{globalThis.fetch=original;}
});
test('auth rejection and invalid server responses remain readable errors',async()=>{
 const original=globalThis.fetch;
 try{
   globalThis.fetch=async()=>new Response(JSON.stringify({error:'Authentication required'}),{status:401});
   await assert.rejects(requestJSON('/mock'),{status:401,message:'Authentication required'});
   globalThis.fetch=async()=>new Response('not json',{status:502});
   await assert.rejects(requestJSON('/mock'),{message:'Backend returned an invalid response'});
 }finally{globalThis.fetch=original;}
});
