import {SafeAreaView} from "react-native-safe-area-context";
import {theme} from "../lib/theme";
import { useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as Location from "expo-location";
import { useFocusEffect, useRouter } from "expo-router";
import { api, businessDate, getStoredProfile, logout, monthBounds, Profile } from "../lib/backend";
import { cancelShiftReminders, prepareNotifications, scheduleEveningShiftReminders, scheduleCheckoutReminder, warnLowAchievement } from "../lib/notifications";
import { checkForAppUpdate } from "../lib/updater";
import {monthlySummary, type MonthlyOfficial} from "../lib/monthlySummary";
import {cancelSmartArrivalReminder,refreshSmartAttendance,requestSmartAttendance,stopSmartAttendance} from "../lib/smartAttendance";
import {achievementWarning} from "../lib/smartRules";
import {syncPendingSales} from "../lib/salesSync";
import {createCheckoutLock,finishCheckout} from "../lib/shiftRecovery";

type Daily={shift_status?:string|null;assigned_location?:string|null;package_35?:number|null;package_58?:number|null;package_75?:number|null;package_104?:number|null;total_units?:number|null;total_points?:number|null;sales_status?:string|null;work_date?:string|null};
type Month={total_points?:number|null;eligible_target_points?:number|null;attended_days?:number|null};
type NotificationRow={id:string};

export default function HomeScreen(){
 const router=useRouter();
 const [profile,setProfile]=useState<Profile|null>(null),[daily,setDaily]=useState<Daily>({}),[month,setMonth]=useState<Month>({}),[official,setOfficial]=useState<MonthlyOfficial|undefined>(undefined),[monthDays,setMonthDays]=useState<Daily[]>([]),[monthlyTarget,setMonthlyTarget]=useState(3300),[unread,setUnread]=useState(0),[updateAvailable,setUpdateAvailable]=useState(false),[loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[busy,setBusy]=useState(false),[menu,setMenu]=useState(false),[error,setError]=useState("");
 const [verifiedDay,setVerifiedDay]=useState<string|null>(null);
 const dayRead=useRef(0),loadRead=useRef(0),lock=useRef(createCheckoutLock());
 const readDay=useCallback(async(employeeId:string,date:string)=>{
  const request=++dayRead.current;
  try{
   const rows=await api<Daily[]>(`/rest/v1/daily_operations?select=*&employee_id=eq.${employeeId}&work_date=eq.${date}&limit=1`,{headers:{"Cache-Control":"no-cache, no-store"}});
   const row=rows?.[0]??{work_date:date,shift_status:"not_started"};
   if(row.work_date&&row.work_date!==date)throw new Error("تعذر التحقق من شفت اليوم.");
   if(request===dayRead.current&&date===businessDate()){setDaily(row);setVerifiedDay(date)}
   return row;
  }catch(e){
   if(request===dayRead.current)setVerifiedDay(null);
   throw e;
  }
 },[]);
 const load=useCallback(async(soft=false)=>{
  const request=++loadRead.current;
  if(!soft)setLoading(true);setError("");
  try{
   const stored=await getStoredProfile();if(!stored)return router.replace("/");if(["system_admin","manager","viewer"].includes(stored.role))return router.replace("/admin");
   setProfile(stored);void refreshSmartAttendance();void syncPendingSales().catch(()=>undefined);const date=businessDate(),mb=monthBounds();
   // Refresh the shift separately: failure in a monthly or notification
   // request must not leave the checkout button showing an old state.
   const row=await readDay(stored.id,date);
   const [monthRows,days,configRows,notificationRows,reports]=await Promise.all([
    api<Month[]>(`/rest/v1/monthly_performance?select=*&employee_id=eq.${stored.id}&year=eq.${mb.year}&month=eq.${mb.month}&limit=1`),
    api<Daily[]>(`/rest/v1/daily_operations?select=work_date,shift_status,total_units,total_points,package_35,package_58,package_75,package_104,sales_status&employee_id=eq.${stored.id}&work_date=gte.${mb.start}&work_date=lte.${mb.end}&order=work_date.asc`),
    api<{key:string;value:number}[]>("/rest/v1/app_config?select=key,value&key=eq.monthly_target_points"),
    api<NotificationRow[]>(`/rest/v1/notifications?select=id&user_id=eq.${stored.id}&read_at=is.null&limit=99`),
    api<MonthlyOfficial[]>(`/rest/v1/monthly_report_overrides?select=total_points,total_units,attended_days,absent_days,reported_percent,report_source&employee_id=eq.${stored.id}&year=eq.${mb.year}&month=eq.${mb.month}&limit=1`)
   ]);
   if(request!==loadRead.current)return;
   setMonth(monthRows?.[0]??{});setOfficial(reports?.[0]);setMonthDays(days??[]);setUnread(notificationRows?.length??0);
   const target=Number(configRows?.[0]?.value??3300);setMonthlyTarget(Number.isFinite(target)?target:3300);
   if(row.shift_status!=="absent")void warnLowAchievement(monthlySummary(days??[],reports?.[0],target/mb.days,date).percent).catch(()=>undefined);
   try{await prepareNotifications();if(request===loadRead.current&&!lock.current.isActive()){if((row.shift_status??"not_started")==="not_started")await scheduleEveningShiftReminders();else if(row.shift_status==="open")await scheduleCheckoutReminder();else await cancelShiftReminders()}}catch{}
   void checkForAppUpdate().then(u=>setUpdateAvailable(u.available)).catch(()=>undefined);
  }catch(e){if(request===loadRead.current)setError(e instanceof Error?e.message:"تعذر تحميل البيانات")}
  finally{if(request===loadRead.current){setLoading(false);setRefreshing(false)}}
 },[router,readDay]);
 useFocusEffect(useCallback(()=>{
  void load(true);
  const subscription=AppState.addEventListener("change",state=>{if(state==="active"&&!lock.current.isActive())void load(true)});
  // Keep the current day fresh even when the app stays open after an
  // administrator closes the shift. Only one lightweight read per minute.
  let checking=false;
  const timer=setInterval(async()=>{
   if(AppState.currentState!=="active"||lock.current.isActive()||checking)return;
   checking=true;
   try{const stored=await getStoredProfile();if(stored?.role==="employee"&&!lock.current.isActive())await readDay(stored.id,businessDate())}catch{}finally{checking=false}
  },60_000);
  return()=>{subscription.remove();clearInterval(timer)};
 },[load,readDay]));
 const getPosition=async()=>{const permission=await Location.requestForegroundPermissionsAsync();if(permission.status!=="granted")throw new Error("يجب السماح بالموقع لبدء الشفت");let pos=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.High});
  for(let attempt=0;attempt<2 && (pos.coords.accuracy??Infinity)>35;attempt++){
   const retry=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.High});
   if((retry.coords.accuracy??Infinity)<(pos.coords.accuracy??Infinity))pos=retry;
  }
  if((pos.coords.accuracy??Infinity)>50)throw new Error("دقة تحديد الموقع ضعيفة. انتقل لمكان مفتوح وفعّل الموقع الدقيق ثم حاول مرة أخرى.");
  return{latitude:pos.coords.latitude,longitude:pos.coords.longitude,accuracy:pos.coords.accuracy??null}};
 const startShift=async()=>{
  if(!profile||!lock.current.tryAcquire())return;
  setBusy(true);
  try{
   const date=businessDate(),current=await readDay(profile.id,date);
   if((current.shift_status??"not_started")!=="not_started")throw new Error("حالة الشفت تغيّرت؛ تم تحديثها.");
   const pos=await getPosition();
   if(date!==businessDate())throw new Error("تغيّر يوم العمل. حاول مرة أخرى.");
   const result=await api<any>("/rest/v1/rpc/start_my_shift",{method:"POST",body:JSON.stringify({p_latitude:pos.latitude,p_longitude:pos.longitude,p_accuracy_m:pos.accuracy})});
   await cancelSmartArrivalReminder();await scheduleCheckoutReminder().catch(()=>undefined);
   Alert.alert("تم بدء الشفت",`${result?.location_name??"الموقع المعتمد"}\nالمسافة: ${result?.distance_m??0} م`);
  }catch(e){Alert.alert("لم يبدأ الشفت",e instanceof Error?e.message:"تعذر بدء الشفت")}
  finally{lock.current.release();setBusy(false);void load(true)}
 };
 const endShift=async()=>{
  if(!profile||!lock.current.tryAcquire())return;
  setBusy(true);
  const date=businessDate();
  try{
   const result=await finishCheckout({day:date,currentDay:businessDate,read:()=>readDay(profile.id,date),position:getPosition,end:pos=>api<{status?:string}>("/rest/v1/rpc/end_my_shift",{method:"POST",body:JSON.stringify({p_latitude:pos.latitude,p_longitude:pos.longitude,p_accuracy_m:pos.accuracy})})});
   // Invalidate any earlier reads before publishing the verified closed state.
   ++dayRead.current;setDaily(old=>({...old,work_date:date,shift_status:"ended"}));setVerifiedDay(date);
   await cancelShiftReminders().catch(()=>undefined);await cancelSmartArrivalReminder().catch(()=>undefined);
   if(result==="already_closed"){router.push("/sales")}
   else Alert.alert("تم إنهاء الشفت","هل قمت بتفعيل في فندق اليوم؟",[{text:"لا، تسجيل المبيعات",onPress:()=>router.push("/sales")},{text:"نعم",onPress:()=>router.push("/hotels")}]);
  }catch(e){Alert.alert("تعذر إنهاء الشفت",e instanceof Error?e.message:"تعذر التحقق من حالة الشفت. حدّث الشاشة وحاول مرة أخرى.")}
  finally{lock.current.release();setBusy(false);void load(true)}
 };
 const signOut=async()=>{await logout();await stopSmartAttendance();await cancelShiftReminders().catch(()=>undefined);router.replace("/")};
 const stats=useMemo(()=>{let present=0,absent=0,units=0,p35=0,p58=0,p75=0,p104=0;for(const d of monthDays){if(d.shift_status==="absent")absent++;else if(d.shift_status==="open"||d.shift_status==="ended")present++;units+=Number(d.total_units??0);p35+=Number(d.package_35??0);p58+=Number(d.package_58??0);p75+=Number(d.package_75??0);p104+=Number(d.package_104??0)}return{present,absent,units,p35,p58,p75,p104}},[monthDays]);
 if(loading||!profile)return <SafeAreaView style={[s.page,s.center]}><ActivityIndicator size="large" color="#168CFF"/><Text style={s.muted}>جاري تجهيز حسابك…</Text></SafeAreaView>;
 const mb=monthBounds(),sim=monthlySummary(monthDays,official,monthlyTarget/mb.days,businessDate());
 const dayReady=verifiedDay===businessDate(),shiftStatus=dayReady?(daily.shift_status??"not_started"):"unknown",monthPoints=official?sim.points:Number(month.total_points??0),eligibleTarget=official?sim.target:Number(month.eligible_target_points??0),remaining=Math.max(0,mb.days-sim.present-sim.absent),firstName=profile.full_name?.split(" ")[0]||"موظف";
 return <SafeAreaView style={s.page}>
  <View style={s.header}><Pressable style={s.menuBtn} accessibilityRole="button" accessibilityLabel="فتح القائمة" onPress={()=>setMenu(true)}><Text style={s.menuIcon}>☰</Text></Pressable><View style={{flex:1}}><Text style={s.brand}>مبيعات الجنوبية</Text><Text style={s.brandSub}>واجهة الموظف</Text></View><Pressable style={s.bell} onPress={()=>router.push("/notifications")}><Text style={s.bellText}>🔔</Text>{unread>0&&<View style={s.badge}><Text style={s.badgeText}>{unread>9?"9+":unread}</Text></View>}</Pressable></View>
  <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl tintColor="#168CFF" refreshing={refreshing} onRefresh={()=>{setRefreshing(true);load(true)}}/>}>
   <View style={s.hero}><View style={s.avatar}><Text style={s.avatarText}>{profile.full_name?.trim()?.[0]??"م"}</Text></View><View style={{flex:1}}><Text style={s.hello}>مرحبًا</Text><Text style={s.name}>{profile.full_name}</Text><Text style={s.role}>مندوب مبيعات</Text></View></View>
   {!!error&&<View style={s.error}><Text style={s.errorText}>{error}</Text></View>}
   <View style={s.pointsCard}><View style={s.rowBetween}><Text style={s.trophy}>🏆</Text><Text style={s.cardLabel}>إجمالي نقاطك هذا الشهر</Text></View><Text style={s.bigNumber}>{monthPoints.toLocaleString()}</Text><Text style={s.targetText}>من {eligibleTarget.toLocaleString()} نقطة حسب أيام الحضور</Text></View>
   <View style={s.pointsCard}><Text style={s.cardLabel}>نسبة الإنجاز حسب تقرير الإدارة</Text>{sim.percent===null?<Text style={s.targetText}>بانتظار اعتماد تقرير الإدارة</Text>:<><Text style={s.bigNumber}>{sim.percent}%</Text><Text style={s.targetText}>{sim.units} من {sim.simTarget} شريحة</Text><View style={s.progressTrack}><View style={[s.progressFill,{width:`${Math.min(100,Math.max(0,sim.percent))}%`}]}/></View></>}{achievementWarning(sim.percent)&&<Text style={[s.targetText,{color:theme.warning}]}>نسبة الإنجاز أقل من 90% • راجع المتبقي من التارقت</Text>}{sim.cutoff&&<Text style={s.targetText}>تقرير الإدارة حتى {sim.cutoff}{sim.hasLaterSimActivity?" • تشمل المبيعات اللاحقة غير المعتمدة من الشركة بعد":""}</Text>}{sim.pendingDays>0&&<Text style={s.targetText}>الشفت دون مبيعات معتمدة لا يغير النسبة</Text>}</View>
   <View style={s.three}><Metric label="أيام الحضور" value={String(sim.present)} tone="green"/><Metric label="أيام الغياب" value={String(sim.absent)} tone="red"/><Metric label="الأيام المتبقية" value={String(remaining)} tone="blue"/></View>
   <View style={s.monthCard}><Text style={s.sectionTitle}>ملخص الشهر</Text><View style={s.monthMain}><Text style={s.monthUnits}>{sim.units}</Text><Text style={s.monthUnitsLabel}>إجمالي الشرائح</Text></View><Text style={s.targetText}>الباقات المسجلة في التطبيق</Text><View style={s.packages}><Pack code="35" value={stats.p35}/><Pack code="58" value={stats.p58}/><Pack code="75" value={stats.p75}/><Pack code="104" value={stats.p104}/></View></View>
   <Pressable style={s.updateCard} onPress={()=>void requestSmartAttendance().then(ok=>Alert.alert(ok?"التنبيهات الذكية جاهزة":"الصلاحيات غير مكتملة",ok?"سيتم تنبيهك عند الاقتراب من موقع العمل دون فتح الشفت تلقائيًا.":"اسمح بالموقع دائمًا والإشعارات من إعدادات الجهاز.")).catch(()=>Alert.alert("تعذر تفعيل التنبيهات","حاول مرة أخرى"))}><View style={{flex:1}}><Text style={s.updateTitle}>التنبيهات الذكية</Text><Text style={s.updateSub}>تفعيل التذكير عند الاقتراب من أي موقع معتمد خلال الدوام. يرسل للإدارة حدث اقتراب فقط دون إحداثيات.</Text></View><Text style={s.updateBtn}>تفعيل</Text></Pressable><View style={s.locationCard}><Text style={s.pin}>📍</Text><View style={{flex:1}}><Text style={s.smallLabel}>موقع اليوم</Text><Text style={s.location}>{daily.assigned_location??"سيتم تحديد الموقع تلقائيًا عند بداية الشفت"}</Text></View></View>
   {shiftStatus==="not_started"&&<TouchableOpacity disabled={busy||!dayReady} style={[s.primary,(busy||!dayReady)&&{opacity:0.5}]} onPress={startShift}><Text style={s.primaryText}>{busy?"جاري تحديد موقعك…":"▶  بداية الشفت"}</Text><Text style={s.primaryHint}>يتم تحديد الموقع تلقائيًا والتحقق من نطاق 50 متر</Text></TouchableOpacity>}
   {shiftStatus==="open"&&<TouchableOpacity disabled={busy||!dayReady} style={[s.primary,(busy||!dayReady)&&{opacity:0.5}]} onPress={endShift}><Text style={s.primaryText}>{busy?"جاري الحفظ…":"إنهاء الشفت"}</Text></TouchableOpacity>}
   {shiftStatus==="ended"&&<TouchableOpacity disabled={busy||!dayReady} style={[s.primary,(busy||!dayReady)&&{opacity:0.5}]} onPress={()=>router.push("/sales")}><Text style={s.primaryText}>تسجيل / تعديل المبيعات</Text></TouchableOpacity>}
   {shiftStatus==="unknown"&&<TouchableOpacity disabled={busy} style={[s.primary,busy&&{opacity:0.5}]} onPress={()=>void load(true)}><Text style={s.primaryText}>تحديث حالة الشفت</Text></TouchableOpacity>}
   {shiftStatus==="absent"&&<View style={s.absent}><Text style={s.absentText}>غائب اليوم • لا يوجد تارجت لهذا اليوم</Text></View>}
   <View style={s.updateCard}><View><Text style={s.updateTitle}>تحديثات التطبيق</Text><Text style={s.updateSub}>{updateAvailable?"يوجد تحديث جديد متاح":"أنت تستخدم أحدث إصدار"}</Text></View><Pressable onPress={()=>router.push("/update")}><Text style={s.updateBtn}>عرض</Text></Pressable></View>
  </ScrollView>
  {menu&&<View style={s.overlay}><Pressable style={s.scrim} onPress={()=>setMenu(false)}/><View style={s.drawer}><View style={s.drawerHead}><View style={s.avatarSmall}><Text style={s.avatarText}>{profile.full_name?.trim()?.[0]??"م"}</Text></View><Text style={s.drawerName}>{profile.full_name}</Text></View><Drawer label="الرئيسية" icon="⌂" onPress={()=>setMenu(false)}/><Drawer label="تسجيل المبيعات" icon="▥" onPress={()=>{setMenu(false);router.push("/sales")}}/><Drawer label="تفعيلات الفنادق" icon="▦" onPress={()=>{setMenu(false);router.push("/hotels")}}/><Drawer label="الإشعارات" icon="🔔" onPress={()=>{setMenu(false);router.push("/notifications")}}/><Drawer label="تحديثات التطبيق" icon="⬆" badge={updateAvailable} onPress={()=>{setMenu(false);router.push("/update")}}/><View style={s.deviceNote}><Text style={s.deviceNoteTitle}>تغيير الجهاز</Text><Text style={s.deviceNoteText}>عند الدخول من جهاز جديد سيظهر لك زر إرسال طلب تغيير الجهاز للإدارة تلقائيًا.</Text></View><Pressable style={s.logout} onPress={signOut}><Text style={s.logoutText}>تسجيل الخروج</Text></Pressable></View></View>}
 </SafeAreaView>
}
function Metric({label,value,tone}:{label:string;value:string;tone:"green"|"red"|"blue"}){return <View style={[s.metric,tone==="green"?s.green:tone==="red"?s.red:s.blue]}><Text style={s.metricValue}>{value}</Text><Text style={s.metricLabel}>{label}</Text></View>}
function Pack({code,value}:{code:string;value:number}){return <View style={s.pack}><Text style={s.packCode}>{code}</Text><Text style={s.packValue}>{value}</Text></View>}
function Drawer({label,icon,onPress,badge}:{label:string;icon:string;onPress:()=>void;badge?:boolean}){return <Pressable style={s.drawerItem} onPress={onPress}><Text style={s.drawerIcon}>{icon}</Text><Text style={s.drawerLabel}>{label}</Text>{badge&&<View style={s.dot}/>}</Pressable>}
const s=StyleSheet.create({page:{flex:1,backgroundColor:theme.background},center:{alignItems:"center",justifyContent:"center"},muted:{color:theme.muted,marginTop:10},header:{height:68,paddingHorizontal:16,flexDirection:"row",alignItems:"center",gap:10,borderBottomWidth:1,borderBottomColor:theme.border},menuBtn:{width:42,height:42,alignItems:"center",justifyContent:"center"},menuIcon:{fontSize:26,color:theme.text},brand:{textAlign:"right",fontSize:20,fontWeight:"800",color:theme.text},brandSub:{textAlign:"right",color:theme.muted,fontSize:12,marginTop:2},bell:{width:42,height:42,alignItems:"center",justifyContent:"center",position:"relative"},bellText:{fontSize:22},badge:{position:"absolute",top:1,right:1,backgroundColor:"#FF4D5A",borderRadius:10,minWidth:18,height:18,alignItems:"center",justifyContent:"center"},badgeText:{color:theme.text,fontSize:10,fontWeight:"800"},content:{padding:16,paddingBottom:40},hero:{backgroundColor:theme.surface,borderWidth:1,borderColor:theme.border,borderRadius:20,padding:16,flexDirection:"row-reverse",alignItems:"center",gap:12,marginBottom:14},avatar:{width:62,height:62,borderRadius:31,backgroundColor:"#143A5D",alignItems:"center",justifyContent:"center"},avatarSmall:{width:44,height:44,borderRadius:22,backgroundColor:"#143A5D",alignItems:"center",justifyContent:"center"},avatarText:{color:theme.text,fontSize:24,fontWeight:"800"},hello:{color:theme.muted,textAlign:"right"},name:{color:theme.text,fontSize:20,fontWeight:"800",textAlign:"right",marginTop:2},role:{color:"#8BB5D8",textAlign:"right",marginTop:3},error:{backgroundColor:"#34171C",borderRadius:12,padding:12,marginBottom:12},errorText:{color:"#FF7A84",textAlign:"right"},pointsCard:{backgroundColor:theme.surface,borderRadius:20,borderWidth:1,borderColor:theme.border,padding:18,marginBottom:12},rowBetween:{flexDirection:"row",justifyContent:"flex-end",alignItems:"center",gap:8},trophy:{fontSize:22},cardLabel:{color:"#D8E7F5",fontSize:15,fontWeight:"800"},bigNumber:{color:theme.text,fontSize:38,fontWeight:"800",textAlign:"center",marginTop:10},targetText:{color:theme.muted,textAlign:"center",marginTop:2},progressTrack:{height:10,borderRadius:10,backgroundColor:theme.field,overflow:"hidden",marginTop:14},progressFill:{height:"100%",backgroundColor:"#24D18F"},percent:{color:"#6DE6B8",textAlign:"center",fontWeight:"800",marginTop:7},three:{flexDirection:"row",gap:8,marginBottom:12},metric:{flex:1,borderRadius:16,paddingVertical:14,paddingHorizontal:7,borderWidth:1},green:{backgroundColor:"#082D29",borderColor:"#0F8B67"},red:{backgroundColor:"#35191D",borderColor:"#8C303A"},blue:{backgroundColor:"#0B2741",borderColor:"#175A91"},metricValue:{color:theme.text,fontSize:22,fontWeight:"800",textAlign:"center"},metricLabel:{color:"#C3D1DE",fontSize:11,fontWeight:"800",textAlign:"center",marginTop:4},monthCard:{backgroundColor:theme.surface,borderWidth:1,borderColor:theme.border,borderRadius:20,padding:16,marginBottom:12},sectionTitle:{color:theme.text,fontWeight:"800",fontSize:17,textAlign:"right"},monthMain:{alignItems:"center",paddingVertical:12},monthUnits:{color:theme.text,fontSize:30,fontWeight:"800"},monthUnitsLabel:{color:theme.muted,marginTop:2},packages:{flexDirection:"row",gap:7},pack:{flex:1,backgroundColor:theme.field,borderRadius:13,padding:10,alignItems:"center"},packCode:{color:"#8BB5D8",fontWeight:"800"},packValue:{color:theme.text,fontSize:18,fontWeight:"800",marginTop:4},locationCard:{backgroundColor:theme.surface,borderWidth:1,borderColor:theme.border,borderRadius:17,padding:14,flexDirection:"row-reverse",alignItems:"center",gap:10,marginBottom:12},pin:{fontSize:24},smallLabel:{color:theme.muted,textAlign:"right",fontSize:12},location:{color:theme.text,fontWeight:"800",textAlign:"right",marginTop:3},primary:{backgroundColor:theme.accent,borderRadius:17,padding:15,marginBottom:12},primaryText:{color:theme.text,fontWeight:"800",fontSize:17,textAlign:"center"},primaryHint:{color:"#CBE7FF",fontSize:11,textAlign:"center",marginTop:5},absent:{backgroundColor:"#35191D",borderColor:"#8C303A",borderWidth:1,borderRadius:16,padding:16,marginBottom:12},absentText:{color:"#FF828C",textAlign:"center",fontWeight:"800"},updateCard:{backgroundColor:theme.surface,borderWidth:1,borderColor:theme.border,borderRadius:17,padding:14,flexDirection:"row",alignItems:"center",justifyContent:"space-between"},updateTitle:{color:theme.text,fontWeight:"800",textAlign:"right"},updateSub:{color:theme.muted,fontSize:12,marginTop:4,textAlign:"right"},updateBtn:{color:theme.link,fontWeight:"800",padding:8},overlay:{...StyleSheet.absoluteFillObject,flexDirection:"row-reverse"},scrim:{flex:1,backgroundColor:"rgba(0,0,0,.55)"},drawer:{width:"78%",backgroundColor:theme.field,paddingTop:34,paddingHorizontal:16,borderRightWidth:1,borderRightColor:theme.border},drawerHead:{alignItems:"center",paddingBottom:20,borderBottomWidth:1,borderBottomColor:theme.border,marginBottom:10},drawerName:{color:theme.text,fontWeight:"800",marginTop:8,textAlign:"center"},drawerItem:{flexDirection:"row-reverse",alignItems:"center",gap:12,paddingVertical:14,borderBottomWidth:1,borderBottomColor:theme.border},drawerIcon:{color:theme.link,fontSize:20,width:28,textAlign:"center"},drawerLabel:{color:"#E6F1FA",fontWeight:"800",fontSize:16,flex:1,textAlign:"right"},dot:{width:8,height:8,borderRadius:4,backgroundColor:"#28D896"},deviceNote:{backgroundColor:theme.surface,borderRadius:14,padding:12,marginTop:18},deviceNoteTitle:{color:theme.text,fontWeight:"800",textAlign:"right"},deviceNoteText:{color:"#83A0B7",fontSize:12,lineHeight:19,textAlign:"right",marginTop:5},logout:{borderWidth:1,borderColor:"#D84D59",borderRadius:14,padding:14,marginTop:"auto",marginBottom:28},logoutText:{color:theme.danger,fontWeight:"800",textAlign:"center"}});
