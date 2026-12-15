CREATE OR REPLACE FUNCTION public.approve_monthly_report_import(p_year integer, p_month integer, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := public.current_profile_id(); v_hash text; v_count integer; v_inserted integer; v_before jsonb; v_after jsonb; v_coverage date; v_coverage_text text;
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
  v_coverage_text := p_rows->0->>'coverage_end';
  if coalesce(v_coverage_text,'') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'report_coverage_end_required';
  end if;
  v_coverage := v_coverage_text::date;
  if to_char(v_coverage,'YYYY-MM-DD') <> v_coverage_text then
    raise exception 'invalid_report_coverage_end';
  end if;
  if extract(year from v_coverage) <> p_year or extract(month from v_coverage) <> p_month then
    raise exception 'report_coverage_wrong_month';
  end if;
  if v_coverage > ((now() at time zone 'Asia/Riyadh') - interval '2 hours')::date then
    raise exception 'report_coverage_future';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r where (r->>'coverage_end') is distinct from v_coverage_text) then
    raise exception 'mixed_report_coverage';
  end if;
  perform pg_advisory_xact_lock(p_year,p_month);
  if exists (select 1 from public.monthly_report_overrides m join jsonb_array_elements(p_rows) r on m.employee_id=(r->>'employee_id')::uuid where m.year=p_year and m.month=p_month and substring(m.report_source from 'through_([0-9]{4}-[0-9]{2}-[0-9]{2})$') > v_coverage_text) then
    raise exception 'older_report_cannot_replace_newer_report';
  end if;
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
    (r->>'reported_percent')::numeric,'company_report_through_'||v_coverage_text,v_actor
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
$function$;
