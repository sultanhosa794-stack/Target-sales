import AdminOperations from "./AdminOperations";
import {useCallback,useEffect,useState} from "react";
import {ActivityIndicator,Linking,Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {api} from "./backend";
import {theme} from "./theme";
import {fetchOfficialRelease,installedVersion} from "./updater";
import {getPushRegistrationError} from "./notifications";

type Health={open_shifts:number;stale_open_shifts:number;pending_sales:number;last_audit_at:string|null;checked_at:string};
type Audit = {id:number; created_at:string; action_label:string; actor_name:string|null; employee_name:string|null};
type AppVersion={device_binding_id:string;employee_id:string;app_version:string;build_version:string;platform:string;updated_at:string};
type Employee={id:string;full_name:string;active?:boolean};
type Binding={id:string;employee_id:string};
const PROJECT_ID="feeaekqyqtttpuajmcob";
const formatDate=(s?:string|null)=>s?new Date(s).toLocaleString("ar-SA"):"لا توجد أحداث بعد";
export default function AdminSystemCenter({employees}:{employees:Employee[]}){
 const [health,setHealth]=useState<Health|null>(null),[audit,setAudit]=useState<Audit[]>([]),[versions,setVersions]=useState<AppVersion[]>([]),[bindings,setBindings]=useState<Binding[]>([]),[official,setOfficial]=useState<{version:string;build:number}|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[updateStatus,setUpdateStatus]=useState("لم يتم الفحص"),[pushStatus,setPushStatus]=useState("لم يتم الفحص");
 const load=useCallback(async()=>{setLoading(true);setError("");try{
  const [h,a,v,b]=await Promise.all([
   api<Health>("/rest/v1/rpc/admin_system_health_snapshot",{method:"POST",body:"{}"}),
   api<Audit[]>("/rest/v1/admin_audit_display?select=id,actor_name,employee_name,action_label,created_at&order=created_at.desc,id.desc&limit=30"),
   api<AppVersion[]>("/rest/v1/device_app_versions?select=device_binding_id,employee_id,app_version,build_version,platform,updated_at&order=updated_at.desc"),
   api<Binding[]>("/rest/v1/device_bindings?select=id,employee_id&active=eq.true")
  ]);setHealth(h);setAudit(a??[]);setVersions(v??[]);setBindings(b??[]);
  setPushStatus(getPushRegistrationError()??"لا توجد أخطاء تسجيل مسجلة");
  try{const release=await fetchOfficialRelease();setOfficial({version:release.version,build:release.build});setUpdateStatus(release.build>installedVersion().currentBuild?"يوجد إصدار أحدث":"خدمة التحديث متاحة");}catch{setOfficial(null);setUpdateStatus("تعذر الاتصال بخدمة التحديث");}
 }catch(e){setError(e instanceof Error?e.message:"تعذر فحص النظام")}finally{setLoading(false)}},[]);
 useEffect(()=>{void load();const timer=setInterval(()=>void load(),120000);return()=>clearInterval(timer)},[load]);
 const tracked=employees.filter(e=>e.active!==false).map(employee=>{
  const binding=bindings.find(b=>b.employee_id===employee.id);
  const version=versions.find(v=>v.device_binding_id===binding?.id&&v.employee_id===employee.id);
  const build=Number(version?.build_version);
  const status=!version?(binding?"لم يُسجل الإصدار":"لا يوجد جهاز مرتبط"):
   version.platform!=="android"?"مسجل • لا يوجد مرجع تحديث iOS":
   !official||!Number.isSafeInteger(build)||build<=0?"مسجل • المقارنة غير متاحة":
   build<official.build?"يحتاج تحديث":build===official.build&&version.app_version===official.version?"محدّث":"مسجل • إصدار مختلف عن الرسمي";
  return {employee,version,status};
 });
 const backup=()=>void Linking.openURL("https://supabase.com/dashboard/project/"+PROJECT_ID+"/database/backups").catch(()=>setError("تعذر فتح صفحة النسخ الاحتياطية"));
 return <ScrollView contentContainerStyle={s.root}>
  <AdminOperations employees={employees}/><Text style={s.title}>صحة النظام</Text><Text style={s.muted}>قراءة فقط • لا يتم إغلاق الشفتات أو تعديل المبيعات تلقائياً</Text>
  {loading?<ActivityIndicator color={theme.link}/>:error?<Card><Text style={s.value}>{error}</Text><Button title="إعادة الفحص" onPress={()=>void load()}/></Card>:health&&<>
   <Card><Text style={s.heading}>حالة الخدمات</Text><Text style={s.value}>قاعدة البيانات: متصلة</Text><Text style={s.muted}>خدمة التحديث: {updateStatus}</Text><Text style={s.muted}>الإشعارات: {pushStatus}</Text><Text style={s.muted}>آخر فحص: {formatDate(health.checked_at)}</Text><Button title="تحديث الحالة" onPress={()=>void load()}/></Card>
   <Card><Text style={s.heading}>حالة التشغيل</Text><Stat label="شفتات مفتوحة" value={health.open_shifts}/><Stat label="شفتات مفتوحة من يوم سابق" value={health.stale_open_shifts}/><Stat label="مبيعات بانتظار المراجعة" value={health.pending_sales}/><Text style={s.muted}>آخر حدث تدقيق: {formatDate(health.last_audit_at)}</Text></Card>
   <Card><Text style={s.heading}>النسخ الاحتياطية</Text><Text style={s.muted}>حالة النسخ ومدة الاحتفاظ يحددها اشتراك Supabase. راجع صفحة النسخ الاحتياطية في لوحة المشروع. اختبار الاستعادة يجب أن يكون على قاعدة منفصلة.</Text><Button title="فتح النسخ الاحتياطية في Supabase" onPress={backup}/></Card>
   <Card><Text style={s.heading}>متابعة تحديثات الموظفين</Text>
    <Text style={s.muted}>{official?"أحدث إصدار أندرويد رسمي: "+official.version+" (Build "+official.build+")":"تعذر التحقق من أحدث إصدار رسمي"}</Text>
    <Stat label="الموظفون النشطون" value={tracked.length}/>
    <Stat label="محدّثون (أندرويد)" value={tracked.filter(r=>r.status==="محدّث").length}/>
    <Stat label="يحتاجون تحديث أندرويد" value={tracked.filter(r=>r.status==="يحتاج تحديث").length}/>
    <Stat label="لم يُسجل الإصدار" value={tracked.filter(r=>!r.version).length}/>
    {tracked.map(r=><View key={r.employee.id} style={s.row}>
      <Text style={s.value}>{r.employee.full_name}</Text>
      <Text style={[s.value,r.status==="محدّث"?{color:theme.success}:r.status==="يحتاج تحديث"?{color:theme.danger}:{}]}>{r.status}</Text>
      <Text style={s.muted}>{r.version?r.version.app_version+" (Build "+r.version.build_version+") • "+r.version.platform:"الإصدار غير معروف"}</Text>
      {r.version&&<Text style={s.muted}>آخر تسجيل: {formatDate(r.version.updated_at)}</Text>}
    </View>)}
    <Button title="تحديث القائمة" onPress={()=>void load()}/>
   </Card>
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
