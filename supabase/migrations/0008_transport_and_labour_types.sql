-- Transport tracking (vehicles, trips, trip payments) and labour work types (v7).
-- Money = bigint paise, quantity = bigint milli-units, owner-scoped by RLS, soft delete only.
-- A trip is an internal tracking record (it never consumes the invoice book).

create table public.saibiz_vehicles (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  vehicle_type text not null default 'truck' check (vehicle_type in ('truck','tractor','canter','other')),
  registration_no text,
  capacity_milli bigint not null default 0 check (capacity_milli >= 0),
  capacity_unit text not null default 'Ton',
  owner_type text not null default 'own' check (owner_type in ('own','hired')),
  transporter_name text,
  transporter_phone text,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);

create table public.saibiz_transport_trips (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_date date not null,
  direction text not null default 'outward' check (direction in ('outward','inward')),
  vehicle_id uuid,
  vehicle_label text,
  driver_name text,
  invoice_id uuid,
  purchase_id uuid,
  party_name text,
  from_place text,
  to_place text,
  product_id uuid,
  product_name text,
  quantity_milli bigint not null default 0 check (quantity_milli >= 0),
  unit text,
  freight_paise bigint not null default 0 check (freight_paise >= 0),
  due_date date,
  has_bill boolean not null default false,
  bill_no text,
  sync_inventory boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_transport_trips_day_idx on public.saibiz_transport_trips (user_id, trip_date);

create table public.saibiz_transport_payments (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references public.saibiz_transport_trips(id),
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
create index saibiz_transport_payments_trip_idx on public.saibiz_transport_payments (trip_id);

-- ---------------------------------------------------------------- labour work types
alter table public.saibiz_labour_groups add column if not exists rate_per integer not null default 1 check (rate_per > 0);
alter table public.saibiz_labour_groups add column if not exists loading_rate_paise bigint not null default 0 check (loading_rate_paise >= 0);
alter table public.saibiz_labour_groups add column if not exists loading_rate_per integer not null default 1 check (loading_rate_per > 0);
alter table public.saibiz_labour_groups add column if not exists loading_unit text;
alter table public.saibiz_production_entries add column if not exists activity text not null default 'production'
  check (activity in ('production','removal','loading','unloading'));
alter table public.saibiz_production_entries add column if not exists trip_id uuid;
alter table public.saibiz_production_entries add column if not exists rate_per integer not null default 1 check (rate_per > 0);

-- ---------------------------------------------------------------- triggers + RLS
do $$
declare t text;
begin
  foreach t in array array['saibiz_vehicles','saibiz_transport_trips','saibiz_transport_payments']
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
