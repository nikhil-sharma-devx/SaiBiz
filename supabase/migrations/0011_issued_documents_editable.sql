-- Issued invoices and finalized purchases can now be corrected in place (for example after goods are returned).
-- Every change is recorded in the audit log by the app. What stays locked:
--   * the number / business of an issued invoice
--   * cancelled documents (cancelling is final)
--   * an issued / finalized document can never go back to a draft

create or replace function public.saibiz_guard_issued_invoice() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.status = 'cancelled' then
    if (to_jsonb(new) - 'updated_at' - 'version' - 'archived' - 'sync_status' - 'deleted_at')
       is distinct from (to_jsonb(old) - 'updated_at' - 'version' - 'archived' - 'sync_status' - 'deleted_at') then
      raise exception 'A cancelled invoice cannot be changed (invoice %)', old.id using errcode = 'P0001';
    end if;
  elsif old.status = 'issued' then
    if (new.invoice_number, new.company_id, new.fiscal_year) is distinct from (old.invoice_number, old.company_id, old.fiscal_year) then
      raise exception 'The number of an issued invoice cannot be changed (invoice %)', old.id using errcode = 'P0001';
    end if;
    if new.status = 'draft' then
      raise exception 'An issued invoice cannot go back to draft' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create or replace function public.saibiz_guard_issued_children() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare inv_status text;
begin
  select status into inv_status from public.saibiz_invoices
    where id = coalesce(new.invoice_id, old.invoice_id);
  if inv_status = 'cancelled' and tg_op in ('UPDATE','DELETE') then
    raise exception 'Items of a cancelled invoice cannot be changed' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;

create or replace function public.saibiz_guard_finalized_purchase() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.status = 'cancelled' then
    if (to_jsonb(new) - 'updated_at' - 'version' - 'archived' - 'sync_status' - 'deleted_at')
       is distinct from (to_jsonb(old) - 'updated_at' - 'version' - 'archived' - 'sync_status' - 'deleted_at') then
      raise exception 'A cancelled purchase cannot be changed (purchase %)', old.id using errcode = 'P0001';
    end if;
  elsif old.status = 'finalized' and new.status = 'draft' then
    raise exception 'A finalized purchase cannot go back to draft' using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function public.saibiz_guard_purchase_items() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare p_status text;
begin
  select status into p_status from public.saibiz_purchases where id = coalesce(new.purchase_id, old.purchase_id);
  if p_status = 'cancelled' and tg_op in ('UPDATE','DELETE') then
    raise exception 'Items of a cancelled purchase cannot be changed' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
