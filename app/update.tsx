import {SafeAreaView} from "react-native-safe-area-context";
import {theme} from "../lib/theme";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { checkForAppUpdate, downloadAndInstallUpdate, explainMissingUpdateUrl, UpdateInfo } from "../lib/updater";

export default function UpdateScreen() {
  const router = useRouter();
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error,setError]=useState("");
  const [progress, setProgress] = useState<number | null>(null);

  const refresh = async () => {
    setLoading(true);setError("");
    try { setInfo(await checkForAppUpdate()); }
    catch (e) {setInfo(null);setError(e instanceof Error?e.message:"تعذر فحص التحديث");}
    finally { setLoading(false); }
  };

  useEffect(() => { refresh(); }, []);

  const install = async () => {
    if(progress!==null)return;
    if (!info?.apkUrl) return explainMissingUpdateUrl();
    try {
      setProgress(0);
      await downloadAndInstallUpdate(info.apkUrl, setProgress);
    } catch (e) {
      Alert.alert("تعذر تثبيت التحديث", e instanceof Error ? e.message : "حاول مرة أخرى");
    } finally { setProgress(null); }
  };

  return <SafeAreaView style={s.page}>
    <View style={s.header}><Pressable onPress={() => router.back()}><Text style={s.back}>رجوع</Text></Pressable><Text style={s.title}>التحديثات</Text><View style={{width:40}}/></View>
    <ScrollView contentContainerStyle={{paddingBottom:24}}><View style={s.card}>
      <View style={s.logo}><Text style={s.logoSmall}>الوسام</Text><Text style={s.logoBig}>الجنوبية</Text></View>
      {loading ? <ActivityIndicator size="large"/> : error||!info?<><Text style={s.help}>{error||"تعذر التحقق من الإصدار"}</Text><Pressable disabled={progress!==null} style={s.secondary} onPress={refresh}><Text style={s.secondaryText}>إعادة المحاولة</Text></Pressable></>: <>
        <Text style={s.version}>الإصدار الحالي {info?.currentVersion} ({info?.currentBuild})</Text>
        <Text style={s.latest}>آخر إصدار {info?.latestVersion} ({info?.latestBuild})</Text>
        {!!info?.notes && <Text style={s.notes}>{info.notes}</Text>}
        {info?.available ? <Pressable disabled={progress!==null} style={[s.primary,progress!==null&&{opacity:0.65}]} onPress={install}><Text style={s.primaryText}>{progress === null ? "تنزيل وتثبيت التحديث" : `جاري التنزيل ${Math.round(progress * 100)}%`}</Text></Pressable> : <View style={s.ok}><Text style={s.okText}>أنت على آخر إصدار ✓</Text></View>}
        <Pressable style={s.secondary} onPress={refresh}><Text style={s.secondaryText}>فحص مرة أخرى</Text></Pressable>
      </>}
    </View>
    <Text style={s.help}>عند توفر APK جديد يتم تنزيله من داخل التطبيق، ثم يفتح مثبت أندرويد لإكمال التحديث فوق النسخة الحالية بدون حذفها.</Text>
  </ScrollView></SafeAreaView>;
}

const s = StyleSheet.create({
  page:{flex:1,backgroundColor:theme.background,padding:18},header:{flexDirection:"row-reverse",justifyContent:"space-between",alignItems:"center",marginBottom:26},back:{color:theme.link,fontWeight:"800"},title:{fontSize:24,fontWeight:"800",color:theme.text},card:{backgroundColor:theme.surface,borderRadius:28,padding:22,alignItems:"stretch"},logo:{alignSelf:"center",width:150,height:150,borderRadius:75,borderWidth:2,borderColor:theme.border,alignItems:"center",justifyContent:"center",marginBottom:18},logoSmall:{fontSize:16,fontWeight:"800",color:theme.text},logoBig:{fontSize:25,fontWeight:"800",color:theme.text,marginTop:4},version:{textAlign:"center",fontWeight:"800",color:theme.muted,marginTop:4},latest:{textAlign:"center",fontSize:18,fontWeight:"800",color:theme.text,marginTop:10},notes:{textAlign:"right",color:theme.muted,lineHeight:22,marginTop:18,backgroundColor:theme.field,padding:14,borderRadius:14},primary:{marginTop:18,backgroundColor:theme.accent,paddingVertical:16,borderRadius:16},primaryText:{textAlign:"center",color:theme.text,fontWeight:"800"},secondary:{marginTop:10,borderWidth:1,borderColor:theme.border,paddingVertical:14,borderRadius:16},secondaryText:{textAlign:"center",color:theme.text,fontWeight:"800"},ok:{marginTop:18,backgroundColor:theme.raised,padding:15,borderRadius:16},okText:{textAlign:"center",color:theme.success,fontWeight:"800"},help:{textAlign:"center",color:theme.muted,lineHeight:21,marginTop:18,paddingHorizontal:8}
});
