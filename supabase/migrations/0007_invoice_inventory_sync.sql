-- Per-invoice switch: should issuing this invoice take its quantities out of stock? (v6)
alter table public.saibiz_invoices add column if not exists inventory_sync boolean not null default true;
