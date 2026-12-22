import {SafeAreaView} from "react-native-safe-area-context";
import {theme} from "../lib/theme";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { api, getStoredProfile } from "../lib/backend";
import {refreshSmartAttendance,stopSmartAttendance} from "../lib/smartAttendance";
import {cancelShiftReminders,scheduleEveningShiftReminders} from "../lib/notifications";

type Row = {
  id: string;
  title: string;
  body: string;
  type: string;
  read_at?: string | null;
  created_at: string;
};

export default function NotificationsScreen() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [shiftReminders,setShiftReminders]=useState(true);
  const [isEmployee,setIsEmployee]=useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const p = await getStoredProfile();
      if (!p) return router.replace("/");
      setIsEmployee(p.role==="employee");
      const [data,prefs] = await Promise.all([
        api<Row[]>(`/rest/v1/notifications?select=id,title,body,type,read_at,created_at&user_id=eq.${p.id}&order=created_at.desc&limit=100`),
        api<{shift_reminders:boolean}[]>(`/rest/v1/notification_preferences?select=shift_reminders&user_id=eq.${p.id}&limit=1`)
      ]);
      setRows(data ?? []);setShiftReminders(prefs?.[0]?.shift_reminders??true);
    } catch(e) {setError(e instanceof Error?e.message:"تعذر تحميل الإشعارات");} finally {
      setLoading(false);
    }
  }, [router]);

  const toggleReminders=async(value:boolean)=>{
    if(busy)return;setBusy(true);
    try{const p=await getStoredProfile();if(!p)return;
      await api(`/rest/v1/notification_preferences?on_conflict=user_id`,{method:"POST",body:JSON.stringify({user_id:p.id,shift_reminders:value})},"resolution=merge-duplicates,return=minimal");
      setShiftReminders(value);if(value){await scheduleEveningShiftReminders();await refreshSmartAttendance()}else{await cancelShiftReminders();await stopSmartAttendance()}
    }catch(e){setError(e instanceof Error?e.message:"تعذر حفظ تفضيل التنبيه")}finally{setBusy(false)}
  };

  useEffect(() => { load(); }, [load]);
  const confirmRead=async(id:string)=>{
   if(busy)return;setBusy(true);
   try{const p=await getStoredProfile();if(!p)return;await api(`/rest/v1/notifications?id=eq.${id}&user_id=eq.${p.id}&read_at=is.null`,{method:"PATCH",body:JSON.stringify({read_at:new Date().toISOString()})},"return=minimal");await load()}catch(e){setError(e instanceof Error?e.message:"تعذر تأكيد القراءة")}finally{setBusy(false)}
  };

  const markAllRead = async () => {
    if(busy)return;
    setBusy(true);
    try {
    const p = await getStoredProfile();
    if (!p) return;
    await api(`/rest/v1/notifications?user_id=eq.${p.id}&read_at=is.null`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ read_at: new Date().toISOString() }),
    });
    await load();
    } catch(e){setError(e instanceof Error?e.message:"تعذر تحديث الإشعارات");} finally{setBusy(false);}
  };

  if (loading) return <SafeAreaView style={[s.page, s.center]}><ActivityIndicator size="large"/></SafeAreaView>;

  return <SafeAreaView style={s.page}>
    <View style={s.header}>
      <Pressable onPress={() => router.back()}><Text style={s.back}>رجوع</Text></Pressable>
      <Text style={s.title}>الإشعارات</Text>
      <Pressable disabled={busy} onPress={markAllRead}><Text style={s.read}>تحديد الكل كمقروء</Text></Pressable>
    </View>
    <ScrollView contentContainerStyle={s.content}>
      {isEmployee&&<View style={s.card}><View style={s.row}><Switch value={shiftReminders} disabled={busy} onValueChange={toggleReminders}/><View style={{flex:1}}><Text style={s.cardTitle}>تذكير بداية الشفت</Text><Text style={s.body}>تذكير صوتي عند الاقتراب من موقع معتمد، وتذكير احتياطي حسب وقت الدوام؛ يتوقف عند بدء الشفت.</Text></View></View></View>}
      {!!error&&<Pressable style={s.card} onPress={load}><Text style={s.body}>{error} — اضغط لإعادة المحاولة</Text></Pressable>}
      {!error&&rows.length === 0 && <View style={s.empty}><Text style={s.emptyText}>لا توجد إشعارات حاليًا</Text></View>}
      {rows.map((n) => <View key={n.id} style={[s.card, !n.read_at && s.unread]}>
        <View style={s.row}><Text style={s.icon}>{iconFor(n.type)}</Text><View style={{flex:1}}><Text style={s.cardTitle}>{n.title}</Text><Text style={s.body}>{n.body}</Text><Text style={s.time}>{formatDate(n.created_at)}</Text>{n.type.startsWith("announcement_")&&<Pressable disabled={busy||!!n.read_at} onPress={()=>void confirmRead(n.id)}><Text style={s.read}>{n.read_at?"تم تأكيد القراءة":"تأكيد قراءة التعميم"}</Text></Pressable>}</View></View>
      </View>)}
    </ScrollView>
  </SafeAreaView>;
}

function iconFor(type: string) {
  if (type.includes("shift_start")) return "🟢";
  if (type.includes("shift_end")) return "🔵";
  if (type.includes("absence")) return "🔴";
  if (type.includes("device")) return "📱";
  if (type.includes("sales")) return "💰";
  return "🔔";
}
function formatDate(v: string) {
  try { return new Date(v).toLocaleString("ar-SA"); } catch { return v; }
}

const s = StyleSheet.create({
  page:{flex:1,backgroundColor:theme.background},center:{alignItems:"center",justifyContent:"center"},header:{padding:18,flexDirection:"row-reverse",alignItems:"center",justifyContent:"space-between",gap:8},title:{fontSize:24,fontWeight:"800",color:theme.text},back:{fontWeight:"800",color:theme.link},read:{fontSize:11,fontWeight:"800",color:theme.success},content:{paddingHorizontal:18,paddingBottom:50},card:{backgroundColor:theme.surface,borderRadius:18,padding:15,marginBottom:10,borderWidth:1,borderColor:theme.border},unread:{borderColor:theme.link,backgroundColor:theme.raised},row:{flexDirection:"row-reverse",gap:12,alignItems:"center"},icon:{fontSize:22},cardTitle:{textAlign:"right",fontWeight:"800",fontSize:16,color:theme.text},body:{textAlign:"right",color:theme.muted,marginTop:6,lineHeight:21},time:{textAlign:"right",color:theme.muted,fontSize:11,marginTop:8},empty:{backgroundColor:theme.surface,padding:28,borderRadius:18},emptyText:{textAlign:"center",color:theme.muted,fontWeight:"800"}
});
