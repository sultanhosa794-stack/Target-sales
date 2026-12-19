// An accepted company report is the cumulative opening balance through its coverage date.
// Company achievement is always a SIM ratio; points have their own independent ratio.
export type MonthlyDay={work_date?:string|null;shift_status?:string|null;total_units?:number|null;total_points?:number|null;sales_status?:string|null};
export type MonthlyOfficial={total_points:number;total_units:number;attended_days:number;absent_days:number;reported_percent:number;report_source?:string|null};
export const DEFAULT_DAILY_SIM_TARGET=12;
export function reportCoverage(source?:string|null){
 const value=source?.match(/through_(\d{4}-\d{2}-\d{2})$/)?.[1];
 if(!value)return null;
 const d=new Date(value+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value?value:null;
}
const round1=(n:number)=>Math.round((n+Number.EPSILON)*10)/10;
const approvedSale=(r:MonthlyDay)=>r.sales_status==="submitted"||r.sales_status==="approved";
// The company may have counted half days. Infer the covered SIM target only if its
// reported percentage supports a valid multiple of six; otherwise keep the standard daily target.
function coveredSimTarget(official:MonthlyOfficial|undefined){
 if(!official)return 0;
 const standard=Number(official.attended_days)*DEFAULT_DAILY_SIM_TARGET;
 const pct=Number(official.reported_percent),units=Number(official.total_units);
 if(pct>0&&units>0){
  const estimated=Math.round((units*100/pct)/6)*6;
  if(estimated>=standard/2&&estimated<=standard&&estimated>0&&Math.abs(units*100/estimated-pct)<=0.051)return estimated;
 }
 return standard;
}
export function monthlySummary(rows:MonthlyDay[],official:MonthlyOfficial|undefined,dailyTarget:number,end:string){
 const cutoff=reportCoverage(official?.report_source);
 const validCutoff=cutoff&&cutoff.slice(0,7)===end.slice(0,7)?cutoff:null;
 const later=rows.filter(r=>!!r.work_date&&r.work_date<=end&&(!official||(validCutoff!==null&&r.work_date>validCutoff)));
 let present=Number(official?.attended_days??0),pointPresent=present,absent=Number(official?.absent_days??0),units=Number(official?.total_units??0),points=Number(official?.total_points??0);
 let simTarget=coveredSimTarget(official),changed=false,pendingOpenDays=0;
 for(const r of later){
  const accepted=approvedSale(r);
  if(r.shift_status==="ended"||r.shift_status==="open")pointPresent++;
  if(r.shift_status==="ended"||(r.shift_status==="open"&&accepted)){
   present++;simTarget+=DEFAULT_DAILY_SIM_TARGET;changed=true;
  }else if(r.shift_status==="open"){pendingOpenDays++}
  else if(r.shift_status==="absent"){absent++}
  if(accepted){
   const u=Number(r.total_units??0),p=Number(r.total_points??0);
   units+=u;points+=p;if(u)changed=true;
  }
 }
 const target=pointPresent*dailyTarget;
 const officialPercent=official?Number(official.reported_percent):null;
 const percent=official&&!changed?Number(official.reported_percent):(simTarget?round1(units/simTarget*100):0);
 return {present,absent,units,points,target,percent,pointPercent:target?round1(points/target*100):0,simTarget,officialPercent,hasLaterSimActivity:changed,pendingOpenDays,cutoff:validCutoff,unknownCoverage:!!official&&!validCutoff};
}
