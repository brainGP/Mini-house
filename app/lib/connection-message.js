export function connectionMessage(hardware,connection,online=false){
  if(online)return {label:'ESP32 online',detail:'Холбогдсон.'};
  if(connection==='auth')return {label:'Нэвтрэх эрх буруу',detail:'Хэрэглэгчийн түлхүүрээ шалгана уу.'};
  if(connection==='error')return {label:'Сервер холболтгүй',detail:'Серверээ асаана уу.'};
  if(connection==='loading')return {label:'Холболт шалгаж байна…',detail:'Түр хүлээнэ үү.'};
  if(!hardware.configured)return {label:'ESP32 тохируулаагүй',detail:'Серверт төхөөрөмжийн түлхүүрээ тохируулна уу.'};
  if(hardware.error?.code==='NETWORK_PERMISSION_DENIED')return {label:'Сүлжээний эрх хориглогдсон',detail:'Серверийн локал сүлжээний эрхийг шалгана уу.'};
  if(hardware.error?.code==='DEVICE_AUTH_FAILED')return {label:'Төхөөрөмжийн түлхүүр буруу',detail:'Төхөөрөмжийн түлхүүрээ шалгана уу.'};
  if(hardware.discovering)return {label:'ESP32 хайж байна…',detail:'Ижил Wi-Fi сүлжээнд автоматаар холбогдож байна.'};
  if(hardware.error?.code==='DEVICE_TIMEOUT')return {label:'ESP32 хариу өгөхгүй байна',detail:'ESP32-ээ асааж, ижил Wi-Fi сүлжээнд холбоно уу. Автоматаар дахин холбогдоно.'};
  return {label:'ESP32 холболтгүй',detail:'ESP32-ээ асааж, ижил Wi-Fi сүлжээнд холбоно уу. Автоматаар дахин холбогдоно.'};
}
