'use client';
import {useEffect,useState} from 'react';
export function useWideScreen(){
  const [wide,setWide]=useState(false);
  useEffect(()=>{
    const media=window.matchMedia('(min-width: 768px)');
    const update=()=>setWide(media.matches);update();
    if(media.addEventListener){media.addEventListener('change',update);return()=>media.removeEventListener('change',update);}
    media.addListener(update);return()=>media.removeListener(update);
  },[]);
  return wide;
}
