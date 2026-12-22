import {useCallback,useEffect,useState} from "react";
import {ActivityIndicator,Alert,Pressable,StyleSheet,Text,TextInput,View} from "react-native";
import {api,businessDate,monthBounds} from "./backend";
import {reportCoverage} from "./monthlySummary";
import {theme} from "./theme";
type Employee={id:string;full_name:string;active?:boolean};
type Operation={employee_id:string;shift_status?:string|null;sales_status?:string|null;work_date:string;total_units?:number|null};
type Status={employee_id:string;location_granted:boolean|null;background_granted:boolean|null;notifications_granted:boolean|null;location_enabled:boolean|null;permissions_checked_at:string|null;pending_sales:boolean|null;pending_day:string|null;sales_checked_at:string|null};
type Announcement={id:string;user_id:string;title:string;body:string;read_at:string|null;created_at:string;type:string};
type Report={employee_id:string;total_units:number;report_source:string|null};
type Arrival={employee_id:string;detected_at:string;notified_at:string|null};
export default function AdminOperations({employees}:{employees:Employee[]}){
 const [ops,setOps]=useState<Operation[]>([]),[status,setStatus]=useState<Status[]>([]),[notices,setNotices]=useState<Announcement[]>([]),[reports,setReports]=useState<Report[]>([]),[arrivals,setArrivals]=useState<Arrival[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[title,setTitle]=useState(""),[body,setBody]=useState(""),[sending,setSending]=useState(false);
 const [date,setDate]=useState(businessDate());
 const active=employees.filter(e=>e.active!==false);
 const load=useCallback(async()=>{
  setLoading(true);setError("");const current=businessDate(),mb=monthBounds();setDate(current);
  try{
   const [a,b,c,d,e]=await Promise.all([
    api<Operation[]>(`/rest/v1/daily_operations?select=employee_id,shift_status,sales_status,work_date,total_units&work_date=gte.${mb.start}&work_date=lte.${current}`),
    api<Status[]>("/rest/v1/employee_operational_status?select=*"),
    api<Announcement[]>("/rest/v1/notifications?select=id,user_id,title,body,read_at,created_at,type&type=like.announcement_*&order=created_at.desc&limit=1000"),
    api<Report[]>(`/rest/v1/monthly_report_overrides?select=employee_id,total_units,report_source&year=eq.${mb.year}&month=eq.${mb.month}`),
    api<Arrival[]>(`/rest/v1/smart_arrival_events?select=employee_id,detected_at,notified_at&work_date=eq.${current}`)
   ]);
   setOps(a??[]);setStatus(b??[]);setNotices(c??[]);setReports(d??[]);setArrivals(e??[]);
  }catch(e){setError(e instanceof Error?e.message:"تعذر تحميل مركز العمليات")}finally{setLoading(false)}
 },[]);
 useEffect(()=>{void load();const timer=setInterval(()=>void load(),120000);return()=>clearInterval(timer)},[load]);
 const send=()=>Alert.alert("إرسال تعميم",`إرسال التعميم إلى ${active.length} موظف نشط؟`,[{text:"إلغاء",style:"cancel"},{text:"إرسال",onPress:async()=>{
  if(sending||!title.trim()||!body.trim()||!active.length)return;setSending(true);
  try{const type="announcement_"+Date.now().toString(36);await api("/rest/v1/notifications",{method:"POST",body:JSON.stringify(active.map(e=>({user_id:e.id,title:title.trim(),body:body.trim(),type})))},"return=minimal");setTitle("");setBody("");await load();Alert.alert("تم حفظ التعميم","سيظهر في صندوق إشعارات الموظفين، ويُسجل وقت القراءة عند تأكيدها.")}catch(e){Alert.alert("تعذر الإرسال",e instanceof Error?e.message:"حاول مرة أخرى")}finally{setSending(false)}
 }}]);
 const groups=new Map<string,Announcement[]>();for(const item of notices){const group=groups.get(item.type)??[];group.push(item);groups.set(item.type,group)}
 return <View style={s.root}>
  <Text style={s.heading}>مركز العمليات الذكي • {date}</Text>
  <Text style={s.muted}>حالة الصلاحيات والمزامنة حسب آخر اتصال، وإشارات الاقتراب ليست إثبات حضور.</Text>
  <Pressable style={s.button} onPress={()=>void load()}><Text style={s.buttonText}>تحديث حالة التشغيل</Text></Pressable>
  {loading&&<ActivityIndicator color={theme.link}/>}
  {!!error?<Text style={s.warning}>{error}</Text>:!loading&&active.map(e=>{
   const row=ops.find(o=>o.employee_id===e.id&&o.work_date===date),device=status.find(d=>d.employee_id===e.id),arrival=arrivals.find(a=>a.employee_id===e.id);
   const official=reports.find(r=>r.employee_id===e.id),cutoff=reportCoverage(official?.report_source);
   const appCovered=cutoff?ops.filter(o=>o.employee_id===e.id&&o.work_date<=cutoff&&["submitted","approved"].includes(o.sales_status??"")).reduce((n,o)=>n+Number(o.total_units??0),0):null;
   const shift=row?.shift_status??"not_started";
   const delta=official&&appCovered!==null?Number(official.total_units)-appCovered:null;
   const denied=device?[device.location_granted===false||device.location_enabled===false?"الموقع":null,device.background_granted===false?"موقع الخلفية":null,device.notifications_granted===false?"الإشعارات":null].filter(Boolean):[];
   return <View key={e.id} style={s.line}><Text style={s.name}>{e.full_name}</Text><Text style={s.muted}>الشفت: {shift==="open"?"مفتوح":shift==="ended"?"مغلق":shift==="absent"?"غائب":"لم يبدأ"}</Text>
    {arrival&&shift==="not_started"&&<Text style={s.warning}>رُصد اقتراب {new Date(arrival.detected_at).toLocaleTimeString("ar-SA",{timeZone:"Asia/Riyadh"})}{arrival.notified_at?" • تم إنشاء إشعار الإدارة":""}</Text>}
    <Text style={denied.length?s.warning:s.muted}>{!device?.permissions_checked_at?"لم تُسجل الصلاحيات":denied.length?"صلاحيات غير مفعلة: "+denied.join("، "):"الصلاحيات مسجلة • "+new Date(device.permissions_checked_at).toLocaleString("ar-SA")}</Text>
    {device?.pending_sales===true&&<Text style={s.warning}>مسودة تحتاج مزامنة • {device.pending_day}</Text>}
    {row?.shift_status==="ended"&&!["submitted","approved"].includes(row.sales_status??"")&&<Text style={s.warning}>شفت مغلق دون مبيعات مرسلة</Text>}
    <Text style={delta!==null&&delta!==0?s.warning:s.muted}>{delta===null?"لا تتوفر فترة تغطية معتمدة للمقارنة":"فرق تقرير الإدارة عن التطبيق حتى "+cutoff+": "+delta+" شريحة"}</Text>
   </View>
  })}
  <Text style={s.heading}>تعاميم الموظفين</Text>
  <TextInput style={s.field} placeholder="عنوان التعميم" placeholderTextColor={theme.muted} value={title} onChangeText={setTitle} maxLength={100} textAlign="right"/>
  <TextInput style={[s.field,{minHeight:80}]} placeholder="نص التعميم" placeholderTextColor={theme.muted} value={body} onChangeText={setBody} maxLength={1000} textAlign="right" multiline/>
  <Pressable disabled={sending||!title.trim()||!body.trim()} style={[s.button,{opacity:sending||!title.trim()||!body.trim()?0.5:1}]} onPress={send}><Text style={s.buttonText}>{sending?"جاري الإرسال…":"إرسال لجميع الموظفين النشطين"}</Text></Pressable>
  {[...groups.entries()].map(([key,rows])=><View key={key} style={s.line}><Text style={s.name}>{rows[0].title}</Text><Text style={s.muted}>{rows[0].body}</Text><Text style={s.muted}>تمت القراءة: {rows.filter(r=>r.read_at).length} / {rows.length} من السجلات المحملة</Text>{rows.filter(r=>!r.read_at).map(r=><Text key={r.id} style={s.warning}>{employees.find(e=>e.id===r.user_id)?.full_name??"موظف"} • لم يؤكد القراءة</Text>)}</View>)}
 </View>
}
const s=StyleSheet.create({root:{gap:10,backgroundColor:theme.surface,padding:14,borderRadius:16,borderColor:theme.border,borderWidth:1},heading:{fontSize:18,fontWeight:"800",color:theme.text,textAlign:"right"},muted:{color:theme.muted,textAlign:"right",lineHeight:21},warning:{color:theme.warning,textAlign:"right",lineHeight:21},name:{color:theme.text,textAlign:"right",fontWeight:"800",fontSize:16},line:{borderTopWidth:1,borderColor:theme.border,paddingTop:10,gap:3},button:{backgroundColor:theme.accent,borderRadius:10,padding:12},buttonText:{color:theme.text,textAlign:"center",fontWeight:"800"},field:{backgroundColor:theme.field,color:theme.text,padding:12,borderRadius:10,borderWidth:1,borderColor:theme.border}});
