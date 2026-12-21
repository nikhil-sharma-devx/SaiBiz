-- Invoice supply-mode override (auto / CGST+SGST / IGST) and the labour (per-brick) ledger (v4).
-- Same rules as before: money = bigint paise, every table owner-scoped by RLS, soft delete only.

alter table public.saibiz_invoices
  add column if not exists supply_mode text not null default 'auto'
    check (supply_mode in ('auto','intra','inter'));

-- ---------------------------------------------------------------- labour
create table public.saibiz_labourers (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone text,
  rate_per_brick_paise bigint not null default 0 check (rate_per_brick_paise >= 0),
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);

-- One ledger: 'work' rows = bricks made x rate (amount earned), 'payment' rows = money paid out.
create table public.saibiz_labour_entries (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  labourer_id uuid not null references public.saibiz_labourers(id),
  entry_date date not null,
  entry_type text not null check (entry_type in ('work','payment')),
  bricks bigint not null default 0 check (bricks >= 0),
  rate_paise bigint not null default 0 check (rate_paise >= 0),
  amount_paise bigint not null check (amount_paise > 0),
  method text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version bigint not null default 1
);
create index saibiz_labour_entries_labourer_idx on public.saibiz_labour_entries (labourer_id);

do $$
declare t text;
begin
  foreach t in array array['saibiz_labourers','saibiz_labour_entries']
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
