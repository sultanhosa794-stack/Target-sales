// Riyadh workday is 12:00 through 02:00, regardless of device timezone.
export const ARRIVAL_RADIUS=150;
export function riyadhMinutes(now=new Date()){
 const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now);
 return Number(parts.find(p=>p.type==="hour")?.value)*60+Number(parts.find(p=>p.type==="minute")?.value);
}
export function withinWorkHours(now=new Date()){const minute=riyadhMinutes(now);return minute>=12*60||minute<2*60}
export function reminderDate(day:string,hour:number,minute:number){
 // Work date dates after midnight refer to the following calendar day.
 const base=new Date(day+"T00:00:00+03:00");
 return new Date(base.getTime()+((hour<2?hour+24:hour)*60+minute)*60000);
}
export function achievementWarning(percent:number|null){return percent!==null&&Number.isFinite(percent)&&percent<90}
export function canRetryDraft(draftDay:string,currentDay:string){return draftDay===currentDay}
