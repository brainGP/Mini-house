const finite=n=>typeof n==='number'&&Number.isFinite(n);
export function summarizeTrial({history,startedAt,endedAt,baselineMv,channel,power,rate,durationMs,condition,id}){
  if(!finite(baselineMv)||!condition?.trim())return null;
  const samples=history.filter(r=>Date.parse(r.at)>=startedAt&&Date.parse(r.at)<=endedAt&&r.nrf?.carrierActive===true&&r.nrf.channel===channel&&r.nrf.power===power&&r.nrf.dataRate===rate&&finite(r.rawMv)&&finite(r.relativeDb));
  if(!samples.length)return null;
  const average=key=>samples.reduce((sum,s)=>sum+s[key],0)/samples.length;
  return {id,at:samples.at(-1).at,channel,frequencyMHz:2400+channel,power,rate,durationMs,condition:condition.trim(),baselineMv,testMv:average('rawMv'),deltaMv:average('rawMv')-baselineMv,relativeDb:average('relativeDb'),sampleCount:samples.length,source:'device'};
}
export function validTrial(r){return r?.source==='device'&&typeof r.id==='string'&&Number.isFinite(Date.parse(r.at))&&Number.isInteger(r.channel)&&r.channel>=0&&r.channel<=125&&r.frequencyMHz===2400+r.channel&&[0,1,2,3].includes(r.power)&&['250KBPS','1MBPS','2MBPS'].includes(r.rate)&&Number.isInteger(r.durationMs)&&r.durationMs>=100&&r.durationMs<=2000&&typeof r.condition==='string'&&!!r.condition.trim()&&[r.baselineMv,r.testMv,r.deltaMv,r.relativeDb].every(finite)&&r.baselineMv>=0&&r.baselineMv<=3300&&r.testMv>=0&&r.testMv<=3300&&Number.isInteger(r.sampleCount)&&r.sampleCount>0;}
export function comparableTrials(rows,condition,power,rate,durationMs){return rows.filter(r=>validTrial(r)&&r.condition.trim()===condition.trim()&&r.power===power&&r.rate===rate&&r.durationMs===durationMs).slice(-24);}
