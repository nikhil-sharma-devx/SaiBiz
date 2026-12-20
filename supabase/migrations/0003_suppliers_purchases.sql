-- Suppliers, purchases (supplier bills), supplier payments, purchase returns and their audit log (v3).
-- Same rules as the sales side: money = bigint paise, quantity = bigint milli-units, rates = basis points,
-- every table is owner-scoped by RLS (user_id = auth.uid()), nothing is hard-deleted by a client, and a
-- finalized purchase's financial columns can never be changed by any client (corrections = return / cancel).

-- ---------------------------------------------------------------- suppliers
create table public.saibiz_suppliers (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  contact_person text,
  phone text,
  alt_phone text,
  email text,
  address text,
  city text,
  district text,
  state text,
  state_code text,
  pin_code text,
  country text default 'India',
  gstin text,
  pan text,
  registration_type text not null default 'registered' check (registration_type in ('registered','composition','unregistered')),
  bank_name text,
  bank_account_holder text,
  bank_account_number text,
  bank_ifsc text,
  bank_branch text,
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);

-- ---------------------------------------------------------------- purchases
create table public.saibiz_purchases (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  supplier_id uuid references public.saibiz_suppliers(id),
  supplier_name text not null,                 -- snapshot at the time of purchase
  supplier_gstin text,
  supplier_state_code text,
  supplier_registration_type text,
  supplier_invoice_no text,                    -- exactly as printed by the supplier
  purchase_date date not null,
  due_date date,
  purchase_type text not null default 'goods' check (purchase_type in ('goods','services','other')),
  place_of_supply_state_code text,
  supply_type text not null default 'intra' check (supply_type in ('intra','inter')),
  status text not null default 'draft' check (status in ('draft','finalized','cancelled')),
  payment_method text,
  notes text,
  gross_paise bigint not null default 0,
  discount_paise bigint not null default 0,
  taxable_paise bigint not null default 0,
  cgst_paise bigint not null default 0,
  sgst_paise bigint not null default 0,
  igst_paise bigint not null default 0,
  other_charges_paise bigint not null default 0,
  round_off_paise bigint not null default 0,
  grand_total_paise bigint not null default 0,
  itc_eligible_paise bigint not null default 0,
  itc_ineligible_paise bigint not null default 0,
  itc_pending_paise bigint not null default 0,
  itc_claim_status text not null default 'not_claimed' check (itc_claim_status in ('not_claimed','claimed')),
  itc_claim_period text,
  reconciliation_status text not null default 'unreconciled' check (reconciliation_status in ('unreconciled','matched','mismatch')),
  finalized_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1,
  constraint finalized_has_supplier check (status = 'draft' or supplier_id is not null or supplier_registration_type = 'unregistered')
);
-- A supplier's bill number can be entered once (cancelled bills may be re-entered correctly).
create unique index saibiz_purchases_supplier_bill_uq on public.saibiz_purchases (user_id, supplier_id, supplier_invoice_no)
  where supplier_invoice_no is not null and supplier_id is not null and deleted_at is null and status = 'finalized';
create index saibiz_purchases_user_date_idx on public.saibiz_purchases (user_id, purchase_date);
create index saibiz_purchases_supplier_idx on public.saibiz_purchases (supplier_id);

create table public.saibiz_purchase_items (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  purchase_id uuid not null references public.saibiz_purchases(id) on delete cascade,
  position integer not null default 0,
  product_id uuid,
  name text not null,
  description text,
  hsn text,
  uom text not null default 'Pcs',
  quantity_milli bigint not null check (quantity_milli >= 0),
  rate_paise bigint not null check (rate_paise >= 0),
  discount_paise bigint not null default 0 check (discount_paise >= 0),
  tax_category text not null default 'taxable',
  gst_rate_bp integer not null default 0,
  cgst_bp integer not null default 0,
  sgst_bp integer not null default 0,
  igst_bp integer not null default 0,
  gross_paise bigint not null default 0,
  taxable_paise bigint not null default 0,
  cgst_paise bigint not null default 0,
  sgst_paise bigint not null default 0,
  igst_paise bigint not null default 0,
  line_total_paise bigint not null default 0,
  itc_status text not null default 'pending' check (itc_status in ('eligible','ineligible','pending','not_applicable')),
  itc_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1,
  constraint purchase_no_mixed_tax check (not (igst_bp > 0 and (cgst_bp > 0 or sgst_bp > 0)))
);
create index saibiz_purchase_items_purchase_idx on public.saibiz_purchase_items (purchase_id);

create table public.saibiz_purchase_payments (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  purchase_id uuid not null references public.saibiz_purchases(id) on delete cascade,
  supplier_id uuid,
  payment_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  method text not null default 'Cash',
  reference text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,                      -- voiding a payment is a soft delete (audited)
  version bigint not null default 1
);
create index saibiz_purchase_payments_purchase_idx on public.saibiz_purchase_payments (purchase_id);

create table public.saibiz_purchase_returns (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  purchase_id uuid not null references public.saibiz_purchases(id) on delete cascade,
  supplier_id uuid,
  return_date date not null,
  credit_note_no text,
  reason text,
  taxable_paise bigint not null default 0,
  cgst_paise bigint not null default 0,
  sgst_paise bigint not null default 0,
  igst_paise bigint not null default 0,
  total_paise bigint not null default 0,
  itc_reversal_paise bigint not null default 0,   -- ITC that was eligible on the returned goods
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_purchase_returns_purchase_idx on public.saibiz_purchase_returns (purchase_id);

create table public.saibiz_purchase_audit_logs (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  purchase_id uuid not null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_purchase_audit_logs_purchase_idx on public.saibiz_purchase_audit_logs (purchase_id);

-- ---------------------------------------------------------------- stock movements
alter table public.saibiz_stock_movements add column if not exists purchase_id uuid;
alter table public.saibiz_stock_movements drop constraint if exists saibiz_stock_movements_movement_type_check;
alter table public.saibiz_stock_movements add constraint saibiz_stock_movements_movement_type_check
  check (movement_type in ('production','adjustment','sale','purchase','purchase_return','opening','consumption','sales_return'));

-- ---------------------------------------------------------------- immutability
create or replace function public.saibiz_guard_finalized_purchase() returns trigger
language plpgsql as $$
begin
  if old.status in ('finalized','cancelled') then
    if (new.supplier_id, new.supplier_name, new.supplier_gstin, new.supplier_state_code, new.supplier_invoice_no,
        new.purchase_date, new.purchase_type, new.supply_type, new.place_of_supply_state_code,
        new.gross_paise, new.discount_paise, new.taxable_paise, new.cgst_paise, new.sgst_paise, new.igst_paise,
        new.other_charges_paise, new.round_off_paise, new.grand_total_paise)
       is distinct from
       (old.supplier_id, old.supplier_name, old.supplier_gstin, old.supplier_state_code, old.supplier_invoice_no,
        old.purchase_date, old.purchase_type, old.supply_type, old.place_of_supply_state_code,
        old.gross_paise, old.discount_paise, old.taxable_paise, old.cgst_paise, old.sgst_paise, old.igst_paise,
        old.other_charges_paise, old.round_off_paise, old.grand_total_paise) then
      raise exception 'Finalized purchases are immutable (purchase %)', old.id using errcode = 'P0001';
    end if;
    if old.status = 'cancelled' and new.status <> 'cancelled' then
      raise exception 'A cancelled purchase cannot be re-opened' using errcode = 'P0001';
    end if;
    if old.status = 'finalized' and new.status = 'draft' then
      raise exception 'A finalized purchase cannot go back to draft' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger saibiz_purchases_guard before update on public.saibiz_purchases
  for each row execute function public.saibiz_guard_finalized_purchase();

-- Items of a finalized purchase: amounts and tax are frozen; only the ITC classification may change (audited by the app).
create or replace function public.saibiz_guard_purchase_items() returns trigger
language plpgsql as $$
declare p_status text;
begin
  select status into p_status from public.saibiz_purchases where id = coalesce(new.purchase_id, old.purchase_id);
  if p_status in ('finalized','cancelled') then
    if tg_op = 'DELETE' then
      raise exception 'Items of a finalized purchase are immutable' using errcode = 'P0001';
    end if;
    if (new.product_id, new.name, new.hsn, new.uom, new.quantity_milli, new.rate_paise, new.discount_paise, new.tax_category,
        new.gst_rate_bp, new.cgst_bp, new.sgst_bp, new.igst_bp, new.gross_paise, new.taxable_paise, new.cgst_paise,
        new.sgst_paise, new.igst_paise, new.line_total_paise, new.deleted_at)
       is distinct from
       (old.product_id, old.name, old.hsn, old.uom, old.quantity_milli, old.rate_paise, old.discount_paise, old.tax_category,
        old.gst_rate_bp, old.cgst_bp, old.sgst_bp, old.igst_bp, old.gross_paise, old.taxable_paise, old.cgst_paise,
        old.sgst_paise, old.igst_paise, old.line_total_paise, old.deleted_at) then
      raise exception 'Items of a finalized purchase are immutable' using errcode = 'P0001';
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger saibiz_purchase_items_guard before update or delete on public.saibiz_purchase_items
  for each row execute function public.saibiz_guard_purchase_items();

create trigger saibiz_purchase_audit_no_update before update or delete on public.saibiz_purchase_audit_logs
  for each row execute function public.saibiz_audit_append_only();

-- ---------------------------------------------------------------- version / updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['saibiz_suppliers','saibiz_purchases','saibiz_purchase_items','saibiz_purchase_payments','saibiz_purchase_returns']
  loop
    execute format('create trigger %I_touch before insert or update on public.%I
                    for each row execute function public.saibiz_touch_row()', t, t);
  end loop;
end $$;
create trigger saibiz_purchase_audit_logs_touch before insert on public.saibiz_purchase_audit_logs
  for each row execute function public.saibiz_touch_row();

-- ---------------------------------------------------------------- RLS + pull index
do $$
declare t text;
begin
  foreach t in array array['saibiz_suppliers','saibiz_purchases','saibiz_purchase_items','saibiz_purchase_payments','saibiz_purchase_returns','saibiz_purchase_audit_logs']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I_select on public.%I for select using (user_id = auth.uid())', t, t);
    execute format('create policy %I_insert on public.%I for insert with check (user_id = auth.uid())', t, t);
    execute format('create policy %I_update on public.%I for update using (user_id = auth.uid()) with check (user_id = auth.uid())', t, t);
    -- No DELETE policy: nothing is ever hard-deleted from the client (soft delete only).
    execute format('create index %I on public.%I (user_id, updated_at)', t || '_pull_idx', t);
  end loop;
end $$;
