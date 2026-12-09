-- Target & Sales 1.6.0 additive operations support.
-- Does not rewrite historical sales, targets, attendance, or package point values.

-- The audit trail is append-only even for privileged API roles. Existing application
-- RPCs write audit rows with server-derived actor IDs.
revoke all on public.audit_logs from public, anon, authenticated;
grant select on public.audit_logs to authenticated;
revoke all on function private.log_event(uuid,text,text,text,jsonb,jsonb) from public, anon, authenticated;
create or replace function private.reject_audit_log_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'audit_log_is_append_only' using errcode = '42501';
end;
$$;
revoke all on function private.reject_audit_log_mutation() from public, anon, authenticated;
drop trigger if exists audit_logs_immutable on public.audit_logs;
create trigger audit_logs_immutable
before update or delete on public.audit_logs
for each row execute function private.reject_audit_log_mutation();

create table if not exists public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  shift_reminders boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from public, anon;
grant select, insert, update on public.notification_preferences to authenticated;
drop policy if exists notification_preferences_self on public.notification_preferences;
create policy notification_preferences_self on public.notification_preferences
  for all to authenticated
  using (user_id = (select public.current_profile_id()))
  with check (user_id = (select public.current_profile_id()));

create table if not exists public.device_app_versions (
  device_binding_id uuid primary key references public.device_bindings(id) on delete cascade,
  employee_id uuid not null references public.profiles(id) on delete cascade,
  app_version text not null check (char_length(app_version) between 1 and 32),
  build_version text not null check (char_length(build_version) between 1 and 32),
  platform text not null check (platform in ('android','ios')),
  updated_at timestamptz not null default now()
);
create index if not exists device_app_versions_employee_idx on public.device_app_versions(employee_id);
alter table public.device_app_versions enable row level security;
revoke all on public.device_app_versions from public, anon, authenticated;
grant select on public.device_app_versions to authenticated;
create policy device_app_versions_admin_read on public.device_app_versions
  for select to authenticated using ((select public.current_profile_role()) in ('system_admin','manager'));

create or replace function public.register_my_app_version(p_app_version text,p_build_version text,p_platform text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_employee uuid := public.current_profile_id(); v_binding uuid;
begin
  if v_employee is null then raise exception 'not_authenticated'; end if;
  if p_platform not in ('android','ios') or char_length(coalesce(p_app_version,'')) not between 1 and 32
     or char_length(coalesce(p_build_version,'')) not between 1 and 32 then raise exception 'invalid_app_version'; end if;
  select id into v_binding from public.device_bindings
   where employee_id=v_employee and active=true order by bound_at desc limit 1;
  if v_binding is null then return jsonb_build_object('registered',false,'reason','no_active_device'); end if;
  insert into public.device_app_versions(device_binding_id,employee_id,app_version,build_version,platform,updated_at)
  values(v_binding,v_employee,p_app_version,p_build_version,p_platform,now())
  on conflict(device_binding_id) do update set employee_id=excluded.employee_id,app_version=excluded.app_version,
    build_version=excluded.build_version,platform=excluded.platform,updated_at=excluded.updated_at;
  return jsonb_build_object('registered',true);
end;
$$;
revoke all on function public.register_my_app_version(text,text,text) from public, anon;
grant execute on function public.register_my_app_version(text,text,text) to authenticated;

-- Idempotency ledger for offline sales drafts. The existing submit_my_sales routine remains
-- the authority for shift-ended, authentication, package, and quantity checks.
create table if not exists public.sales_submission_requests (
  employee_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  payload jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(employee_id,request_id)
);
alter table public.sales_submission_requests enable row level security;
revoke all on public.sales_submission_requests from public, anon, authenticated;

create or replace function public.submit_my_sales_idempotent(
  p_request_id uuid,p35 integer default 0,p58 integer default 0,p75 integer default 0,p104 integer default 0
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_employee uuid := public.current_profile_id(); v_payload jsonb; v_result jsonb; v_existing jsonb;
begin
  if v_employee is null then raise exception 'not_authenticated'; end if;
  if p_request_id is null then raise exception 'idempotency_key_required'; end if;
  v_payload := jsonb_build_object('p35',p35,'p58',p58,'p75',p75,'p104',p104);
  perform pg_advisory_xact_lock(hashtextextended(v_employee::text || ':' || p_request_id::text,0));
  select payload,result into v_existing,v_result from public.sales_submission_requests
   where employee_id=v_employee and request_id=p_request_id;
  if found then
    if v_existing is distinct from v_payload then raise exception 'idempotency_key_reused'; end if;
    return v_result;
  end if;
  v_result := public.submit_my_sales(p35,p58,p75,p104);
  insert into public.sales_submission_requests(employee_id,request_id,payload,result)
  values(v_employee,p_request_id,v_payload,v_result);
  return v_result;
end;
$$;
revoke all on function public.submit_my_sales_idempotent(uuid,integer,integer,integer,integer) from public, anon;
grant execute on function public.submit_my_sales_idempotent(uuid,integer,integer,integer,integer) to authenticated;

-- Admin-only, append-only report import receipts. The import is de-duplicated by month and
-- normalized payload hash; the existing SIM target and package-point tables are untouched.
create table if not exists public.monthly_report_import_batches (
  id uuid primary key default gen_random_uuid(),
  year integer not null check(year between 2020 and 2200),
  month integer not null check(month between 1 and 12),
  payload_hash text not null,
  row_count integer not null check(row_count > 0),
  status text not null check(status in ('approved')),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  unique(year,month,payload_hash)
);
alter table public.monthly_report_import_batches enable row level security;
revoke all on public.monthly_report_import_batches from public, anon, authenticated;
grant select on public.monthly_report_import_batches to authenticated;
create policy monthly_report_import_batches_admin_read on public.monthly_report_import_batches
  for select to authenticated using ((select public.current_profile_role())='system_admin');

create or replace function public.approve_monthly_report_import(p_year integer,p_month integer,p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_actor uuid := public.current_profile_id(); v_hash text; v_count integer; v_inserted integer; v_before jsonb; v_after jsonb;
begin
  if public.current_profile_role() is distinct from 'system_admin' then raise exception 'not_allowed'; end if;
  if p_year not between 2020 and 2200 or p_month not between 1 and 12 or jsonb_typeof(p_rows) is distinct from 'array'
     or jsonb_array_length(p_rows)=0 or jsonb_array_length(p_rows)>1000 then raise exception 'invalid_report'; end if;
  if exists(select 1 from jsonb_array_elements(p_rows) r where
      coalesce(r->>'employee_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(r->>'employee_name','')='' or coalesce(r->>'total_points','') !~ '^\d{1,9}$'
      or coalesce(r->>'total_units','') !~ '^\d{1,9}$' or coalesce(r->>'attended_days','') !~ '^\d{1,2}$'
      or coalesce(r->>'absent_days','') !~ '^\d{1,2}$' or coalesce(r->>'reported_percent','') !~ '^\d{1,3}(\.\d{1,2})?$') then
    raise exception 'invalid_report_row';
  end if;
  if (select count(*) from (select r->>'employee_id' from jsonb_array_elements(p_rows) r group by 1 having count(*)>1) d)>0 then
    raise exception 'duplicate_employee_in_report';
  end if;
  if exists(select 1 from jsonb_array_elements(p_rows) r left join public.profiles p on p.id=(r->>'employee_id')::uuid
      where p.id is null or p.role<>'employee') then raise exception 'invalid_report_employee'; end if;
  select md5(jsonb_agg(r order by r->>'employee_id')::text) into v_hash from jsonb_array_elements(p_rows) r;
  v_count := jsonb_array_length(p_rows);
  if exists(select 1 from public.monthly_report_import_batches where year=p_year and month=p_month and payload_hash=v_hash) then
    return jsonb_build_object('duplicate',true,'row_count',v_count);
  end if;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.employee_id),'[]'::jsonb) into v_before
    from public.monthly_report_overrides m join jsonb_array_elements(p_rows) r
      on m.employee_id=(r->>'employee_id')::uuid
   where m.year=p_year and m.month=p_month;
  insert into public.monthly_report_import_batches(year,month,payload_hash,row_count,status,created_by)
  values(p_year,p_month,v_hash,v_count,'approved',v_actor);
  insert into public.monthly_report_overrides(employee_id,year,month,employee_name,total_points,total_units,attended_days,absent_days,reported_percent,report_source,created_by)
  select (r->>'employee_id')::uuid,p_year,p_month,r->>'employee_name',(r->>'total_points')::integer,
    (r->>'total_units')::integer,(r->>'attended_days')::integer,(r->>'absent_days')::integer,
    (r->>'reported_percent')::numeric,'company_report',v_actor
  from jsonb_array_elements(p_rows) r
  on conflict(employee_id,year,month) do update set employee_name=excluded.employee_name,total_points=excluded.total_points,
    total_units=excluded.total_units,attended_days=excluded.attended_days,absent_days=excluded.absent_days,
    reported_percent=excluded.reported_percent,report_source=excluded.report_source,created_by=excluded.created_by,created_at=now();
  get diagnostics v_inserted = row_count;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.employee_id),'[]'::jsonb) into v_after
    from public.monthly_report_overrides m join jsonb_array_elements(p_rows) r
      on m.employee_id=(r->>'employee_id')::uuid
   where m.year=p_year and m.month=p_month;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,before_data,after_data)
  values(v_actor,'monthly_report_import_approved','monthly_report_import',p_year::text||'-'||lpad(p_month::text,2,'0'),
    v_before,v_after);
  return jsonb_build_object('duplicate',false,'row_count',v_inserted,'payload_hash',v_hash);
end;
$$;
revoke all on function public.approve_monthly_report_import(integer,integer,jsonb) from public, anon;
grant execute on function public.approve_monthly_report_import(integer,integer,jsonb) to authenticated;

-- Compact status endpoint: never closes shifts or returns employee PII.
create or replace function public.admin_system_health_snapshot()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(public.current_profile_role(),'') not in ('system_admin','manager') then raise exception 'not_allowed'; end if;
  return jsonb_build_object(
    'open_shifts',(select count(*) from public.shifts where status='open'),
    'stale_open_shifts',(select count(*) from public.shifts where status='open' and business_date < ((now() at time zone 'Asia/Riyadh') - interval '2 hours')::date),
    'pending_sales',(select count(*) from public.sales_entries where status in ('draft','submitted','rejected')),
    'last_audit_at',(select max(created_at) from public.audit_logs),
    'checked_at',now()
  );
end;
$$;
revoke all on function public.admin_system_health_snapshot() from public, anon;
grant execute on function public.admin_system_health_snapshot() to authenticated;
