// One request at a time. Pausing/unmounting aborts work and removes pending timers.
export function createPoller(task,{interval=1000,maxDelay=10000,setTimer=setTimeout,clearTimer=clearTimeout}={}) {
  let active=false,running=false,controller=null,timer=null,failures=0;
  async function tick(){
    timer=null;
    if(!active||running)return;
    running=true;controller=new AbortController();
    let ok=false;
    try{ok=await task(controller.signal)!==false;}catch{}
    finally{
      const aborted=controller.signal.aborted;
      controller=null;running=false;
      if(active){
        failures=ok?0:Math.min(failures+1,4);
        timer=setTimer(tick,aborted?0:Math.min(maxDelay,interval*2**failures));
      }
    }
  }
  return {
    resume(){if(active)return;active=true;failures=0;tick();},
    pause(){active=false;clearTimer(timer);timer=null;controller?.abort();},
    refresh(){clearTimer(timer);timer=null;failures=0;if(active&&!running)tick();}
  };
}
