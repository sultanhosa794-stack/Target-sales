import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import * as SecureStore from "expo-secure-store";
import {AppState,Platform} from "react-native";
import {api,businessDate,distanceMeters,getStoredProfile} from "./backend";
import {ARRIVAL_RADIUS,withinWorkHours} from "./smartRules";

const TASK="target-sales-arrival-v170",STATE="ts-arrival-state-v170",CHANNEL="target-sales-attendance-v170";
type Site={id:string;name:string;latitude:number;longitude:number};
type Arrival={employee:string;date:string;region:string;ids:string[]};
type Config={employee:string;key:string;sites:Pick<Site,"id"|"name">[]};
let inflight:Promise<void>|null=null;
let eventQueue=Promise.resolve();
const employee=async()=>{const p=await getStoredProfile();return p?.role==="employee"?p:null};
async function read<T>(key:string):Promise<T|null>{try{return JSON.parse(await SecureStore.getItemAsync(key)??"null")}catch{return null}}
const write=(key:string,data:unknown)=>SecureStore.setItemAsync(key,JSON.stringify(data));
const CONFIG=STATE+"-config";
async function channel(){
 if(Platform.OS==="android") await Notifications.setNotificationChannelAsync(CHANNEL,{name:"تنبيهات الحضور الذكية",importance:Notifications.AndroidImportance.HIGH,sound:"default",vibrationPattern:[0,500,250,500]});
}
export async function cancelSmartArrivalReminder(){
 const row=await read<Arrival>(STATE);
 for(const id of row?.ids??[])await Notifications.cancelScheduledNotificationAsync(id).catch(()=>undefined);
 // Keep the same-day deduplication record; repeated boundary crossings do not spam.
 if(row)await write(STATE,{...row,ids:[]});
}
async function currentShift(id:string){
 const rows=await api<{shift_status?:string|null;assigned_location_id?:string|null}[]>(`/rest/v1/daily_operations?select=shift_status,assigned_location_id&employee_id=eq.${id}&work_date=eq.${businessDate()}&limit=1`);
 return rows?.[0]??{shift_status:"not_started",assigned_location_id:null};
}
async function preferences(id:string){
 const rows=await api<{shift_reminders:boolean}[]>(`/rest/v1/notification_preferences?select=shift_reminders&user_id=eq.${id}&limit=1`);
 return rows?.[0]?.shift_reminders!==false;
}
function queueArrival(region:string){eventQueue=eventQueue.then(()=>notifyArrival(region)).catch(()=>undefined);return eventQueue;}
async function notifyArrival(region:string){
 if(!withinWorkHours())return;
 const p=await employee();if(!p)return;
 const date=businessDate(),old=await read<Arrival>(STATE),config=await read<Config>(CONFIG);
 if(config?.employee!==p.id||!config.sites.some(s=>s.id===region)||old?.employee===p.id&&old.date===date)return;
 // Check server state immediately; never infer attendance from location alone.
 const [shift,allowed,permission]=await Promise.all([currentShift(p.id),preferences(p.id),Notifications.getPermissionsAsync()]);
 if((shift.shift_status??"not_started")!=="not_started"||!allowed||!permission.granted||date!==businessDate()||(shift.assigned_location_id&&shift.assigned_location_id!==region))return;
 if((await employee())?.id!==p.id)return;
 const site=config.sites.find(s=>s.id===region)!;
 await channel();
 const row:Arrival={employee:p.id,date,region,ids:[]};
 await write(STATE,row);
 const content={title:"تنبيه بدء الشفت",body:`أنت بالقرب من ${site.name}. يرجى فتح الشفت من داخل نطاق الحضور المعتمد.`,sound:"default",data:{kind:"smart_arrival",screen:"home"}};
 try{
  await Notifications.scheduleNotificationAsync({content,trigger:Platform.OS==="android"?{channelId:CHANNEL}:null});
  const next=new Date(Date.now()+5*60000);
  if(businessDate(next)===date&&withinWorkHours(next)){
   const id=await Notifications.scheduleNotificationAsync({content:{...content,title:"تذكير بفتح الشفت"},trigger:{type:Notifications.SchedulableTriggerInputTypes.DATE,date:next,channelId:Platform.OS==="android"?CHANNEL:undefined}});
   await write(STATE,{...row,ids:[id]});
  }
 }catch(e){await SecureStore.deleteItemAsync(STATE);throw e}
 // Inform the administrator of a proximity event only, not raw employee coordinates.
 await api("/rest/v1/smart_arrival_events",{method:"POST",body:JSON.stringify({employee_id:p.id,work_date:date,location_id:region})},"resolution=ignore-duplicates,return=minimal").catch(()=>undefined);
}
if(Platform.OS==="android"||Platform.OS==="ios"){
 TaskManager.defineTask(TASK,async ({data,error}: {data:unknown;error:unknown})=>{
  if(error||!data)return;
  const event=data as {eventType:Location.GeofencingEventType;region:Location.LocationRegion};
  eventQueue=eventQueue.then(async()=>{
   const id=event.region?.identifier;if(!id)return;
   if(event.eventType===Location.GeofencingEventType.Enter)await notifyArrival(id);
   else if(event.eventType===Location.GeofencingEventType.Exit){const state=await read<Arrival>(STATE);if(state?.region===id)await cancelSmartArrivalReminder()}
  }).catch(()=>undefined);
  return eventQueue;
 });
}
export async function stopSmartAttendance(){
 if(Platform.OS!=="android"&&Platform.OS!=="ios")return;
 await SecureStore.deleteItemAsync(CONFIG).catch(()=>undefined);
 await Location.hasStartedGeofencingAsync(TASK).then(active=>active?Location.stopGeofencingAsync(TASK):undefined).catch(()=>undefined);
 await cancelSmartArrivalReminder().catch(()=>undefined);
}
export async function requestSmartAttendance(){
 const p=await employee();if(!p)return false;
 const foreground=await Location.requestForegroundPermissionsAsync();
 if(!foreground.granted)return false;
 const background=await Location.requestBackgroundPermissionsAsync();
 const notification=await Notifications.requestPermissionsAsync();
 if(!background.granted||!notification.granted)return false;
 await api("/rest/v1/notification_preferences?on_conflict=user_id",{method:"POST",body:JSON.stringify({user_id:p.id,shift_reminders:true})},"resolution=merge-duplicates,return=minimal");
 await refreshSmartAttendance();
 return await Location.hasStartedGeofencingAsync(TASK);
}
async function refresh(){
 if(Platform.OS!=="android"&&Platform.OS!=="ios")return;
 const p=await employee();if(!p){await stopSmartAttendance();return}
 const [fg,bg,notification,services]=await Promise.all([Location.getForegroundPermissionsAsync(),Location.getBackgroundPermissionsAsync(),Notifications.getPermissionsAsync(),Location.hasServicesEnabledAsync()]);
 // Telemetry is advisory, never used to approve/deny attendance.
 await api("/rest/v1/employee_operational_status?on_conflict=employee_id",{method:"POST",body:JSON.stringify({employee_id:p.id,location_granted:fg.granted,background_granted:bg.granted,notifications_granted:notification.granted,location_enabled:services,permissions_checked_at:new Date().toISOString()})},"resolution=merge-duplicates,return=minimal").catch(()=>undefined);
 if(!fg.granted||!bg.granted||!notification.granted||!services){await stopSmartAttendance();return}
 const [shift,allowed,sites]=await Promise.all([currentShift(p.id),preferences(p.id),api<Site[]>("/rest/v1/work_locations?select=id,name,latitude,longitude&active=eq.true&order=id")]);
 if(!allowed){await stopSmartAttendance();return}
 if((shift.shift_status??"not_started")!=="not_started")await cancelSmartArrivalReminder();
 let selected=(sites??[]).filter(s=>Number.isFinite(s.latitude)&&Number.isFinite(s.longitude));
 const cap=Platform.OS==="ios"?20:100;
 // Native geofence limits. On iOS register the closest eligible work sites.
 if(selected.length>cap){
  const pos=await Location.getLastKnownPositionAsync({maxAge:300000})??await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced});
  selected=selected.sort((a,b)=>distanceMeters(pos.coords.latitude,pos.coords.longitude,a.latitude,a.longitude)-distanceMeters(pos.coords.latitude,pos.coords.longitude,b.latitude,b.longitude)).slice(0,cap);
 }
 if(!selected.length){await stopSmartAttendance();return}
 if((await employee())?.id!==p.id)return;
 const details=JSON.stringify(selected.map(s=>[s.id,s.latitude,s.longitude,s.name]));
 const key=String(Array.from(details).reduce((hash,c)=>Math.imul(hash^c.charCodeAt(0),16777619)|0,2166136261));
 const prev=await read<Config>(CONFIG);
 if(prev?.key!==key||prev.employee!==p.id||!await Location.hasStartedGeofencingAsync(TASK)){
  await write(CONFIG,{employee:p.id,key,sites:selected.map(({id,name})=>({id,name}))});
  try{await Location.startGeofencingAsync(TASK,selected.map(s=>({identifier:s.id,latitude:s.latitude,longitude:s.longitude,radius:ARRIVAL_RADIUS,notifyOnEnter:true,notifyOnExit:true})))}catch(e){await SecureStore.deleteItemAsync(CONFIG);throw e}
 }
 // Handles devices already inside a site when permissions are first granted.
 if(withinWorkHours()&&(shift.shift_status??"not_started")==="not_started"){
  const pos=await Location.getLastKnownPositionAsync({maxAge:60000,requiredAccuracy:75});
  if(pos){
   const nearest=selected.map(s=>({s,d:distanceMeters(pos.coords.latitude,pos.coords.longitude,s.latitude,s.longitude)})).sort((a,b)=>a.d-b.d)[0];
   if(nearest&&nearest.d<=ARRIVAL_RADIUS)await queueArrival(nearest.s.id);
  }
 }
}
export function refreshSmartAttendance(){
 if(!inflight)inflight=refresh().catch(()=>undefined).finally(()=>{inflight=null});
 return inflight;
}
export function startSmartAttendance(){
 const run=()=>void refreshSmartAttendance();
 run();
 const listener=AppState.addEventListener("change",state=>{if(state==="active")run()});
 const timer=setInterval(()=>{if(AppState.currentState==="active")run()},5*60000);
 return()=>{listener.remove();clearInterval(timer)};
}
