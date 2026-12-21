-- Labour groups, members, attendance, production entries, group payments and stock-movement source keys (v5).
-- Money = bigint paise, quantity = bigint milli-units, owner-scoped by RLS, soft delete only.
-- A group's balance (earned - paid) is always derived from these rows, never stored.

create table public.saibiz_labour_groups (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  contact_person text,
  phone text,
  default_rate_paise bigint not null default 0 check (default_rate_paise >= 0),
  unit text not null default 'Pcs',
  work_category text,
  joined_date date,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);

create table public.saibiz_labour_members (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone text,
  joined_date date,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);

create table public.saibiz_labour_group_memberships (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_id uuid not null references public.saibiz_labour_members(id),
  group_id uuid not null references public.saibiz_labour_groups(id),
  from_date date not null,
  to_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_labour_memberships_group_idx on public.saibiz_labour_group_memberships (group_id);
create index saibiz_labour_memberships_member_idx on public.saibiz_labour_group_memberships (member_id);

create table public.saibiz_labour_attendance (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  attendance_date date not null,
  group_id uuid not null references public.saibiz_labour_groups(id),
  member_id uuid,
  worker_name text,                       -- temporary labourer (no member record)
  present boolean not null default true,
  minutes integer check (minutes is null or minutes >= 0),
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_labour_attendance_day_idx on public.saibiz_labour_attendance (user_id, attendance_date, group_id);

create table public.saibiz_production_entries (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null,
  start_time text,
  end_time text,
  group_id uuid not null references public.saibiz_labour_groups(id),
  product_id uuid,
  product_name text,
  labourers_present integer not null default 0 check (labourers_present >= 0),
  quantity_milli bigint not null check (quantity_milli > 0),
  unit text not null default 'Pcs',
  rate_paise bigint not null default 0 check (rate_paise >= 0),   -- the rate that applied when it was produced
  cost_paise bigint not null default 0 check (cost_paise >= 0),
  shift text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_production_entries_day_idx on public.saibiz_production_entries (user_id, entry_date, group_id);

create table public.saibiz_labour_payments (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  group_id uuid not null references public.saibiz_labour_groups(id),
  payment_date date not null,
  amount_paise bigint not null check (amount_paise > 0),
  method text not null default 'Cash',
  reference text,
  payment_type text not null default 'regular' check (payment_type in ('advance','partial','regular','settlement')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_labour_payments_group_idx on public.saibiz_labour_payments (user_id, group_id, payment_date);

-- ---------------------------------------------------------------- stock movements
alter table public.saibiz_stock_movements add column if not exists source_key text;
alter table public.saibiz_stock_movements add column if not exists production_id uuid;
alter table public.saibiz_stock_movements drop constraint if exists saibiz_stock_movements_movement_type_check;
alter table public.saibiz_stock_movements add constraint saibiz_stock_movements_movement_type_check
  check (movement_type in ('production','adjustment','sale','purchase','purchase_return','opening','consumption','sales_return',
                           'manual_in','manual_out','damaged','correction','sale_reversal'));
-- One automatic movement per source document line: duplicates are impossible, even from two devices.
create unique index saibiz_stock_movements_source_uq on public.saibiz_stock_movements (user_id, source_key)
  where source_key is not null and deleted_at is null;

-- ---------------------------------------------------------------- triggers + RLS
do $$
declare t text;
begin
  foreach t in array array['saibiz_labour_groups','saibiz_labour_members','saibiz_labour_group_memberships','saibiz_labour_attendance','saibiz_production_entries','saibiz_labour_payments']
  loop
    execute format('create trigger %I_touch before insert or update on public.%I
                    for each row execute function public.saibiz_touch_row()', t, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I_select on public.%I for select using (user_id = auth.uid())', t, t);
    execute format('create policy %I_insert on public.%I for insert with check (user_id = auth.uid())', t, t);
    execute format('create policy %I_update on public.%I for update using (user_id = auth.uid()) with check (user_id = auth.uid())', t, t);
    -- No DELETE policy: nothing is ever hard-deleted from the client.
    execute format('create index %I on public.%I (user_id, updated_at)', t || '_pull_idx', t);
  end loop;
end $$;
