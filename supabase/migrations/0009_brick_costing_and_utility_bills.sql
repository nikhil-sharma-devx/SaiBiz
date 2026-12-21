-- Brick costing (daily batches + materials used), utility bills (electricity etc.) with payments, and plant maintenance jobs.
-- Money = bigint paise, quantity = bigint milli-units, owner-scoped by RLS, soft delete only.

create table public.saibiz_production_batches (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  batch_date date not null,
  product_id uuid,
  product_name text,
  bricks_made_milli bigint not null check (bricks_made_milli > 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_production_batches_day_idx on public.saibiz_production_batches (user_id, batch_date);

create table public.saibiz_batch_materials (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  batch_id uuid not null references public.saibiz_production_batches(id),
  product_id uuid,                -- empty for loose materials costed by name and not tracked in inventory
  product_name text not null,
  unit text,
  quantity_milli bigint not null check (quantity_milli > 0),
  unit_cost_paise bigint not null default 0 check (unit_cost_paise >= 0),
  cost_paise bigint not null default 0 check (cost_paise >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_batch_materials_batch_idx on public.saibiz_batch_materials (batch_id);

create table public.saibiz_utility_bills (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  bill_type text not null default 'electricity' check (bill_type in ('electricity','water','fuel','other')),
  bill_no text,
  bill_date date not null,
  period_from date,
  period_to date,
  units_milli bigint not null default 0 check (units_milli >= 0),
  amount_paise bigint not null check (amount_paise > 0),
  due_date date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_utility_bills_day_idx on public.saibiz_utility_bills (user_id, bill_date);

create table public.saibiz_maintenance_jobs (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  job_date date not null,
  category text not null default 'machinery' check (category in ('machinery','vehicle','electrical','building','tools','fuel','safety','other')),
  asset text,
  item text not null,
  vendor text,
  engineer_name text,
  engineer_phone text,
  parts_paise bigint not null default 0 check (parts_paise >= 0),
  service_paise bigint not null default 0 check (service_paise >= 0),
  amount_paise bigint not null check (amount_paise > 0),
  paid_on date,
  next_service_date date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_maintenance_jobs_day_idx on public.saibiz_maintenance_jobs (user_id, job_date);

create table public.saibiz_utility_payments (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  bill_id uuid not null references public.saibiz_utility_bills(id),
  payment_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  method text not null default 'Cash',
  reference text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_utility_payments_bill_idx on public.saibiz_utility_payments (bill_id);

do $$
declare t text;
begin
  foreach t in array array['saibiz_production_batches','saibiz_batch_materials','saibiz_utility_bills','saibiz_utility_payments','saibiz_maintenance_jobs']
  loop
    execute format('create trigger %I_touch before insert or update on public.%I
                    for each row execute function public.saibiz_touch_row()', t, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I_select on public.%I for select using (user_id = auth.uid())', t, t);
    execute format('create policy %I_insert on public.%I for insert with check (user_id = auth.uid())', t, t);
    execute format('create policy %I_update on public.%I for update using (user_id = auth.uid()) with check (user_id = auth.uid())', t, t);
    execute format('create index %I on public.%I (user_id, updated_at)', t || '_pull_idx', t);
  end loop;
end $$;
