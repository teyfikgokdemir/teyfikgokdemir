// Cansu report scheduling only. No collection, consent or provider changes.
export const AUTO_REFRESH_MS=30*60*1000;
export const MANUAL_REFRESH_MS=60*1000;
export function createRefreshGate({run,visible,now=Date.now,onBusy=()=>{},onSkipped=()=>{}}){
 let lastStarted=-Infinity,inFlight=null;
 function trigger(kind='auto'){
  if(!visible()){onSkipped('hidden');return null;}
  if(inFlight){onSkipped('busy');return inFlight;}
  const elapsed=now()-lastStarted;
  const minimum=kind==='manual'?MANUAL_REFRESH_MS:AUTO_REFRESH_MS;
  if(elapsed>=0&&elapsed<minimum){onSkipped('cooldown');return null;}
  lastStarted=now();onBusy(true);
  inFlight=Promise.resolve().then(run).finally(()=>{inFlight=null;onBusy(false);});
  return inFlight;
 }
 return {trigger};
}
