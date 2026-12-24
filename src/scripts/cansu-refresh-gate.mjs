// All global report refreshes require an explicit manual click.
export const MANUAL_REFRESH_MS=60*1000;
export function createRefreshGate({run,visible,now=Date.now,onBusy=()=>{},onSkipped=()=>{}}){
 let lastManual=-Infinity,inFlight=null;
 function trigger(kind='manual'){
  if(kind!=='manual'){onSkipped('manual_only');return null;}
  if(!visible()){onSkipped('hidden');return null;}
  if(inFlight){onSkipped('busy');return inFlight;}
  const elapsed=now()-lastManual;
  if(elapsed>=0&&elapsed<MANUAL_REFRESH_MS){onSkipped('cooldown');return null;}
  lastManual=now();
  onBusy(true);
  inFlight=Promise.resolve().then(()=>run(kind)).finally(()=>{inFlight=null;onBusy(false);});
  return inFlight;
 }
 return {trigger};
}
