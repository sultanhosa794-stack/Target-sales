import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

const db=new PGlite();
const setup=[
 "create role anon; create role authenticated; create role service_role;",
 "create schema private;",
 "create function private.log_event(uuid,text,text,text,jsonb,jsonb) returns void language plpgsql security definer as $$ begin return; end $$;",
 "create table public.profiles(id uuid primary key,full_name text,role text,active boolean default true);",
 "create function public.current_profile_id() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;",
 "create function public.current_profile_role() returns text language sql stable as $$ select role from public.profiles where id=public.current_profile_id() $$;",
 "create table public.audit_logs(id bigserial primary key,actor_id uuid references public.profiles(id) on delete set null,action text not null,entity_type text,entity_id text,before_data jsonb,after_data jsonb,created_at timestamptz not null default now());",
 "create table public.device_bindings(id uuid primary key,employee_id uuid references public.profiles(id),active boolean,bound_at timestamptz default now());",
 "create table public.shifts(id uuid primary key default gen_random_uuid(),employee_id uuid,business_date date,status text);",
 "create table public.sales_entries(id uuid primary key default gen_random_uuid(),employee_id uuid,business_date date,status text);",
 "create table public.monthly_report_overrides(employee_id uuid references public.profiles(id),year int,month int,employee_name text,total_points numeric,total_units int,attended_days int,absent_days int,reported_percent numeric,report_source text,created_by uuid references public.profiles(id),created_at timestamptz default now(),primary key(employee_id,year,month));",
 "create function public.submit_my_sales(p35 integer default 0,p58 integer default 0,p75 integer default 0,p104 integer default 0) returns jsonb language sql as $$ select jsonb_build_object('total_units',p35+p58+p75+p104,'total_points',p35*5+p58*10+p75*10+p104*12) $$;",
 "insert into public.profiles(id,full_name,role) values('00000000-0000-4000-8000-000000000001','Admin','system_admin'),('00000000-0000-4000-8000-000000000002','Employee','employee');",
 "insert into public.device_bindings(id,employee_id,active) values('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002',true);",
 "insert into public.monthly_report_overrides(employee_id,year,month,employee_name,total_points,total_units,attended_days,absent_days,reported_percent,report_source,created_by) values('00000000-0000-4000-8000-000000000002',2026,12,'Employee',1,1,1,0,1,'existing','00000000-0000-4000-8000-000000000001');",
 "create table public.monthly_targets(year int,month int,monthly_points int);",
 "insert into public.monthly_targets values(2026,12,3600);",
 "create table public.sim_target_plans(month_start date,monthly_units int,weeks jsonb);",
 "insert into public.sim_target_plans values('2026-12-01',6045,'[]');",
].join("\n");
try{
 await db.exec(setup);
 await db.exec(await readFile("supabase/migrations/20261209190000_release_160_operations.sql","utf8"));
 await db.exec(await readFile("supabase/tests/20261209190000_release_160_security_checks.sql","utf8"));

 await db.exec("select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false)");
 await db.exec("insert into public.audit_logs(actor_id,action) values('00000000-0000-4000-8000-000000000001','test_seed')");
 const saleCall="select public.submit_my_sales_idempotent('20000000-0000-4000-8000-000000000001',1,2,0,0) as result";
 const first=await db.query(saleCall),retry=await db.query(saleCall);
 assert.deepEqual(first.rows[0].result,retry.rows[0].result,"retry must return the original result");
 assert.equal((await db.query("select count(*)::int n from public.sales_submission_requests")).rows[0].n,1);
 await assert.rejects(()=>db.query("select public.submit_my_sales_idempotent('20000000-0000-4000-8000-000000000001',9,0,0,0)"),/idempotency_key_reused/);
 await assert.rejects(()=>db.query("update public.audit_logs set action='tampered'"),/audit_log_is_append_only/);
 await assert.rejects(()=>db.query("delete from public.audit_logs where action='test_seed'"),/audit_log_is_append_only/);

 await db.exec("select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false)");
 const rows='[{"employee_id":"00000000-0000-4000-8000-000000000002","employee_name":"Employee","total_points":250,"total_units":12,"attended_days":10,"absent_days":1,"reported_percent":25.5}]';
 const importSql="select public.approve_monthly_report_import(2026,12,'"+rows+"'::jsonb) as result";
 assert.equal((await db.query(importSql)).rows[0].result.duplicate,false);
 assert.equal((await db.query(importSql)).rows[0].result.duplicate,true,"same report must be deduplicated");
 const target=await db.query("select (select monthly_points from public.monthly_targets where year=2026 and month=12) points,(select monthly_units from public.sim_target_plans where month_start='2026-12-01') units");
 assert.deepEqual(target.rows[0],{points:3600,units:6045},"existing targets must remain unchanged");
 assert.equal((await db.query("select count(*)::int n from public.audit_logs where action='monthly_report_import_approved'")).rows[0].n,1);
 console.log("Isolated PostgreSQL release migration checks passed.");
}finally{await db.close();}
