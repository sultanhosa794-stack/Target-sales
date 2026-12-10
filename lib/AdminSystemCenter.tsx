import {useCallback,useEffect,useState} from "react";
import {ActivityIndicator,Linking,Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {api} from "./backend";
import {theme} from "./theme";
import {checkForAppUpdate} from "./updater";
import {getPushRegistrationError} from "./notifications";

type Health={open_shifts:number;stale_open_shifts:number;pending_sales:number;last_audit_at:string|null;checked_at:string};
type Audit = {id:number; created_at:string; action_label:string; actor_name:string|null; employee_name:string|null};
type AppVersion={employee_id:string;app_version:string;build_version:string;platform:string;updated_at:string};
type Employee={id:string;full_name:string};
const PROJECT_ID="feeaekqyqtttpuajmcob";
const formatDate=(s?:string|null)=>s?new Date(s).toLocaleString("ar-SA"):"لا توجد أحداث بعد";
export default function AdminSystemCenter({employees}:{employees:Employee[]}){
 const [health,setHealth]=useState<Health|null>(null),[audit,setAudit]=useState<Audit[]>([]),[versions,setVersions]=useState<AppVersion[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[updateStatus,setUpdateStatus]=useState("لم يتم الفحص"),[pushStatus,setPushStatus]=useState("لم يتم الفحص");
 const load=useCallback(async()=>{setLoading(true);setError("");try{
  const [h,a,v]=await Promise.all([
   api<Health>("/rest/v1/rpc/admin_system_health_snapshot",{method:"POST",body:"{}"}),
   api<Audit[]>("/rest/v1/admin_audit_display?select=id,actor_name,employee_name,action_label,created_at&order=created_at.desc,id.desc&limit=30"),
   api<AppVersion[]>("/rest/v1/device_app_versions?select=employee_id,app_version,build_version,platform,updated_at&order=updated_at.desc&limit=100")
  ]);setHealth(h);setAudit(a??[]);setVersions(v??[]);
  setPushStatus(getPushRegistrationError()??"لا توجد أخطاء تسجيل مسجلة");
  try{const update=await checkForAppUpdate();setUpdateStatus(update.available?"يوجد إصدار أحدث":"خدمة التحديث متاحة");}catch{setUpdateStatus("تعذر الاتصال بخدمة التحديث");}
 }catch(e){setError(e instanceof Error?e.message:"تعذر فحص النظام")}finally{setLoading(false)}},[]);
 useEffect(()=>{void load()},[load]);
 const backup=()=>void Linking.openURL("https://supabase.com/dashboard/project/"+PROJECT_ID+"/database/backups").catch(()=>setError("تعذر فتح صفحة النسخ الاحتياطية"));
 return <ScrollView contentContainerStyle={s.root}>
  <Text style={s.title}>صحة النظام</Text><Text style={s.muted}>قراءة فقط • لا يتم إغلاق الشفتات أو تعديل المبيعات تلقائياً</Text>
  {loading?<ActivityIndicator color={theme.link}/>:error?<Card><Text style={s.value}>{error}</Text><Button title="إعادة الفحص" onPress={()=>void load()}/></Card>:health&&<>
   <Card><Text style={s.heading}>حالة الخدمات</Text><Text style={s.value}>قاعدة البيانات: متصلة</Text><Text style={s.muted}>خدمة التحديث: {updateStatus}</Text><Text style={s.muted}>الإشعارات: {pushStatus}</Text><Text style={s.muted}>آخر فحص: {formatDate(health.checked_at)}</Text><Button title="تحديث الحالة" onPress={()=>void load()}/></Card>
   <Card><Text style={s.heading}>حالة التشغيل</Text><Stat label="شفتات مفتوحة" value={health.open_shifts}/><Stat label="شفتات مفتوحة من يوم سابق" value={health.stale_open_shifts}/><Stat label="مبيعات بانتظار المراجعة" value={health.pending_sales}/><Text style={s.muted}>آخر حدث تدقيق: {formatDate(health.last_audit_at)}</Text></Card>
   <Card><Text style={s.heading}>النسخ الاحتياطية</Text><Text style={s.muted}>حالة النسخ ومدة الاحتفاظ يحددها اشتراك Supabase. راجع صفحة النسخ الاحتياطية في لوحة المشروع. اختبار الاستعادة يجب أن يكون على قاعدة منفصلة.</Text><Button title="فتح النسخ الاحتياطية في Supabase" onPress={backup}/></Card>
   <Card><Text style={s.heading}>إصدارات الأجهزة المسجلة</Text>{versions.length===0?<Text style={s.muted}>لم تسجل أجهزة نسخ التطبيق بعد.</Text>:versions.map((v,i)=><View key={v.employee_id+"-"+i} style={s.row}><Text style={s.muted}>{formatDate(v.updated_at)}</Text><Text style={s.value}>{employees.find(e=>e.id===v.employee_id)?.full_name??"موظف"} • {v.app_version} ({v.build_version}) • {v.platform}</Text></View>)}</Card>
   <Card><Text style={s.heading}>سجل التدقيق الإداري • آخر 30 حدثاً</Text>{audit.length===0?<Text style={s.muted}>لا توجد أحداث مسجلة حتى الآن.</Text>:audit.map(row=><View key={row.id} style={s.row}><Text style={s.muted}>{formatDate(row.created_at)}</Text><Text style={s.value}>{row.action_label}</Text>
     <Text style={s.value}>نفّذ العملية: {row.actor_name ?? "الاسم غير متاح"}</Text>
     <Text style={s.value}>الموظف المعني: {row.employee_name ?? "الاسم غير متاح"}</Text></View>)}</Card>
  </>}
 </ScrollView>
}
function Card({children}:{children:any}){return <View style={s.card}>{children}</View>}
function Button({title,onPress}:{title:string;onPress:()=>void}){return <Pressable style={s.button} onPress={onPress}><Text style={s.buttonText}>{title}</Text></Pressable>}
function Stat({label,value}:{label:string;value:number}){return <View style={s.stat}><Text style={s.value}>{value}</Text><Text style={s.muted}>{label}</Text></View>}
const s=StyleSheet.create({root:{padding:16,paddingBottom:48,gap:10},title:{color:theme.text,textAlign:"right",fontWeight:"800",fontSize:23},heading:{color:theme.text,textAlign:"right",fontWeight:"800",fontSize:17,marginBottom:8},muted:{color:theme.muted,textAlign:"right",lineHeight:20,marginTop:5},value:{color:theme.text,textAlign:"right",fontWeight:"700",lineHeight:22},card:{backgroundColor:theme.surface,borderWidth:1,borderColor:theme.border,borderRadius:15,padding:14},row:{borderTopWidth:1,borderColor:theme.border,paddingTop:8,marginTop:8},stat:{flexDirection:"row-reverse",justifyContent:"space-between",paddingVertical:7,borderTopWidth:1,borderColor:theme.border,marginTop:5},button:{backgroundColor:theme.accent,borderRadius:10,padding:12,marginTop:10},buttonText:{color:theme.text,textAlign:"center",fontWeight:"800"}});
