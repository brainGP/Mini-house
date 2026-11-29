import fs from 'node:fs';
import os from 'node:os';
import {createHardwareService} from '../server/hardware.js';
if(fs.existsSync('.env'))process.loadEnvFile('.env');
const addresses=Object.values(os.networkInterfaces()).flat().filter(i=>i.family==='IPv4'&&!i.internal).map(i=>i.address);
console.log('Computer LAN addresses:',addresses.join(', ')||'unavailable');
const target=process.argv[2]||process.env.ESP32_URL;
if(!target){console.error('ESP32_URL is missing. Set the ESP32 IP printed by Serial Monitor (115200 baud) in .env.');process.exit(2);}
const url=new URL(target);
if(addresses.includes(url.hostname)||['localhost','127.0.0.1','::1'].includes(url.hostname)){console.error('This is the computer address, not the ESP32 address. No device request was sent.');process.exit(2);}
const service=createHardwareService({url:target,key:process.env.ESP32_API_KEY});
const result=await service.poll(true);
console.log(JSON.stringify({target:url.origin,configured:result.configured,online:result.online,lastSeen:result.lastSeen,error:result.error,device:result.device},null,2));
process.exitCode=result.online?0:1;
