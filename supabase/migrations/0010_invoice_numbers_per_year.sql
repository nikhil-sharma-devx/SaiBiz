-- Invoice numbers restart at 1 every financial year, so the number alone is no longer unique.
-- The key is (business, financial year, number). Deleted invoices do not hold their number.
drop index if exists public.invoices_number_uq;
create unique index invoices_number_uq on public.saibiz_invoices (user_id, company_id, fiscal_year, invoice_number)
  where invoice_number is not null and deleted_at is null;
