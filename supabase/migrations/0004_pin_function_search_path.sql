-- Pin search_path on the trigger functions (Supabase linter: function_search_path_mutable).
alter function public.saibiz_touch_row() set search_path = public, pg_temp;
alter function public.saibiz_guard_issued_invoice() set search_path = public, pg_temp;
alter function public.saibiz_guard_issued_children() set search_path = public, pg_temp;
alter function public.saibiz_audit_append_only() set search_path = public, pg_temp;
alter function public.saibiz_guard_finalized_purchase() set search_path = public, pg_temp;
alter function public.saibiz_guard_purchase_items() set search_path = public, pg_temp;
