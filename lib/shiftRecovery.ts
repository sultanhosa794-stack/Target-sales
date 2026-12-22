// Resolve checkout against the current business day's server state.
// Never infer a completed shift from an HTTP status or error text alone.
export type ShiftState="open"|"ended"|"absent"|"not_started"|null|undefined;
export type CheckoutPosition={latitude:number;longitude:number;accuracy:number|null};
export type CheckoutState={shift_status?:string|null;work_date?:string|null};
type CheckoutDeps={
 day:string;
 currentDay:()=>string;
 read:()=>Promise<CheckoutState>;
 position:()=>Promise<CheckoutPosition>;
 end:(pos:CheckoutPosition)=>Promise<{status?:string}|null>;
};
export function createCheckoutLock(){
 let active=false;
 return {tryAcquire(){if(active)return false;active=true;return true},release(){active=false},isActive(){return active}};
}
export async function finishCheckout(d:CheckoutDeps):Promise<"closed"|"already_closed">{
 const ensureDay=()=>{if(d.currentDay()!==d.day)throw new Error("تغيّر يوم العمل. حدّث الشاشة وحاول مرة أخرى.")};
 const verified=async()=>{ensureDay();const row=await d.read();ensureDay();if(row.work_date&&row.work_date!==d.day)throw new Error("تعذر التحقق من شفت اليوم.");return row.shift_status};
 const initial=await verified();
 if(initial==="ended")return "already_closed";
 if(initial!=="open")throw new Error("لا يوجد شفت مفتوح اليوم.");
 const pos=await d.position();
 ensureDay();
 // The shift could have been closed elsewhere while GPS was being obtained.
 const beforeEnd=await verified();
 if(beforeEnd==="ended")return "already_closed";
 if(beforeEnd!=="open")throw new Error("تغيرت حالة الشفت. حدّث الشاشة وحاول مرة أخرى.");
 try{
  const result=await d.end(pos);
  ensureDay();
  if(result?.status==="ended")return "closed";
  throw new Error("لم يؤكد الخادم إنهاء الشفت.");
 }catch(error){
  // A server commit can succeed even if its response is lost. Re-read the
  // same authenticated employee/day rather than retrying the mutation.
  ensureDay();
  if(await verified().catch(()=>null)==="ended"){ensureDay();return "already_closed"}
  throw error;
 }
}
