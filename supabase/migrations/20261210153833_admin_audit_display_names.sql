create view public.admin_audit_display with (security_invoker = true) as
select a.id, a.created_at, actor.full_name as actor_name, employee.full_name as employee_name,
  case a.action
    when 'admin_absence' then 'تسجيل غياب موظف'
    when 'admin_close_shift' then 'إقفال شفت موظف'
    when 'admin_adjust_sales' then 'تعديل مبيعات موظف'
    when 'suspend_employee' then 'إيقاف حساب موظف'
    when 'clear_absence' then 'إلغاء الغياب'
    when 'self_absence' then 'تسجيل غياب ذاتي'
    when 'start_shift' then 'بدء الشفت'
    when 'end_shift' then 'إنهاء الشفت'
    when 'submit_sales' then 'إرسال المبيعات'
    when 'review_sales' then 'مراجعة المبيعات'
    when 'set_assignment' then 'تعيين موقع الموظف'
    when 'replace_device' then 'تغيير جهاز الموظف'
    when 'release_device' then 'إلغاء ربط الجهاز'
    when 'set_opening_points' then 'تعديل رصيد النقاط الافتتاحي'
    else 'إجراء إداري آخر'
  end as action_label
from public.audit_logs a
left join public.profiles actor on actor.id = a.actor_id
left join public.shifts shift on a.entity_type = 'shift' and shift.id::text = a.entity_id
left join public.sales_entries sale on a.entity_type = 'sales_entry' and sale.id::text = a.entity_id
left join public.profiles employee on employee.id::text = coalesce(
  a.after_data->>'employee_id', a.before_data->>'employee_id',
  shift.employee_id::text, sale.employee_id::text,
  case when a.entity_type = 'profile' or a.action in ('release_device','set_opening_points') then a.entity_id
       when a.action in ('self_absence','start_shift','end_shift','submit_sales') then a.actor_id::text end)
where public.current_profile_role() in ('manager','system_admin');
revoke all on public.admin_audit_display from public, anon, authenticated;
grant select on public.admin_audit_display to authenticated;
