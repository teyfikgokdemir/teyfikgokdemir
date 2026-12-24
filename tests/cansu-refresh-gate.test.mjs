import test from 'node:test';
import assert from 'node:assert/strict';
import {MANUAL_REFRESH_MS,createRefreshGate} from '../src/scripts/cansu-refresh-gate.mjs';
test('initial load, timers and visibility cannot refresh reports',async()=>{
 let time=0,visible=true,calls=[];
 const gate=createRefreshGate({run:async kind=>calls.push(kind),visible:()=>visible,now:()=>time});
 assert.equal(gate.trigger('initial'),null);assert.deepEqual(calls,[]);
 time+=3600000;assert.equal(gate.trigger('auto'),null);assert.equal(gate.trigger('initial'),null);
 visible=false;assert.equal(gate.trigger('manual'),null);
 visible=true;await gate.trigger('manual');assert.deepEqual(calls,['manual']);
 time+=86400000;assert.equal(gate.trigger('auto'),null);assert.deepEqual(calls,['manual']);
});
test('manual refresh cooldown and single flight',async()=>{
 let time=0, calls=0, resolve,busy=[];
 const gate=createRefreshGate({run:()=>{calls++;return new Promise(r=>resolve=r);},visible:()=>true,now:()=>time,onBusy:v=>busy.push(v)});
 const one=gate.trigger('manual');assert.equal(gate.trigger('manual'),one);await Promise.resolve();assert.equal(calls,1);resolve();await one;
 time+=MANUAL_REFRESH_MS-1;assert.equal(gate.trigger('manual'),null);
 time++;const three=gate.trigger('manual');await Promise.resolve();assert.equal(calls,2);resolve();await three;
 assert.equal(gate.trigger('auto'),null);assert.deepEqual(busy,[true,false,true,false]);
});
test('a failed manual report clears the lock without retry spam',async()=>{
 let time=0,calls=0;
 const gate=createRefreshGate({run:async()=>{calls++;if(calls===1)throw Error('fixture');},visible:()=>true,now:()=>time});
 await assert.rejects(gate.trigger('manual'),/fixture/);assert.equal(gate.trigger('manual'),null);
 time=MANUAL_REFRESH_MS;await gate.trigger('manual');assert.equal(calls,2);
});
