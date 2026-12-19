import {Alert,Pressable,StyleSheet,Text,View} from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import {theme} from "./theme";

export type ExportRow={employee:string;points:number;units:number;attendance:number;absence:number;percent:number|null;source:string};
const csvCell=(v:string|number)=>{let x=String(v);if(/^[\s]*[=+\-@\t\r]/.test(x))x="'"+x;return '"'+x.replace(/"/g,'""')+'"';};
const html=(s:string)=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
export default function ReportExport({rows,period}:{rows:ExportRow[];period:string}){
 const share=async(uri:string,mime:string)=>{if(!await Sharing.isAvailableAsync())throw new Error("المشاركة غير متاحة على هذا الجهاز");await Sharing.shareAsync(uri,{mimeType:mime,dialogTitle:"تصدير تقرير "+period});};
 const exportCsv=async()=>{try{const header=["الموظف","النقاط","الشرائح المدفوعة","الحضور","الغياب","نسبة الإدارة","مصدر النسبة"];const body=rows.map(r=>[r.employee,r.points,r.units,r.attendance,r.absence,r.percent??"",r.source].map(csvCell).join(","));const uri=(FileSystem.cacheDirectory??"")+"target-sales-report-"+period+".csv";await FileSystem.writeAsStringAsync(uri,"\uFEFF"+[header.map(csvCell).join(","),...body].join("\r\n"));await share(uri,"text/csv");}catch(e){Alert.alert("تعذر تصدير Excel",e instanceof Error?e.message:"حاول مرة أخرى")}};
 const exportPdf=async()=>{try{const table=rows.map(r=>"<tr>"+[r.employee,r.points,r.units,r.attendance,r.absence,r.percent===null?"—":r.percent+"%",r.source].map(x=>"<td>"+html(String(x))+"</td>").join("")+"</tr>").join("");const title=html("تقرير Target & Sales • "+period);const out=await Print.printToFileAsync({html:"<!doctype html><html lang='ar' dir='rtl'><meta charset='utf-8'><style>body{font-family:Arial,sans-serif;color:#172b3b;padding:24px}h1{text-align:center}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #9aa9b5;padding:7px;text-align:center}th{background:#e8eff5}</style><h1>"+title+"</h1><table><thead><tr>"+["الموظف","النقاط","الشرائح المدفوعة","الحضور","الغياب","نسبة الإدارة","مصدر النسبة"].map(x=>"<th>"+html(x)+"</th>").join("")+"</tr></thead><tbody>"+table+"</tbody></table></html>"});await share(out.uri,"application/pdf");}catch(e){Alert.alert("تعذر تصدير PDF",e instanceof Error?e.message:"حاول مرة أخرى")}};
 return <View style={s.row}><Pressable style={s.button} onPress={()=>void exportCsv()}><Text style={s.text}>تصدير Excel (CSV)</Text></Pressable><Pressable style={s.button} onPress={()=>void exportPdf()}><Text style={s.text}>تصدير PDF</Text></Pressable></View>
}
const s=StyleSheet.create({row:{flexDirection:"row-reverse",gap:8,marginBottom:12},button:{flex:1,backgroundColor:theme.accent,borderRadius:10,padding:11},text:{color:theme.text,fontWeight:"800",textAlign:"center",fontSize:12}});
