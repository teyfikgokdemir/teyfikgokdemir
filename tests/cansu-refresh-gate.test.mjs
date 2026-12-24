import test from 'node:test';
import assert from 'node:assert/strict';
import {AUTO_REFRESH_MS,MANUAL_REFRESH_MS,createRefreshGate} from '../src/scripts/cansu-refresh-gate.mjs';
test('hidden tab does not start or catch up repeatedly; visible 30min auto cadence',async()=>{
 let time=0, visible=false, calls=0, statuses=[];
 const gate=createRefreshGate({run:async()=>calls++,visible:()=>visible,now:()=>time,onSkipped:r=>statuses.push(r)});
 assert.equal(gate.trigger('auto'),null);
 assert.equal(gate.trigger('manual'),null);
 visible=true;await gate.trigger();assert.equal(calls,1);
 time+=AUTO_REFRESH_MS-1;assert.equal(gate.trigger(),null);
 visible=false;time+=1;assert.equal(gate.trigger(),null);
 visible=true;await gate.trigger();assert.equal(calls,2);
 assert.equal(gate.trigger(),null);assert.ok(statuses.includes('hidden'));
});
test('manual refresh cooldown and single flight',async()=>{
 let time=0, calls=0, resolve, busy=[];
 const gate=createRefreshGate({run:()=>{calls++;return new Promise(r=>resolve=r);},visible:()=>true,now:()=>time,onBusy:v=>busy.push(v)});
 const one=gate.trigger();assert.equal(gate.trigger('manual'),one);
 await Promise.resolve();assert.equal(calls,1);resolve();await one;
 time+=MANUAL_REFRESH_MS-1;assert.equal(gate.trigger('manual'),null);
 time++;const two=gate.trigger('manual');await Promise.resolve();assert.equal(calls,2);resolve();await two;
 assert.equal(gate.trigger('auto'),null);assert.deepEqual(busy,[true,false,true,false]);
});
test('a failed report clears the in-flight lock, but does not trigger retry spam',async()=>{
 let time=0, calls=0;
 const gate=createRefreshGate({run:async()=>{calls++;if(calls===1)throw Error('fixture');},visible:()=>true,now:()=>time});
 await assert.rejects(gate.trigger('auto'),/fixture/);assert.equal(gate.trigger('manual'),null);
 time=MANUAL_REFRESH_MS;await gate.trigger('manual');assert.equal(calls,2);
});
