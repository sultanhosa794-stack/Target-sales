import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
let recovery;
try{recovery=await import("../lib/shiftRecovery.ts")}catch{
 const ts=(await import("typescript")).default;
 const src=fs.readFileSync(new URL("../lib/shiftRecovery.ts",import.meta.url),"utf8");
 const exports={};
 vm.runInNewContext(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports});
 recovery=exports;
}
const {finishCheckout,createCheckoutLock}=recovery;
function setup(states, endResult={status:"ended"}, opts={}){
 let date="2026-12-22",reads=0,positionCalls=0,endCalls=0;
 const d={day:date,currentDay:()=>date,read:async()=>{
  const state=states[reads++];if(state instanceof Error)throw state;
  return {work_date:date,shift_status:state};
 },position:async()=>{positionCalls++;if(opts.rollover)date="2026-12-23";return{latitude:24,longitude:39,accuracy:20}},
 end:async()=>{endCalls++;if(endResult instanceof Error)throw endResult;return endResult}};
 return{d,counts:()=>[reads,positionCalls,endCalls]};
}
let s=setup(["ended"]);assert.equal(await finishCheckout(s.d),"already_closed");assert.deepEqual(s.counts(),[1,0,0]);
s=setup(["open","open"]);assert.equal(await finishCheckout(s.d),"closed");assert.deepEqual(s.counts(),[2,1,1]);
s=setup(["open","ended"]);assert.equal(await finishCheckout(s.d),"already_closed");assert.deepEqual(s.counts(),[2,1,0]);
s=setup(["open","open","ended"],Error("HTTP 400: no_open_shift"));assert.equal(await finishCheckout(s.d),"already_closed");assert.deepEqual(s.counts(),[3,1,1]);
s=setup(["open","open","ended"],Error("network disconnected"));assert.equal(await finishCheckout(s.d),"already_closed");
s=setup(["open","open","open"],Error("HTTP 400: no_open_shift"));await assert.rejects(finishCheckout(s.d),/no_open_shift/);
s=setup(["open","open",Error("offline")],Error("network"));await assert.rejects(finishCheckout(s.d),/network/);
s=setup(["absent"]);await assert.rejects(finishCheckout(s.d),/لا يوجد/);assert.deepEqual(s.counts(),[1,0,0]);
s=setup(["not_started"]);await assert.rejects(finishCheckout(s.d),/لا يوجد/);assert.deepEqual(s.counts(),[1,0,0]);
s=setup(["open"],{status:"ended"},{rollover:true});await assert.rejects(finishCheckout(s.d),/تغيّر يوم العمل/);assert.deepEqual(s.counts(),[1,1,0]);
s=setup([Error("offline")]);await assert.rejects(finishCheckout(s.d),/offline/);assert.deepEqual(s.counts(),[1,0,0]);
const lock=createCheckoutLock();assert.equal(lock.tryAcquire(),true);assert.equal(lock.tryAcquire(),false);assert.equal(lock.isActive(),true);lock.release();assert.equal(lock.tryAcquire(),true);lock.release();
console.log("Shift checkout recovery: 12 cases passed");
