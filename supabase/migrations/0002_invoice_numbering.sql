-- Flexible invoice numbering (v2). Adds the numbering options to the business profile.
-- Existing rows keep their current prefix/format; nothing is renumbered.

alter table public.saibiz_companies
  add column if not exists invoice_numbering_mode text not null default 'auto'
    check (invoice_numbering_mode in ('auto','manual')),
  add column if not exists invoice_start_number integer not null default 1
    check (invoice_start_number >= 1),
  add column if not exists invoice_fy_reset boolean not null default false;

-- Fast "highest issued number" lookup used for the next-number suggestion.
create index if not exists saibiz_invoices_company_seq_idx
  on public.saibiz_invoices (user_id, company_id, series, invoice_seq);
