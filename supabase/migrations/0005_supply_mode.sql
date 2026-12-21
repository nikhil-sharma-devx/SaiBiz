-- Invoice supply-mode override: auto / CGST+SGST / IGST (v4).
-- Same rules as before: money = bigint paise, every table owner-scoped by RLS, soft delete only.

alter table public.saibiz_invoices
  add column if not exists supply_mode text not null default 'auto'
    check (supply_mode in ('auto','intra','inter'));
