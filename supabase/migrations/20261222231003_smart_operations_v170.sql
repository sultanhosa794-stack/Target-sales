-- Additive operations telemetry and arrival reminders. No existing sales,
-- attendance, points, target, or official monthly-report rows are modified.
create table public.employee_operational_status (
 employee_id uuid primary key references public.profiles(id) on delete cascade,
 location_granted boolean,
 background_granted boolean,
 notifications_granted boolean,
 location_enabled boolean,
 permissions_checked_at timestamptz,
 pending_sales boolean,
 pending_day date,
 sales_checked_at timestamptz
);
alter table public.employee_operational_status enable row level security;
revoke all on public.employee_operational_status from public, anon, authenticated;
grant select,insert,update on public.employee_operational_status to authenticated;
create policy operational_status_employee_read on public.employee_operational_status for select to authenticated
 using (employee_id=(select public.current_profile_id()) or (select public.current_profile_role())='system_admin');
create policy operational_status_employee_insert on public.employee_operational_status for insert to authenticated
 with check (employee_id=(select public.current_profile_id()) and (select public.current_profile_role())='employee');
create policy operational_status_employee_update on public.employee_operational_status for update to authenticated
 using (employee_id=(select public.current_profile_id()) and (select public.current_profile_role())='employee')
 with check (employee_id=(select public.current_profile_id()) and (select public.current_profile_role())='employee');

create table public.smart_arrival_events (
 employee_id uuid not null references public.profiles(id) on delete cascade,
 work_date date not null,
 location_id uuid not null references public.work_locations(id),
 detected_at timestamptz not null default now(),
 notified_at timestamptz,
 primary key(employee_id,work_date)
);
alter table public.smart_arrival_events enable row level security;
revoke all on public.smart_arrival_events from public, anon, authenticated;
grant select on public.smart_arrival_events to authenticated;
grant insert(employee_id,work_date,location_id) on public.smart_arrival_events to authenticated;
create policy arrival_employee_read on public.smart_arrival_events for select to authenticated
 using (employee_id=(select public.current_profile_id()) or (select public.current_profile_role())='system_admin');
create policy arrival_employee_insert on public.smart_arrival_events for insert to authenticated
 with check (employee_id=(select public.current_profile_id())
  and (select public.current_profile_role())='employee'
  and work_date=((now() at time zone 'Asia/Riyadh')-interval '2 hours')::date
  and ((now() at time zone 'Asia/Riyadh')::time>=time '12:00' or (now() at time zone 'Asia/Riyadh')::time<time '02:00')
  and exists(select 1 from public.work_locations w where w.id=location_id and w.active)
  and coalesce((select shift_status from public.daily_operations d where d.employee_id=smart_arrival_events.employee_id and d.work_date=smart_arrival_events.work_date limit 1),'not_started')='not_started');
create index smart_arrivals_pending_idx on public.smart_arrival_events(work_date,detected_at) where notified_at is null;

-- Server-side day guard: pending drafts cannot accidentally create a sale
-- on the next business day; the existing idempotent RPC remains authoritative.
create function public.submit_my_sales_for_day(p_employee_id uuid,p_business_date date,p_request_id uuid,p35 integer,p58 integer,p75 integer,p104 integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or public.current_profile_role() is distinct from 'employee' or p_employee_id is distinct from public.current_profile_id() then raise exception 'not_allowed'; end if;
 if p_business_date is distinct from ((now() at time zone 'Asia/Riyadh')-interval '2 hours')::date then raise exception 'sales_day_changed'; end if;
 return public.submit_my_sales_idempotent(p_request_id,p35,p58,p75,p104);
end;
$$;
revoke all on function public.submit_my_sales_for_day(uuid,date,uuid,integer,integer,integer,integer) from public,anon;
grant execute on function public.submit_my_sales_for_day(uuid,date,uuid,integer,integer,integer,integer) to authenticated;

-- Scheduled server-only escalation; proximity is NOT evidence of attendance.
-- The existing notification trigger handles push delivery (when registered).
create function private.smart_arrival_escalate()
returns void language plpgsql security invoker set search_path='' as $$
declare e record;
begin
 for e in
   select a.employee_id,a.work_date,a.detected_at,p.full_name,w.name as location_name
   from public.smart_arrival_events a
   join public.profiles p on p.id=a.employee_id and p.active and p.role='employee'
   join public.work_locations w on w.id=a.location_id
   where a.notified_at is null and a.work_date=((now() at time zone 'Asia/Riyadh')-interval '2 hours')::date
     and a.detected_at<=now()-interval '10 minutes'
     and ((now() at time zone 'Asia/Riyadh')::time>=time '12:00' or (now() at time zone 'Asia/Riyadh')::time<time '02:00')
     and coalesce((select d.shift_status from public.daily_operations d where d.employee_id=a.employee_id and d.work_date=a.work_date limit 1),'not_started')='not_started'
   for update of a skip locked
 loop
   insert into public.notifications(user_id,title,body,type)
   select admin.id,'تذكير متابعة الحضور',e.full_name||' • رُصد اقتراب من '||e.location_name||' ولم يبدأ الشفت بعد 10 دقائق. الإشارة ليست إثبات حضور.','smart_arrival'
   from public.profiles admin where admin.active and admin.role='system_admin';
   update public.smart_arrival_events set notified_at=now() where employee_id=e.employee_id and work_date=e.work_date;
 end loop;
end;
$$;
revoke all on function private.smart_arrival_escalate() from public,anon,authenticated;
select cron.schedule('target-sales-smart-arrival-v170','*/2 * * * *','select private.smart_arrival_escalate()');
