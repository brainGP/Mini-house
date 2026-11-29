'use client';
import {useCallback,useRef,useState} from 'react';
import {requestJSON,stableValue} from './http';
import {usePolling} from './use-polling';
export function useHardware({historyLimit=120}={}) {
  const [hardware,setHardware]=useState({configured:false,online:false,lastSeen:null,device:null,history:[]});
  const [connection,setConnection]=useState('loading');
  const version=useRef(0),writing=useRef(false);
  const apply=useCallback(body=>{setHardware(previous=>stableValue(previous,body));setConnection(body.online?'online':body.configured?'offline':'unconfigured');},[]);
  const refresh=useCallback(async(signal)=>{
    if(writing.current)return true;
    const generation=version.current;
    try {
      const body=await requestJSON(`/api/garage/status?history=${historyLimit}`,{signal});
      if(signal?.aborted||generation!==version.current)return true;
      apply(body);return body;
    }catch(error){
      if(!signal?.aborted&&generation===version.current){setConnection(error.status===401?'auth':'error');setHardware(h=>h.online?{...h,online:false}:h);}
      return false;
    }
  },[apply,historyLimit]);
  usePolling(async signal=>{
    const result=await refresh(signal);
    // Unconfigured devices need no one-second refresh; focus/network changes retry immediately.
    return result===true||!!result&&result.configured;
  });
  const command=useCallback(async(kind,body)=>{
    const paths={control:'control',config:'nrf/config',carrier:'nrf/carrier',reset:'rf/reset',calibrate:'rf/calibrate'};
    if(!paths[kind])throw new Error('Unsupported device request');
    if(writing.current)throw new Error('A device request is still in progress');
    writing.current=true;version.current++;
    try{
      const data=await requestJSON(`/api/garage/${paths[kind]}?history=${historyLimit}`,{method:'POST',body:JSON.stringify(body),timeoutMs:6000});
      apply(data);return data;
    }finally{writing.current=false;version.current++;}
  },[apply,historyLimit]);
  return {hardware,connection,refresh,command};
}
