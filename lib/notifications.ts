import { AppState, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import Constants from "expo-constants";
import { api, businessDate, getStoredProfile } from "./backend";
import {reminderDate} from "./smartRules";

const SHIFT_IDS_KEY = "target_sales_shift_notification_ids";
Notifications.setNotificationHandler({handleNotification:async()=>({shouldPlaySound:true,shouldSetBadge:true,shouldShowBanner:true,shouldShowList:true})});
function expoProjectId(){const eas=(Constants.expoConfig?.extra as any)?.eas?.projectId;return Constants.easConfig?.projectId??(typeof eas==="string"?eas:undefined)}
const CHANNEL_ID = "target-sales-alerts";
let registrationInFlight: Promise<string> | null = null;
let lastRegistrationError: string | null = null;
export function getPushRegistrationError(){return lastRegistrationError}
async function ensureAndroidChannel(){
 if(Platform.OS==="android") await Notifications.setNotificationChannelAsync(CHANNEL_ID,{name:"تنبيهات Target & Sales",importance:Notifications.AndroidImportance.MAX,vibrationPattern:[0,500,250,500],sound:"default",lockscreenVisibility:Notifications.AndroidNotificationVisibility.PUBLIC});
}
async function performTokenRegistration(){
 if(Platform.OS!=="android"&&Platform.OS!=="ios") throw new Error("الإشعارات غير مدعومة على هذه المنصة.");
 const profile=await getStoredProfile();
 if(!profile) throw new Error("لا توجد جلسة مستخدم محفوظة لتسجيل الإشعارات.");
 const projectId=expoProjectId();
 if(!projectId) throw new Error("تعذر تحديد مشروع Expo للإشعارات.");
 await ensureAndroidChannel();
 const existing=await Notifications.getPermissionsAsync();
 const permission=existing.granted?existing:await Notifications.requestPermissionsAsync();
 if(!permission.granted) throw new Error("يجب السماح بالإشعارات من إعدادات الجهاز.");
 const token=(await Notifications.getExpoPushTokenAsync({projectId})).data;
 if(!token||!token.startsWith("ExponentPushToken[")&&!token.startsWith("ExpoPushToken[")) throw new Error("لم يتم استلام رمز Expo صالح؛ تحقق من إعداد Firebase والاتصال.");
 await api("/rest/v1/rpc/register_my_push_token",{method:"POST",body:JSON.stringify({p_expo_token:token,p_platform:Platform.OS,p_device_label:"Target & Sales"})});
 lastRegistrationError=null;
 return token;
}
export function registerRemotePushToken(){
 if(!registrationInFlight) registrationInFlight=performTokenRegistration().catch(error=>{
  lastRegistrationError=error instanceof Error?error.message:"تعذر تسجيل رمز الإشعارات";
  console.warn("Push token registration failed:",lastRegistrationError);
  throw error;
 }).finally(()=>{registrationInFlight=null});
 return registrationInFlight;
}
export async function prepareNotifications(){
 try{await registerRemotePushToken();return {registered:true,error:null}}
 catch(error){return {registered:false,error:error instanceof Error?error.message:"تعذر تسجيل الجهاز للإشعارات"}}
}
// Retry when the app returns to the foreground (including after network/Firebase recovery).
let foregroundListenerInstalled=false;
export function enablePushRegistrationRetry(){
 if(foregroundListenerInstalled)return;
 foregroundListenerInstalled=true;
 AppState.addEventListener("change",state=>{if(state==="active")void prepareNotifications()});
}
export async function cancelShiftReminders(){const raw=await SecureStore.getItemAsync(SHIFT_IDS_KEY);if(!raw)return;try{const ids:string[]=JSON.parse(raw);await Promise.all(ids.map(id=>Notifications.cancelScheduledNotificationAsync(id).catch(()=>undefined)))}finally{await SecureStore.deleteItemAsync(SHIFT_IDS_KEY)}}
function eveningReminderTimes(now:Date){const day=businessDate(now);return [20,35,50].map(minute=>reminderDate(day,15,minute)).filter(t=>t>now)}
export async function scheduleCheckoutReminder(){await cancelShiftReminders();await ensureAndroidChannel();const p=await getStoredProfile();if(p?.role!=="employee")return;const day=businessDate();const rows=await api<{shift_status:string}[]>(`/rest/v1/daily_operations?select=shift_status&employee_id=eq.${p.id}&work_date=eq.${day}&limit=1`);if(rows?.[0]?.shift_status!=="open")return;const when=reminderDate(day,1,30);if(when<=new Date())return;const id=await Notifications.scheduleNotificationAsync({content:{title:"تذكير إنهاء الشفت",body:"تأكد من إنهاء الشفت وتسجيل مبيعاتك قبل انتهاء الدوام.",sound:"default",data:{screen:"home",kind:"checkout_reminder"}},trigger:{type:Notifications.SchedulableTriggerInputTypes.DATE,date:when,channelId:Platform.OS==="android"?CHANNEL_ID:undefined}});await SecureStore.setItemAsync(SHIFT_IDS_KEY,JSON.stringify([id]))}
export async function scheduleEveningShiftReminders(){await prepareNotifications();await cancelShiftReminders();const profile=await getStoredProfile();if(!profile)return 0;
 const prefs=await api<{shift_reminders:boolean}[]>(`/rest/v1/notification_preferences?select=shift_reminders&user_id=eq.${profile.id}&limit=1`);
 if(prefs?.[0]?.shift_reminders===false)return 0;
 const daily=await api<{shift_status:string;assigned_location?:string|null}[]>(`/rest/v1/daily_operations?select=shift_status,assigned_location&employee_id=eq.${profile.id}&work_date=eq.${businessDate()}&limit=1`);
 if((daily?.[0]?.shift_status??"not_started")!=="not_started")return 0;
 const now=new Date(),ids:string[]=[];for(const when of eveningReminderTimes(now)){const id=await Notifications.scheduleNotificationAsync({content:{title:"حان وقت بداية الشفت",body:"ابدأ الشفت من موقعك المعتمد. سيتوقف التنبيه فور بدء الشفت.",sound:"default",data:{screen:"home",kind:"shift_reminder"}},trigger:{type:Notifications.SchedulableTriggerInputTypes.DATE,date:when,channelId:Platform.OS==="android"?"target-sales-alerts":undefined}});ids.push(id)}await SecureStore.setItemAsync(SHIFT_IDS_KEY,JSON.stringify(ids));return ids.length}
export async function showLocalNotification(title:string,body:string,type="general"){await prepareNotifications();await Notifications.scheduleNotificationAsync({content:{title,body,sound:"default",data:{type}},trigger:null})}
// At most one warning per workday; only company-based achievement is used.
export async function warnLowAchievement(percent:number|null){
 if(percent===null||!Number.isFinite(percent)||percent>=90)return;
 const p=await getStoredProfile();if(p?.role!=="employee")return;
 const permission=await Notifications.getPermissionsAsync();if(!permission.granted)return;
 const key="ts_target_warning_"+p.id+"_"+businessDate();
 if(await SecureStore.getItemAsync(key))return;
 await SecureStore.setItemAsync(key,"1");
 try{await ensureAndroidChannel();await Notifications.scheduleNotificationAsync({content:{title:"متابعة التارقت",body:`نسبتك حسب تقرير الإدارة ${percent}%؛ راجع المتبقي لتحقيق التارقت.`,sound:"default",data:{kind:"target_warning",screen:"home"}},trigger:Platform.OS==="android"?{channelId:CHANNEL_ID}:null})}catch{await SecureStore.deleteItemAsync(key)}
}
