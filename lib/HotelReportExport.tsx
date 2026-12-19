import {useRef,useState} from "react";
import {Alert,Pressable,StyleSheet,Text,View} from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import {api,businessDate,getStoredProfile} from "./backend";
import {theme} from "./theme";
import {hotelReportHtml,ReportScope,ReportData,HotelReportRow,HotelReportEmployee,HotelReportLocation,HotelReportOption,OfficialHotelReport} from "./hotelReport";

const choices:{key:ReportScope;label:string}[]=[
 {key:"day",label:"PDF يومي"},
 {key:"month",label:"PDF شهري"},
 {key:"official",label:"PDF تقرير الإدارة"},
 {key:"all",label:"PDF شامل"}
];
// Use stable ordered pagination. Continue until the server returns no rows, even if its row limit is below the requested limit.
async function allRows<T>(path:string):Promise<T[]>{
 const rows:T[]=[];
 for(let offset=0,attempt=0;attempt<300;attempt++){
  const page=await api<T[]>(path+`&limit=250&offset=${offset}`,{headers:{"Cache-Control":"no-cache"}});
  if(!Array.isArray(page))throw new Error("تعذر قراءة بيانات التقرير");
  if(!page.length)return rows;
  rows.push(...page);offset+=page.length;
 }
 throw new Error("حجم التقرير كبير جدًا؛ اختر فترة أقصر لضمان اكتمال البيانات");
}
async function loadReport(date:string,scope:ReportScope):Promise<ReportData>{
 const p=await getStoredProfile();
 if(!p||!["system_admin","manager"].includes(p.role))throw new Error("تصدير التقرير متاح للإدارة المصرح لها فقط");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error("التاريخ المحدد غير صالح");
 const today=businessDate();
 if(date>today)throw new Error("اختر تاريخ اليوم أو تاريخًا سابقًا");
 const y=Number(date.slice(0,4)),m=Number(date.slice(5,7)),monthStart=date.slice(0,7)+"-01";
 const calendarEnd=date.slice(0,7)+"-"+String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,"0");
 const monthEnd=calendarEnd<today?calendarEnd:today;
 const from=scope==="day"?date:monthStart,until=scope==="day"?date:monthEnd;
 const [records,employees,locations,catalog,reports]=await Promise.all([
  scope==="official"?Promise.resolve([] as HotelReportRow[]):allRows<HotelReportRow>(`/rest/v1/hotel_activations?select=id,employee_id,hotel_location_id,business_date,activation_count,employee:profiles!hotel_activations_employee_id_fkey(full_name),hotel_location:work_locations!hotel_activations_hotel_location_id_fkey(name)&business_date=gte.${from}&business_date=lte.${until}&order=business_date.asc,id.asc`),
  scope==="official"?Promise.resolve([] as HotelReportEmployee[]):allRows<HotelReportEmployee>("/rest/v1/profiles?select=id,full_name,username,active&role=eq.employee&order=id.asc"),
  allRows<HotelReportLocation>("/rest/v1/work_locations?select=id,name&order=id.asc"),
  allRows<HotelReportOption>("/rest/v1/hotel_activation_locations?select=location_id,display_name&active=eq.true&order=sort_order.asc,location_id.asc"),
  scope==="day"?Promise.resolve([] as {after_data:OfficialHotelReport}[]):api<{after_data:OfficialHotelReport}[]>(`/rest/v1/audit_logs?select=after_data&entity_type=eq.company_hotel_period_report&entity_id=like.${monthStart}/*&order=created_at.desc,id.desc&limit=1`,{headers:{"Cache-Control":"no-cache"}})
 ]);
 const candidate=reports?.[0]?.after_data;
 const official=candidate&&candidate.period_start===monthStart&&Array.isArray(candidate.hotels)?candidate:null;
 return{date,monthStart,monthEnd,records,employees,locations,catalog,official};
}
export default function HotelReportExport({date}:{date:string}){
 const [working,setWorking]=useState<ReportScope|null>(null);
 const busy=useRef(false);
 const exportPdf=async(scope:ReportScope)=>{
  if(busy.current)return;busy.current=true;setWorking(scope);
  try{
   if(!await Sharing.isAvailableAsync())throw new Error("المشاركة غير متاحة على هذا الجهاز");
   const data=await loadReport(date,scope);
   const result=await Print.printToFileAsync({html:hotelReportHtml(data,scope)});
   const name=scope==="day"?data.date:data.monthStart.slice(0,7);
   if(!FileSystem.cacheDirectory)throw new Error("تعذر الوصول إلى مجلد الملفات");
   const uri=FileSystem.cacheDirectory+`Target-Sales-Hotels-${scope}-${name}-${Date.now()}.pdf`;
   await FileSystem.copyAsync({from:result.uri,to:uri});
   await Sharing.shareAsync(uri,{mimeType:"application/pdf",UTI:"com.adobe.pdf",dialogTitle:"تصدير مبيعات الفنادق • "+name});
  }catch(e){Alert.alert("تعذر تصدير PDF",e instanceof Error?e.message:"حاول مرة أخرى")}
  finally{busy.current=false;setWorking(null)}
 };
 return <View style={s.panel}>
  <Text style={s.title}>تصدير تقارير PDF</Text>
  <Text style={s.hint}>التاريخ المحدد: {date} • أسماء الموظفين والفنادق والتفاصيل الكاملة.</Text>
  <View style={s.grid}>{choices.map(c=><Pressable key={c.key} accessibilityRole="button" disabled={working!==null} onPress={()=>void exportPdf(c.key)} style={[s.button,working!==null&&{opacity:.65}]}><Text style={s.text}>{working===c.key?"جاري إعداد التقرير…":c.label}</Text></Pressable>)}</View>
 </View>;
}
const s=StyleSheet.create({panel:{backgroundColor:theme.surface,borderColor:theme.border,borderWidth:1,borderRadius:16,padding:14,marginBottom:12,gap:10},title:{color:theme.text,fontSize:16,fontWeight:"800",textAlign:"right"},hint:{color:theme.muted,fontSize:12,textAlign:"right"},grid:{flexDirection:"row-reverse",flexWrap:"wrap",gap:8},button:{width:"48%",flexGrow:1,paddingVertical:12,paddingHorizontal:6,borderRadius:10,backgroundColor:theme.accent},text:{color:theme.text,textAlign:"center",fontSize:13,fontWeight:"800"}});
