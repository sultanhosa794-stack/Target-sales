import {theme} from "./theme";
import {useEffect,useState} from "react";
import {ActivityIndicator,Alert,Pressable,StyleSheet,Text,TextInput,View} from "react-native";
import {api,businessDate} from "./backend";
import {OfficialReport,reportTotal,ReportTotal} from "./officialSimReports";

type Week={start:number;end:number;target:number;daily:number[]};
type Plan={month_start:string;monthly_units:number;weeks:Week[]};
type Draft={start:string;end:string;target:string;daily:Record<number,string>};
type Sale={id:string;business_date:string;total_units:number};
const number=(s:string)=>/^\d{1,9}$/.test(s)?Number(s):NaN;
const sum=(xs:number[])=>xs.reduce((a,b)=>a+b,0);
const bounds=(m:string)=>{const [y,n]=m.split("-").map(Number);return new Date(Date.UTC(y,n,0)).getUTCDate()};
const dayList=(w:Draft,limit:number)=>{const a=number(w.start),b=number(w.end);return Number.isInteger(a)&&Number.isInteger(b)&&a>=1&&b>=a&&b<=limit?Array.from({length:b-a+1},(_,i)=>a+i):[]};
const drafts=(p:Plan):Draft[]=>p.weeks.map(w=>({start:String(w.start),end:String(w.end),target:String(w.target),daily:Object.fromEntries(w.daily.map((v,i)=>[w.start+i,String(v)]))}));
const blank=(limit:number,count=4):Draft[]=>Array.from({length:count},(_,i)=>({start:String(Math.floor(i*limit/count)+1),end:String(Math.floor((i+1)*limit/count)),target:"",daily:{}}));
const dateKey=(m:string,d:number)=>m+"-"+String(d).padStart(2,"0");
const message=(e:unknown)=>e instanceof Error?e.message:"حاول مرة أخرى";
export default function WeeklyTargets({editable=true}:{editable?:boolean}){
 const [month,setMonth]=useState(businessDate().slice(0,7)),[plan,setPlan]=useState<Plan|null>(null),[actual,setActual]=useState<Record<number,number>>({}),[reports,setReports]=useState<OfficialReport[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[edit,setEdit]=useState(false),[total,setTotal]=useState(""),[weeks,setWeeks]=useState<Draft[]>([]),[saving,setSaving]=useState(false),[revision,setRevision]=useState(0);
 const limit=bounds(month);
 useEffect(()=>{let active=true;setLoading(true);setError("");setPlan(null);setActual({});setReports([]);setEdit(false);
 (async()=>{try{
 const rows=await api<Plan[]>("/rest/v1/sim_target_plans?select=month_start,monthly_units,weeks&month_start=eq."+month+"-01");
 const official=await api<OfficialReport[]>("/rest/v1/sim_target_official_reports?select=period_start,period_end,total_units,source_label,imported_at&period_start=gte."+month+"-01&period_end=lte."+dateKey(month,limit)+"&order=imported_at.desc&limit=500");
 const amounts:Record<number,number>={};let last="";
 while(true){const batch=await api<Sale[]>("/rest/v1/sales_entries?select=id,business_date,total_units&business_date=gte."+month+"-01&business_date=lte."+dateKey(month,limit)+"&status=in.(submitted,approved)&order=id.asc&limit=500"+(last?"&id=gt."+last:""));
 for(const row of batch??[]){const d=Number(row.business_date.slice(8,10));amounts[d]=(amounts[d]??0)+Number(row.total_units??0)}
 if(!batch?.length||batch.length<500)break;last=batch[batch.length-1].id;
 }
 if(active){setPlan(rows?.[0]??null);setActual(amounts);setReports(official??[])}
 }catch(e){if(active)setError(message(e))}finally{if(active)setLoading(false)}})();return()=>{active=false};
 },[month,limit,revision]);
 const move=(d:number)=>{const [y,m]=month.split("-").map(Number);const next=new Date(Date.UTC(y,m-1+d,1));setMonth(next.toISOString().slice(0,7))};
 const startEdit=()=>{setTotal(plan?String(plan.monthly_units):"");setWeeks(plan?drafts(plan):blank(limit));setEdit(true)};
 const update=(i:number,patch:Partial<Draft>)=>setWeeks(old=>old.map((w,j)=>i===j?{...w,...patch}:w));
 const save=async()=>{
 const monthly=number(total);let expected=1;const payload:Week[]=[];
 for(const w of weeks){const days=dayList(w,limit),target=number(w.target),daily=days.map(d=>number(w.daily[d]??""));if(!days.length||days[0]!==expected||!Number.isInteger(target)||daily.some(v=>!Number.isInteger(v))||sum(daily)!==target)return Alert.alert("راجع الأهداف","تأكد من تواريخ الأسابيع وعدم التداخل ومطابقة مجموع الأيام لهدف الأسبوع.");expected=days[days.length-1]+1;payload.push({start:days[0],end:expected-1,target,daily})}
 if(expected!==limit+1||!Number.isInteger(monthly)||sum(payload.map(w=>w.target))!==monthly)return Alert.alert("راجع التارقت الشهري","يجب تغطية جميع أيام الشهر وتطابق مجموع الأسابيع مع الهدف الشهري.");
 setSaving(true);try{await api("/rest/v1/sim_target_plans?on_conflict=month_start",{method:"POST",body:JSON.stringify({month_start:month+"-01",monthly_units:monthly,weeks:payload})},"resolution=merge-duplicates,return=representation");setEdit(false);setRevision(x=>x+1)}catch(e){Alert.alert("تعذر حفظ التارقت",message(e))}finally{setSaving(false)}
 };
 const totals=(a:number,b:number)=>reportTotal(a,b,actual,reports);
 const source=(v:ReportTotal,a:number,b:number)=><Text style={s.muted}>{v.officialDays===b-a+1?"المصدر: تقرير الإدارة":v.officialDays?"المصدر: تقرير الإدارة + مبيعات التطبيق للأيام المتبقية":"المصدر: مبيعات التطبيق"}{v.partial?" • مؤقت: يوجد تقرير مجمع لا يوضح توزيع هذه الفترة":""}</Text>;
 const status=(target:number,sold:number,end:string)=>sold>=target?"تم التحقيق":end<businessDate()?"عجز":"متبقي";
 const progress=(target:number,sold:number,end:string)=>{const label=status(target,sold,end),color=label==="تم التحقيق"?"#4ade80":label==="عجز"?"#f87171":"#facc15";return <View><Text style={[s.value,{color}]}>{label} • {sold} / {target} شريحة</Text><Text style={s.muted}>{sold>target?"زيادة "+(sold-target):"المتبقي "+(target-sold)} • {target?((sold/target)*100).toFixed(1)+"%":"—"}</Text><View style={s.track}><View style={{height:7,borderRadius:6,backgroundColor:color,width:(target?Math.min(100,sold/target*100):sold>=target?100:0)+"%" as `${number}%`}}/></View></View>};
 return <View style={s.root}><Text style={s.title}>التارقت الأسبوعي</Text><Text style={s.muted}>عدد الشرائح فقط • تقارير الإدارة لها الأولوية</Text>
 <View style={s.row}><Button title="‹" disabled={edit||saving} onPress={()=>move(-1)}/><Text style={s.value}>{month}</Text><Button title="›" disabled={edit||saving} onPress={()=>move(1)}/></View>
 {loading?<ActivityIndicator/>:error?<View><Text style={s.error}>{error}</Text><Button title="إعادة المحاولة" onPress={()=>setRevision(x=>x+1)}/></View>:edit?<View>
 <Text style={s.value}>التارقت الشهري (شريحة)</Text><Field value={total} onChange={setTotal}/>
 <View style={s.row}><Button title="إضافة أسبوع" disabled={weeks.length>=limit||saving} onPress={()=>setWeeks(w=>[...w,{start:"",end:"",target:"",daily:{}}])}/><Text style={s.value}>{weeks.length} أسابيع</Text><Button title="إزالة الأخير" disabled={weeks.length<=1||saving} onPress={()=>setWeeks(w=>w.slice(0,-1))}/></View>
 {weeks.map((w,i)=>{const ds=dayList(w,limit);return <View key={i} style={s.card}><Text style={s.value}>الأسبوع {i+1}</Text><Text style={s.muted}>بداية ونهاية الأسبوع (رقم اليوم من الشهر)</Text><View style={s.row}><Field value={w.start} onChange={v=>update(i,{start:v})}/><Field value={w.end} onChange={v=>update(i,{end:v})}/></View><Text style={s.muted}>التارقت الأسبوعي</Text><Field value={w.target} onChange={v=>update(i,{target:v})}/><Button title="توزيع تلقائي على الأيام" onPress={()=>{const t=number(w.target);if(!ds.length||!Number.isInteger(t))return Alert.alert("أدخل التواريخ والهدف");update(i,{daily:Object.fromEntries(ds.map((d,j)=>[d,String(Math.floor(t/ds.length)+(j<t%ds.length?1:0))]))})}}/>{ds.map(d=><View key={d} style={s.row}><Text style={s.muted}>{dateKey(month,d)}</Text><Field value={w.daily[d]??""} onChange={v=>update(i,{daily:{...w.daily,[d]:v}})}/></View>)}<Text style={s.muted}>مجموع الأيام: {sum(ds.map(d=>number(w.daily[d]??"")||0))} / {w.target||"—"}</Text></View>})}
 <Text style={s.value}>مجموع الأسابيع: {sum(weeks.map(w=>number(w.target)||0))} / {total||"—"}</Text><Button title={saving?"جاري الحفظ…":"اعتماد التارقت"} disabled={saving} onPress={save}/><Button title="إلغاء" disabled={saving} onPress={()=>setEdit(false)}/>
 </View>:<View><View style={s.row}><Button title="تحديث المبيعات" onPress={()=>setRevision(x=>x+1)}/>{editable&&<Button title={plan?"تعديل التارقت":"إعداد التارقت"} onPress={startEdit}/>}</View>{!editable&&<Text style={s.muted}>عرض فقط</Text>}
 <View style={s.card}><Text style={s.value}>التارقت الشهري</Text>{plan?progress(plan.monthly_units,totals(1,limit).units,dateKey(month,limit)):<Text style={s.muted}>لم يتم تحديد التارقت • المحقق {totals(1,limit).units} شريحة</Text>}{source(totals(1,limit),1,limit)}</View>
 <View style={s.card}><Text style={s.value}>تقارير الإدارة (الشيبورد)</Text>{reports.length?reports.map(r=><View key={r.period_start+":"+r.period_end} style={s.day}><Text style={s.value}>{r.total_units} شريحة</Text><Text style={s.muted}>{r.period_start} – {r.period_end} • {r.source_label}</Text><Text style={s.muted}>آخر اعتماد: {r.imported_at.slice(0,10)}</Text></View>):<Text style={s.muted}>لم يتم اعتماد تقرير رسمي لهذا الشهر بعد.</Text>}</View>
 {plan?.weeks.map((w,i)=><View key={i} style={s.card}><Text style={s.value}>الأسبوع {i+1} • {dateKey(month,w.start)} – {dateKey(month,w.end)}</Text>{progress(w.target,totals(w.start,w.end).units,dateKey(month,w.end))}{source(totals(w.start,w.end),w.start,w.end)}{w.daily.map((t,j)=>{const d=w.start+j;return <View key={d} style={s.day}><Text style={s.muted}>{dateKey(month,d)}</Text>{progress(t,totals(d,d).units,dateKey(month,d))}{source(totals(d,d),d,d)}</View>})}</View>)}</View>}
 </View>
}
function Field({value,onChange}:{value:string;onChange:(v:string)=>void}){return <TextInput style={s.input} keyboardType="number-pad" maxLength={9} value={value} onChangeText={v=>onChange(v.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c.charCodeAt(0)>=1776?1776:1632))).replace(/[^0-9]/g,""))} placeholder="0" placeholderTextColor="#7F9BB5"/>}
function Button({title,onPress,disabled=false}:{title:string;onPress:()=>void;disabled?:boolean}){return <Pressable disabled={disabled} onPress={onPress} style={[s.button,disabled&&{opacity:0.45}]}><Text style={s.buttonText}>{title}</Text></Pressable>}
const s=StyleSheet.create({root:{gap:10},title:{fontSize:24,fontWeight:"800",color:theme.text,textAlign:"right"},value:{fontSize:16,fontWeight:"700",color:theme.text,textAlign:"right"},muted:{color:theme.muted,textAlign:"right",marginVertical:4},error:{color:theme.danger,textAlign:"right"},row:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8,marginVertical:6},card:{backgroundColor:theme.surface,borderRadius:14,borderColor:theme.border,borderWidth:1,padding:12,marginVertical:8},day:{borderTopWidth:1,borderColor:theme.border,paddingTop:8,marginTop:8},input:{flex:1,minWidth:70,backgroundColor:theme.background,borderColor:theme.border,borderWidth:1,borderRadius:8,color:theme.text,padding:10,textAlign:"center",marginVertical:4},button:{backgroundColor:theme.accent,padding:12,borderRadius:9,marginVertical:5},buttonText:{color:theme.text,fontWeight:"700",textAlign:"center"},track:{height:7,backgroundColor:theme.background,borderRadius:6,overflow:"hidden",marginTop:5}});
