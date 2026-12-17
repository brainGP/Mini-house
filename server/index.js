import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { createHardwareService,statusHistory,historyLimit } from './hardware.js';
import { discoverDevice } from './discovery.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localEnv=path.join(root,'.env');
if(fs.existsSync(localEnv)) process.loadEnvFile(localEnv);
const hardware=createHardwareService({url:process.env.ESP32_URL,key:process.env.ESP32_API_KEY,discover:process.env.ESP32_AUTO_DISCOVER==='false'?null:discoverDevice});
hardware.start();
const stateFile = path.join(root, 'data', 'state.json');
const port = Number(process.env.PORT || 8080);
const userToken = process.env.USER_TOKEN || 'garage-demo-token-change-me';
const deviceToken = process.env.DEVICE_TOKEN || 'garage-device-token-change-me';
const DEVICE = 'garage-esp32-01';
const COMMAND_TTL = 15_000;
const rate = new Map();
const clients = new Set();
const init = { device: { id: DEVICE, name: 'Garage ESP32', online: false, status: 'OFFLINE', mode: 'AUTO', distanceCm: null, vehicleDetected: false, thresholdCm: 30, releaseCm: 35, closeDelaySec: 3, servoAngle: null, rssi: null, firmware: '1.0.0', lastSeen: null, updatedAt: null }, events: [], commands: [], measurements: [], daily: {}, settings: { notifications: true, theme: 'dark' } };
fs.mkdirSync(path.dirname(stateFile), { recursive: true });
let db = fs.existsSync(stateFile) ? { ...init, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) } : init;
function persist() { fs.writeFileSync(stateFile, JSON.stringify(db, null, 2)); }
function publish(type, data) { const out = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(out); }
function event(type, detail = {}) { const e = { id: crypto.randomUUID(), type, at: new Date().toISOString(), ...detail }; db.events.unshift(e); db.events = db.events.slice(0, 500); persist(); publish('event', e); }
function json(res, code, body) { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': 'same-origin' }); res.end(JSON.stringify(body)); }
function readBody(req) { return new Promise((resolve, reject) => { let s = ''; req.on('data', c => { s += c; if (s.length > 16000) reject(new Error('body too large')); }); req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch { reject(new Error('invalid JSON')); } }); req.on('error', reject); }); }
function auth(req, kind) { const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,''); const expected=kind==='device'?deviceToken:userToken; return !!token && Buffer.byteLength(token)===Buffer.byteLength(expected) && crypto.timingSafeEqual(Buffer.from(token),Buffer.from(expected)); }
function listLimit(url,max){const raw=url.searchParams.get('limit');const n=raw===null?max:Number(raw);if(!Number.isInteger(n)||n<1||n>max){const error=new Error('Invalid list limit');error.status=400;throw error;}return n;}
function cleanDevice() { const { token, ...safe } = db.device; return safe; }
function pathSafe(urlPath) { const target = path.resolve(root, `.${decodeURIComponent(urlPath)}`); return target.startsWith(root + path.sep) ? target : null; }
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS', 'access-control-allow-headers': 'Authorization,Content-Type' }); return res.end(); }
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); const p = url.pathname;
  try {
    if (p.startsWith('/api/')) {
      const isDevice = p === '/api/device/telemetry' || p === '/api/device/ack' || p === '/api/device/poll' || p === '/api/device/measurements';
      if (!auth(req, isDevice ? 'device' : 'user')) return json(res, 401, { error: 'Authentication required' });
      if (req.method === 'GET' && p === '/api/garage/status') {const limit=historyLimit(url.searchParams.get('history'));return json(res,200,statusHistory(await hardware.poll(),limit));}
      const hardwareRoutes={'/api/garage/control':'control','/api/garage/nrf/config':'config','/api/garage/nrf/carrier':'carrier','/api/garage/rf/reset':'reset','/api/garage/rf/calibrate':'calibrate'};
      if(req.method==='POST' && hardwareRoutes[p]) {
        const limit=historyLimit(url.searchParams.get('history'));
        const body=await readBody(req);
        const isStop=p==='/api/garage/control' && body?.action==='stop';
        const address=req.socket.remoteAddress;
        const bucket=(rate.get(address)||[]).filter(t=>Date.now()-t<60000);
        if(bucket.length>=40 && !isStop) return json(res,429,{error:'Too many device commands'});
        if(!isStop)bucket.push(Date.now());rate.set(address,bucket);
        return json(res,200,statusHistory(await hardware.command(hardwareRoutes[p],body),limit));
      }
      if (req.method === 'GET' && p === '/api/stream') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' }); res.write(`event: snapshot\ndata: ${JSON.stringify({ device: cleanDevice(), events: db.events.slice(0, 40), commands: db.commands.slice(0, 30) })}\n\n`); clients.add(res); req.on('close', () => clients.delete(res)); return; }
      if (req.method === 'GET' && p === '/api/devices') return json(res, 200, [cleanDevice()]);
      if (req.method === 'GET' && p === `/api/devices/${DEVICE}`) return json(res, 200, cleanDevice());
      if (req.method === 'GET' && p === `/api/devices/${DEVICE}/telemetry`) return json(res, 200, db.device);
      if (req.method === 'GET' && p === `/api/devices/${DEVICE}/events`) return json(res, 200, db.events.slice(0,listLimit(url,500)));
      if (req.method === 'GET' && p === `/api/devices/${DEVICE}/commands`) return json(res, 200, db.commands.slice(0, 30));
      if (req.method === 'GET' && p === `/api/devices/${DEVICE}/measurements`) return json(res, 200, (db.measurements || []).slice(0,listLimit(url,500)));
      if (req.method === 'GET' && p === `/api/devices/${DEVICE}/analytics`) return json(res, 200, { daily: db.daily, events: db.events });
      if (req.method === 'POST' && p === '/api/device/poll') { db.device.online = true; db.device.lastSeen = new Date().toISOString(); const pending = db.commands.find(c => c.status === 'pending' && Date.now() < Date.parse(c.expiresAt)); return json(res, 200, pending || { id: '', action: 'none' }); }
      if (req.method === 'POST' && p === '/api/device/telemetry') {
        const b = await readBody(req); const allowed = ['status','mode','distanceCm','vehicleDetected','thresholdCm','releaseCm','closeDelaySec','servoAngle','rssi','firmware'];
        for (const k of allowed) if (k in b) db.device[k] = b[k];
        db.device.online = true; db.device.lastSeen = new Date().toISOString(); db.device.updatedAt = db.device.lastSeen;
        if (!['OPEN','CLOSED','OPENING','CLOSING','WAITING','ERROR'].includes(db.device.status)) return json(res, 400, { error: 'Invalid device status' });
        if (b.status && b.status !== db.device._lastStatus) {
          const transitions = { OPENING: 'opening', OPEN: 'opened', CLOSING: 'closing', CLOSED: 'closed', WAITING: 'waiting' };
          if (transitions[b.status]) event(transitions[b.status]);
          if (b.status === 'OPEN') { const day = new Date().toISOString().slice(0,10); db.daily[day] = (db.daily[day] || 0) + 1; }
        }
        if (b.vehicleDetected !== db.device._lastDetected) event(b.vehicleDetected ? 'vehicle_detected' : 'vehicle_left');
        db.device._lastStatus = b.status ?? db.device._lastStatus; db.device._lastDetected = b.vehicleDetected ?? db.device._lastDetected; persist(); publish('telemetry', cleanDevice()); return json(res, 202, { ok: true });
      }
      if (req.method === 'POST' && p === '/api/device/ack') { const b = await readBody(req); const c = db.commands.find(x => x.id === b.id); if (!c) return json(res, 404, { error: 'Unknown command' }); const transitions = { pending: ['accepted','rejected','failed'], accepted: ['completed','rejected','failed'] }; if (!transitions[c.status]?.includes(b.status)) return json(res, 409, { error: 'Invalid command state transition' }); c.status = b.status; c.reason = String(b.reason || '').slice(0,160); c.ackAt = new Date().toISOString(); persist(); publish('command', c); if (b.status === 'rejected') event('command_rejected', { reason: c.reason }); return json(res, 200, { ok: true }); }
      if (req.method === 'POST' && p === '/api/device/measurements') {
        const b = await readBody(req);
        if (typeof b.commandId !== 'string' || !Number.isInteger(b.durationMs) || b.durationMs !== 5000 || !Number.isInteger(b.sampleCount) || b.sampleCount < 1 || b.sampleCount > 1000 || !Number.isInteger(b.averageMv) || b.averageMv < 0 || b.averageMv > 3300 || !Number.isInteger(b.minimumMv) || !Number.isInteger(b.maximumMv) || b.minimumMv < 0 || b.maximumMv > 3300 || b.minimumMv > b.averageMv || b.averageMv > b.maximumMv) return json(res, 400, { error: 'Invalid RF measurement data' });
        const existing = (db.measurements || []).find(x => x.id === b.commandId);
        if (existing) return json(res, 200, existing);
        const previous = (db.measurements || [])[0];
        const m = { id: b.commandId, at: new Date().toISOString(), durationMs: b.durationMs, sampleCount: b.sampleCount, averageMv: b.averageMv, minimumMv: b.minimumMv, maximumMv: b.maximumMv, relativeDb: previous ? Number(((previous.averageMv - b.averageMv) / 22).toFixed(2)) : null, slopeMvPerDb: -22, frequencyMeasured: false };
        db.measurements = [m, ...(db.measurements || []).filter(x => x.id !== m.id)].slice(0, 500); persist(); publish('measurement', m); return json(res, 201, m);
      }
      if (req.method === 'POST' && p === `/api/devices/${DEVICE}/commands`) {
        const now = Date.now(); const bucket = (rate.get(req.socket.remoteAddress) || []).filter(t => now - t < 60_000); if (bucket.length >= 8) return json(res, 429, { error: 'Too many commands. Please wait a moment.' }); bucket.push(now); rate.set(req.socket.remoteAddress, bucket);
        const b = await readBody(req); if (!['open','close','mode','measure'].includes(b.action)) return json(res, 400, { error: 'Unsupported command' });
        if (!db.device.online || !db.device.lastSeen || now - Date.parse(db.device.lastSeen) > 5000) return json(res, 503, { error: 'Garage is offline. No command was sent.' });
        if (b.action === 'measure' && (db.device.status !== 'CLOSED' || db.device.mode !== 'MANUAL')) return json(res, 409, { error: 'Close the door and switch to Manual mode before measuring.' });
        if (b.action === 'mode' && !['AUTO','MANUAL'].includes(b.mode)) return json(res, 400, { error: 'Invalid mode' });
        if (db.commands.some(c => c.status === 'pending' || c.status === 'accepted')) return json(res, 409, { error: 'Another command is still pending.' });
        const c = { id: crypto.randomUUID(), action: b.action, mode: b.mode, status: 'pending', createdAt: new Date().toISOString(), expiresAt: new Date(now + COMMAND_TTL).toISOString() }; db.commands.unshift(c); db.commands = db.commands.slice(0,100); persist(); event(b.action === 'mode' ? 'mode_command' : 'remote_command', { action: b.action }); publish('command', c); return json(res, 202, c);
      }
      if (req.method === 'PATCH' && p === `/api/devices/${DEVICE}/settings`) { const b = await readBody(req); if (('thresholdCm' in b && (!Number.isFinite(b.thresholdCm) || b.thresholdCm < 10 || b.thresholdCm > 100)) || ('closeDelaySec' in b && (!Number.isInteger(b.closeDelaySec) || b.closeDelaySec < 3 || b.closeDelaySec > 60))) return json(res,400,{error:'Threshold must be 10–100 cm and delay 3–60 seconds.'}); const c = { id:crypto.randomUUID(), action:'settings', settings:b, status:'pending', createdAt:new Date().toISOString(), expiresAt:new Date(Date.now()+COMMAND_TTL).toISOString() }; db.commands.unshift(c); persist(); publish('command',c); return json(res,202,c); }
      return json(res,404,{error:'Not found'});
    }
    const target = pathSafe(p === '/' ? '/public/index.html' : p.startsWith('/public/') ? p : `/public${p}`); if (!target || !fs.existsSync(target) || fs.statSync(target).isDirectory()) return json(res,404,{error:'Not found'}); const ext = path.extname(target); res.writeHead(200,{'content-type':({'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml'}[ext] || 'application/octet-stream'),'cache-control':'no-cache'}); fs.createReadStream(target).pipe(res);
  } catch(e) { json(res,e.status||400,{error:e.status?e.message:'Invalid request',...(e.code?{code:e.code}:{})}); }
});
setInterval(() => { if (db.device.online && Date.now() - Date.parse(db.device.lastSeen || 0) > 5000) { db.device.online = false; persist(); event('wifi_disconnected'); publish('device', cleanDevice()); } for (const c of db.commands) if (c.status === 'pending' && Date.now() > Date.parse(c.expiresAt)) { c.status = 'failed'; c.reason = 'Command expired before device acknowledgement'; persist(); publish('command', c); } }, 1000).unref();
server.on('error',error=>{
  hardware.close();
  console.error(error.code==='EADDRINUSE'?`[API] ${port} порт ашиглагдаж байна. Өмнөх серверийг давхар асаах шаардлагагүй.`:`[API] Сервер эхэлсэнгүй (${error.code||'UNKNOWN'}).`);
  process.exitCode=1;
});
server.listen(port, () => console.log(`Smart Garage listening on http://localhost:${port}`));
