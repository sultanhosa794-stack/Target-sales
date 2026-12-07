-- Official SIM report totals, independent of employee sales and point targets.
create table public.sim_target_official_reports (
 period_start date not null,
 period_end date not null,
 total_units integer not null check (total_units >= 0),
 source_label text not null check (char_length(btrim(source_label)) between 1 and 250),
 imported_at timestamptz not null default now(),
 primary key (period_start,period_end),
 check (period_end >= period_start and date_trunc('month',period_start::timestamp) = date_trunc('month',period_end::timestamp))
);
alter table public.sim_target_official_reports enable row level security;
revoke all on public.sim_target_official_reports from public,anon,authenticated;
grant select on public.sim_target_official_reports to authenticated;
grant select,insert,update on public.sim_target_official_reports to service_role;
create policy sim_official_reports_admin_read on public.sim_target_official_reports for select to authenticated
 using ((select public.current_profile_role()) in ('system_admin','manager'));
