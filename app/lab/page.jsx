'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Settings, Info, Play, Square, RotateCcw } from 'lucide-react';
import dynamic from 'next/dynamic';
import {usePolling} from '../lib/use-polling';
import {requestJSON,recordId,stableValue} from '../lib/http';
import DashboardFrame from '../components/DashboardFrame';
import {useHardware} from '../lib/use-hardware';
import {freshDevice} from '../lib/device-state';
import {Button,Card,Badge,Dialog,Separator,Tooltip} from '../components/ui/primitives';
import {summarizeTrial,validTrial,comparableTrials} from './experiments';
import { Slider } from '../components/ui/slider';
import { POWERS, RATES, validConfig, validRecord, compareMeasurements, chartRows } from './measurements';


const chartLoading=()=> <div className="chart-loading" role="status">График ачаалж байна…</div>;
const LiveRFChart=dynamic(()=>import('../components/MeasurementCharts').then(m=>m.LiveRFChart),{ssr:false,loading:chartLoading});
const FrequencyChart=dynamic(()=>import('../components/MeasurementCharts').then(m=>m.FrequencyChart),{ssr:false,loading:chartLoading});
const ComparisonChart=dynamic(()=>import('../components/MeasurementCharts').then(m=>m.ComparisonChart),{ssr:false,loading:chartLoading});
const RFInfoDialog=dynamic(()=>import('../components/RFInfoDialog'),{ssr:false});

const KEY = 'smart-house-lab-v1';
const initialConfig = { channel: 76, power: 'LOW', dataRate: '250KBPS' };
const fmt = (n, unit = '', digits = 1) => Number.isFinite(n) ? `${n.toFixed(digits)}${unit}` : '—';
const signed = (n, unit) => Number.isFinite(n) ? `${n > 0 ? '+' : ''}${n.toFixed(2)} ${unit}` : '—';
const time = at => new Date(at).toLocaleString('mn-MN');
const sourceName = source => source === 'manual' ? 'Гараар оруулсан' : 'ESP32 хэмжилт';

function Metric({ label, value, note }) { return <div className="lab-metric"><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>; }


export default function Laboratory() {
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [infoOpen,setInfoOpen]=useState(false);
  const [trials,setTrials]=useState([]);
  const [trial,setTrial]=useState(null);
  const [condition,setCondition]=useState('');
  const [applyState,setApplyState]=useState('idle');
  const draftEdited=useRef(false);
  const {hardware,connection:hardwareConnection,command:hardwareCommand}=useHardware();
  const [commandBusy,setCommandBusy]=useState(false);
  const [previousConfig,setPreviousConfig]=useState(null);
  const [configAt,setConfigAt]=useState(null);
  const [duration,setDuration]=useState(1000);
  const [referenceMv,setReferenceMv]=useState('');
  const [referenceDbm,setReferenceDbm]=useState('');
  const [knownReference,setKnownReference]=useState(false);
  const reported=hardware.device;
  async function send(kind,body){setCommandBusy(true);try{const result=await hardwareCommand(kind,body);setMessage(result.online?'Хүсэлтийг хүлээн авлаа.':'Шинэ төлөв ирсэнгүй.');return result;}catch(e){setMessage(e.code==='CARRIER_ACTIVE'?'RF тестийг зогсоосны дараа channel өөрчилнө үү.':e.status===409?'Төхөөрөмж завгүй байна. Өмнөх үйлдэл дуусахыг хүлээнэ үү.':e.status===400?'Оруулсан утгаа шалгана уу.':e.code==='DEVICE_AUTH_FAILED'?'Төхөөрөмжийн түлхүүр таарахгүй байна.':'Хүсэлт амжилтгүй. ESP32 холболтоо шалгана уу.');return null;}finally{setCommandBusy(false);}}
  const [config, setConfig] = useState(initialConfig);
  const [manualRows, setManualRows] = useState([]);
  const [deviceRows, setDeviceRows] = useState([]);
  const [source, setSource] = useState('device');
  const [beforeId,setBeforeId]=useState('');
  const [afterId,setAfterId]=useState('');
  const live=source==='device'&&hardware.configured;
  const [snapshots,setSnapshots]=useState([]);
  const [baselines, setBaselines] = useState({ device: null, manual: null });
  const baseline = baselines[source];
  const [voltage, setVoltage] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [connection, setConnection] = useState('loading');
  const [ready, setReady] = useState(false);
  const pendingSave=useRef(null);
  const [lastSeen, setLastSeen] = useState(null);
  const [token, setToken] = useState('');

  useEffect(() => {
    if(new URLSearchParams(window.location.search).get('tab')==='settings')setSettingsOpen(true);
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      if (validConfig(saved.config)) setConfig(saved.config);
      if(Array.isArray(saved.trials))setTrials(saved.trials.filter(validTrial).slice(-60));
      if(typeof saved.condition==='string')setCondition(saved.condition.slice(0,100));
      if(Array.isArray(saved.snapshots))setSnapshots(saved.snapshots.filter(r=>validRecord(r)&&r.source==='device').slice(-120));
      if (Array.isArray(saved.rows)) setManualRows(saved.rows.filter(r => validRecord(r) && r.source === 'manual').slice(-120));
      if (saved.baselines) setBaselines(Object.fromEntries(['device','manual'].map(key => [key, Number.isFinite(saved.baselines[key]) && saved.baselines[key] >= 0 && saved.baselines[key] <= 3300 ? saved.baselines[key] : null])));
    } catch { setMessage('Хадгалсан өгөгдлийг уншиж чадсангүй.'); }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    let saved=false;
    const persist=()=>{
      if(saved)return;
      try {localStorage.setItem(KEY, JSON.stringify({config,rows:manualRows,snapshots,baselines,trials,condition}));saved=true;}
      catch {setMessage('Хэмжилт хадгалж чадсангүй. Browser-ийн хадгалах сангаа шалгана уу.');}
    };
    pendingSave.current=persist;
    const timer=setTimeout(persist,250);
    window.addEventListener('pagehide',persist);
    return()=>{clearTimeout(timer);window.removeEventListener('pagehide',persist);};
  }, [ready, config, manualRows, snapshots, baselines,trials,condition]);

  usePolling(async signal=>{
    try {
      const [device,rows]=await Promise.all([
        requestJSON('/api/devices/garage-esp32-01',{signal}),
        requestJSON('/api/devices/garage-esp32-01/measurements?limit=120',{signal})
      ]);
      if(signal.aborted)return true;
      const online=freshDevice(device);
      setConnection(online?'online':'offline');setLastSeen(device.lastSeen);
      const next=Array.isArray(rows)?rows.map(r=>({...r,source:'device'})).filter(validRecord).slice(0,120).reverse():[];
      setDeviceRows(previous=>stableValue(previous,next));return online;
    }catch(error){if(!signal.aborted)setConnection(error.status===401?'auth':'error');return false;}
  },{enabled:!hardware.configured&&hardwareConnection!=='loading',interval:2000,maxDelay:5000});

  useEffect(()=>()=>pendingSave.current?.(),[]);

  const liveRows=useMemo(()=>(hardware.history||[]).map((r,i)=>({id:`live-${r.at}-${i}`,at:r.at,averageMv:r.rawMv,source:'device',reportedRelativeDb:r.relativeDb,signalPercent:r.signalPercent,config:{channel:r.nrf.channel,power:POWERS[r.nrf.power],dataRate:r.nrf.dataRate}})).slice(-120),[hardware.history]);
  const rows = source === 'manual' ? manualRows : hardware.configured?liveRows:deviceRows;
  const latest = rows.at(-1);
  const reference = live?reported?.rf.baselineMv:baseline ?? rows[0]?.averageMv;
  const chart = useMemo(() => chartRows(rows, reference).map(r=>({...r,relativeDb:live?r.reportedRelativeDb:r.relativeDb})), [rows, reference,live]);
  const historyChart=useMemo(()=>live?chartRows(snapshots,null).map(r=>({...r,relativeDb:r.reportedRelativeDb??null})):chart,[live,snapshots,chart]);
  const updateConfig = (key, value) => {draftEdited.current=true;setApplyState('idle');setConfig(c => ({ ...c, [key]: value }));};

  function saveManual(e) {
    e.preventDefault();
    const averageMv = Number(voltage);
    if (voltage.trim() === '' || !Number.isFinite(averageMv) || averageMv < 0 || averageMv > 3300) { setMessage('0–3300 mV хооронд бодит хэмжсэн утгаа оруулна уу.'); return; }
    const row = { id: recordId(), at: new Date().toISOString(), averageMv, source: 'manual', config: { ...config }, note: note.trim().slice(0, 160) };
    setManualRows(r => [...r, row].slice(-120));
    setSource('manual'); setVoltage(''); setNote(''); setMessage('Хэмжилт хадгаллаа.');
  }
  function recordCurrent(){
    if(!hardware.online||!reported)return;
    const r=reported.rf,n=reported.nrf;
    const row={id:recordId(),at:hardware.lastSeen,averageMv:r.rawMv,reportedRelativeDb:r.relativeDb,signalPercent:r.signalPercent,source:'device',config:{channel:n.channel,power:POWERS[n.power],dataRate:n.dataRate},note:'V2 snapshot · detector output'};
    setSnapshots(s=>[...s,row].slice(-120));setMessage('Хэмжилт хадгаллаа.');
  }
  const comparisonRows=source==='manual'?manualRows:snapshots;
  const before=comparisonRows.find(row=>row.id===beforeId)||comparisonRows.at(-2);
  const after=comparisonRows.find(row=>row.id===afterId)||comparisonRows.at(-1);
  const difference=compareMeasurements(before,after);
  const confirmed=reported?.nrf;
  const carrier=hardware.online&&confirmed?.carrierActive===true;
  const dirty=!!confirmed&&(config.channel!==confirmed.channel||POWERS.indexOf(config.power)!==confirmed.power||config.dataRate!==confirmed.dataRate);
  const disabled=commandBusy||carrier||!!trial;
  const liveHistory=useMemo(()=>(hardware.history||[]).slice(-120).map(r=>({...r,time:new Date(r.at).toLocaleTimeString('mn-MN')})),[hardware.history]);
  const rf=reported?.rf;
  const matchingTrials=useMemo(()=>comparableTrials(trials,condition,confirmed?.power??1,confirmed?.dataRate??'250KBPS',duration),[trials,condition,confirmed?.power,confirmed?.dataRate,duration]);
  useEffect(()=>{if(confirmed&&!draftEdited.current)setConfig({channel:confirmed.channel,power:POWERS[confirmed.power],dataRate:confirmed.dataRate});},[confirmed?.channel,confirmed?.power,confirmed?.dataRate]);
  useEffect(()=>{if(applyState==='unconfirmed'&&!dirty&&hardware.online)setApplyState('success');},[applyState,dirty,hardware.online]);
  useEffect(()=>{
    if(!trial||trial.phase!=='collecting')return;
    if(!hardware.online){setTrial(null);setMessage('Тестийн үеэр холболт тасарлаа. Үр дүн хадгалаагүй.');return;}
    if(Date.parse(hardware.lastSeen)<=trial.startedAt||reported?.nrf.carrierActive)return;
    const result=summarizeTrial({...trial,history:hardware.history||[],endedAt:Date.parse(hardware.lastSeen),id:recordId()});
    setTrial(null);
    if(result){setTrials(rows=>[...rows,result].slice(-60));setMessage(`CH ${result.channel}: ${result.sampleCount} бодит дээж хадгаллаа.`);}
    else setMessage('Тестийн үед RF дээж ирсэнгүй. Үр дүн хадгалаагүй; 1000–2000 ms хугацаатай дахин оролдоно уу.');
  },[trial,hardware.lastSeen,hardware.online,hardware.history,reported?.nrf.carrierActive]);
  useEffect(()=>{if(!trial)return;const timer=setTimeout(()=>{setTrial(null);setMessage('Тестийн төгсгөл баталгаажаагүй. Stop RF Test товчоор зогсоож төлөвийг шалгана уу.');},trial.durationMs+6000);return()=>clearTimeout(timer);},[trial]);
  async function applyConfig(){
    if(!hardware.online||!confirmed||disabled)return;
    setApplyState('pending');setMessage('');
    const body={channel:config.channel};
    if(POWERS.indexOf(config.power)!==confirmed.power||config.dataRate!==confirmed.dataRate){body.power=POWERS.indexOf(config.power);body.rate=config.dataRate;}
    const previous=confirmed,result=await send('config',body);
    if(!result){setApplyState('error');return;}
    const actual=result.device?.nrf;
    if(result.online&&actual?.channel===config.channel&&actual.power===POWERS.indexOf(config.power)&&actual.dataRate===config.dataRate){setApplyState('success');setPreviousConfig(previous);setConfigAt(result.lastSeen);}
    else{setApplyState('unconfirmed');setMessage('Шинэ тохиргоо хараахан баталгаажаагүй.');}
  }
  async function startTest(){
    if(!hardware.online||!confirmed||!rf||disabled||dirty)return;
    if(!condition.trim()){setMessage('Харьцуулах нөхцөлөө тэмдэглэнэ үү. Жишээ: ижил зай, антенны байрлал.');return;}
    const next={startedAt:Date.parse(hardware.lastSeen),baselineMv:rf.baselineMv,channel:confirmed.channel,power:confirmed.power,rate:confirmed.dataRate,durationMs:duration,condition:condition.trim(),phase:'starting'};
    setTrial(next);const result=await send('carrier',{enabled:true,durationMs:duration});
    if(!result?.online){setTrial(null);return;}
    setTrial({...next,phase:'collecting'});
  }
  async function stopTest(){setTrial(null);await send('carrier',{enabled:false});}
  const labels={loading:'Шалгаж байна…',online:'ESP32 online',offline:hardware.discovering?'ESP32 хайж байна…':'ESP32 offline',unconfigured:'Төхөөрөмжийн түлхүүр тохируулаагүй',auth:'Нэвтрэх эрх буруу',error:'Сервер холболтгүй'};
  const activeConnection=hardware.configured?hardwareConnection:connection==='offline'&&hardwareConnection==='unconfigured'?'unconfigured':connection;
  const applyLabels={idle:dirty?'Хадгалаагүй':'Төхөөрөмжийн тохиргоо',pending:'Илгээж байна…',success:'Баталгаажсан',error:'Алдаа гарлаа',unconfirmed:'Баталгаажуулалт хүлээж байна'};
  return <DashboardFrame active="operation"><main className="operation-dashboard">
    <header className="page-title"><div><p className="section-kicker">NRF24 · AD8317</p><h1>Ажиллагаа</h1></div><div className="page-actions"><Badge className={hardware.online?'connected':''}><i/>{labels[activeConnection]}</Badge><Button variant="secondary" onClick={()=>setInfoOpen(true)}><Info size={16}/>RF хэмжилт</Button><Tooltip text="Холболт ба калибровк"><Button variant="ghost" aria-label="Тохиргоо" onClick={()=>setSettingsOpen(true)}><Settings size={19}/></Button></Tooltip></div></header>
    {message&&!settingsOpen&&<p className="operation-message" role="status">{message}</p>}
    <div className="operation-grid">
      <Card className="frequency-control">
        <div className="card-heading"><h2>Давтамж</h2><Badge>{applyLabels[applyState]}</Badge></div>
        <div className="frequency-preview"><span>CH {config.channel}</span><strong>{2400+config.channel}<small>MHz</small></strong></div>
        <Slider aria-label="nRF суваг" min={0} max={125} step={1} value={[config.channel]} disabled={disabled} onValueChange={value=>updateConfig('channel',value[0])}/>
        <div className="frequency-scale"><span>CH 0 · 2400 MHz</span><span>CH 125 · 2525 MHz</span></div>
        <div className="confirmed-config"><span>Төхөөрөмж дээр</span><strong>{hardware.online&&confirmed?`CH ${confirmed.channel} · ${confirmed.frequencyMHz} MHz`:'—'}</strong></div>
        <Button disabled={!hardware.online||!confirmed?.available||disabled||!dirty} onClick={applyConfig}>{applyState==='pending'?'Илгээж байна…':'Apply'}</Button>
        {carrier&&<p className="control-note">RF тест идэвхтэй. Channel өөрчлөхийн өмнө зогсооно уу.</p>}
        {!hardware.online&&<p className="control-note">ESP32 холболтгүй. Сонгосон утгыг илгээгээгүй.</p>}
        <details className="advanced-control"><summary>Чадал ба хурд</summary><label className="lab-field">Чадал<Slider aria-label="nRF чадал" min={0} max={3} step={1} value={[POWERS.indexOf(config.power)]} disabled={disabled} onValueChange={v=>updateConfig('power',POWERS[v[0]])}/><span>{config.power}</span></label><label className="lab-field">Хурд<select value={config.dataRate} disabled={disabled} onChange={e=>updateConfig('dataRate',e.target.value)}>{RATES.map(rate=><option key={rate}>{rate}</option>)}</select></label></details>
        <Separator/>
        <div className="card-heading"><h2>RF тест</h2><Badge className={carrier?'carrier-on':''}>{hardware.online?(carrier?'Carrier Active':'Carrier Inactive'):'Төлөв тодорхойгүй'}</Badge></div>
        <div className="test-fields"><label className="lab-field">Хугацаа<select value={duration} disabled={disabled} onChange={e=>setDuration(Number(e.target.value))}>{[100,500,1000,2000].map(ms=><option key={ms} value={ms}>{ms} ms</option>)}</select></label><label className="lab-field">Одоогийн channel<input value={hardware.online&&confirmed?`CH ${confirmed.channel}`:'—'} readOnly/></label></div>
        <label className="lab-field">Харьцуулах нөхцөл<input maxLength={100} list="trial-conditions" value={condition} disabled={disabled} onChange={e=>setCondition(e.target.value)} placeholder="Ижил зай, антенны байрлал…"/><datalist id="trial-conditions">{[...new Set(trials.map(r=>r.condition))].map(c=><option key={c} value={c}/>)}</datalist></label>
        <div className="test-actions"><Button disabled={!hardware.online||!confirmed?.available||disabled||dirty} onClick={startTest}><Play size={15}/>{trial?'Хэмжиж байна…':'Start RF Test'}</Button><Button variant="secondary" disabled={!hardware.online||commandBusy} onClick={stopTest}><Square size={14}/>Stop RF Test</Button></div>
        <p className="control-note">100–2000 ms. Тест автоматаар эхлэхгүй, давтагдахгүй.</p>
        {previousConfig&&<p className="control-note">CH {previousConfig.channel} → CH {confirmed?.channel} · {configAt?time(configAt):''}</p>}
      </Card>
      <Card className="rf-live-card">
        <div className="card-heading"><div><h2>RF график</h2><p>Орчны RF signal-ийн харьцангуй өөрчлөлтийн туршилтын хэмжилт</p></div><Badge>AD8317</Badge></div>
        <div className="operation-metrics"><Metric label="Одоогийн хүчдэл" value={hardware.online?fmt(rf?.rawMv,' mV'):'—'}/><Metric label="Baseline" value={hardware.online?fmt(rf?.baselineMv,' mV'):'—'}/><Metric label="Δ Voltage" value={hardware.online&&rf?signed(rf.rawMv-rf.baselineMv,'mV'):'—'}/><Metric label="Relative dB · тооцоо" value={hardware.online?signed(rf?.relativeDb,'dB'):'—'}/></div>
        <div className="graph-legend"><span className="legend-baseline">Baseline Voltage</span><span className="legend-voltage">Live RF Voltage</span><span className="legend-relative">Relative Signal Change</span></div>
        <div className="operation-live-chart" aria-label="Live RF график">{liveHistory.length?<LiveRFChart data={liveHistory}/>:<div className="lab-empty"><Activity/><strong>Хэмжилт хүлээж байна</strong><span>ESP32 холбогдоход бодит өгөгдөл харагдана.</span></div>}</div>
        {!hardware.online&&liveHistory.length>0&&<p className="control-note">Холболт тасарсан. Графикт өмнөх хэмжилтүүд харагдаж байна.</p>}
        <dl className="rf-readings"><div><dt>Peak voltage</dt><dd>{fmt(rf?.peakVoltage,' mV')}</dd></div><div><dt>Minimum voltage</dt><dd>{fmt(rf?.minimumVoltage,' mV')}</dd></div><div><dt>Peak relative dB</dt><dd>{fmt(rf?.peakRelativeDb,' dB')}</dd></div><div><dt>Signal индекс</dt><dd>{hardware.online&&rf?`${rf.signalPercent}% · ${rf.detected?'Өөрчлөлт илэрсэн':'Өөрчлөлт илрээгүй'}`:'—'}</dd></div><div><dt>Estimated dBm</dt><dd>{rf?.calibrated?`${fmt(rf.estimatedDbm,' dBm')} · тооцоо`:'Калибровкгүй'}</dd></div></dl>
        <div className="rf-card-footer"><span>AD8317 нь дохионы эх үүсвэрийг ялгахгүй.</span><Button variant="secondary" disabled={!hardware.online||commandBusy||carrier||!!trial} onClick={()=>send('reset',{})}><RotateCcw size={14}/>Baseline шинэчлэх</Button></div>
      </Card>
    </div>
    <Card className="frequency-comparison">
      <div className="card-heading"><div><h2>Давтамжийн харьцуулалт</h2><p>Ижил тэмдэглэл, power, rate, хугацаатай тестүүдийг харьцуулна.</p></div><Badge>{matchingTrials.length} хэмжилт</Badge></div>
      {matchingTrials.length?<><div className="comparison-legend"><span>Суурь хүчдэл</span><span>Тестийн хүчдэл</span></div><div className="frequency-chart"><FrequencyChart data={matchingTrials}/></div><div className="lab-table-wrap"><table className="frequency-table"><thead><tr><th>Channel</th><th>MHz</th><th>Baseline mV</th><th>Test mV</th><th>Δ mV</th><th>Relative dB</th><th>Дээж</th></tr></thead><tbody>{matchingTrials.map(row=><tr key={row.id}><td>CH {row.channel}</td><td>{row.frequencyMHz}</td><td>{fmt(row.baselineMv)}</td><td>{fmt(row.testMv)}</td><td>{signed(row.deltaMv,'')}</td><td>{signed(row.relativeDb,'')}</td><td>{row.sampleCount}</td></tr>)}</tbody></table></div></>:<div className="comparison-empty">Нөхцөлөө тэмдэглээд Apply → Start RF Test дарааллаар хэмжинэ. Бодит дээж ирсэн тест энд хадгалагдана.</div>}
      <details className="advanced-control"><summary>Хадгалсан тестүүд ({trials.length})</summary><div className="lab-table-wrap"><table className="frequency-table"><thead><tr><th>Огноо</th><th>Нөхцөл</th><th>Channel</th><th>Power / Rate</th><th>mV</th></tr></thead><tbody>{[...trials].reverse().map(row=><tr key={row.id}><td>{time(row.at)}</td><td>{row.condition}</td><td>{row.channel}</td><td>{POWERS[row.power]} / {row.rate}</td><td>{fmt(row.testMv)}</td></tr>)}</tbody></table></div></details>
    </Card>
    <details className="ui-card manual-section"><summary>Гараар оруулах ба өмнөх хэмжилтүүд</summary>
      <div className="lab-source"><Button variant={source==='device'?'primary':'secondary'} onClick={()=>setSource('device')}>ESP32 хэмжилт</Button><Button variant={source==='manual'?'primary':'secondary'} onClick={()=>setSource('manual')}>Гараар оруулах</Button></div>
      <p className="control-note">Гараар оруулсан утгыг RF тестийн бодит үр дүнд тооцохгүй.</p>
      <form className="manual-form" onSubmit={saveManual}><label className="lab-field">Хүчдэл (mV)<input required type="number" inputMode="decimal" min="0" max="3300" step="any" value={voltage} onChange={e=>setVoltage(e.target.value)}/></label><label className="lab-field">Тэмдэглэл<input maxLength={160} value={note} onChange={e=>setNote(e.target.value)}/></label><Button>Хэмжилт хадгалах</Button></form>
      {hardware.online&&<Button variant="secondary" onClick={recordCurrent}>Одоогийн хэмжилт хадгалах</Button>}
      <div className="legacy-comparison"><div className="test-fields">{[['Өмнөх хэмжилт',before,setBeforeId],['Дараах хэмжилт',after,setAfterId]].map(([label,row,setId])=><label key={label} className="lab-field">{label}<select value={row?.id||''} disabled={!comparisonRows.length} onChange={event=>setId(event.target.value)}>{!comparisonRows.length&&<option value="">Хэмжилт алга</option>}{comparisonRows.map(record=><option key={record.id} value={record.id}>{time(record.at)} · {record.averageMv} mV</option>)}</select></label>)}</div>{difference&&<><p className="control-note">{sourceName(source)} · Δ {signed(difference.voltageMv,'mV')} · {signed(difference.relativeDb,'dB')} (тооцоо)</p><div className="frequency-chart"><ComparisonChart before={before} after={after}/></div></>}{source==='manual'&&manualRows.length>0&&<Button variant="secondary" onClick={()=>setBaselines(value=>({...value,manual:manualRows.at(-1).averageMv}))}>Сүүлийн утгыг суурь болгох</Button>}</div>
      <div className="lab-table-wrap"><table className="frequency-table"><thead><tr><th>Огноо</th><th>mV</th><th>Тооцоолсон dB</th><th>Эх үүсвэр</th></tr></thead><tbody>{[...historyChart].reverse().map(row=><tr key={row.id}><td>{time(row.at)}</td><td>{fmt(row.averageMv)}</td><td>{signed(row.relativeDb,'')}</td><td>{sourceName(row.source)}</td></tr>)}</tbody></table></div>
    </details>
    {infoOpen&&<RFInfoDialog open={infoOpen} onOpenChange={setInfoOpen}/>}
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen} title="Тохиргоо" description="Холболт ба RF калибровк">
      {message&&<p className="operation-message" role="status">{message}</p>}<dl className="compact-details"><div><dt>ESP32 IP</dt><dd>{reported?.wifi.ip||'—'}</dd></div><div><dt>Сүүлд мэдээлсэн</dt><dd>{hardware.lastSeen?time(hardware.lastSeen):'—'}</dd></div></dl>
      <form className="manual-form" onSubmit={e=>{e.preventDefault();try{localStorage.setItem('garageToken',token);setToken('');setMessage('Түлхүүр хадгаллаа.');}catch{setMessage('Түлхүүр хадгалж чадсангүй.');}}}><label className="lab-field">Хэрэглэгчийн түлхүүр<input required type="password" value={token} onChange={e=>setToken(e.target.value)} autoComplete="off"/></label><Button>Хадгалах</Button></form>
      <Separator/><h3>Reference калибровк</h3><p className="control-note">Мэдэгдсэн reference хэмжилт шаардлагатай. dBm нь ойролцоо тооцоо хэвээр байна.</p>
      <form className="manual-form" onSubmit={e=>{e.preventDefault();if(knownReference)send('calibrate',{referenceMv:Number(referenceMv),referenceDbm:Number(referenceDbm)});}}><label className="lab-field">Reference mV<input required type="number" min="0" max="3300" step="any" value={referenceMv} onChange={e=>setReferenceMv(e.target.value)}/></label><label className="lab-field">Reference dBm<input required type="number" min="-120" max="10" step="any" value={referenceDbm} onChange={e=>setReferenceDbm(e.target.value)}/></label><label className="reference-confirm"><input type="checkbox" checked={knownReference} onChange={e=>setKnownReference(e.target.checked)}/>Бодит reference хэмжилттэй</label><Button disabled={!hardware.online||commandBusy||!knownReference||carrier||!!trial}>Калибровк хийх</Button></form>
    </Dialog>
  </main></DashboardFrame>;
}
