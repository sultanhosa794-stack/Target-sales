import {useCallback,useEffect,useRef,useState} from "react";
import {ActivityIndicator,AppState,Linking,Modal,Platform,Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import {theme} from "./theme";
import {downloadAndInstallUpdate,fetchOfficialRelease,installedVersion} from "./updater";
import {OfficialRelease,requiredRelease,validOfficialRelease} from "./updatePolicy";

const CACHE_KEY="target_sales_required_release_v1";
const MIN_CHECK_INTERVAL=60_000;
async function cachedRelease(){
 try{const raw=await SecureStore.getItemAsync(CACHE_KEY);return raw?validOfficialRelease(JSON.parse(raw)):null}catch{return null}
}

export default function MandatoryUpdateGate(){
 const [checking,setChecking]=useState(Platform.OS==="android");
 const [required,setRequired]=useState<OfficialRelease|null>(null);
 const [refreshing,setRefreshing]=useState(false);
 const [progress,setProgress]=useState<number|null>(null);
 const [error,setError]=useState("");
 const [installOpened,setInstallOpened]=useState(false);
 const current=useRef(installedVersion()).current;
 const known=useRef<OfficialRelease|null>(null);
 const alive=useRef(true),inFlight=useRef(false),installing=useRef(false),lastChecked=useRef(0);
 const check=useCallback(async(force=false)=>{
  if(Platform.OS!=="android"||inFlight.current||(!force&&Date.now()-lastChecked.current<MIN_CHECK_INTERVAL))return;
  inFlight.current=true;lastChecked.current=Date.now();
  if(alive.current)setRefreshing(true);
  try{
   const cache=known.current??await cachedRelease();
   known.current=cache;
   const remembered=requiredRelease(Platform.OS,current.currentBuild,null,cache);
   if(remembered&&alive.current){setRequired(remembered);setChecking(false)}
   try{
    const latest=await fetchOfficialRelease();
    known.current=latest;
    const next=requiredRelease(Platform.OS,current.currentBuild,latest,cache);
    if(alive.current)setRequired(next);
    if(next){
     // Keep only minimal release metadata (no user data) across restarts and offline checks.
     await SecureStore.setItemAsync(CACHE_KEY,JSON.stringify({...next,notes:null})).catch(()=>undefined);
    }else await SecureStore.deleteItemAsync(CACHE_KEY).catch(()=>undefined);
   }catch{
    if(alive.current)setRequired(remembered);
   }
  }finally{
   inFlight.current=false;
   if(alive.current){setChecking(false);setRefreshing(false)}
  }
 },[current.currentBuild]);
 useEffect(()=>{
  alive.current=true;
  if(Platform.OS!=="android")return;
  void check(true);
  const sub=AppState.addEventListener("change",state=>{if(state==="active")void check()});
  const interval=setInterval(()=>{if(AppState.currentState==="active")void check()},5*60_000);
  return()=>{alive.current=false;sub.remove();clearInterval(interval)};
 },[check]);

 const install=async()=>{
  if(!required||installing.current)return;
  installing.current=true;setProgress(0);setError("");setInstallOpened(false);
  try{
   await downloadAndInstallUpdate(required.apkUrl,value=>{if(alive.current)setProgress(value)});
   if(alive.current)setInstallOpened(true);
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:"تعذر بدء تثبيت التحديث")}
  finally{installing.current=false;if(alive.current)setProgress(null)}
 };
 const openOfficial=async()=>{if(!required||installing.current)return;try{await Linking.openURL(required.apkUrl)}catch{setError("تعذر فتح رابط التحميل الرسمي")}};
 if(Platform.OS!=="android"||(!checking&&!required))return null;
 // A native full-screen modal covers every route, including login, deep links and every role.
 // Android's back button is deliberately handled without dismissing the mandatory update.
 return <Modal visible animationType="none" presentationStyle="fullScreen" onRequestClose={()=>undefined}>
  <SafeAreaView style={s.page}>
   {checking&&!required?<View style={s.center}><ActivityIndicator size="large" color={theme.link}/><Text style={s.detail}>جاري التحقق من تحديث التطبيق…</Text></View>:
    required&&<ScrollView contentContainerStyle={s.content} bounces={false}>
     <Text style={s.brand}>Target &amp; Sales</Text>
     <View style={s.rule}><Text style={s.ruleText}>تحديث إلزامي لجميع الحسابات</Text></View>
     <View style={s.center}>
      <View style={s.icon}><Text style={s.arrow}>↓</Text></View>
      <Text style={s.title}>إصدار جديد جاهز للتثبيت</Text>
      <Text style={s.detail}>حدّث التطبيق قبل المتابعة للحصول على أحدث الإصلاحات والوظائف.</Text>
      <View style={s.versions}>
       <View style={s.versionBlock}><Text style={s.eyebrow}>إصدارك الحالي</Text><Text style={s.version}>{current.currentVersion}</Text><Text style={s.eyebrow}>Build {current.currentBuild}</Text></View>
       <Text style={s.transition}>←</Text>
       <View style={s.versionBlock}><Text style={s.eyebrow}>الإصدار المطلوب</Text><Text style={[s.version,{color:theme.link}]}>{required.version}</Text><Text style={s.eyebrow}>Build {required.build}</Text></View>
      </View>
     </View>
     <View style={s.actions}>
      {progress!==null&&<View style={s.track}><View style={[s.fill,{width:`${Math.round(progress*100)}%`}]}/></View>}
      {!!error&&<Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
      {installOpened&&<Text style={s.detail}>أكمل التثبيت من نافذة أندرويد. ستبقى هذه الشاشة حتى يتم التحديث.</Text>}
      <Pressable accessibilityRole="button" disabled={progress!==null} onPress={install} style={[s.primary,progress!==null&&{opacity:.65}]}><Text style={s.primaryText}>{progress===null?"تحديث التطبيق الآن":`جاري تنزيل التحديث ${Math.round(progress*100)}%`}</Text></Pressable>
      <Pressable accessibilityRole="button" disabled={refreshing||progress!==null} onPress={()=>void check(true)} style={s.secondary}><Text style={s.secondaryText}>{refreshing?"جاري التحقق…":"إعادة فحص الإصدار"}</Text></Pressable>
      {!!error&&<Pressable accessibilityRole="button" disabled={progress!==null} onPress={openOfficial} style={s.secondary}><Text style={s.secondaryText}>فتح رابط التحميل الرسمي</Text></Pressable>}
      <Text style={s.footer}>لا تحذف التطبيق الحالي. سيُثبّت التحديث فوقه مع بقاء بياناتك محفوظة.</Text>
     </View>
    </ScrollView>}
  </SafeAreaView>
 </Modal>;
}
const s=StyleSheet.create({
 page:{flex:1,backgroundColor:theme.background},content:{flexGrow:1,padding:24,justifyContent:"space-between",gap:24},brand:{fontSize:17,color:theme.muted,fontWeight:"800",textAlign:"left",letterSpacing:.5},rule:{alignSelf:"flex-start",backgroundColor:theme.raised,borderColor:theme.border,borderWidth:1,borderRadius:10,paddingVertical:9,paddingHorizontal:12},ruleText:{fontSize:13,color:theme.warning,fontWeight:"800"},center:{flex:1,justifyContent:"center",alignItems:"center",gap:16,paddingVertical:20},icon:{width:82,height:82,borderRadius:22,backgroundColor:theme.raised,borderWidth:1,borderColor:theme.border,justifyContent:"center",alignItems:"center"},arrow:{color:theme.link,fontWeight:"900",fontSize:46},title:{color:theme.text,fontSize:27,fontWeight:"900",textAlign:"center"},detail:{textAlign:"center",color:theme.muted,fontSize:15,lineHeight:24},versions:{width:"100%",borderWidth:1,borderColor:theme.border,backgroundColor:theme.surface,borderRadius:16,padding:17,flexDirection:"row-reverse",alignItems:"center",justifyContent:"center",gap:12},versionBlock:{flex:1,alignItems:"center",gap:6},eyebrow:{color:theme.muted,fontSize:12,textAlign:"center"},version:{fontSize:23,fontWeight:"900",color:theme.text},transition:{fontSize:24,color:theme.muted},actions:{gap:12},primary:{paddingVertical:17,borderRadius:14,backgroundColor:theme.accent},primaryText:{textAlign:"center",color:theme.text,fontSize:17,fontWeight:"800"},secondary:{paddingVertical:11,alignItems:"center"},secondaryText:{color:theme.link,fontSize:14,fontWeight:"700"},footer:{textAlign:"center",color:theme.muted,fontSize:12,lineHeight:20},error:{color:theme.danger,textAlign:"center",fontSize:14},track:{height:7,backgroundColor:theme.surface,borderRadius:5,overflow:"hidden"},fill:{height:7,backgroundColor:theme.link,borderRadius:5}
});
