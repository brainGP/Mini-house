import fs from 'node:fs';
import os from 'node:os';
import {createHardwareService} from '../server/hardware.js';
import {discoverDevice} from '../server/discovery.js';
if(fs.existsSync('.env'))process.loadEnvFile('.env');
const addresses=Object.values(os.networkInterfaces()).flat().filter(i=>i.family==='IPv4'&&!i.internal).map(i=>i.address);
console.log('Computer LAN addresses:',addresses.join(', ')||'unavailable');
const target=process.argv[2]||process.env.ESP32_URL||'';
const url=target?new URL(target):null;
if(url&&(addresses.includes(url.hostname)||['localhost','127.0.0.1','::1'].includes(url.hostname))){console.error('This is the computer address, not the ESP32 address. No device request was sent.');process.exit(2);}
const service=createHardwareService({url:target,key:process.env.ESP32_API_KEY,discover:process.argv[2]||process.env.ESP32_AUTO_DISCOVER==='false'?null:discoverDevice});
let result=await service.poll(true);
if(result.discovering){
  console.log('Automatically searching this computer’s local Wi-Fi for ESP32…');
  while(service.view().discovering)await new Promise(resolve=>setTimeout(resolve,100));
  result=await service.poll(true);
}
service.close();
console.log(JSON.stringify({target:result.device?.wifi.ip||url?.origin||'auto',configured:result.configured,online:result.online,lastSeen:result.lastSeen,error:result.error,device:result.device},null,2));
process.exitCode=result.online?0:1;
