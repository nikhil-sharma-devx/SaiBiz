-- Shree Sai Fly Ash Industries: cloud schema (v1)
-- All objects are prefixed saibiz_ because the Supabase project is shared with another app.
-- Money = bigint paise, quantity = bigint milli-units, rates = integer basis points.
-- Every user-owned table carries user_id and is protected by RLS: a user can only
-- ever see or write rows where user_id = auth.uid().

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- profiles
create table public.saibiz_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- No trigger on auth.users: this project shares its auth schema with another app,
-- so saibiz_profiles rows are created by the app itself, never for every signup.

-- Server-authoritative bookkeeping: bumps version + updated_at on every write.
create or replace function public.saibiz_touch_row() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
    new.updated_at := now();
  else
    new.version := old.version + 1;
    new.updated_at := now();
    new.user_id := old.user_id;       -- ownership can never be changed
    new.created_at := old.created_at;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- companies
create table public.saibiz_companies (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  owner_name text,
  tagline text,
  logo_data text,
  signature_data text,
  gstin text,
  pan text,
  address_line text,
  village text,
  city text,
  district text,
  state text,
  state_code text,
  pin_code text,
  country text default 'India',
  phone text,
  alt_phone text,
  email text,
  website text,
  bank_name text,
  bank_branch text,
  bank_account_holder text,
  bank_account_number text,
  bank_ifsc text,
  bank_account_type text,
  invoice_prefix text not null default 'INV',
  invoice_number_format text not null default '{PREFIX}/{FYS}/{SEQ}',
  invoice_seq_padding integer not null default 4,
  device_code text not null default '',
  default_payment_type text not null default 'cash',
  currency text not null default 'INR',
  invoice_footer text,
  terms text,
  payment_instructions text,
  default_uom text default 'Pcs',
  default_gst_rate_bp integer,
  additional_charges jsonb not null default '[]'::jsonb,
  payment_methods jsonb not null default '["Cash","UPI","Bank Transfer","Cheque"]'::jsonb,
  inventory_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);

-- ---------------------------------------------------------------- customers
create table public.saibiz_customers (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  id_type text not null default 'none' check (id_type in ('gstin','aadhaar','none')),
  id_number text,
  address text,
  state text,
  state_code text,
  pin_code text,
  phone text,
  email text,
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);

-- ---------------------------------------------------------------- products
create table public.saibiz_products (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  hsn text,
  uom text not null default 'Pcs',
  default_rate_paise bigint not null default 0 check (default_rate_paise >= 0),
  gst_rate_bp integer not null default 0 check (gst_rate_bp between 0 and 10000),
  tax_category text not null default 'taxable' check (tax_category in ('taxable','zero_rated','exempt')),
  is_active boolean not null default true,
  track_inventory boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);

-- ---------------------------------------------------------------- invoices
create table public.saibiz_invoices (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid not null references public.saibiz_companies(id),
  customer_id uuid references public.saibiz_customers(id),
  invoice_number text,
  invoice_seq integer,
  fiscal_year text not null,
  series text not null default '',
  status text not null default 'draft' check (status in ('draft','issued','cancelled')),
  invoice_date date not null,
  due_date date,
  payment_type text not null default 'cash' check (payment_type in ('cash','credit')),
  challan_no text,
  eway_bill_no text,
  reverse_charge boolean not null default false,
  supply_type text not null default 'intra' check (supply_type in ('intra','inter')),
  buyer_name text not null,
  buyer_address text,
  buyer_id_type text not null default 'none',
  buyer_id_number text,
  buyer_state text,
  buyer_state_code text,
  buyer_phone text,
  buyer_email text,
  buyer_pin_code text,
  company_snapshot jsonb not null,           -- immutable copy of company profile at issue time
  total_quantity_milli bigint not null default 0,
  gross_paise bigint not null default 0,
  discount_paise bigint not null default 0,
  taxable_paise bigint not null default 0,
  cgst_paise bigint not null default 0,
  sgst_paise bigint not null default 0,
  igst_paise bigint not null default 0,
  other_charges_paise bigint not null default 0,
  other_charges_label text,
  round_off_paise bigint not null default 0,
  grand_total_paise bigint not null default 0,
  amount_in_words text,
  notes text,
  issued_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  archived boolean not null default false,
  duplicated_from_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1,
  constraint issued_has_number check (status = 'draft' or invoice_number is not null)
);
-- Collision protection across devices: second upload of the same number is REJECTED,
-- the client marks it `conflict` and the user renumbers explicitly.
create unique index invoices_number_uq on public.saibiz_invoices (user_id, company_id, invoice_number)
  where invoice_number is not null and deleted_at is null;
create index saibiz_invoices_user_date_idx on public.saibiz_invoices (user_id, invoice_date);
create index saibiz_invoices_customer_idx on public.saibiz_invoices (customer_id);

create table public.saibiz_invoice_items (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  invoice_id uuid not null references public.saibiz_invoices(id) on delete cascade,
  position integer not null default 0,
  product_id uuid,
  name text not null,
  description text,
  hsn text,
  uom text not null default 'Pcs',
  quantity_milli bigint not null check (quantity_milli >= 0),
  rate_paise bigint not null check (rate_paise >= 0),
  tax_category text not null default 'taxable',
  gst_rate_bp integer not null default 0,
  cgst_bp integer not null default 0,
  sgst_bp integer not null default 0,
  igst_bp integer not null default 0,
  gross_paise bigint not null default 0,
  discount_paise bigint not null default 0,
  taxable_paise bigint not null default 0,
  cgst_paise bigint not null default 0,
  sgst_paise bigint not null default 0,
  igst_paise bigint not null default 0,
  line_total_paise bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1,
  constraint no_mixed_tax check (not (igst_bp > 0 and (cgst_bp > 0 or sgst_bp > 0)))
);
create index saibiz_invoice_items_invoice_idx on public.saibiz_invoice_items (invoice_id);

create table public.saibiz_invoice_tax_summary (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  invoice_id uuid not null references public.saibiz_invoices(id) on delete cascade,
  gst_rate_bp integer not null,
  taxable_paise bigint not null default 0,
  cgst_paise bigint not null default 0,
  sgst_paise bigint not null default 0,
  igst_paise bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_invoice_tax_summary_invoice_idx on public.saibiz_invoice_tax_summary (invoice_id);

create table public.saibiz_invoice_payments (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  invoice_id uuid not null references public.saibiz_invoices(id) on delete cascade,
  customer_id uuid,
  payment_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  method text not null default 'Cash',
  reference text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,                    -- voiding a payment is a soft delete (audited)
  version bigint not null default 1
);
create index saibiz_invoice_payments_invoice_idx on public.saibiz_invoice_payments (invoice_id);

create table public.saibiz_invoice_audit_logs (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  invoice_id uuid not null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_invoice_audit_logs_invoice_idx on public.saibiz_invoice_audit_logs (invoice_id);

create table public.saibiz_expenses (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null,
  description text,
  amount_paise bigint not null check (amount_paise >= 0),
  expense_date date not null,
  payment_method text,
  vendor text,
  reference text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);

create table public.saibiz_stock_movements (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.saibiz_products(id),
  movement_type text not null check (movement_type in ('production','adjustment','sale')),
  quantity_milli bigint not null,            -- signed
  movement_date date not null,
  invoice_id uuid,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);

create table public.saibiz_app_settings (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  value jsonb not null default 'null'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1,
  unique (user_id, key)
);

-- ---------------------------------------------------------------- immutability
-- An issued invoice's financial + snapshot columns can never be changed by any client.
-- Allowed after issue: payments (separate table), cancellation, archive, notes.
create or replace function public.saibiz_guard_issued_invoice() returns trigger
language plpgsql as $$
begin
  if old.status = 'issued' or old.status = 'cancelled' then
    if (new.invoice_number, new.invoice_date, new.buyer_name, new.buyer_id_number, new.supply_type,
        new.company_snapshot, new.total_quantity_milli, new.gross_paise, new.discount_paise,
        new.taxable_paise, new.cgst_paise, new.sgst_paise, new.igst_paise, new.other_charges_paise,
        new.round_off_paise, new.grand_total_paise, new.company_id, new.customer_id)
       is distinct from
       (old.invoice_number, old.invoice_date, old.buyer_name, old.buyer_id_number, old.supply_type,
        old.company_snapshot, old.total_quantity_milli, old.gross_paise, old.discount_paise,
        old.taxable_paise, old.cgst_paise, old.sgst_paise, old.igst_paise, old.other_charges_paise,
        old.round_off_paise, old.grand_total_paise, old.company_id, old.customer_id) then
      raise exception 'Issued invoices are immutable (invoice %)', old.id using errcode = 'P0001';
    end if;
    if old.status = 'cancelled' and new.status <> 'cancelled' then
      raise exception 'A cancelled invoice cannot be re-opened' using errcode = 'P0001';
    end if;
    if old.status = 'issued' and new.status = 'draft' then
      raise exception 'An issued invoice cannot go back to draft' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create trigger saibiz_invoices_guard before update on public.saibiz_invoices
  for each row execute function public.saibiz_guard_issued_invoice();

create or replace function public.saibiz_guard_issued_children() returns trigger
language plpgsql as $$
declare inv_status text;
begin
  select status into inv_status from public.saibiz_invoices
    where id = coalesce(new.invoice_id, old.invoice_id);
  if inv_status in ('issued','cancelled') and tg_op in ('UPDATE','DELETE') then
    raise exception 'Items of an issued invoice are immutable' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;

create trigger saibiz_invoice_items_guard before update or delete on public.saibiz_invoice_items
  for each row execute function public.saibiz_guard_issued_children();
create trigger saibiz_invoice_tax_summary_guard before update or delete on public.saibiz_invoice_tax_summary
  for each row execute function public.saibiz_guard_issued_children();

-- Audit log is append-only.
create or replace function public.saibiz_audit_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'Audit log is append-only' using errcode = 'P0001';
end $$;
create trigger saibiz_audit_no_update before update or delete on public.saibiz_invoice_audit_logs
  for each row execute function public.saibiz_audit_append_only();

-- version / updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['saibiz_companies','saibiz_customers','saibiz_products','saibiz_invoices','saibiz_invoice_items',
    'saibiz_invoice_tax_summary','saibiz_invoice_payments','saibiz_expenses','saibiz_stock_movements','saibiz_app_settings']
  loop
    execute format('create trigger %I_touch before insert or update on public.%I
                    for each row execute function public.saibiz_touch_row()', t, t);
  end loop;
end $$;

-- audit log gets version/updated_at on insert only
create trigger saibiz_invoice_audit_logs_touch before insert on public.saibiz_invoice_audit_logs
  for each row execute function public.saibiz_touch_row();

-- ---------------------------------------------------------------- RLS
alter table public.saibiz_profiles enable row level security;
create policy saibiz_profiles_select on public.saibiz_profiles for select using (id = auth.uid());
create policy saibiz_profiles_update on public.saibiz_profiles for update using (id = auth.uid()) with check (id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['saibiz_companies','saibiz_customers','saibiz_products','saibiz_invoices','saibiz_invoice_items',
    'saibiz_invoice_tax_summary','saibiz_invoice_payments','saibiz_invoice_audit_logs','saibiz_expenses','saibiz_stock_movements','saibiz_app_settings']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I_select on public.%I for select using (user_id = auth.uid())', t, t);
    execute format('create policy %I_insert on public.%I for insert with check (user_id = auth.uid())', t, t);
    execute format('create policy %I_update on public.%I for update using (user_id = auth.uid()) with check (user_id = auth.uid())', t, t);
    -- No DELETE policy: nothing is ever hard-deleted from the client (soft delete only).
  end loop;
end $$;

-- Pull cursor index
do $$
declare t text;
begin
  foreach t in array array['saibiz_companies','saibiz_customers','saibiz_products','saibiz_invoices','saibiz_invoice_items',
    'saibiz_invoice_tax_summary','saibiz_invoice_payments','saibiz_invoice_audit_logs','saibiz_expenses','saibiz_stock_movements','saibiz_app_settings']
  loop
    execute format('create index %I on public.%I (user_id, updated_at)', t || '_pull_idx', t);
  end loop;
end $$;
