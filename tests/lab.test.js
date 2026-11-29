import test from 'node:test';
import assert from 'node:assert/strict';
import { validConfig, validRecord, compareMeasurements, chartRows } from '../app/lab/measurements.js';

const config = { channel: 125, power: 'MAX', dataRate: '250KBPS' };
const row = { id: 'manual-1', at: '2026-11-28T10:00:00Z', averageMv: 1200, source: 'manual', config };
test('reject invalid nRF channel, power, data rate and noninteger values', () => {
  assert.ok(validConfig(config));
  for (const change of [{channel:-1},{channel:126},{channel:3.2},{power:'EXTREME'},{dataRate:'3MBPS'}]) assert.ok(!validConfig({...config,...change}));
});
test('only accept finite, bounded, attributed measurements', () => {
  assert.ok(validRecord(row));
  for (const change of [{averageMv:NaN},{averageMv:3301},{averageMv:-1},{at:'invalid'},{source:'fake'},{config:{}}]) assert.ok(!validRecord({...row,...change}));
});
test('AD8317 negative slope: falling voltage estimates rising RF power', () => {
  const delta = compareMeasurements(row,{...row,averageMv:1178});
  assert.equal(delta.voltageMv,-22);
  assert.equal(delta.relativeDb,1);
  assert.ok(delta.voltagePercent < 0);
  assert.equal(compareMeasurements({...row,averageMv:0},row).voltagePercent,null);
  assert.equal(compareMeasurements(null,row),null);
});
test('chart bounds history at 120 real rows and keeps source attribution', () => {
  const rows = Array.from({length:200},(_,i)=>({...row,id:String(i),averageMv:1000+i}));
  const result = chartRows([...rows,{...row,averageMv:Infinity}],1200);
  assert.equal(result.length,120);
  assert.equal(result[0].id,'80');
  assert.equal(result.at(-1).source,'manual');
  assert.equal(result.at(-1).relativeDb,1/22);
  assert.equal(chartRows([],null).length,0);
});
