import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {PGlite} from "@electric-sql/pglite";

const src=fs.readFileSync("lib/smartRules.ts","utf8");
const exports={};
vm.runInNewContext(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,Date,Intl});
assert.equal(exports.ARRIVAL_RADIUS,150);
assert.equal(exports.withinWorkHours(new Date("2026-12-23T08:59:00Z")),false);
assert.equal(exports.withinWorkHours(new Date("2026-12-23T09:00:00Z")),true);
assert.equal(exports.withinWorkHours(new Date("2026-12-23T22:59:00Z")),true);
assert.equal(exports.withinWorkHours(new Date("2026-12-23T23:00:00Z")),false);
assert.equal(exports.reminderDate("2026-12-23",1,30).toISOString(),"2026-12-23T22:30:00.000Z");
assert.equal(exports.reminderDate("2026-12-23",15,20).toISOString(),"2026-12-23T12:20:00.000Z");
assert.equal(exports.achievementWarning(null),false);
assert.equal(exports.achievementWarning(89.9),true);
assert.equal(exports.canRetryDraft("2026-12-23","2026-12-24"),false);

const db=new PGlite();
const admin="00000000-0000-4000-8000-000000000001",employee="00000000-0000-4000-8000-000000000002",other="00000000-0000-4000-8000-000000000003",site="00000000-0000-4000-8000-000000000004",request="00000000-0000-4000-8000-000000000005";
const day="2026-12-23";
const count=async(sql)=>(await db.query(sql)).rows[0].n;
try{
 await db.exec(`
 create role anon; create role authenticated; create schema private; create schema auth; create schema cron;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to authenticated;
 create function public.test_clock() returns timestamptz language sql stable as $$ select '2026-12-23T13:00:00Z'::timestamptz $$;
 create function cron.schedule(text,text,text) returns bigint language sql as $$ select 1::bigint $$;
 create table public.profiles(id uuid primary key,full_name text,role text,active boolean not null default true);
 insert into public.profiles values ('${admin}','Admin','system_admin',true),('${employee}','E1','employee',true),('${other}','E2','employee',true);
 create function public.current_profile_id() returns uuid language sql stable as $$ select auth.uid() $$;
 create function public.current_profile_role() returns text language sql stable security definer set search_path='' as $$ select role from public.profiles where id=auth.uid() $$;
 create table public.work_locations(id uuid primary key,name text,active boolean);
 insert into public.work_locations values('${site}','Work',true);
 create table public.daily_operations(employee_id uuid,work_date date,shift_status text);
 grant select on public.work_locations,public.daily_operations to authenticated;
 create table public.notifications(user_id uuid,title text,body text,type text);
 create table public.test_sales(request_id uuid primary key,payload jsonb not null);
 create function public.submit_my_sales_idempotent(p_request_id uuid,p35 integer,p58 integer,p75 integer,p104 integer) returns jsonb language plpgsql security definer set search_path='' as $$
 declare v jsonb; begin insert into public.test_sales values(p_request_id,jsonb_build_object('total_units',p35+p58+p75+p104)) on conflict do nothing;select payload into v from public.test_sales where request_id=p_request_id;return v;end; $$;
 `);
 // Time is deterministic in the isolated test; scheduling is stubbed, no production writes.
 await db.exec(fs.readFileSync("supabase/migrations/20261222231003_smart_operations_v170.sql","utf8").replaceAll("now()","public.test_clock()"));
 await db.exec(`select set_config('request.jwt.claim.sub','${employee}',false); set role authenticated;`);
 await db.exec(`insert into public.employee_operational_status(employee_id,location_granted) values('${employee}',true)`);
 await assert.rejects(()=>db.exec(`insert into public.employee_operational_status(employee_id,location_granted) values('${other}',true)`),/row-level security/);
 await db.exec(`insert into public.smart_arrival_events(employee_id,work_date,location_id) values('${employee}','${day}','${site}')`);
 await assert.rejects(()=>db.exec(`insert into public.smart_arrival_events(employee_id,work_date,location_id) values('${other}','${day}','${site}')`),/row-level security/);
 await assert.rejects(()=>db.exec(`update public.smart_arrival_events set notified_at=public.test_clock()`),/permission denied/);
 const call=`select public.submit_my_sales_for_day('${employee}','${day}','${request}',1,2,3,4) as result`;
 assert.deepEqual((await db.query(call)).rows,(await db.query(call)).rows);
 await assert.rejects(()=>db.query(`select public.submit_my_sales_for_day('${employee}','2026-12-22','${request}',1,2,3,4)`),/sales_day_changed/);
 await assert.rejects(()=>db.query(`select public.submit_my_sales_for_day('${other}','${day}','${request}',1,2,3,4)`),/not_allowed/);
 await db.exec("reset role");
 assert.equal(await count("select count(*)::int n from public.test_sales"),1);
 await db.exec("select private.smart_arrival_escalate()");
 assert.equal(await count("select count(*)::int n from public.notifications"),0,"not ten minutes yet");
 await db.exec(`update public.smart_arrival_events set detected_at=public.test_clock()-interval '11 minutes'; insert into public.daily_operations values('${employee}','${day}','open')`);
 await db.exec("select private.smart_arrival_escalate()");
 assert.equal(await count("select count(*)::int n from public.notifications"),0,"open shift must suppress escalation");
 await db.exec("update public.daily_operations set shift_status='not_started'; select private.smart_arrival_escalate(); select private.smart_arrival_escalate();");
 assert.equal(await count("select count(*)::int n from public.notifications"),1,"one escalation only");
 await db.exec(`select set_config('request.jwt.claim.sub','${other}',false);set role authenticated;`);
 assert.equal(await count("select count(*)::int n from public.employee_operational_status"),0);
 assert.equal(await count("select count(*)::int n from public.smart_arrival_events"),0);
 await db.exec(`reset role;select set_config('request.jwt.claim.sub','${admin}',false);set role authenticated;`);
 assert.equal(await count("select count(*)::int n from public.employee_operational_status"),1);
 assert.equal(await count("select count(*)::int n from public.smart_arrival_events"),1);
 console.log("Smart operations: time windows, cross-account RLS, day guard, idempotency and once-only escalation passed.");
}finally{await db.close()}

// Exercise native task logic with OS adapters mocked; physical geofence delivery
// is separately validated on a real device after packaging.
const attendanceSource=fs.readFileSync("lib/smartAttendance.ts","utf8");
const attendanceExports={};
let now=new Date("2026-12-23T13:00:00Z"),dayNow="2026-12-23",task,shift="not_started",active=false,allow=true,employeeProfile={id:employee,role:"employee"},scheduled=[],cancelled=[],records=[],regs=[];
const memory=new Map();
class Clock extends Date{constructor(...args){super(...(args.length?args:[now.getTime()]))}static now(){return now.getTime()}}
const gate={getForegroundPermissionsAsync:async()=>({granted:true}),getBackgroundPermissionsAsync:async()=>({granted:true}),hasServicesEnabledAsync:async()=>true,hasStartedGeofencingAsync:async()=>active,startGeofencingAsync:async(_,regions)=>{active=true;regs.push(regions)},stopGeofencingAsync:async()=>{active=false},getLastKnownPositionAsync:async()=>null,GeofencingEventType:{Enter:1,Exit:2}};
const adapters={"expo-location":gate,"expo-notifications":{getPermissionsAsync:async()=>({granted:true}),setNotificationChannelAsync:async()=>{},AndroidImportance:{HIGH:4},SchedulableTriggerInputTypes:{DATE:"date"},scheduleNotificationAsync:async request=>{scheduled.push(request);return "id"+scheduled.length},cancelScheduledNotificationAsync:async id=>cancelled.push(id)},"expo-task-manager":{defineTask:(_,callback)=>{task=callback}},"expo-secure-store":{getItemAsync:async k=>memory.get(k)??null,setItemAsync:async(k,v)=>{memory.set(k,v)},deleteItemAsync:async k=>{memory.delete(k)}},"react-native":{Platform:{OS:"android"},AppState:{}},"./backend":{businessDate:()=>dayNow,getStoredProfile:async()=>employeeProfile,distanceMeters:()=>0,api:async(path,opts)=>{if(path.includes("daily_operations"))return[{shift_status:shift}];if(path.includes("notification_preferences"))return[{shift_reminders:allow}];if(path.includes("work_locations"))return[{id:site,name:"Work",latitude:24,longitude:39}];if(path.includes("smart_arrival_events"))records.push(JSON.parse(opts.body));return[]}},"./smartRules":{...exports,withinWorkHours:()=>exports.withinWorkHours(now)}};
vm.runInNewContext(ts.transpileModule(attendanceSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:attendanceExports,require:name=>adapters[name],Date:Clock,Math,JSON,Promise});
const enter=()=>task({data:{eventType:1,region:{identifier:site}}});
await attendanceExports.refreshSmartAttendance();
assert.equal(regs.length,1);assert.equal(regs[0][0].radius,150);
await enter();await enter();
assert.equal(scheduled.length,2);assert.equal(records.length,1);
assert.equal(records[0].employee_id,employee);assert.equal("latitude" in records[0],false);
shift="open";await attendanceExports.refreshSmartAttendance();
assert.equal(active,true,"retain registered geofences for tomorrow");
assert.deepEqual(cancelled,["id2"]);
dayNow="2026-12-24";now=new Date("2026-12-24T08:00:00Z");shift="not_started";await enter();
assert.equal(scheduled.length,2,"no alert before shift window");
now=new Date("2026-12-24T13:00:00Z");await enter();
assert.equal(scheduled.length,4,"new workday reminder without re-registration");
allow=false;await attendanceExports.refreshSmartAttendance();assert.equal(active,false);
employeeProfile=null;await enter();assert.equal(scheduled.length,4);
console.log("Smart attendance task mock: valid sites, once daily, cancellation, next day, opt-out and working hours passed.");
