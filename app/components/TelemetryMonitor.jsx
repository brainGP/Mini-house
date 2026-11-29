'use client';
import Link from 'next/link';
import {Activity,ArrowUpRight,Wifi,Clock3,ChevronRight} from 'lucide-react';
import {useMemo} from 'react';
import {connectionMessage} from '../lib/connection-message';
import dynamic from 'next/dynamic';
const CompactRFChart=dynamic(()=>import('./MeasurementCharts').then(m=>m.CompactRFChart),{ssr:false,loading:()=> <div className="chart-loading">График ачаалж байна…</div>});
const value=(n,u='')=>Number.isFinite(n)?`${n.toFixed(1)}${u}`:'—';
const timestamp=at=>at?new Date(at).toLocaleString('mn-MN'):'Хүлээж байна';
export default function TelemetryMonitor({device,online,hardware,events,connection}) {
  const rf=device.rf;
  const samples=hardware.history||[];
  const points=useMemo(()=>samples.map(r=>({...r,time:new Date(r.at).toLocaleTimeString('mn-MN')})),[samples]);
  const eventLabels={connected:'Төхөөрөмж холбогдсон',stopped:'Зогссон гэж мэдээлсэн',config_request:'nRF тохиргооны хүсэлт',carrier_request:'Carrier тестийн хүсэлт',reset_request:'RF суурь шинэчлэх хүсэлт',calibrate_request:'Reference calibration хүсэлт',wifi_disconnected:'Төхөөрөмж салсан',opening:'Нээж эхэлсэн',opened:'Нээлттэй гэж мэдээлсэн',closing:'Хааж эхэлсэн',closed:'Хаалттай гэж мэдээлсэн',vehicle_detected:'Ойр зүйл илрүүлсэн',vehicle_left:'Мэдрэгчийн бүс чөлөөлөгдсөн',remote_command:'Удирдлагын хүсэлт',mode_command:'Горим солих хүсэлт'};
  return <aside className="desktop-monitor">
    <article className="monitor-card monitor-rf"><div className="monitor-title"><div><span className="monitor-icon"><Activity size={18}/></span><h2>RF хэмжилт</h2></div><Link href="/lab?tab=rf" aria-label="RF хэмжилт нээх"><ArrowUpRight size={18}/></Link></div><div className="monitor-reading"><strong>{online?value(rf?.rawMv):'—'}<small>mV</small></strong><span>{online&&rf?'AD8317':'Хэмжилт хүлээж байна'}</span></div><div className="monitor-chart">{points.length?<CompactRFChart data={points}/>:<div className="monitor-chart-empty"><Activity size={28}/><span>ESP32 холбогдоход график эхэлнэ</span></div>}</div><div className="monitor-mini-stats"><div><span>Суурь</span><strong>{online?value(rf?.baselineMv,' mV'):'—'}</strong></div><div><span>RF өөрчлөлт · тооцоо</span><strong>{online?value(rf?.relativeDb,' dB'):'—'}</strong></div><div><span>Signal · индекс</span><strong>{online?value(rf?.signalPercent,' %'):'—'}</strong></div></div></article>
    <article className="monitor-card"><div className="monitor-title"><div><span className="monitor-icon"><Wifi size={18}/></span><h2>Төхөөрөмж</h2></div><span className={`connection-pill ${online?'online':''}`}><i/>{online?'Online':'Offline'}</span></div><dl className="monitor-details"><div><dt>Төхөөрөмж</dt><dd>{hardware.configured?'Smart House V2':'ESP32 · хүлээж байна'}</dd></div><div><dt>Сүүлд мэдээлсэн</dt><dd>{timestamp(device.lastSeen)}</dd></div><div><dt>Wi-Fi дохио</dt><dd>{online?value(device.rssi,' dBm'):'—'}</dd></div><div><dt>Servo 1 / Servo 2</dt><dd>{online?`${value(device.servo1Deg,'°')} / ${value(device.servo2Deg,'°')}`:'—'}</dd></div></dl>{(!online||hardware.error)&&<p className="monitor-diagnostic">{connectionMessage(hardware,connection,online).detail}</p>}<Link href="/lab?tab=settings" className="monitor-link">Тохиргоо <ChevronRight size={14}/></Link></article>
    <article className="monitor-card"><div className="monitor-title"><div><span className="monitor-icon"><Clock3 size={18}/></span><h2>Сүүлийн үйл явдал</h2></div></div><ul className="monitor-events">{events.length?events.slice(0,3).map(e=><li key={e.id}><i/><div>{eventLabels[e.type]||e.type}<small>{timestamp(e.at)}</small></div></li>):<li className="empty-event">Бүртгэгдсэн үйл явдал алга</li>}</ul></article>
  </aside>;
}
