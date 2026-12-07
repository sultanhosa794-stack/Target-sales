export type OfficialReport={period_start:string;period_end:string;total_units:number;source_label:string;imported_at:string};
export type ReportTotal={units:number;officialDays:number;partial:boolean;reports:OfficialReport[]};
export function reportTotal(start:number,end:number,actual:Record<number,number>,reports:OfficialReport[]):ReportTotal{
 const ranges=reports.map(r=>({r,a:Number(r.period_start.slice(8)),b:Number(r.period_end.slice(8))}));
 const used=new Set<number>(),chosen:OfficialReport[]=[];
 let units=0;
 // An encompassing report replaces the app counts in that interval, never adds to them.
 const candidates=ranges.filter(x=>x.a>=start&&x.b<=end).sort((x,y)=>(y.b-y.a)-(x.b-x.a)||y.r.imported_at.localeCompare(x.r.imported_at)||x.a-y.a);
 let partial=ranges.some(x=>x.a<=end&&x.b>=start&&(x.a<start||x.b>end));
 for(const x of candidates){
  const days=Array.from({length:x.b-x.a+1},(_,i)=>x.a+i);
  if(days.some(d=>used.has(d))){if(days.some(d=>!used.has(d)))partial=true;continue}
  days.forEach(d=>used.add(d));units+=Number(x.r.total_units);chosen.push(x.r);
 }
 for(let d=start;d<=end;d++)if(!used.has(d))units+=Number(actual[d]??0);
 return {units,officialDays:used.size,partial:partial&&used.size<end-start+1,reports:chosen};
}
