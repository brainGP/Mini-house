'use client';
import {useEffect,useRef} from 'react';
import {createPoller} from './polling';
export function usePolling(task,{enabled=true,interval=1000,maxDelay=10000}={}) {
  const latest=useRef(task);latest.current=task;
  useEffect(()=>{
    if(!enabled)return;
    const poller=createPoller(signal=>latest.current(signal),{interval,maxDelay});
    const update=()=>{if(document.visibilityState==='hidden'||navigator.onLine===false)poller.pause();else poller.resume();};
    const refresh=()=>{update();poller.refresh();};
    document.addEventListener('visibilitychange',update);window.addEventListener('online',refresh);window.addEventListener('offline',update);window.addEventListener('focus',refresh);
    update();
    return()=>{poller.pause();document.removeEventListener('visibilitychange',update);window.removeEventListener('online',refresh);window.removeEventListener('offline',update);window.removeEventListener('focus',refresh);};
  },[enabled,interval,maxDelay]);
}
