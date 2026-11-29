// Compatible with browsers that do not implement AbortSignal.any/timeout.
export async function requestJSON(path, {timeoutMs=5000,signal,...options}={}) {
  const controller=new AbortController();
  const abort=()=>controller.abort();
  if(signal?.aborted)controller.abort();
  else signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,timeoutMs);
  try {
    let token='garage-demo-token-change-me';
    try{token=globalThis.localStorage?.getItem('garageToken')||token;}catch{}
    const response=await fetch(path,{...options,cache:'no-store',signal:controller.signal,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',...options.headers}});
    let body;
    try{body=await response.json();}catch{throw new Error('Backend returned an invalid response');}
    if(!response.ok){const error=new Error(body.error||`Request failed (${response.status})`);error.status=response.status;if(body.code)error.code=body.code;throw error;}
    return body;
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
let fallbackId=0;
export function recordId(cryptoSource=globalThis.crypto) {
  if(typeof cryptoSource?.randomUUID==='function')return cryptoSource.randomUUID();
  if(typeof cryptoSource?.getRandomValues==='function')return Array.from(cryptoSource.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  // Record identifiers only, never credentials or authentication tokens.
  return `record-${Date.now().toString(36)}-${(++fallbackId).toString(36)}`;
}
export function stableValue(previous,next){return JSON.stringify(previous)===JSON.stringify(next)?previous:next;}
