/**
 * Versioned SQLite migrations. NEVER edit a shipped migration; append a new one.
 * Applied in order inside a transaction; `PRAGMA user_version` records progress,
 * so existing user data is preserved across app updates.
 */

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/** Columns every synced row has. sync_status / last_synced_at / server_version are local-only. */
const base = `
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  sync_status TEXT NOT NULL DEFAULT 'pending',
  server_version INTEGER NOT NULL DEFAULT 0,
  last_synced_at TEXT`;

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
CREATE TABLE companies (${base},
  name TEXT NOT NULL, owner_name TEXT, tagline TEXT, logo_data TEXT, signature_data TEXT,
  gstin TEXT, pan TEXT, address_line TEXT, village TEXT, city TEXT, district TEXT, state TEXT,
  state_code TEXT, pin_code TEXT, country TEXT, phone TEXT, alt_phone TEXT, email TEXT, website TEXT,
  bank_name TEXT, bank_branch TEXT, bank_account_holder TEXT, bank_account_number TEXT, bank_ifsc TEXT,
  bank_account_type TEXT, invoice_prefix TEXT NOT NULL DEFAULT 'INV',
  invoice_number_format TEXT NOT NULL DEFAULT '{PREFIX}/{FYS}/{SEQ}',
  invoice_seq_padding INTEGER NOT NULL DEFAULT 4, device_code TEXT NOT NULL DEFAULT '',
  default_payment_type TEXT NOT NULL DEFAULT 'cash', currency TEXT NOT NULL DEFAULT 'INR',
  invoice_footer TEXT, terms TEXT, payment_instructions TEXT, default_uom TEXT,
  default_gst_rate_bp INTEGER, additional_charges TEXT NOT NULL DEFAULT '[]',
  payment_methods TEXT NOT NULL DEFAULT '["Cash","UPI","Bank Transfer","Cheque"]',
  inventory_enabled INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE customers (${base},
  name TEXT NOT NULL, id_type TEXT NOT NULL DEFAULT 'none', id_number TEXT, address TEXT, state TEXT,
  state_code TEXT, pin_code TEXT, phone TEXT, email TEXT, notes TEXT, archived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX customers_name_idx ON customers(name);

CREATE TABLE products (${base},
  name TEXT NOT NULL, description TEXT, hsn TEXT, uom TEXT NOT NULL DEFAULT 'Pcs',
  default_rate_paise INTEGER NOT NULL DEFAULT 0, gst_rate_bp INTEGER NOT NULL DEFAULT 0,
  tax_category TEXT NOT NULL DEFAULT 'taxable', is_active INTEGER NOT NULL DEFAULT 1,
  track_inventory INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE invoices (${base},
  company_id TEXT NOT NULL REFERENCES companies(id), customer_id TEXT REFERENCES customers(id),
  invoice_number TEXT, invoice_seq INTEGER, fiscal_year TEXT NOT NULL, series TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft', invoice_date TEXT NOT NULL, due_date TEXT,
  payment_type TEXT NOT NULL DEFAULT 'cash', challan_no TEXT, eway_bill_no TEXT,
  reverse_charge INTEGER NOT NULL DEFAULT 0, supply_type TEXT NOT NULL DEFAULT 'intra',
  buyer_name TEXT NOT NULL, buyer_address TEXT, buyer_id_type TEXT NOT NULL DEFAULT 'none',
  buyer_id_number TEXT, buyer_state TEXT, buyer_state_code TEXT, buyer_phone TEXT, buyer_email TEXT,
  buyer_pin_code TEXT, company_snapshot TEXT NOT NULL,
  total_quantity_milli INTEGER NOT NULL DEFAULT 0, gross_paise INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0, taxable_paise INTEGER NOT NULL DEFAULT 0,
  cgst_paise INTEGER NOT NULL DEFAULT 0, sgst_paise INTEGER NOT NULL DEFAULT 0,
  igst_paise INTEGER NOT NULL DEFAULT 0, other_charges_paise INTEGER NOT NULL DEFAULT 0,
  other_charges_label TEXT, round_off_paise INTEGER NOT NULL DEFAULT 0,
  grand_total_paise INTEGER NOT NULL DEFAULT 0, amount_in_words TEXT, notes TEXT, issued_at TEXT,
  cancelled_at TEXT, cancel_reason TEXT, archived INTEGER NOT NULL DEFAULT 0, duplicated_from_id TEXT
);
CREATE UNIQUE INDEX invoices_number_uq ON invoices(company_id, invoice_number)
  WHERE invoice_number IS NOT NULL AND deleted_at IS NULL AND sync_status <> 'conflict';
CREATE INDEX invoices_date_idx ON invoices(invoice_date);
CREATE INDEX invoices_customer_idx ON invoices(customer_id);
CREATE INDEX invoices_status_idx ON invoices(status);

CREATE TABLE invoice_items (${base},
  invoice_id TEXT NOT NULL REFERENCES invoices(id), position INTEGER NOT NULL DEFAULT 0, product_id TEXT,
  name TEXT NOT NULL, description TEXT, hsn TEXT, uom TEXT NOT NULL DEFAULT 'Pcs',
  quantity_milli INTEGER NOT NULL, rate_paise INTEGER NOT NULL, tax_category TEXT NOT NULL DEFAULT 'taxable',
  gst_rate_bp INTEGER NOT NULL DEFAULT 0, cgst_bp INTEGER NOT NULL DEFAULT 0, sgst_bp INTEGER NOT NULL DEFAULT 0,
  igst_bp INTEGER NOT NULL DEFAULT 0, gross_paise INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0, taxable_paise INTEGER NOT NULL DEFAULT 0,
  cgst_paise INTEGER NOT NULL DEFAULT 0, sgst_paise INTEGER NOT NULL DEFAULT 0,
  igst_paise INTEGER NOT NULL DEFAULT 0, line_total_paise INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX invoice_items_invoice_idx ON invoice_items(invoice_id);

CREATE TABLE invoice_tax_summary (${base},
  invoice_id TEXT NOT NULL REFERENCES invoices(id), gst_rate_bp INTEGER NOT NULL,
  taxable_paise INTEGER NOT NULL DEFAULT 0, cgst_paise INTEGER NOT NULL DEFAULT 0,
  sgst_paise INTEGER NOT NULL DEFAULT 0, igst_paise INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX invoice_tax_summary_invoice_idx ON invoice_tax_summary(invoice_id);

CREATE TABLE invoice_payments (${base},
  invoice_id TEXT NOT NULL REFERENCES invoices(id), customer_id TEXT, payment_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0), method TEXT NOT NULL DEFAULT 'Cash',
  reference TEXT, notes TEXT
);
CREATE INDEX invoice_payments_invoice_idx ON invoice_payments(invoice_id);

CREATE TABLE invoice_audit_logs (${base},
  invoice_id TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX invoice_audit_logs_invoice_idx ON invoice_audit_logs(invoice_id);

CREATE TABLE expenses (${base},
  category TEXT NOT NULL, description TEXT, amount_paise INTEGER NOT NULL, expense_date TEXT NOT NULL,
  payment_method TEXT, vendor TEXT, reference TEXT, notes TEXT
);

CREATE TABLE stock_movements (${base},
  product_id TEXT NOT NULL REFERENCES products(id), movement_type TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL, movement_date TEXT NOT NULL, invoice_id TEXT, notes TEXT
);

CREATE TABLE app_settings (${base},
  key TEXT NOT NULL UNIQUE, value TEXT NOT NULL DEFAULT 'null'
);

-- Outbox: one row per pending change. The payload is NOT stored; the engine reads the
-- current row when sending, so a later edit never uploads stale data.
CREATE TABLE sync_queue (
  id TEXT PRIMARY KEY NOT NULL,
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL,
  op TEXT NOT NULL,                       -- 'upsert'
  idempotency_key TEXT NOT NULL UNIQUE,   -- row_id:version
  status TEXT NOT NULL DEFAULT 'pending', -- pending|syncing|failed|conflict
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX sync_queue_status_idx ON sync_queue(status, next_attempt_at);
CREATE INDEX sync_queue_row_idx ON sync_queue(table_name, row_id);

CREATE TABLE sync_state (key TEXT PRIMARY KEY NOT NULL, value TEXT);

CREATE TABLE sync_errors (
  id TEXT PRIMARY KEY NOT NULL, table_name TEXT, row_id TEXT, message TEXT NOT NULL, created_at TEXT NOT NULL
);

-- Offline conflict record: both versions kept until the user decides.
CREATE TABLE sync_conflicts (
  id TEXT PRIMARY KEY NOT NULL, table_name TEXT NOT NULL, row_id TEXT NOT NULL,
  local_json TEXT NOT NULL, server_json TEXT, reason TEXT NOT NULL, created_at TEXT NOT NULL,
  resolved_at TEXT
);
`,
  },
  {
    version: 2,
    name: 'flexible invoice numbering',
    // Existing companies keep their current prefix/format; only the new options are added.
    sql: `
ALTER TABLE companies ADD COLUMN invoice_numbering_mode TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE companies ADD COLUMN invoice_start_number INTEGER NOT NULL DEFAULT 1;
ALTER TABLE companies ADD COLUMN invoice_fy_reset INTEGER NOT NULL DEFAULT 0;
CREATE INDEX invoices_company_seq_idx ON invoices(company_id, series, invoice_seq);
`,
  },
  {
    version: 3,
    name: 'suppliers, purchases, supplier payments, returns',
    sql: `
CREATE TABLE suppliers (${base},
  name TEXT NOT NULL, contact_person TEXT, phone TEXT, alt_phone TEXT, email TEXT, address TEXT, city TEXT,
  district TEXT, state TEXT, state_code TEXT, pin_code TEXT, country TEXT, gstin TEXT, pan TEXT,
  registration_type TEXT NOT NULL DEFAULT 'registered', bank_name TEXT, bank_account_holder TEXT,
  bank_account_number TEXT, bank_ifsc TEXT, bank_branch TEXT, notes TEXT, archived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX suppliers_name_idx ON suppliers(name);

CREATE TABLE purchases (${base},
  supplier_id TEXT REFERENCES suppliers(id), supplier_name TEXT NOT NULL, supplier_gstin TEXT, supplier_state_code TEXT,
  supplier_registration_type TEXT, supplier_invoice_no TEXT, purchase_date TEXT NOT NULL, due_date TEXT,
  purchase_type TEXT NOT NULL DEFAULT 'goods', place_of_supply_state_code TEXT, supply_type TEXT NOT NULL DEFAULT 'intra',
  status TEXT NOT NULL DEFAULT 'draft', payment_method TEXT, notes TEXT,
  gross_paise INTEGER NOT NULL DEFAULT 0, discount_paise INTEGER NOT NULL DEFAULT 0, taxable_paise INTEGER NOT NULL DEFAULT 0,
  cgst_paise INTEGER NOT NULL DEFAULT 0, sgst_paise INTEGER NOT NULL DEFAULT 0, igst_paise INTEGER NOT NULL DEFAULT 0,
  other_charges_paise INTEGER NOT NULL DEFAULT 0, round_off_paise INTEGER NOT NULL DEFAULT 0, grand_total_paise INTEGER NOT NULL DEFAULT 0,
  itc_eligible_paise INTEGER NOT NULL DEFAULT 0, itc_ineligible_paise INTEGER NOT NULL DEFAULT 0, itc_pending_paise INTEGER NOT NULL DEFAULT 0,
  itc_claim_status TEXT NOT NULL DEFAULT 'not_claimed', itc_claim_period TEXT, reconciliation_status TEXT NOT NULL DEFAULT 'unreconciled',
  finalized_at TEXT, cancelled_at TEXT, cancel_reason TEXT, archived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX purchases_date_idx ON purchases(purchase_date);
CREATE INDEX purchases_supplier_idx ON purchases(supplier_id);
-- One bill number per supplier (cancelled bills may be entered again correctly).
CREATE UNIQUE INDEX purchases_supplier_bill_uq ON purchases(supplier_id, supplier_invoice_no)
  WHERE supplier_invoice_no IS NOT NULL AND supplier_id IS NOT NULL AND deleted_at IS NULL
    AND status <> 'cancelled' AND status <> 'draft' AND sync_status <> 'conflict';

CREATE TABLE purchase_items (${base},
  purchase_id TEXT NOT NULL REFERENCES purchases(id), position INTEGER NOT NULL DEFAULT 0, product_id TEXT,
  name TEXT NOT NULL, description TEXT, hsn TEXT, uom TEXT NOT NULL DEFAULT 'Pcs',
  quantity_milli INTEGER NOT NULL, rate_paise INTEGER NOT NULL, discount_paise INTEGER NOT NULL DEFAULT 0,
  tax_category TEXT NOT NULL DEFAULT 'taxable', gst_rate_bp INTEGER NOT NULL DEFAULT 0,
  cgst_bp INTEGER NOT NULL DEFAULT 0, sgst_bp INTEGER NOT NULL DEFAULT 0, igst_bp INTEGER NOT NULL DEFAULT 0,
  gross_paise INTEGER NOT NULL DEFAULT 0, taxable_paise INTEGER NOT NULL DEFAULT 0, cgst_paise INTEGER NOT NULL DEFAULT 0,
  sgst_paise INTEGER NOT NULL DEFAULT 0, igst_paise INTEGER NOT NULL DEFAULT 0, line_total_paise INTEGER NOT NULL DEFAULT 0,
  itc_status TEXT NOT NULL DEFAULT 'pending', itc_reason TEXT
);
CREATE INDEX purchase_items_purchase_idx ON purchase_items(purchase_id);

CREATE TABLE purchase_payments (${base},
  purchase_id TEXT NOT NULL REFERENCES purchases(id), supplier_id TEXT, payment_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL, method TEXT NOT NULL DEFAULT 'Cash', reference TEXT, notes TEXT
);
CREATE INDEX purchase_payments_purchase_idx ON purchase_payments(purchase_id);

CREATE TABLE purchase_returns (${base},
  purchase_id TEXT NOT NULL REFERENCES purchases(id), supplier_id TEXT, return_date TEXT NOT NULL, credit_note_no TEXT, reason TEXT,
  taxable_paise INTEGER NOT NULL DEFAULT 0, cgst_paise INTEGER NOT NULL DEFAULT 0, sgst_paise INTEGER NOT NULL DEFAULT 0,
  igst_paise INTEGER NOT NULL DEFAULT 0, total_paise INTEGER NOT NULL DEFAULT 0, itc_reversal_paise INTEGER NOT NULL DEFAULT 0,
  items TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX purchase_returns_purchase_idx ON purchase_returns(purchase_id);

CREATE TABLE purchase_audit_logs (${base},
  purchase_id TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX purchase_audit_purchase_idx ON purchase_audit_logs(purchase_id);

ALTER TABLE stock_movements ADD COLUMN purchase_id TEXT;
`,
  },
  {
    version: 4,
    name: 'invoice supply mode',
    sql: `
ALTER TABLE invoices ADD COLUMN supply_mode TEXT NOT NULL DEFAULT 'auto';
`,
  },
  {
    version: 5,
    name: 'labour groups, attendance, production, labour payments, stock source keys',
    sql: `
CREATE TABLE labour_groups (${base},
  name TEXT NOT NULL, contact_person TEXT, phone TEXT, default_rate_paise INTEGER NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'Pcs', work_category TEXT, joined_date TEXT, is_active INTEGER NOT NULL DEFAULT 1, notes TEXT
);

CREATE TABLE labour_members (${base},
  name TEXT NOT NULL, phone TEXT, joined_date TEXT, is_active INTEGER NOT NULL DEFAULT 1, notes TEXT
);

-- Which group a member belongs to, and for which dates. Transfers close one row and open another.
CREATE TABLE labour_group_memberships (${base},
  member_id TEXT NOT NULL REFERENCES labour_members(id), group_id TEXT NOT NULL REFERENCES labour_groups(id),
  from_date TEXT NOT NULL, to_date TEXT
);
CREATE INDEX labour_memberships_group_idx ON labour_group_memberships(group_id);
CREATE INDEX labour_memberships_member_idx ON labour_group_memberships(member_id);

CREATE TABLE labour_attendance (${base},
  attendance_date TEXT NOT NULL, group_id TEXT NOT NULL REFERENCES labour_groups(id), member_id TEXT, worker_name TEXT,
  present INTEGER NOT NULL DEFAULT 1, minutes INTEGER, remarks TEXT
);
CREATE INDEX labour_attendance_day_idx ON labour_attendance(attendance_date, group_id);

CREATE TABLE production_entries (${base},
  entry_date TEXT NOT NULL, start_time TEXT, end_time TEXT, group_id TEXT NOT NULL REFERENCES labour_groups(id),
  product_id TEXT, product_name TEXT, labourers_present INTEGER NOT NULL DEFAULT 0,
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0), unit TEXT NOT NULL DEFAULT 'Pcs',
  rate_paise INTEGER NOT NULL DEFAULT 0, cost_paise INTEGER NOT NULL DEFAULT 0, shift TEXT, notes TEXT
);
CREATE INDEX production_entries_day_idx ON production_entries(entry_date, group_id);

CREATE TABLE labour_payments (${base},
  group_id TEXT NOT NULL REFERENCES labour_groups(id), payment_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0), method TEXT NOT NULL DEFAULT 'Cash', reference TEXT,
  payment_type TEXT NOT NULL DEFAULT 'regular', notes TEXT
);
CREATE INDEX labour_payments_group_idx ON labour_payments(group_id, payment_date);

-- Every automatic stock movement carries the key of the document that caused it, so it can never post twice.
ALTER TABLE stock_movements ADD COLUMN source_key TEXT;
ALTER TABLE stock_movements ADD COLUMN production_id TEXT;
CREATE UNIQUE INDEX stock_movements_source_uq ON stock_movements(source_key)
  WHERE source_key IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX stock_movements_day_idx ON stock_movements(movement_date, product_id);
`,
  },
  {
    version: 6,
    name: 'per-invoice inventory sync switch',
    sql: `
ALTER TABLE invoices ADD COLUMN inventory_sync INTEGER NOT NULL DEFAULT 1;
`,
  },
  {
    version: 7,
    name: 'transport (vehicles, trips, trip payments) and labour work types',
    sql: `
CREATE TABLE vehicles (${base},
  vehicle_type TEXT NOT NULL DEFAULT 'truck', registration_no TEXT, capacity_milli INTEGER NOT NULL DEFAULT 0, capacity_unit TEXT NOT NULL DEFAULT 'Ton',
  owner_type TEXT NOT NULL DEFAULT 'own', transporter_name TEXT, transporter_phone TEXT, is_active INTEGER NOT NULL DEFAULT 1, notes TEXT
);

-- A trip is our own tracking record: it never uses the invoice book. freight_paise is what the transport costs us.
CREATE TABLE transport_trips (${base},
  trip_date TEXT NOT NULL, direction TEXT NOT NULL DEFAULT 'outward', vehicle_id TEXT, vehicle_label TEXT, driver_name TEXT,
  invoice_id TEXT, purchase_id TEXT, party_name TEXT, from_place TEXT, to_place TEXT, product_id TEXT, product_name TEXT,
  quantity_milli INTEGER NOT NULL DEFAULT 0, unit TEXT, freight_paise INTEGER NOT NULL DEFAULT 0 CHECK (freight_paise >= 0), due_date TEXT,
  has_bill INTEGER NOT NULL DEFAULT 0, bill_no TEXT, sync_inventory INTEGER NOT NULL DEFAULT 0, notes TEXT
);
CREATE INDEX transport_trips_day_idx ON transport_trips(trip_date);
CREATE INDEX transport_trips_vehicle_idx ON transport_trips(vehicle_id);

CREATE TABLE transport_payments (${base},
  trip_id TEXT NOT NULL REFERENCES transport_trips(id), payment_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0), method TEXT NOT NULL DEFAULT 'Cash', reference TEXT, notes TEXT
);
CREATE INDEX transport_payments_trip_idx ON transport_payments(trip_id);

-- One crew, several kinds of work. rate_per = how many bricks one brick rate covers (1 or 1000).
-- The loading / unloading rate is separate (0 = not set). Each daily entry records which activity it was.
ALTER TABLE labour_groups ADD COLUMN rate_per INTEGER NOT NULL DEFAULT 1;
ALTER TABLE labour_groups ADD COLUMN loading_rate_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE labour_groups ADD COLUMN loading_rate_per INTEGER NOT NULL DEFAULT 1;
ALTER TABLE labour_groups ADD COLUMN loading_unit TEXT;
ALTER TABLE production_entries ADD COLUMN activity TEXT NOT NULL DEFAULT 'production';
ALTER TABLE production_entries ADD COLUMN trip_id TEXT;
ALTER TABLE production_entries ADD COLUMN rate_per INTEGER NOT NULL DEFAULT 1;
`,
  },
  {
    version: 8,
    name: 'brick costing (daily batches and materials) and utility bills',
    sql: `
-- One row per day's brick run: how many were made. Materials used that day hang off it.
CREATE TABLE production_batches (${base},
  batch_date TEXT NOT NULL, product_id TEXT, product_name TEXT, bricks_made_milli INTEGER NOT NULL CHECK (bricks_made_milli > 0), notes TEXT
);
CREATE INDEX production_batches_day_idx ON production_batches(batch_date);

CREATE TABLE batch_materials (${base},
  -- product_id is empty for loose materials (lime, fly ash bought by the load, sand...) that are costed by name and not tracked in inventory.
  batch_id TEXT NOT NULL REFERENCES production_batches(id), product_id TEXT, product_name TEXT NOT NULL, unit TEXT,
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0), unit_cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_paise >= 0), cost_paise INTEGER NOT NULL DEFAULT 0 CHECK (cost_paise >= 0)
);
CREATE INDEX batch_materials_batch_idx ON batch_materials(batch_id);

-- Electricity (and other running-cost) bills: when received, the period they cover, the amount and the pay-by date.
CREATE TABLE utility_bills (${base},
  bill_type TEXT NOT NULL DEFAULT 'electricity', bill_no TEXT, bill_date TEXT NOT NULL, period_from TEXT, period_to TEXT, units_milli INTEGER NOT NULL DEFAULT 0,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0), due_date TEXT, notes TEXT
);
CREATE INDEX utility_bills_day_idx ON utility_bills(bill_date);

-- Plant upkeep: repairs, spares, engineer visits, servicing. amount = parts + service (engineer / labour charge).
CREATE TABLE maintenance_jobs (${base},
  job_date TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'machinery', asset TEXT, item TEXT NOT NULL, vendor TEXT, engineer_name TEXT, engineer_phone TEXT,
  parts_paise INTEGER NOT NULL DEFAULT 0 CHECK (parts_paise >= 0), service_paise INTEGER NOT NULL DEFAULT 0 CHECK (service_paise >= 0),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0), paid_on TEXT, next_service_date TEXT, notes TEXT
);
CREATE INDEX maintenance_jobs_day_idx ON maintenance_jobs(job_date);

CREATE TABLE utility_payments (${base},
  bill_id TEXT NOT NULL REFERENCES utility_bills(id), payment_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0), method TEXT NOT NULL DEFAULT 'Cash', reference TEXT, notes TEXT
);
CREATE INDEX utility_payments_bill_idx ON utility_payments(bill_id);
`,
  },
  {
    version: 9,
    name: 'invoice numbers are unique per financial year',
    sql: `
-- Every financial year starts again at 1, so the number alone is no longer unique: the year is part of the key.
DROP INDEX IF EXISTS invoices_number_uq;
CREATE UNIQUE INDEX invoices_number_uq ON invoices(company_id, fiscal_year, invoice_number)
  WHERE invoice_number IS NOT NULL AND deleted_at IS NULL AND sync_status <> 'conflict';
`,
  },
];
