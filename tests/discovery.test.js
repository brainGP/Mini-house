import test from 'node:test';
import assert from 'node:assert/strict';
import {localCandidates, discoverDevice} from '../server/discovery.js';

test('discovery respects hotspot netmask, excludes own addresses and public interfaces', () => {
  const hosts=localCandidates({wifi:[{family:'IPv4',address:'172.20.10.2',netmask:'255.255.255.240',internal:false}],public:[{family:'IPv4',address:'203.0.113.2',netmask:'255.255.255.0',internal:false}]});
  assert.equal(hosts.length,13);
  assert.ok(hosts.includes('http://172.20.10.3'));
  for(const host of ['http://172.20.10.0','http://172.20.10.2','http://172.20.10.15','http://203.0.113.3'])assert.ok(!hosts.includes(host));
});

test('discovery only reads and authenticates challenged hosts, rejects incompatible devices', async () => {
  const calls=[];
  const found=await discoverDevice({key:'secret',candidates:['http://192.168.1.1','http://192.168.1.3','http://192.168.1.4'],validate:data=>{assert.equal(data.device,'SMART_HOUSE_V2');return data;},fetchImpl:async(url,init)=>{
    calls.push([url.hostname,init]);
    assert.equal(init.method,'GET');assert.equal(url.pathname,'/api/status');
    if(url.hostname.endsWith('.1'))return new Response('{}');
    if(!init.headers['X-Device-Key'])return new Response('',{status:401});
    return Response.json({device:url.hostname.endsWith('.4')?'SMART_HOUSE_V2':'router',wifi:{connected:true}});
  }});
  assert.equal(found,'http://192.168.1.4');
  assert.equal(calls.filter(([host])=>host.endsWith('.1')).length,1);
});

test('discovery abort and missing key never send requests',async()=>{
  const controller=new AbortController();controller.abort();
  const fetchImpl=()=>assert.fail('network called');
  assert.equal(await discoverDevice({key:'secret',signal:controller.signal,fetchImpl}),null);
  assert.equal(await discoverDevice({fetchImpl}),null);
});
