-- 1.6.0 read-only migration checks. Run against a disposable Supabase branch.
DO $$
DECLARE v_def text; v_is_definer boolean; v_has_trigger boolean;
BEGIN
  IF to_regclass('public.sales_submission_requests') IS NULL
     OR to_regclass('public.device_app_versions') IS NULL
     OR to_regclass('public.notification_preferences') IS NULL
     OR to_regclass('public.monthly_report_import_batches') IS NULL THEN
    RAISE EXCEPTION '1.6.0 tables are missing';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='public.audit_logs'::regclass AND tgname='audit_logs_immutable'
      AND NOT tgisinternal
  ) INTO v_has_trigger;
  IF NOT v_has_trigger THEN RAISE EXCEPTION 'append-only audit trigger is missing'; END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='audit_logs' AND cmd IN ('UPDATE','DELETE','ALL')) THEN
    RAISE EXCEPTION 'audit table has a client mutation policy';
  END IF;
  IF has_table_privilege('authenticated','public.audit_logs','INSERT')
     OR has_table_privilege('authenticated','public.audit_logs','UPDATE')
     OR has_table_privilege('authenticated','public.audit_logs','DELETE')
     OR has_table_privilege('authenticated','public.audit_logs','TRUNCATE') THEN
    RAISE EXCEPTION 'authenticated clients must not directly write or truncate audit history';
  END IF;
  IF has_function_privilege('authenticated','private.log_event(uuid,text,text,text,jsonb,jsonb)','EXECUTE')
     OR has_function_privilege('anon','private.log_event(uuid,text,text,text,jsonb,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'clients must not call the privileged audit writer directly';
  END IF;

  IF has_function_privilege('anon','public.submit_my_sales_idempotent(uuid,integer,integer,integer,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'anonymous execution must be denied';
  END IF;
  IF NOT has_function_privilege('authenticated','public.submit_my_sales_idempotent(uuid,integer,integer,integer,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated idempotent submit is not granted';
  END IF;
  SELECT pg_get_functiondef('public.submit_my_sales_idempotent(uuid,integer,integer,integer,integer)'::regprocedure)
    INTO v_def;
  IF v_def NOT ILIKE '%current_profile_id()%'
     OR v_def NOT ILIKE '%pg_advisory_xact_lock%'
     OR v_def NOT ILIKE '%submit_my_sales%' THEN
    RAISE EXCEPTION 'idempotent submit lost identity locking or existing sales validation';
  END IF;
  SELECT prosecdef INTO v_is_definer FROM pg_proc
    WHERE oid='public.submit_my_sales_idempotent(uuid,integer,integer,integer,integer)'::regprocedure;
  IF NOT v_is_definer THEN RAISE EXCEPTION 'idempotency ledger writes must be server-owned'; END IF;
  IF has_table_privilege('authenticated','public.sales_submission_requests','INSERT')
     OR has_table_privilege('authenticated','public.sales_submission_requests','UPDATE')
     OR has_table_privilege('authenticated','public.sales_submission_requests','DELETE') THEN
    RAISE EXCEPTION 'client must not be able to forge or alter idempotency results';
  END IF;

  SELECT pg_get_functiondef('public.approve_monthly_report_import(integer,integer,jsonb)'::regprocedure)
    INTO v_def;
  IF v_def NOT ILIKE '%system_admin%' OR v_def NOT ILIKE '%payload_hash%'
     OR v_def NOT ILIKE '%monthly_report_overrides%' THEN
    RAISE EXCEPTION 'report approval is missing authorization, deduplication, or sync';
  END IF;
  SELECT pg_get_functiondef('public.admin_system_health_snapshot()'::regprocedure)
    INTO v_def;
  IF v_def NOT ILIKE '%system_admin%' OR v_def NOT ILIKE '%stale_open_shifts%' THEN
    RAISE EXCEPTION 'system health is missing role check or stale-shift status';
  END IF;
END;
$$;
