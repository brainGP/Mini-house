import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
// Synthetic API fixtures only. This script never contacts a physical ESP32.
const origin=process.env.LAB_TEST_URL||'http://127.0.0.1:3000';
const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH}:{})});
const errors=[];
try{
 for(const viewport of [{width:320,height:568},{width:390,height:844},{width:768,height:1024},{width:1024,height:768},{width:1280,height:720},{width:1600,height:1000}]){
  const page=await browser.newPage({viewport});page.on('pageerror',e=>errors.push(e.message));
  let online=true,denied=false,failConfig=false,activeUntil=0;
  const writes=[],history=[];
  const device={device:'SMART_HOUSE_V2',wifi:{connected:true,ip:'192.0.2.10',rssi:-52},garage:{mode:'AUTO',status:'CLOSED',doorOpen:false,moving:false,stopped:false,distanceCm:34,servo1Deg:0,servo2Deg:90,progress:100},rf:{rawMv:1500,baselineMv:1600,relativeDb:2.5,signalPercent:12,detected:true,peakVoltage:1650,minimumVoltage:1450,peakRelativeDb:3,calibrated:false,estimatedDbm:null},nrf:{available:true,channel:76,frequencyMHz:2476,power:1,dataRate:'250KBPS',carrierActive:false}};
  await page.route('**/api/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(denied)return route.fulfill({status:401,json:{error:'Authentication required'}});
   if(!path.startsWith('/api/garage/'))return route.fulfill({json:[]});
   if(route.request().method()==='POST'){
    const body=route.request().postDataJSON();writes.push({path,body});
    if(path.endsWith('/control')){device.garage.mode=body.action==='auto'?'AUTO':'MANUAL';}
    if(path.endsWith('/nrf/config')){
     if(failConfig)return route.fulfill({status:409,json:{error:'Rejected',code:'DEVICE_REJECTED'}});
     device.nrf={...device.nrf,channel:body.channel,frequencyMHz:2400+body.channel,...('power'in body?{power:body.power,dataRate:body.rate}:{})};
    }
    if(path.endsWith('/nrf/carrier'))activeUntil=body.enabled?Date.now()+body.durationMs:0;
   }
   device.nrf.carrierActive=Date.now()<activeUntil;
   const at=new Date().toISOString();if(online){history.push({at,...device.rf,nrf:{...device.nrf}});if(history.length>180)history.shift();}
   return route.fulfill({json:{configured:true,online,lastSeen:at,error:online?null:{code:'DEVICE_UNREACHABLE'},device,history:[...history],events:[]}});
  });
  await page.goto(origin);
  const nav=page.getByRole('navigation',{name:'Үндсэн навигаци'});
  assert.equal(await nav.getByRole('link').count(),2,'exactly two primary tabs');
  await page.getByText('ESP32 online',{exact:true}).waitFor();
  assert.equal(writes.length,0,'no automatic garage/RF commands');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Home horizontal fit');
  if(viewport.width>=1024)assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight>innerHeight+2),false,'Home fits desktop viewport');
  await page.getByRole('button',{name:'Нээх',exact:true}).click();
  assert.equal(writes.at(-1).body.action,'open');
  await page.getByRole('button',{name:'AUTO / MANUAL горим солих'}).filter({hasText:'MANUAL'}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'OPEN',exact:true}).count(),0,'POST does not invent an OPEN report');
  await page.screenshot({path:`/private/tmp/smart-house-two-tabs-${viewport.width}-home.png`,fullPage:true});
  await nav.getByRole('link',{name:'Ажиллагаа',exact:true}).click();
  await page.getByRole('heading',{name:'Ажиллагаа',exact:true}).waitFor();
  assert.equal(await nav.getByRole('link').count(),2);
  assert.equal(await page.getByRole('button',{name:/CSV|Download/}).count(),0,'no CSV feature');
  const slider=page.getByRole('slider',{name:'nRF суваг'});await slider.focus();await page.keyboard.press('End');
  assert.equal(await slider.getAttribute('aria-valuenow'),'125');
  assert.match(await page.locator('.confirmed-config').innerText(),/CH 76/,'preview does not update confirmed channel');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.getByText('Баталгаажсан',{exact:true}).waitFor();
  assert.deepEqual(writes.at(-1).body,{channel:125});
  assert.match(await page.locator('.confirmed-config').innerText(),/2525 MHz/);
  failConfig=true;await slider.focus();await page.keyboard.press('Home');await page.getByRole('button',{name:'Apply',exact:true}).click();
  await page.getByText('Алдаа гарлаа',{exact:true}).waitFor();assert.match(await page.locator('.confirmed-config').innerText(),/CH 125/);
  failConfig=false;await page.getByRole('button',{name:'Apply',exact:true}).click();await page.getByText('Баталгаажсан',{exact:true}).waitFor();
  await page.getByRole('textbox',{name:'Харьцуулах нөхцөл'}).fill('10 cm fixed antenna');
  await page.getByRole('button',{name:'Start RF Test',exact:true}).click();
  await page.getByText('Carrier Active',{exact:true}).waitFor();
  assert.equal(await slider.getAttribute('aria-disabled'),'true','channel locked during carrier');
  await page.getByText(/бодит дээж хадгаллаа/).waitFor({timeout:12000});
  assert.equal(await page.locator('.frequency-comparison tbody').first().locator('tr').count(),1);
  assert.equal(device.nrf.carrierActive,false);
  await page.getByRole('button',{name:'RF хэмжилт',exact:true}).click();
  const dialog=page.getByRole('dialog');await dialog.waitFor();
  await dialog.getByText(/эмнэлгийн болон мэргэжлийн RF exposure/).waitFor();
  assert.equal(await dialog.getByRole('link',{name:/WHO —/}).count(),2);
  assert.equal(await dialog.getByRole('link',{name:/ICNIRP —/}).count(),1);
  assert.equal(await dialog.getByRole('img').count(),1);
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  online=false;await page.getByText('ESP32 offline',{exact:true}).waitFor({timeout:12000});
  assert.equal(await page.getByRole('button',{name:'Start RF Test',exact:true}).isDisabled(),true);
  denied=true;await page.getByText('Нэвтрэх эрх буруу',{exact:true}).waitFor({timeout:16000});
  denied=false;online=true;await page.getByText('ESP32 online',{exact:true}).waitFor({timeout:16000});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Operation horizontal fit');
  await page.screenshot({path:`/private/tmp/smart-house-two-tabs-${viewport.width}-operation.png`,fullPage:true});
  await page.close();
 }
 assert.deepEqual(errors,[]);console.log('PASS: two-tab responsive layouts, Garage request/state, channel preview/apply/error, timed RF capture, dialog/sources, offline/auth/reconnect. Mocked API only.');
}finally{await browser.close();}
