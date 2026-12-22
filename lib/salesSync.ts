import {AppState} from "react-native";
import {api,businessDate,getStoredProfile} from "./backend";
import {clearSalesDraft,getSalesDraft,SalesDraft} from "./salesDrafts";
import {canRetryDraft} from "./smartRules";
let inFlight:{key:string;promise:Promise<any>}|null=null;
let syncInFlight:Promise<void>|null=null;
let lastStatus:{key:string;at:number}|null=null;
let oldCache:{key:string;drafts:SalesDraft[]}|null=null;
export async function submitSavedSales(employeeId:string,draft:SalesDraft){
 const key=employeeId+":"+draft.requestId;
 if(inFlight){if(inFlight.key!==key)throw new Error("توجد عملية مزامنة أخرى؛ أعد المحاولة.");return inFlight.promise}
 const promise=(async()=>{
  if((await getStoredProfile())?.id!==employeeId||!canRetryDraft(draft.businessDate,businessDate()))throw new Error("هذه المسودة من يوم سابق؛ يلزم مراجعة الإدارة.");
  const result=await api<any>("/rest/v1/rpc/submit_my_sales_for_day",{method:"POST",body:JSON.stringify({p_employee_id:employeeId,p_business_date:draft.businessDate,p_request_id:draft.requestId,...draft.payload})});
  const saved=await getSalesDraft(employeeId,draft.businessDate);
  if(saved?.requestId===draft.requestId)await clearSalesDraft(employeeId,draft.businessDate);
  return result;
 })().finally(()=>{inFlight=null});
 inFlight={key,promise};return promise;
}
async function sync(){
 const p=await getStoredProfile();if(p?.role!=="employee")return;
 const date=businessDate(),draft=await getSalesDraft(p.id,date);
 if(draft)await submitSavedSales(p.id,draft).catch(()=>undefined);
 const pending=await pendingSalesDrafts(p.id,date);
 const key=[p.id,date,pending[0]?.requestId??""].join(":");
 if(lastStatus?.key===key&&Date.now()-lastStatus.at<300000)return;
 await api("/rest/v1/employee_operational_status?on_conflict=employee_id",{method:"POST",body:JSON.stringify({employee_id:p.id,pending_sales:pending.length>0,pending_day:pending[0]?.businessDate??date,sales_checked_at:new Date().toISOString()})},"resolution=merge-duplicates,return=minimal").then(()=>{lastStatus={key,at:Date.now()}}).catch(()=>undefined);
}
// Older drafts are reported, never resubmitted as sales for another date.
export async function pendingSalesDrafts(employeeId:string,date=businessDate()){
 const key=employeeId+":"+date;
 if(oldCache?.key!==key){const days=Array.from({length:30},(_,i)=>new Date(Date.parse(date+"T12:00:00Z")-(i+1)*86400000).toISOString().slice(0,10));const drafts=await Promise.all(days.map(day=>getSalesDraft(employeeId,day)));oldCache={key,drafts:drafts.filter((d):d is SalesDraft=>!!d)}}
 const current=await getSalesDraft(employeeId,date);return [...(current?[current]:[]),...oldCache.drafts];
}
export function syncPendingSales(){if(!syncInFlight)syncInFlight=sync().finally(()=>{syncInFlight=null});return syncInFlight}
export function startSalesSync(){
 const run=()=>void syncPendingSales().catch(()=>undefined);
 run();const listener=AppState.addEventListener("change",s=>{if(s==="active")run()});
 const timer=setInterval(()=>{if(AppState.currentState==="active")run()},60000);
 return()=>{listener.remove();clearInterval(timer)};
}
