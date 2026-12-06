-- Separate SIM-only monthly plans; no changes to points or sales.
create function public.valid_sim_target_plan(p_month date,p_total integer,p_weeks jsonb)
returns boolean language plpgsql immutable set search_path = pg_catalog as $$
declare w jsonb; d jsonb; first_day integer; last_day integer; next_day integer:=1; days_in_month integer; week_total bigint; daily_total bigint; total bigint:=0;
begin
 if p_month is null or extract(day from p_month)<>1 or p_total is null or p_total<0 or jsonb_typeof(p_weeks) is distinct from 'array' then return false; end if;
 days_in_month:=extract(day from (p_month+interval '1 month - 1 day'));
 if jsonb_array_length(p_weeks) not between 1 and 31 then return false; end if;
 for w in select value from jsonb_array_elements(p_weeks) loop
  if jsonb_typeof(w) is distinct from 'object' or coalesce(w->>'start','') !~ '^[0-9]{1,2}$' or coalesce(w->>'end','') !~ '^[0-9]{1,2}$' or coalesce(w->>'target','') !~ '^[0-9]{1,9}$' or jsonb_typeof(w->'daily') is distinct from 'array' then return false; end if;
  first_day:=(w->>'start')::integer; last_day:=(w->>'end')::integer; week_total:=(w->>'target')::bigint;
  if first_day<>next_day or last_day<first_day or last_day>days_in_month or jsonb_array_length(w->'daily')<>last_day-first_day+1 then return false; end if;
  daily_total:=0;
  for d in select value from jsonb_array_elements(w->'daily') loop
   if jsonb_typeof(d) is distinct from 'number' or d::text !~ '^[0-9]{1,9}$' then return false; end if;
   daily_total:=daily_total+d::text::bigint;
  end loop;
  if daily_total<>week_total then return false; end if;
  total:=total+week_total; next_day:=last_day+1;
 end loop;
 return next_day=days_in_month+1 and total=p_total;
end; $$;
revoke all on function public.valid_sim_target_plan(date,integer,jsonb) from public,anon;
grant execute on function public.valid_sim_target_plan(date,integer,jsonb) to authenticated;
create table public.sim_target_plans (
 month_start date primary key,
 monthly_units integer not null,
 weeks jsonb not null,
 constraint valid_sim_plan check(public.valid_sim_target_plan(month_start,monthly_units,weeks))
);
alter table public.sim_target_plans enable row level security;
revoke all on public.sim_target_plans from anon,authenticated;
grant select,insert,update on public.sim_target_plans to authenticated;
create policy sim_targets_read on public.sim_target_plans for select to authenticated using ((select public.current_profile_role()) in ('system_admin','manager'));
create policy sim_targets_insert on public.sim_target_plans for insert to authenticated with check ((select public.current_profile_role()) in ('system_admin','manager'));
create policy sim_targets_update on public.sim_target_plans for update to authenticated using ((select public.current_profile_role()) in ('system_admin','manager')) with check ((select public.current_profile_role()) in ('system_admin','manager'));
