import {useMemo,useState} from "react";
import {ActivityIndicator,Alert,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import {api,businessDate} from "./backend";
import {theme} from "./theme";

type Employee={id:string;full_name:string};
type Current={employee_id:string;total_points:number;total_units:number;attended_days:number;absent_days:number};
type ImportRow=Current&{employee_name:string;reported_percent:number;line:number};
const normalize=(s:string)=>s.trim().replace(/\s+/g," ").toLocaleLowerCase("ar");
const digits=(s:string)=>s.replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c.charCodeAt(0)>=1776?1776:1632)));
export default function MonthlyReportImport({employees,current,year,month,onImported}:{employees:Employee[];current:Current[];year:number;month:number;onImported:()=>void}){
 const [source,setSource]=useState(""),[busy,setBusy]=useState(false),[coverage,setCoverage]=useState("");
 const parsed=useMemo(()=>{const byName=new Map<string,Employee[]>();employees.forEach(e=>{const k=normalize(e.full_name);byName.set(k,[...(byName.get(k)??[]),e])});
  const actual=new Map(current.map(r=>[r.employee_id,r]));const lines=source.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const rows:ImportRow[]=[],errors:string[]=[];const seen=new Set<string>();
  lines.forEach((line,index)=>{if(index===0&&/(الموظف|employee|اسم)/i.test(line))return;const delim=line.includes("\t")?"\t":line.includes(";")?";":",";const c=line.split(delim).map(x=>digits(x.trim().replace(/^"|"$/g,"")));
   if(c.length<6){errors.push("السطر "+(index+1)+": يلزم الاسم والنقاط والشرائح المدفوعة والحضور والغياب والنسبة.");return}
   const matches=byName.get(normalize(c[0]))??[];if(matches.length!==1){errors.push("السطر "+(index+1)+": الاسم غير موجود أو غير فريد: "+c[0]);return}
   const [points,units,present,absent,pct]=c.slice(1,6).map(Number),employee=matches[0];
   if([points,units,present,absent,pct].some(x=>!Number.isFinite(x)||x<0)||![points,units,present,absent].every(Number.isInteger)||present>31||absent>31||pct>1000){errors.push("السطر "+(index+1)+": توجد قيمة رقمية غير صالحة.");return}
   if(seen.has(employee.id)){errors.push("السطر "+(index+1)+": الموظف مكرر: "+employee.full_name);return}seen.add(employee.id);
   rows.push({employee_id:employee.id,employee_name:employee.full_name,total_points:points,total_units:units,attended_days:present,absent_days:absent,reported_percent:pct,line:index+1});
   if(!actual.has(employee.id))errors.push("السطر "+(index+1)+": لا توجد بيانات تطبيق للمقارنة، ستظل المعاينة ممكنة.");
  });
  return{rows,errors,actual};
 },[source,employees,current]);
 const approve=()=>{if(!parsed.rows.length||parsed.errors.some(x=>!x.includes("لا توجد بيانات تطبيق")))return Alert.alert("راجع الملف","عالج الأسماء أو القيم المكررة قبل الاعتماد.");
  const period=year+"-"+String(month).padStart(2,"0");
  const cutoff=digits(coverage.trim()),d=new Date(cutoff+"T00:00:00Z");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(cutoff)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==cutoff||cutoff.slice(0,7)!==period||cutoff>businessDate())return Alert.alert("تاريخ التقرير غير صحيح","أدخل آخر يوم يغطيه تقرير الشركة ضمن الشهر المحدد، وليس تاريخ استلامه.");
  Alert.alert("اعتماد تقرير الشركة", "سيحل التقرير الجديد محل الرصيد التراكمي السابق حتى "+cutoff+" لـ "+parsed.rows.length+" موظفاً. الباقات الأساسية مستبعدة: أدخل الشرائح المدفوعة فقط.",[{text:"إلغاء",style:"cancel"},{text:"اعتماد",onPress:async()=>{setBusy(true);try{const result=await api<{duplicate:boolean;row_count:number}>("/rest/v1/rpc/approve_monthly_report_import",{method:"POST",body:JSON.stringify({p_year:year,p_month:month,p_rows:parsed.rows.map(({line,...row})=>({...row,coverage_end:cutoff}))})});Alert.alert(result.duplicate?"تم منع الاستيراد المكرر":"تم اعتماد التقرير",result.duplicate?"هذا التقرير سبق اعتماده دون تغيير البيانات.":"تم تحديث "+result.row_count+" سجلات.");setSource("");if(!result.duplicate)onImported();}catch(e){Alert.alert("تعذر اعتماد التقرير",e instanceof Error?e.message:"حاول مرة أخرى")}finally{setBusy(false)}}}]);
 };
 return <View style={s.card}><Text style={s.title}>اعتماد تقرير الإدارة</Text><Text style={s.help}>ألصق صفاً لكل موظف بالترتيب: الاسم، النقاط، الشرائح المدفوعة، أيام الحضور، أيام الغياب، النسبة. استخدم فاصلة جدولة أو فاصلة عادية. الباقات الأساسية لا تدخلها ضمن الشرائح.</Text>
  <Text style={s.help}>آخر يوم يغطيه تقرير الشركة (إلزامي)</Text><TextInput value={coverage} onChangeText={setCoverage} placeholder="YYYY-MM-DD" placeholderTextColor={theme.muted} textAlign="right" style={[s.input,{minHeight:44}]}/>
  <TextInput multiline value={source} onChangeText={setSource} placeholder="الاسم،النقاط،الشرائح المدفوعة،الحضور،الغياب،النسبة" placeholderTextColor={theme.muted} textAlign="right" style={s.input}/>
  {parsed.errors.map((e,i)=><Text key={i} style={s.error}>{e}</Text>)}
  <ScrollView nestedScrollEnabled style={{maxHeight:360}}>{parsed.rows.map(r=>{const a=parsed.actual.get(r.employee_id);return <View key={r.employee_id} style={s.row}><Text style={s.name}>{r.employee_name}</Text><Text style={s.help}>الشركة: {r.total_points} نقطة • {r.total_units} شريحة • حضور {r.attended_days} • غياب {r.absent_days} • النسبة المعتمدة {r.reported_percent}%</Text><Text style={s.help}>التطبيق: {a?a.total_points+" نقطة • "+a.total_units+" شريحة • حضور "+a.attended_days+" • غياب "+a.absent_days:"لا توجد مقارنة"}{a?" • الفرق "+(r.total_points-a.total_points)+" نقطة / "+(r.total_units-a.total_units)+" شريحة":""}</Text></View>})}</ScrollView>
  <Pressable disabled={busy||!parsed.rows.length} onPress={approve} style={[s.button,(busy||!parsed.rows.length)&&{opacity:.5}]}>{busy?<ActivityIndicator color={theme.text}/>:<Text style={s.buttonText}>اعتماد التقرير ومزامنة الملخصات</Text>}</Pressable>
 </View>
}
const s=StyleSheet.create({card:{backgroundColor:theme.surface,borderWidth:1,borderColor:theme.border,borderRadius:16,padding:14,marginBottom:10},title:{color:theme.text,textAlign:"right",fontSize:19,fontWeight:"800"},help:{color:theme.muted,textAlign:"right",lineHeight:20,marginTop:8},input:{minHeight:105,color:theme.text,backgroundColor:theme.background,borderWidth:1,borderColor:theme.border,borderRadius:11,padding:10,marginTop:12,textAlignVertical:"top"},error:{color:theme.warning,textAlign:"right",marginTop:6},row:{borderTopWidth:1,borderColor:theme.border,marginTop:10,paddingTop:8},name:{color:theme.text,textAlign:"right",fontWeight:"800"},button:{backgroundColor:theme.accent,borderRadius:11,padding:12,marginTop:12},buttonText:{color:theme.text,textAlign:"center",fontWeight:"800"}});
