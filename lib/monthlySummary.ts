// Official cumulative totals replace only the dates covered by that report.
export type MonthlyDay={work_date?:string|null;shift_status?:string|null;total_units?:number|null;total_points?:number|null;sales_status?:string|null};
export type MonthlyOfficial={total_points:number;total_units:number;attended_days:number;absent_days:number;reported_percent:number;report_source?:string|null};
export function reportCoverage(source?:string|null){
 const value=source?.match(/through_(\d{4}-\d{2}-\d{2})$/)?.[1];
 if(!value)return null;
 const d=new Date(value+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value?value:null;
}
export function monthlySummary(rows:MonthlyDay[],official:MonthlyOfficial|undefined,dailyTarget:number,end:string){
 const cutoff=reportCoverage(official?.report_source);
 const validCutoff=cutoff&&cutoff.slice(0,7)===end.slice(0,7)?cutoff:null;
 const later=rows.filter(r=>!!r.work_date&&r.work_date<=end&&(!official||(validCutoff!==null&&r.work_date>validCutoff)));
 let present=Number(official?.attended_days??0),absent=Number(official?.absent_days??0),units=Number(official?.total_units??0),points=Number(official?.total_points??0);
 let changed=false;
 for(const r of later){
  if(r.shift_status==="ended"||r.shift_status==="open"){present++;changed=true}
  else if(r.shift_status==="absent"){absent++;changed=true}
  if(r.sales_status!=="rejected"&&r.sales_status!=="draft"){
   const u=Number(r.total_units??0),p=Number(r.total_points??0);units+=u;points+=p;if(u||p)changed=true;
  }
 }
 const target=present*dailyTarget;
 return {present,absent,units,points,target,percent:official&&!changed?Number(official.reported_percent):(target?Math.round(points/target*100):0),cutoff:validCutoff,unknownCoverage:!!official&&!validCutoff};
}
