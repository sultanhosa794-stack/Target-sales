alter policy sim_targets_read on public.sim_target_plans
  using ((select current_profile_role()) = any (array['system_admin'::text, 'manager'::text, 'viewer'::text]));

alter policy sim_official_reports_admin_read on public.sim_target_official_reports
  using ((select current_profile_role()) = any (array['system_admin'::text, 'manager'::text, 'viewer'::text]));
