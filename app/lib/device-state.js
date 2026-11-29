export function freshDevice(device, now=Date.now()) {
  const lastSeen=Date.parse(device?.lastSeen),updated=Date.parse(device?.updatedAt);
  return !!device?.online && Number.isFinite(lastSeen) && Number.isFinite(updated) && now-lastSeen>=0 && now-lastSeen<6000 && now-updated>=0 && now-updated<6000;
}
export function hardwareDevice(status) {
  const d=status?.device,g=d?.garage;
  return { id:'garage-esp32-01',name:'Smart House V2',online:!!status?.online,status:g?.status||'OFFLINE',mode:g?.mode||'AUTO',distanceCm:g?.distanceCm>0?g.distanceCm:null,vehicleDetected:g?.distanceCm>0&&g.distanceCm<=20,servoAngle:Number.isFinite(g?.servo1Deg)?g.servo1Deg*2:null,servo1Deg:g?.servo1Deg,servo2Deg:g?.servo2Deg,progress:g?.progress,rssi:d?.wifi.rssi,lastSeen:status?.lastSeen,updatedAt:status?.lastSeen,firmware:'SMART_HOUSE_V2',rf:d?.rf,nrf:d?.nrf };
}
