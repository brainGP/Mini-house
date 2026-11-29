'use client';

import { useCallback, useEffect, useState } from 'react';
import House from './components/House';
import DashboardFrame from './components/DashboardFrame';
import {Button,Card,Badge} from './components/ui/primitives';
import {usePolling} from './lib/use-polling';
import {requestJSON,stableValue} from './lib/http';
import {useHardware} from './lib/use-hardware';
import {freshDevice,hardwareDevice} from './lib/device-state';
import {connectionMessage} from './lib/connection-message';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Radio } from 'lucide-react';

const DEVICE_ID='garage-esp32-01';
const initial={online:false,status:'OFFLINE',mode:'AUTO',distanceCm:null,vehicleDetected:false,thresholdCm:30,rssi:null,lastSeen:null};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function mnReason(reason=''){
  const r=reason.toLowerCase();
  if(r.includes('manual'))return 'Хэмжилт эсвэл удирдлагад Manual горимд шилжинэ үү.';
  if(r.includes('close the garage')||r.includes('door must be closed'))return 'Хэмжихийн өмнө хаалгыг бүрэн хаана уу.';
  if(r.includes('vehicle detected')||r.includes('object detected'))return 'Зай мэдрэгч саад илрүүллээ. Саадыг холдуулаад дахин оролдоно уу.';
  if(r.includes('offline'))return 'ESP32 холболтгүй байна. Холболтоо шалгана уу.';
  if(r.includes('pending'))return 'Өмнөх үйлдэл дуусахыг хүлээнэ үү.';
  if(r.includes('expired')||r.includes('acknowledgement'))return 'Төхөөрөмжөөс хариу ирсэнгүй. Төлөвийг шалгаад дахин оролдоно уу.';
  if(r.includes('settings'))return 'Тохиргоог төхөөрөмж хүлээн авсангүй.';
  return reason;
}

export default function GaragePage(){
  const [legacyDevice,setDevice]=useState(initial);
  const {hardware,connection,command:hardwareCommand}=useHardware({historyLimit:0});
  const device=hardware.configured?hardwareDevice(hardware):legacyDevice;
  const [events,setEvents]=useState([]);
  const [view,setView]=useState('measure');
  const [measurements,setMeasurements]=useState([]);
  const [busy,setBusy]=useState(false);
  const [pendingAction,setPendingAction]=useState('');
  const [accepted,setAccepted]=useState(false);
  const [startedAt,setStartedAt]=useState(0);
  const [progress,setProgress]=useState(0);
  const [message,setMessage]=useState('');

  const api=requestJSON;
  const refresh=useCallback(async(signal)=>{
    try{
      const [d,ev,rows]=await Promise.all([
        requestJSON(`/api/devices/${DEVICE_ID}`,{signal}),
        requestJSON(`/api/devices/${DEVICE_ID}/events?limit=3`,{signal}),
        requestJSON(`/api/devices/${DEVICE_ID}/measurements?limit=1`,{signal})
      ]);
      if(signal?.aborted)return true;
      setDevice(previous=>stableValue(previous,d));setEvents(previous=>stableValue(previous,Array.isArray(ev)?ev:[]));
      setMeasurements(previous=>stableValue(previous,Array.isArray(rows)?rows:[]));
      return freshDevice(d);
    }catch{if(!signal?.aborted)setDevice(d=>d.online?{...d,online:false}:d);return false;}
  },[]);
  usePolling(refresh,{enabled:!hardware.configured&&connection!=='loading',interval:1500,maxDelay:5000});
  useEffect(()=>{if(!startedAt)return;const tick=()=>setProgress(Math.min(100,((Date.now()-startedAt)/5000)*100));tick();const t=setInterval(tick,100);return()=>clearInterval(t);},[startedAt]);

  const online=hardware.configured?hardware.online:freshDevice(device);
  const connectionInfo=connectionMessage(hardware,connection,online);
  const isClosed=device.status==='CLOSED';
  const isOpen=device.status==='OPEN'||device.status==='WAITING';
  const moving=device.status==='OPENING'||device.status==='CLOSING';
  const distanceValid=online&&Number.isFinite(device.distanceCm)&&device.distanceCm>0;

  async function runCommand(action,extra={}){
    if(busy)return;
    setBusy(true);setPendingAction(action);setAccepted(false);setStartedAt(0);setProgress(0);setMessage('');
    if(hardware.configured){
      try{await hardwareCommand('control',{action:action==='mode'?(extra.mode==='AUTO'?'auto':'manual'):action});setMessage('Хүсэлтийг хүлээн авлаа.');}
      catch(error){setMessage(error.message);}
      finally{setBusy(false);setPendingAction('');}
      return;
    }
    let measureStart=0;
    try{
      const c=await api(`/api/devices/${DEVICE_ID}/commands`,{method:'POST',body:JSON.stringify({action,...extra})});
      const deadline=Date.now()+25000;
      while(Date.now()<deadline){
        await pause(500);
        const list=await api(`/api/devices/${DEVICE_ID}/commands`);
        const result=list.find(x=>x.id===c.id);
        if(result?.status==='accepted'){
          setAccepted(true);
          if(action==='measure'&&!measureStart){measureStart=Date.now();setStartedAt(measureStart);}
        }
        if(result&&['completed','rejected','failed'].includes(result.status)){
          if(result.status!=='completed'){
            setMessage(mnReason(result.reason)||'Төхөөрөмж командыг гүйцэтгэсэнгүй.');
          }else if(action==='measure'){
            const rows=await api(`/api/devices/${DEVICE_ID}/measurements`);
            setMeasurements(rows);
            if(rows.length){setView('analysis');setMessage('');}
            else setMessage('Хэмжилт хадгалагдсангүй. Дахин оролдоно уу.');
          }else setMessage('Төхөөрөмж үйлдлийг баталгаажууллаа.');
          refresh();setBusy(false);setPendingAction('');setStartedAt(0);return;
        }
      }
      setMessage('Төхөөрөмжөөс баталгаажуулалт ирсэнгүй.');
    }catch(error){setMessage(mnReason(error.message));}
    setBusy(false);setPendingAction('');setStartedAt(0);
  }

  function switchMode(){runCommand('mode',{mode:device.mode==='AUTO'?'MANUAL':'AUTO'});}
  const latest=measurements[0];
  const primaryLabel=busy?(pendingAction==='measure'?(accepted?`Хэмжиж байна · ${(progress/20).toFixed(1)} / 5 сек`:'Хэмжилтийг эхлүүлж байна…'):pendingAction==='mode'?(accepted?'Горим сольж байна…':'Горим солих хүсэлт…'):accepted?(pendingAction==='close'?'Хааж байна…':'Нээж байна…'):'Команд илгээж байна…'):'5 секунд хэмжих';
  const measureDisabled=!online||busy||(!hardware.configured&&(device.mode!=='MANUAL'||!isClosed||moving));
  const doorAction=isClosed?'open':'close';
  const doorLabel=busy&&pendingAction===doorAction?(accepted?(doorAction==='close'?'Хааж байна…':'Нээж байна…'):'Хүсэлт илгээж байна…'):(doorAction==='close'?'Хаалгыг хаах':'Хаалгыг нээх');
  const doorStatus=!online?'Холболтгүй':device.status==='STOPPED'?'Зогссон':moving?(device.status==='OPENING'?'Нээж байна':'Хааж байна'):isClosed?'Хаалттай':isOpen?'Нээлттэй':online?'Төлөв тодорхойгүй':'Холболтгүй';

  if(view==='analysis'&&latest)return <DashboardFrame><main className="rf-screen analysis-screen">
    <header className="rf-header"><button className="back-button" onClick={()=>setView('measure')} aria-label="Буцах"><ArrowLeft/></button><div className="rf-brand"><span className="rf-logo"><Radio/></span><span>SmartHouse</span></div><span className="header-spacer"/></header>
    <section className="analysis-content" aria-labelledby="analysis-title">
      <p className="mn-eyebrow">ХЭМЖИЛТИЙН ҮР ДҮН</p><h1 id="analysis-title">RF түвшний ажиглалт</h1>
      <article className="result-card"><div className="result-main"><span>5 секундийн дундаж гаралт</span><strong>{latest.averageMv}<small> mV</small></strong></div><div className="result-meta"><span>Хамгийн бага <b>{latest.minimumMv} mV</b></span><span>Хамгийн их <b>{latest.maximumMv} mV</b></span><span>Дээж <b>{latest.sampleCount}</b></span></div>{latest.relativeDb!==null&&<div className={`relative-change ${latest.relativeDb>0?'up':latest.relativeDb<0?'down':''}`}><span>Өмнөх хэмжилттэй харьцуулсан RF түвшний өөрчлөлт<small>+ бол өссөн, − бол буурсан (ойролцоо)</small></span><b>{latest.relativeDb>0?'+':''}{latest.relativeDb} dB</b></div>}{latest.relativeDb===null&&<p className="baseline-note">Энэ нь эхний хэмжилт. Дараагийн хэмжилтийг харьцуулалтын суурь болгон ашиглана.</p>}<small className="measure-time">{new Date(latest.at).toLocaleString('mn-MN')} · GPIO34</small></article>
      <details className="explain-card measurement-help"><summary>Хэмжилтийн тухай</summary><p>mV нь AD8317 мэдрэгчийн гаралтын хүчдэл. Харьцангуй dB нь өмнөх хэмжилттэй харьцуулсан ойролцоо тооцоо. Калибровкгүй үед dBm болон эрүүл мэндийн эрсдэлийг энэ хэмжилтээр тогтоохгүй.</p></details>
    </section><button className="again-button" onClick={()=>setView('measure')}>Дахин хэмжих <ArrowRight/></button>
  </main></DashboardFrame>;

  const rf=hardware.device?.rf;
  return <DashboardFrame active="home"><main className={`home-dashboard ${!online&&connection!=='loading'?'has-notice':''}`}>
    <header className="page-title"><div><p className="section-kicker">SMART HOUSE</p><h1>Home</h1></div><Badge className={online?'connected':''}><i/>{connectionInfo.label}</Badge></header>
    {!online&&connection!=='loading'&&<div className="home-connection-note" role="status">{connectionInfo.detail}</div>}
    <section className="home-garage" aria-label="Гаражийн удирдлага">
      <div className="garage-topline"><div><span>Гараж</span><h2>{online?device.status:'OFFLINE'}</h2></div><button className={`mode-control ${device.mode==='MANUAL'?'manual':''}`} onClick={switchMode} disabled={!online||busy} aria-label="AUTO / MANUAL горим солих"><i/>{online?device.mode:'—'}</button></div>
      <House device={device} online={online}/>
      <div className="home-door-progress"><span>{moving?'Хөдөлгөөний явц':'Servo төлөв'}</span><strong>{moving&&Number.isFinite(device.progress)?`${device.progress.toFixed(0)}%`:online&&Number.isFinite(device.servo1Deg)?`${device.servo1Deg.toFixed(0)}° / ${device.servo2Deg.toFixed(0)}°`:online&&Number.isFinite(device.servoAngle)?`${device.servoAngle.toFixed(0)}°`:'—'}</strong>{moving&&<progress value={device.progress||0} max="100"/>}</div>
      {hardware.configured?<div className="home-garage-actions"><Button onClick={()=>runCommand('open')} disabled={!online||busy}>Нээх</Button><Button variant="secondary" onClick={()=>runCommand('stop')} disabled={!online||busy}>Зогсоох</Button><Button onClick={()=>runCommand('close')} disabled={!online||busy}>Хаах</Button></div>:<Button disabled={!online||busy||moving} onClick={()=>runCommand(doorAction)}>{doorLabel}</Button>}
      {busy&&<p className="home-command-state" role="status">Хүсэлт илгээж байна…</p>}
      {message&&<p className="home-command-state" role="status">{message}</p>}
    </section>
    <div className="home-info">
      <Card className="home-sensors"><div className="card-heading"><h2>Мэдрэгч</h2><Badge>HC-SR04</Badge></div><div className="home-distance"><strong>{distanceValid?device.distanceCm.toFixed(1):'—'}</strong><span>см</span></div><div className="home-servo-grid"><div><span>Servo 1</span><strong>{online&&Number.isFinite(device.servo1Deg)?`${device.servo1Deg.toFixed(0)}°`:online&&Number.isFinite(device.servoAngle)?`${device.servoAngle.toFixed(0)}°`:'—'}</strong></div><div><span>Servo 2</span><strong>{online&&Number.isFinite(device.servo2Deg)?`${device.servo2Deg.toFixed(0)}°`:'—'}</strong></div></div>{online&&device.vehicleDetected&&<p className="sensor-note">Ойр зүйл илэрсэн</p>}</Card>
      <Card className="home-device"><div className="card-heading"><h2>Холболт</h2><Badge className={online?'connected':''}>{online?'Online':'Offline'}</Badge></div><dl className="compact-details"><div><dt>ESP32</dt><dd>{online?'Холбогдсон':'Холболтгүй'}</dd></div><div><dt>Wi-Fi</dt><dd>{online?'Холбогдсон':'Тодорхойгүй'}</dd></div><div><dt>IP хаяг</dt><dd>{hardware.device?.wifi.ip||'—'}</dd></div><div><dt>Wi-Fi дохио</dt><dd>{online&&Number.isFinite(device.rssi)?`${device.rssi} dBm`:'—'}</dd></div></dl></Card>
      <Card className="home-rf"><div className="card-heading"><h2>RF мэдрэгч</h2><Badge>AD8317</Badge></div><div className="home-rf-reading"><strong>{online&&rf?rf.rawMv.toFixed(1):!hardware.configured&&latest?latest.averageMv:'—'}</strong><span>mV</span></div><p>{online&&rf?(rf.detected?'RF өөрчлөлт илэрсэн':'Өөрчлөлт илрээгүй'):!hardware.configured&&latest?`Сүүлд хэмжсэн · ${new Date(latest.at).toLocaleString('mn-MN')}`:'Хэмжилт хүлээж байна'}</p><div className="home-rf-actions"><Link className="ui-button secondary" href="/lab">Ажиллагаа <ArrowRight size={15}/></Link>{!hardware.configured&&<Button disabled={measureDisabled} onClick={()=>runCommand('measure')}>{busy?primaryLabel:'5 секунд хэмжих'}</Button>}</div></Card>
    </div>
  </main></DashboardFrame>;
}
