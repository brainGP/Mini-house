// Smart House V2 contract verified against Arduino/nrf_v3/nrf_v3.ino.
export class HardwareError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const within = (n, min, max) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
const fail = message => { throw new HardwareError(400, 'INVALID_REQUEST', message); };
export function validateCommand(kind, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('JSON object required');
  const keys = {control:['action'],config:['channel','power','rate'],carrier:['enabled','durationMs'],reset:[],calibrate:['referenceMv','referenceDbm']}[kind];
  if (!keys || Object.keys(body).some(key => !keys.includes(key))) fail('Unsupported request fields');
  switch (kind) {
    case 'control': if (!['open','close','stop','auto','manual'].includes(body.action)) fail('Invalid garage action'); break;
    case 'config':
      if (!Number.isInteger(body.channel) || !within(body.channel,0,125)) fail('Channel must be 0–125');
      if ('power' in body && (!Number.isInteger(body.power) || !within(body.power,0,3))) fail('Power must be 0–3');
      if ('rate' in body && !['250KBPS','1MBPS','2MBPS'].includes(body.rate)) fail('Invalid data rate'); break;
    case 'carrier':
      if (typeof body.enabled !== 'boolean') fail('Carrier enabled must be boolean');
      if (body.enabled && (!Number.isInteger(body.durationMs) || !within(body.durationMs,100,2000))) fail('Carrier duration must be 100–2000 ms');
      if (!body.enabled && 'durationMs' in body) fail('Stop request does not accept durationMs'); break;
    case 'calibrate': if (!within(body.referenceMv,0,3300) || !within(body.referenceDbm,-120,10)) fail('Calibration requires 0–3300 mV and −120–10 dBm'); break;
  }
  return body;
}
export function sanitizeStatus(input) {
  const { garage:g, rf:r, nrf:n, wifi:w } = input || {};
  const bad = () => { throw new HardwareError(502,'INVALID_DEVICE_RESPONSE','ESP32 returned an incompatible status'); };
  if (input?.success !== true || input.device !== 'SMART_HOUSE_V2' || !g || !r || !n || !w) bad();
  if (!['OPEN','CLOSED','OPENING','CLOSING','STOPPED'].includes(g.status) || !['AUTO','MANUAL'].includes(g.mode) || !within(g.servo1Deg,0,180) || !within(g.servo2Deg,0,180) || !within(g.progress,0,100) || !within(g.distanceCm,0,10000)) bad();
  if (!within(r.rawMv,0,3300) || !within(r.baselineMv,0,3300) || !within(r.signalPercent,0,100) || !Number.isFinite(r.relativeDb) || typeof r.calibrated !== 'boolean' || typeof w.connected !== 'boolean') bad();
  if (!Number.isInteger(n.channel) || !within(n.channel,0,125) || !Number.isInteger(n.power) || !within(n.power,0,3) || !['250KBPS','1MBPS','2MBPS'].includes(n.dataRate)) bad();
  if (['doorOpen','moving','stopped'].some(k=>typeof g[k]!=='boolean') || typeof r.detected!=='boolean' || typeof n.available!=='boolean' || typeof n.carrierActive!=='boolean') bad();
  return {
    device: 'SMART_HOUSE_V2', uptimeMs: Number.isFinite(input.uptimeMs) ? input.uptimeMs : null,
    wifi: { connected:w.connected, ip:String(w.ip||'').slice(0,45), rssi:Number.isFinite(w.rssi)?w.rssi:null },
    garage: { mode:g.mode,status:g.status,doorOpen:g.doorOpen,moving:g.moving,stopped:g.stopped,distanceCm:g.distanceCm,servo1Deg:g.servo1Deg,servo2Deg:g.servo2Deg,progress:g.progress },
    rf: { rawMv:r.rawMv,baselineMv:r.baselineMv,relativeDb:r.relativeDb,signalPercent:r.signalPercent,detected:r.detected,peakVoltage:Number.isFinite(r.peakVoltage)?r.peakVoltage:null,minimumVoltage:Number.isFinite(r.minimumVoltage)?r.minimumVoltage:null,peakRelativeDb:Number.isFinite(r.peakRelativeDb)?r.peakRelativeDb:null,calibrated:r.calibrated,estimatedDbm:r.calibrated && Number.isFinite(r.estimatedDbm)?r.estimatedDbm:null },
    nrf: { available:n.available,channel:n.channel,frequencyMHz:2400+n.channel,power:n.power,dataRate:n.dataRate,carrierActive:n.carrierActive },
    lastCommand: String(input.lastCommand||'').slice(0,80)
  };
}
export function createHardwareService({url='',key='',fetchImpl=fetch,timeoutMs=1500,now=Date.now,discover=null}={}) {
  let base;
  if (url) {
    try { base=new URL(url); } catch { throw new Error('ESP32_URL must be an HTTP device URL'); }
    if (base.protocol!=='http:' || base.port && base.port!=='80' || base.username || base.password || base.pathname!=='/' || base.search || base.hash) throw new Error('ESP32_URL must use HTTP port 80 without credentials or a path');
  }
  let snapshot=null,lastSeen=null,error=null,inflight=null,timer=null,burstTimer=null,running=false,closed=false,lastAttempt=null,failures=0,nextAttempt=0;
  const history=[],events=[];
  function record(type){events.unshift({id:`${now()}-${events.length}`,type,at:new Date(now()).toISOString()});if(events.length>60)events.length=60;}
  const configured=!!key && (!!base || !!discover);
  let discovery=null,discoveryAt=-Infinity,discoveryController=null;
  function search() {
    if(!discover || !key || closed || discovery || now()-discoveryAt<30000)return;
    discoveryAt=now();discoveryController=new AbortController();
    discovery=Promise.resolve().then(()=>discover({key,validate:sanitizeStatus,fetchImpl,signal:discoveryController.signal})).then(found=>{
      if(found&&!closed){base=new URL(found);lastAttempt=null;nextAttempt=0;}
    }).catch(e=>{if(['EPERM','EACCES'].includes(e.cause?.code||e.code))error={code:'NETWORK_PERMISSION_DENIED',message:'Local network access was denied for this server process'};}).finally(()=>{discovery=null;});
  }
  async function request(path,body) {
    if (!configured) throw new HardwareError(503,'DEVICE_NOT_CONFIGURED','Set the device key on the backend');
    if (!base) throw new HardwareError(503,'DEVICE_SEARCHING','Searching for ESP32 on the local Wi-Fi');
    try {
      const response=await fetchImpl(new URL(path,base),{method:body===undefined?'GET':'POST',headers:{'X-Device-Key':key,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(timeoutMs),redirect:'error'});
      if (response.status===401 || response.status===403) throw new HardwareError(502,'DEVICE_AUTH_FAILED','ESP32 rejected the backend device key');
      if (!response.ok) throw new HardwareError(response.status===409?409:502,'DEVICE_REJECTED','ESP32 rejected the request');
      const raw=await response.text();
      if (raw.length>16000) throw new Error('oversize');
      let data;
      try { data=JSON.parse(raw); } catch { throw new HardwareError(502,'INVALID_DEVICE_RESPONSE','ESP32 returned invalid JSON'); }
      if (data?.success!==true) throw new HardwareError(502,'INVALID_DEVICE_RESPONSE','ESP32 did not accept the request');
      return data;
    } catch (e) {
      if (e instanceof HardwareError) throw e;
      if(['EPERM','EACCES'].includes(e.cause?.code||e.code))throw new HardwareError(503,'NETWORK_PERMISSION_DENIED','Local network access was denied for this server process');
      throw new HardwareError(504,e.name==='TimeoutError'||e.name==='AbortError'?'DEVICE_TIMEOUT':'DEVICE_UNREACHABLE',e.name==='TimeoutError'||e.name==='AbortError'?'ESP32 request timed out':'Cannot reach ESP32 on the local network');
    }
  }
  function view() {return {configured,discovering:!!discovery,online:configured && !error && !!lastSeen && now()-Date.parse(lastSeen)<5000 && snapshot?.wifi.connected===true,lastSeen,error,device:snapshot,history:[...history],events:[...events]};}
  async function poll(force=false) {
    if (!configured) { error={code:'DEVICE_NOT_CONFIGURED',message:'Configure the device key and enable discovery or set a device address on the backend'}; return view(); }
    if (inflight) return inflight;
    if(!force&&((error&&now()<nextAttempt)||(lastAttempt!==null&&now()-lastAttempt<750)))return view();
    lastAttempt=now();
    inflight=(async()=>{
      try {
        const next=sanitizeStatus(await request('/api/status'));
        if(!snapshot||error)record('connected');
        if(snapshot&&snapshot.garage.status!==next.garage.status)record({OPENING:'opening',OPEN:'opened',CLOSING:'closing',CLOSED:'closed',STOPPED:'stopped'}[next.garage.status]);
        snapshot=next;
        lastSeen=new Date(now()).toISOString();error=null;failures=0;nextAttempt=0;
        // A Wi-Fi-disconnected status is diagnostic, not a fresh RF sample.
        if(snapshot.wifi.connected){history.push({at:lastSeen,...snapshot.rf,nrf:{...snapshot.nrf}});if(history.length>180)history.splice(0,history.length-180);}
      } catch (e) { failures=Math.min(failures+1,4);nextAttempt=now()+Math.min(10000,1000*2**failures);if(!error&&snapshot)record('wifi_disconnected');error={code:e.code||'DEVICE_UNREACHABLE',message:e.message};if(e.code!=='NETWORK_PERMISSION_DENIED')search(); }
      return view();
    })();
    try { return await inflight; } finally { inflight=null; }
  }
  const paths={control:'/api/garage',config:'/api/nrf/config',carrier:'/api/nrf/carrier',reset:'/api/rf/reset',calibrate:'/api/rf/calibrate'};
  let writing=false;
  async function command(kind,body) {
    validateCommand(kind,body);
    if (writing) throw new HardwareError(409,'DEVICE_BUSY','A device request is still in progress');
    writing=true;
    try {
      const status=await poll();
      if (!status.online) throw new HardwareError(503,status.error?.code||'DEVICE_OFFLINE',status.error?.message||'ESP32 is offline');
      if(kind==='config'&&status.device.nrf.carrierActive)throw new HardwareError(409,'CARRIER_ACTIVE','Stop RF test before changing channel');
      const payload=kind==='config'?{channel:body.channel,power:body.power??status.device.nrf.power,rate:body.rate??status.device.nrf.dataRate}:body;
      await request(paths[kind],payload);
      record(kind==='control'?'remote_command':`${kind}_request`);
      // Confirmation always comes from GET /api/status; POST acceptance is not motion completion.
      if(inflight)await inflight;
      const result=await poll(true);
      if(kind==='carrier'){clearTimeout(burstTimer);if(body.enabled&&running)sampleCarrier(now()+body.durationMs+150);}
      return result;
    } finally { writing=false; }
  }
  function sampleCarrier(until){
    if(closed||now()>=until)return;
    burstTimer=setTimeout(async()=>{if(closed)return;const result=await poll(true);if(result.online&&result.device.nrf.carrierActive)sampleCarrier(until);},75);
    burstTimer.unref?.();
  }
  async function tick(){await poll();if(!closed){timer=setTimeout(tick,1000);timer.unref?.();}}
  return {poll,view,command,start(){running=true;closed=false;tick();},close(){running=false;closed=true;discoveryController?.abort();clearTimeout(timer);clearTimeout(burstTimer);}};
}

export function historyLimit(requested){
  const limit=requested===null||requested===undefined?180:Number(requested);
  if(!Number.isInteger(limit)||limit<0||limit>180)throw new HardwareError(400,'INVALID_REQUEST','History limit must be 0–180');
  return limit;
}
export function statusHistory(status,requested){
  const limit=historyLimit(requested);
  return {...status,history:limit?status.history.slice(-limit):[]};
}
