import test from 'node:test';
import assert from 'node:assert/strict';
import {createHardwareService,sanitizeStatus,validateCommand,statusHistory,historyLimit} from '../server/hardware.js';
import {freshDevice,hardwareDevice} from '../app/lib/device-state.js';

// Synthetic fixture matching the verified V2 .ino schema. No hardware is contacted.
function status(){return {success:true,device:'SMART_HOUSE_V2',uptimeMs:1234,wifi:{connected:true,ip:'192.0.2.10',rssi:-52},garage:{mode:'MANUAL',status:'CLOSED',doorOpen:false,moving:false,stopped:false,distanceCm:0,servo1Deg:0,servo2Deg:90,progress:100},rf:{rawMv:1500,baselineMv:1600,relativeDb:2.5,signalPercent:12,detected:true,peakVoltage:1650,minimumVoltage:1450,peakRelativeDb:3,calibrated:false,estimatedDbm:-40},nrf:{available:true,channel:76,frequencyMHz:2476,power:1,dataRate:'250KBPS',carrierActive:false},lastCommand:'MANUAL_MODE'};}
const response=data=>new Response(JSON.stringify(data),{status:200});
const options={url:'http://192.0.2.10',key:'mock-device-secret'};

test('automatic connection needs only a key and recovers after the device address changes',async()=>{
 let clock=100000,live='192.0.2.11',searches=0;
 const service=createHardwareService({key:options.key,now:()=>clock,discover:async()=>{searches++;return `http://${live}`;},fetchImpl:async(url,init)=>{
   assert.equal(init.method,'GET','discovery never operates the garage');
   if(url.hostname!==live)throw new Error('old address');
   return response(status());
 }});
 assert.equal((await service.poll()).configured,true);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal((await service.poll()).online,true);
 live='192.0.2.12';clock+=31000;
 assert.equal((await service.poll()).online,false);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal((await service.poll()).online,true);
 assert.equal(searches,2);service.close();
});

test('failed discovery is throttled and returns offline without fake samples',async()=>{
 let clock=100000,searches=0;
 const service=createHardwareService({key:options.key,now:()=>clock,discover:async()=>{searches++;return null;}});
 await service.poll();await new Promise(resolve=>setImmediate(resolve));
 for(let i=0;i<20;i++){clock+=1000;await service.poll();}
 assert.equal(searches,1);assert.equal(service.view().online,false);assert.equal(service.view().history.length,0);
 service.close();
});

test('unconfigured service has no samples and never contacts network',async()=>{
 const service=createHardwareService({fetchImpl:()=>assert.fail('network called')});
 const s=await service.poll();assert.equal(s.configured,false);assert.equal(s.online,false);assert.equal(s.history.length,0);
 await assert.rejects(service.command('control',{action:'open'}),{code:'DEVICE_NOT_CONFIGURED'});
});
test('poll coalesces concurrent requests, caches status, strips unknown secrets',async()=>{
 let calls=0;const service=createHardwareService({...options,fetchImpl:async(url,init)=>{calls++;assert.equal(url.pathname,'/api/status');assert.equal(init.headers['X-Device-Key'],options.key);return response({...status(),secret:options.key});}});
 const results=await Promise.all(Array.from({length:20},()=>service.poll()));
 assert.equal(calls,1);assert.ok(results.every(s=>s.online));assert.ok(!JSON.stringify(results).includes(options.key));
 await service.poll();assert.equal(calls,1);
 assert.equal(results[0].device.rf.estimatedDbm,null,'dBm hidden until calibrated');
});
test('device rejection, bad JSON and unreachable network produce safe errors',async()=>{
 for(const [fetchImpl,code] of [
 [async()=>new Response('private key details',{status:401}),'DEVICE_AUTH_FAILED'],
 [async()=>new Response('not JSON',{status:200}),'INVALID_DEVICE_RESPONSE'],
 [async()=>{throw new Error(options.key);},'DEVICE_UNREACHABLE']]){
 const s=await createHardwareService({...options,fetchImpl}).poll();assert.equal(s.online,false);assert.equal(s.error.code,code);assert.ok(!JSON.stringify(s).includes(options.key));assert.equal(s.history.length,0);
 }
});
test('timeout marks offline, preserves last timestamp, and reconnect adds only real responses',async()=>{
 let clock=Date.now(),mode='ok';
 const service=createHardwareService({...options,now:()=>clock,fetchImpl:async()=>{if(mode==='timeout')throw new DOMException('timeout','TimeoutError');return response(status());}});
 const first=await service.poll();clock+=2000;mode='timeout';const lost=await service.poll();assert.equal(lost.online,false);assert.equal(lost.lastSeen,first.lastSeen);assert.equal(lost.error.code,'DEVICE_TIMEOUT');assert.equal(lost.history.length,1);
 clock+=2001;mode='ok';const restored=await service.poll();assert.equal(restored.online,true);assert.equal(restored.history.length,2);
});
test('reject all invalid commands before device request',async()=>{
 let calls=0;const service=createHardwareService({...options,fetchImpl:async()=>{calls++;return response(status());}});
 for(const [kind,body] of [['control',{action:'launch'}],['config',{channel:126,power:0,rate:'250KBPS'}],['config',{channel:40,power:'MAX',rate:'250KBPS'}],['config',{channel:40,power:3,rate:'5MBPS'}],['carrier',{enabled:true,durationMs:2001}],['carrier',{enabled:'true'}],['calibrate',{referenceMv:3301,referenceDbm:-30}],['calibrate',{referenceMv:1200,referenceDbm:NaN}],['control',{action:'open',key:'secret'}],['reset',null]])await assert.rejects(service.command(kind,body),{status:400});
 assert.equal(calls,0);
});
test('actual firmware routes and bodies are forwarded, never optimistic garage completion',async()=>{
 const calls=[];const service=createHardwareService({...options,fetchImpl:async(url,init)=>{calls.push([url.pathname,init.body&&JSON.parse(init.body)]);return response(init.method==='GET'?status():{success:true});}});
 const cases=[['control',{action:'stop'},'/api/garage'],['config',{channel:125,power:3,rate:'2MBPS'},'/api/nrf/config'],['carrier',{enabled:true,durationMs:100},'/api/nrf/carrier'],['carrier',{enabled:false},'/api/nrf/carrier'],['reset',{},'/api/rf/reset'],['calibrate',{referenceMv:1400,referenceDbm:-30},'/api/rf/calibrate']];
 for(const [kind,body,path] of cases){const result=await service.command(kind,body);assert.ok(calls.some(([p,b])=>p===path&&JSON.stringify(b)===JSON.stringify(body)));assert.equal(result.device.garage.status,'CLOSED','reported state retained, no optimistic STOPPED');}
});
test('carrier firmware lifecycle is observed, never automatically started again',async()=>{
 let active=false;const writes=[];const service=createHardwareService({...options,fetchImpl:async(url,init)=>{if(init.method==='POST'){writes.push(JSON.parse(init.body));active=true;return response({success:true});}const s=status();s.nrf.carrierActive=active;return response(s);}});
 const started=await service.command('carrier',{enabled:true,durationMs:500});assert.equal(started.device.nrf.carrierActive,true);
 active=false;const stopped=await service.poll(true);assert.equal(stopped.device.nrf.carrierActive,false);assert.equal(writes.length,1);
});
test('baseline and calibration confirmations come from refreshed device state',async()=>{
 const current=status();const service=createHardwareService({...options,fetchImpl:async(url,init)=>{if(url.pathname==='/api/rf/reset')current.rf.baselineMv=1490;if(url.pathname==='/api/rf/calibrate'){current.rf.calibrated=true;current.rf.estimatedDbm=-32;}return response(init.method==='GET'?current:{success:true});}});
 assert.equal((await service.command('reset',{})).device.rf.baselineMv,1490);
 assert.equal((await service.command('calibrate',{referenceMv:1500,referenceDbm:-32})).device.rf.estimatedDbm,-32);
});
test('bounded history and Wi-Fi loss do not invent measurements',async()=>{
 let connected=true;const service=createHardwareService({...options,fetchImpl:async()=>{const s=status();s.wifi.connected=connected;return response(s);}});
 for(let i=0;i<200;i++)await service.poll(true);
 assert.equal(service.view().history.length,180);connected=false;const s=await service.poll(true);assert.equal(s.online,false);assert.equal(s.history.length,180);
});
test('unsafe URL and incompatible firmware status rejected',()=>{
 for(const url of ['https://192.0.2.1','http://192.0.2.1:8080','http://user:pass@192.0.2.1','http://192.0.2.1/api'])assert.throws(()=>createHardwareService({url,key:'mock'}));
 assert.throws(()=>sanitizeStatus({...status(),device:'legacy'}),{code:'INVALID_DEVICE_RESPONSE'});
 assert.throws(()=>sanitizeStatus({...status(),rf:{...status().rf,rawMv:Infinity}}),{code:'INVALID_DEVICE_RESPONSE'});
});
test('fresh heartbeat alone cannot make old sensor values live',()=>{
 const now=Date.now();const d={online:true,lastSeen:new Date(now).toISOString(),updatedAt:new Date(now-10000).toISOString()};
 assert.equal(freshDevice(d,now),false);d.updatedAt=d.lastSeen;assert.equal(freshDevice(d,now),true);
 const mapped=hardwareDevice({online:true,lastSeen:d.lastSeen,device:sanitizeStatus(status())});assert.equal(mapped.distanceCm,null);assert.equal(mapped.servoAngle,0);assert.equal(mapped.servo2Deg,90);
});
test('configured fetch deadline aborts a hung request',async()=>{
 const service=createHardwareService({...options,timeoutMs:20,fetchImpl:async(_url,{signal})=>new Promise((resolve,reject)=>{
   const guard=setTimeout(()=>reject(new Error('test guard expired')),300);
   signal.addEventListener('abort',()=>{clearTimeout(guard);reject(signal.reason);},{once:true});
 })});
 const result=await service.poll();assert.equal(result.online,false);assert.equal(result.error.code,'DEVICE_TIMEOUT');assert.equal(result.history.length,0);
});

test('offline polling respects retry backoff across repeated callers',async()=>{
 let clock=100000,calls=0;const service=createHardwareService({...options,now:()=>clock,fetchImpl:async()=>{calls++;throw new Error('offline');}});
 await service.poll();for(let i=0;i<50;i++)await service.poll();assert.equal(calls,1);
 clock+=2001;await service.poll();assert.equal(calls,2);
 clock+=2001;await service.poll();assert.equal(calls,2,'second failure backs off 4 seconds');
 clock+=2000;await service.poll();assert.equal(calls,3);
});
test('phone status omits RF history and validates limits before requests',()=>{
 const status={online:true,history:Array.from({length:180},(_,i)=>({at:i,rawMv:1500}))};
 assert.equal(statusHistory(status,'0').history.length,0);
 assert.equal(statusHistory(status,'120').history.length,120);
 assert.equal(statusHistory(status,null).history.length,180);
 assert.ok(JSON.stringify(statusHistory(status,0)).length<JSON.stringify(status).length/10);
 for(const input of ['x','-1','181','1.5'])assert.throws(()=>historyLimit(input),{status:400});
});

test('local permission errors are distinguished from an unreachable board',async()=>{
 for(const code of ['EPERM','EACCES']){
   const service=createHardwareService({...options,fetchImpl:async()=>{throw new TypeError('fetch failed',{cause:{code}});}});
   const result=await service.poll();assert.equal(result.online,false);assert.equal(result.error.code,'NETWORK_PERMISSION_DENIED');assert.equal(result.history.length,0);
   assert.ok(!JSON.stringify(result).includes(options.key));
 }
});
test('channel-only configuration preserves the device-confirmed power and rate',async()=>{
 let sent;
 const service=createHardwareService({...options,fetchImpl:async(url,init)=>{if(init.method==='POST')sent=JSON.parse(init.body);return response(init.method==='GET'?status():{success:true});}});
 await service.command('config',{channel:40});assert.deepEqual(sent,{channel:40,power:1,rate:'250KBPS'});
});
test('channel changes are rejected while carrier is active, before a device write',async()=>{
 let writes=0;const current=status();current.nrf.carrierActive=true;
 const service=createHardwareService({...options,fetchImpl:async(_url,init)=>{if(init.method==='POST')writes++;return response(current);}});
 await assert.rejects(service.command('config',{channel:100}),{code:'CARRIER_ACTIVE',status:409});assert.equal(writes,0);
});
test('timed carrier uses bounded status sampling and never restarts transmission',async()=>{
 let activeUntil=0,gets=0,starts=0;
 const service=createHardwareService({...options,fetchImpl:async(url,init)=>{
  if(init.method==='POST'){starts++;activeUntil=Date.now()+160;return response({success:true});}
  gets++;const s=status();s.nrf.carrierActive=Date.now()<activeUntil;return response(s);
 }});
 service.start();
 try{await service.poll();await service.command('carrier',{enabled:true,durationMs:100});await new Promise(resolve=>setTimeout(resolve,260));assert.ok(gets>=3);assert.equal(starts,1);assert.ok(service.view().history.some(r=>r.nrf.carrierActive));}
 finally{service.close();}
 const closedGets=gets;await new Promise(resolve=>setTimeout(resolve,100));assert.equal(gets,closedGets);
});
