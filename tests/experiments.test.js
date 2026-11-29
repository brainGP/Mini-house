import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeTrial,validTrial,comparableTrials} from '../app/lab/experiments.js';
const start=Date.parse('2026-11-28T10:00:00Z');
const options={startedAt:start,endedAt:start+2000,baselineMv:1600,channel:76,power:1,rate:'250KBPS',durationMs:1000,condition:'10 cm fixed antenna',id:'trial-1'};
function row(offset,rawMv,channel=76,active=true){return {at:new Date(start+offset).toISOString(),rawMv,relativeDb:4,nrf:{channel,power:1,dataRate:'250KBPS',carrierActive:active}};}
test('frequency trials use only real in-window samples on the confirmed carrier channel',()=>{
 const result=summarizeTrial({...options,history:[row(-1,500),row(100,1500),row(200,1400),row(300,2000,40),row(500,3000,76,false),row(2100,500)]});
 assert.ok(validTrial(result));assert.equal(result.sampleCount,2);assert.equal(result.testMv,1450);assert.equal(result.deltaMv,-150);assert.equal(result.baselineMv,1600);assert.equal(result.relativeDb,4);assert.equal(result.frequencyMHz,2476);assert.equal(result.source,'device');
});
test('missed short tests, missing conditions and missing RF values never produce fake results',()=>{
 assert.equal(summarizeTrial({...options,history:[]}),null);
 assert.equal(summarizeTrial({...options,history:[row(150,1400,76,false)]}),null);
 assert.equal(summarizeTrial({...options,condition:' ',history:[row(150,1400)]}),null);
 assert.equal(summarizeTrial({...options,history:[{...row(150,1400),rawMv:NaN}]}),null);
});
test('frequency comparison excludes changed conditions, power, rate and duration',()=>{
 const valid=summarizeTrial({...options,history:[row(100,1500)]});
 const rows=[valid,{...valid,id:'2',channel:40,frequencyMHz:2440},{...valid,id:'3',condition:'20 cm'},{...valid,id:'4',power:3},{...valid,id:'5',rate:'2MBPS'},{...valid,id:'6',durationMs:2000},{...valid,id:'7',source:'manual'}];
 const result=comparableTrials(rows,options.condition,1,'250KBPS',1000);
 assert.deepEqual(result.map(r=>r.id),['trial-1','2']);
});
test('persisted trials reject malformed or out of range measurements',()=>{
 const valid=summarizeTrial({...options,history:[row(100,1500)]});
 for(const change of [{testMv:Infinity},{testMv:3301},{baselineMv:-1},{channel:126},{sampleCount:0},{at:'bad'},{condition:''},{durationMs:5000}])assert.ok(!validTrial({...valid,...change}));
});
