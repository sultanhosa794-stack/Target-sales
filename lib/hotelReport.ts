// Pure report calculations and print layout. All recorded counts stay separate from company data.
export type HotelReportRow={id:string;employee_id:string;hotel_location_id:string;business_date:string;activation_count:number;employee?:{full_name?:string|null}|null;hotel_location?:{name?:string|null}|null};
export type HotelReportEmployee={id:string;full_name:string;active?:boolean;username?:string};
export type HotelReportLocation={id:string;name:string};
export type HotelReportOption={location_id:string;display_name:string};
export type OfficialHotelReport={period_start:string;period_end:string;source_version:number;total_units:number;basic_units:number;net_units:number;unlisted_net_units:number;hotels:{hotel_location_id:string;net_units:number}[]};
export type ReportScope="day"|"month"|"official"|"all";
export type ReportData={date:string;monthStart:string;monthEnd:string;records:HotelReportRow[];employees:HotelReportEmployee[];locations:HotelReportLocation[];catalog:HotelReportOption[];official:OfficialHotelReport|null};
type Total={id:string;name:string;value:number};
const count=(v:unknown)=>{const n=Number(v);if(v===null||v===undefined||v===""||!Number.isSafeInteger(n)||n<0)throw new Error("يوجد عدد تفعيلات غير صالح في التقرير");return n};
const compare=(a:string,b:string)=>a.localeCompare(b,"ar");
const compareTotals=(a:Total,b:Total)=>b.value-a.value||compare(a.name,b.name);
const sum=(rows:{value:number}[])=>rows.reduce((n,r)=>n+r.value,0);
const share=(value:number,total:number)=>total>0?(value/total*100).toFixed(1)+"%":"0%";
const html=(v:unknown)=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
const range=(start:string,end:string)=>start===end?start:start+" – "+end;

export function reportNames(data:ReportData){
 const employee=new Map(data.employees.map(e=>[e.id,e.full_name]));
 const hotel=new Map(data.locations.map(h=>[h.id,h.name]));
 data.catalog.forEach(h=>hotel.set(h.location_id,h.display_name));
 data.records.forEach(r=>{
  if(r.employee?.full_name&&!employee.has(r.employee_id))employee.set(r.employee_id,r.employee.full_name);
  if(r.hotel_location?.name&&!hotel.has(r.hotel_location_id))hotel.set(r.hotel_location_id,r.hotel_location.name);
 });
 return{employee,hotel};
}
export function summarizeHotelRecords(data:ReportData,start:string,end:string){
 const names=reportNames(data);
 const employee=new Map<string,Total>(),hotel=new Map<string,Total>();
 const pairs=new Map<string,{employeeId:string;hotelId:string;employee:string;hotel:string;value:number}>();
 const days=new Map<string,number>();
 const records=data.records.filter(r=>r.business_date>=start&&r.business_date<=end).sort((a,b)=>a.business_date.localeCompare(b.business_date)||compare(names.employee.get(a.employee_id)??"",names.employee.get(b.employee_id)??"")||a.id.localeCompare(b.id));
 for(const e of data.employees)if(e.active!==false&&!e.username?.startsWith("deleted_"))employee.set(e.id,{id:e.id,name:e.full_name,value:0});
 for(const h of data.catalog)hotel.set(h.location_id,{id:h.location_id,name:h.display_name,value:0});
 let total=0;
 for(const r of records){
  const value=count(r.activation_count),employeeName=names.employee.get(r.employee_id)??"موظف غير متاح",hotelName=names.hotel.get(r.hotel_location_id)??"فندق غير متاح";
  // Aggregate by stable IDs rather than spelling, to retain duplicate-name and historical records safely.
  const e=employee.get(r.employee_id)??{id:r.employee_id,name:employeeName,value:0};
  const h=hotel.get(r.hotel_location_id)??{id:r.hotel_location_id,name:hotelName,value:0};
  e.value+=value;h.value+=value;employee.set(e.id,e);hotel.set(h.id,h);
  const key=JSON.stringify([r.employee_id,r.hotel_location_id]);
  const pair=pairs.get(key)??{employeeId:r.employee_id,hotelId:r.hotel_location_id,employee:employeeName,hotel:hotelName,value:0};
  pair.value+=value;pairs.set(key,pair);
  days.set(r.business_date,(days.get(r.business_date)??0)+value);
  total+=value;
 }
 return{total,employees:[...employee.values()].sort(compareTotals),hotels:[...hotel.values()].sort(compareTotals),pairs:[...pairs.values()].sort((a,b)=>compare(a.employee,b.employee)||b.value-a.value||compare(a.hotel,b.hotel)),days:[...days.entries()].sort(([a],[b])=>a.localeCompare(b)),records:records.map(r=>({date:r.business_date,employee:names.employee.get(r.employee_id)??"موظف غير متاح",hotel:names.hotel.get(r.hotel_location_id)??"فندق غير متاح",value:count(r.activation_count)}))};
}
export function officialAndLater(data:ReportData){
 const r=data.official;
 if(!r||r.period_start!==data.monthStart||r.period_end<r.period_start||r.period_end>data.monthEnd)return null;
 const names=reportNames(data),byHotel=new Map<string,{id:string;name:string;official:number;later:number}>();
 for(const h of data.catalog)byHotel.set(h.location_id,{id:h.location_id,name:h.display_name,official:0,later:0});
 let listed=0;
 for(const h of r.hotels){
  const amount=count(h.net_units);listed+=amount;
  const row=byHotel.get(h.hotel_location_id)??{id:h.hotel_location_id,name:names.hotel.get(h.hotel_location_id)??"فندق غير متاح",official:0,later:0};
  row.official+=amount;byHotel.set(h.hotel_location_id,row);
 }
 const unlisted=count(r.unlisted_net_units),official=count(r.net_units);
 if(listed+unlisted!==official||count(r.total_units)-count(r.basic_units)!==official)return null;
 let later=0;
 for(const row of data.records){
  if(row.business_date<=r.period_end||row.business_date>data.monthEnd)continue;
  const value=count(row.activation_count);later+=value;
  const hotel=byHotel.get(row.hotel_location_id)??{id:row.hotel_location_id,name:names.hotel.get(row.hotel_location_id)??"فندق غير متاح",official:0,later:0};
  hotel.later+=value;byHotel.set(hotel.id,hotel);
 }
 return{official,later,unlisted,total:official+later,hotels:[...byHotel.values()].sort((a,b)=>(b.official+b.later)-(a.official+a.later)||compare(a.name,b.name))};
}
const table=(headers:string[],rows:unknown[][],total?:unknown[])=>`<table><thead><tr>${headers.map(x=>`<th>${html(x)}</th>`).join("")}</tr></thead><tbody>${rows.length?rows.map(row=>`<tr>${row.map(x=>`<td>${html(x)}</td>`).join("")}</tr>`).join(""):`<tr><td colspan="${headers.length}">لا توجد سجلات في الفترة</td></tr>`}${total?`<tr class="total">${total.map(x=>`<td>${html(x)}</td>`).join("")}</tr>`:""}</tbody></table>`;
function rankedTable(label:string,rows:Total[],total:number){
 const max=Math.max(1,...rows.map(r=>r.value));
 return `<table class="ranked"><thead><tr><th>${html(label)}</th><th>عدد الشرائح</th><th>الحصة من الإجمالي</th><th>مقارنة المبيعات</th></tr></thead><tbody>${rows.length?rows.map(r=>`<tr><td>${html(r.name)}</td><td>${r.value}</td><td>${share(r.value,total)}</td><td><div class="track"><div class="bar" style="width:${r.value/max*100}%"></div></div></td></tr>`).join(""):`<tr><td colspan="4">لا توجد سجلات</td></tr>`}<tr class="total"><td>الإجمالي</td><td>${total}</td><td>${share(total,total)}</td><td></td></tr></tbody></table>`;
}
function section(title:string,period:string,body:string){
 return `<section><div class="section-heading"><h2>${html(title)}</h2><p class="meta">${html(period)}</p></div>${body}</section>`;
}
function recordedSection(data:ReportData,start:string,end:string,title:string){
 const s=summarizeHotelRecords(data,start,end);
 return section(title,range(start,end),`<div class="summary"><div><span>إجمالي التفعيلات المسجلة</span><strong>${s.total}</strong></div><div><span>عدد سجلات التفعيل</span><strong>${s.records.length}</strong></div><div><span>الموظفون الذين سجلوا مبيعات</span><strong>${s.employees.filter(x=>x.value>0).length}</strong></div></div>
 <p class="note">المصدر: التفعيلات المسجلة في التطبيق. النسبة هي حصة من إجمالي المبيعات لهذه الفترة وليست نسبة تحقيق التارجت. الصفر يعني عدم وجود تفعيلات مسجلة في الفترة.</p>
 <h3>المبيعات حسب الموظف</h3>${rankedTable("اسم الموظف",s.employees,s.total)}
 <h3>المبيعات حسب الفندق</h3>${rankedTable("اسم الفندق",s.hotels,s.total)}
 <h3>تفصيل مبيعات كل موظف حسب الفندق</h3>${table(["اسم الموظف","اسم الفندق","عدد الشرائح"],s.pairs.map(r=>[r.employee,r.hotel,r.value]),["الإجمالي","",s.total])}
 ${start!==end?`<h3>إجمالي المبيعات حسب اليوم</h3>${table(["التاريخ","عدد الشرائح"],s.days.map(([date,value])=>[date,value]),["الإجمالي",s.total])}`:""}
 <h3>سجلات التفعيل التفصيلية</h3>${table(["التاريخ","اسم الموظف","اسم الفندق","عدد الشرائح"],s.records.map(r=>[r.date,r.employee,r.hotel,r.value]),["الإجمالي","","",s.total])}`);
}
function officialSection(data:ReportData){
 const r=data.official;if(!r)return section("تقرير الإدارة المعتمد",data.monthStart.slice(0,7),"<p class='note'>لا يوجد تقرير إدارة معتمد لهذا الشهر.</p>");
 const names=reportNames(data),net=count(r.net_units),basic=count(r.basic_units),total=count(r.total_units),unlisted=count(r.unlisted_net_units);
 const grouped=new Map<string,Total>();
 for(const h of r.hotels){const old=grouped.get(h.hotel_location_id)??{id:h.hotel_location_id,name:names.hotel.get(h.hotel_location_id)??"فندق غير متاح",value:0};old.value+=count(h.net_units);grouped.set(old.id,old)}
 const rows=[...grouped.values()].sort(compareTotals);
 const detailed=sum(rows);
 if(unlisted>0)rows.push({id:"unlisted",name:"شرائح غير مفصلة حسب الفندق",value:unlisted});
 const balanced=detailed+unlisted===net&&total-basic===net;
 return section("تقرير الإدارة المعتمد",range(r.period_start,r.period_end)+" • النسخة "+r.source_version,`<div class="summary"><div><span>صافي الشرائح المعتمدة</span><strong>${net}</strong></div><div><span>الباقات الأساسية المستبعدة</span><strong>${basic}</strong></div><div><span>الإجمالي قبل الاستبعاد</span><strong>${total}</strong></div></div><p class="note">المصدر: تقرير الشركة للفترة المحددة. لا يتضمن التقرير توزيع الشرائح على الموظفين، لذلك لا تُنسب الأعداد المعتمدة لأسماء غير موثقة. تفاصيل الموظفين منفصلة في تقرير التطبيق.</p>${!balanced?"<p class='warning'>تنبيه: مجموع التفاصيل لا يطابق صافي التقرير، لذلك لم يتم دمجه مع مبيعات التطبيق.</p>":""}<h3>المبيعات المعتمدة حسب الفندق</h3>${rankedTable("اسم الفندق",rows,net)}`);
}
function reconciliationSection(data:ReportData){
 const rec=officialAndLater(data);if(!rec||!data.official)return "";
 const r=data.official;
 const rows:unknown[][]=rec.hotels.map(h=>[h.name,h.official,h.later,h.official+h.later]);
 if(rec.unlisted>0)rows.push(["شرائح غير مفصلة حسب الفندق",rec.unlisted,0,rec.unlisted]);
 return section("ملخص الفنادق المحدث دون تكرار",range(data.monthStart,data.monthEnd),`<p class="note">صافي تقرير الشركة المعتمد حتى ${html(r.period_end)}، مضافًا إليه التفعيلات المسجلة في التطبيق بعد ذلك التاريخ فقط. المبيعات اللاحقة ليست تقريرًا رسميًا من الشركة، ولا تُجمع مبيعات التطبيق السابقة مع التقرير المعتمد.</p>${table(["اسم الفندق","صافي الشركة المعتمد","تفعيلات لاحقة في التطبيق","المجموع المحدث"],rows,["الإجمالي",rec.official,rec.later,rec.total])}`);
}
export function hotelReportHtml(data:ReportData,scope:ReportScope){
 if(data.monthStart>data.monthEnd)throw new Error("الفترة المحددة غير صالحة");
 const labels:Record<ReportScope,string>={day:"تقرير مبيعات الفنادق اليومي",month:"تقرير مبيعات الفنادق الشهري",official:"تقرير مبيعات الفنادق المعتمد",all:"التقرير الشامل لمبيعات الفنادق"};
 const title=labels[scope];
 if(scope==="official"&&!data.official)throw new Error("لا يوجد تقرير إدارة معتمد لهذا الشهر");
 const sections:string[]=[];
 if(scope==="day"||scope==="all")sections.push(recordedSection(data,data.date,data.date,"التفعيلات اليومية المسجلة"));
 if(scope==="month"||scope==="all"){
  // Keep the official report and its post-coverage supplement separate from the raw employee totals.
  sections.push(officialSection(data));const reconciled=reconciliationSection(data);if(reconciled)sections.push(reconciled);
  sections.push(recordedSection(data,data.monthStart,data.monthEnd,"التفعيلات الشهرية المسجلة في التطبيق"));
 }
 if(scope==="official")sections.push(officialSection(data));
 return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
 @page{size:A4;margin:14mm 12mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:"Noto Sans Arabic",Arial,sans-serif;color:#182940;margin:0;font-size:11px;line-height:1.65}header{border-bottom:3px solid #236cc5;margin-bottom:20px;padding-bottom:12px}.brand{font-size:13px;font-weight:bold;color:#236cc5;direction:ltr;text-align:right}h1{font-size:24px;margin:2px 0;color:#14243b}h2{font-size:19px;color:#14243b;margin:0}h3{font-size:14px;color:#163b68;margin:18px 0 6px;break-after:avoid;page-break-after:avoid}.meta{margin:0;color:#475569;font-size:11px}.section-heading{border-right:4px solid #236cc5;padding-right:9px;margin-bottom:12px;break-after:avoid;page-break-after:avoid}section+section{break-before:page;page-break-before:always}.summary{display:table;width:100%;margin:10px 0;table-layout:fixed;border-spacing:6px;break-inside:avoid;page-break-inside:avoid}.summary>div{display:table-cell;background:#eef4fa;border:1px solid #d8e3ef;border-radius:6px;padding:10px;vertical-align:middle;text-align:right}.summary span{color:#41556e;display:block;font-size:11px}.summary strong{display:block;font-size:23px;color:#14243b;line-height:1.4}.note{background:#f1f5f9;color:#34475f;padding:8px 10px;margin:8px 0 10px;break-inside:avoid;page-break-inside:avoid}.warning{background:#fff3d7;color:#704a00;padding:8px}table{width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:12px}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}th,td{border:1px solid #cbd5e1;padding:7px 6px;text-align:right;vertical-align:middle;overflow-wrap:anywhere}th{background:#183657;color:white;font-weight:bold}td{background:white}tbody tr:nth-child(even) td{background:#f4f8fc}.total td{background:#e5eef8!important;font-weight:bold;color:#173a64}.ranked th:first-child{width:42%}.ranked th:nth-child(2){width:18%}.ranked th:nth-child(3){width:20%}.track{height:8px;background:#e6edf5;border-radius:2px;overflow:hidden}.bar{height:8px;background:#236cc5;border-radius:2px}.footer{border-top:1px solid #cbd5e1;color:#52657a;margin-top:14px;padding-top:9px;font-size:10px;break-inside:avoid}
 </style></head><body><header><div class="brand">Target &amp; Sales</div><h1>${html(title)}</h1><div class="meta">${html(scope==="day"?data.date:range(data.monthStart,data.monthEnd))}</div></header>${sections.join("")}<p class="footer">تقرير داخلي • الشرائح والتفعيلات فقط، وليست نقاط التارجت.</p></body></html>`;
}
