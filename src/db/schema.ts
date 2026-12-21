/**
 * Table registry: the single description of which columns travel between SQLite and
 * Supabase. Used by repositories (serialisation) and the sync engine. A unit test
 * verifies it matches both the SQLite migration and the Postgres migration.
 */

export type ColKind = 'text' | 'int' | 'bool' | 'json';

export interface TableDef {
  name: string;
  /** Business columns (the common ones below are added automatically). */
  cols: Record<string, ColKind>;
  /** Sync push order rank: parents before children. */
  rank: number;
}

export const COMMON_COLS: Record<string, ColKind> = {
  id: 'text',
  user_id: 'text',
  created_at: 'text',
  updated_at: 'text',
  deleted_at: 'text',
  version: 'int',
};

const t = (name: string, rank: number, cols: Record<string, ColKind>): TableDef => ({ name, rank, cols });

export const TABLES: TableDef[] = [
  t('companies', 1, {
    name: 'text', owner_name: 'text', tagline: 'text', logo_data: 'text', signature_data: 'text',
    gstin: 'text', pan: 'text', address_line: 'text', village: 'text', city: 'text', district: 'text',
    state: 'text', state_code: 'text', pin_code: 'text', country: 'text', phone: 'text', alt_phone: 'text',
    email: 'text', website: 'text', bank_name: 'text', bank_branch: 'text', bank_account_holder: 'text',
    bank_account_number: 'text', bank_ifsc: 'text', bank_account_type: 'text', invoice_prefix: 'text',
    invoice_number_format: 'text', invoice_seq_padding: 'int', device_code: 'text',
    invoice_numbering_mode: 'text', invoice_start_number: 'int', invoice_fy_reset: 'bool',
    default_payment_type: 'text', currency: 'text', invoice_footer: 'text', terms: 'text',
    payment_instructions: 'text', default_uom: 'text', default_gst_rate_bp: 'int',
    additional_charges: 'json', payment_methods: 'json', inventory_enabled: 'bool',
  }),
  t('customers', 1, {
    name: 'text', id_type: 'text', id_number: 'text', address: 'text', state: 'text', state_code: 'text',
    pin_code: 'text', phone: 'text', email: 'text', notes: 'text', archived: 'bool',
  }),
  t('products', 1, {
    name: 'text', description: 'text', hsn: 'text', uom: 'text', default_rate_paise: 'int',
    gst_rate_bp: 'int', tax_category: 'text', is_active: 'bool', track_inventory: 'bool',
  }),
  t('invoices', 2, {
    company_id: 'text', customer_id: 'text', invoice_number: 'text', invoice_seq: 'int', fiscal_year: 'text',
    series: 'text', status: 'text', invoice_date: 'text', due_date: 'text', payment_type: 'text',
    challan_no: 'text', eway_bill_no: 'text', reverse_charge: 'bool', supply_type: 'text',
    buyer_name: 'text', buyer_address: 'text', buyer_id_type: 'text', buyer_id_number: 'text',
    buyer_state: 'text', buyer_state_code: 'text', buyer_phone: 'text', buyer_email: 'text',
    buyer_pin_code: 'text', company_snapshot: 'json', total_quantity_milli: 'int', gross_paise: 'int',
    discount_paise: 'int', taxable_paise: 'int', cgst_paise: 'int', sgst_paise: 'int', igst_paise: 'int',
    other_charges_paise: 'int', other_charges_label: 'text', round_off_paise: 'int',
    grand_total_paise: 'int', amount_in_words: 'text', notes: 'text', issued_at: 'text',
    cancelled_at: 'text', cancel_reason: 'text', archived: 'bool', duplicated_from_id: 'text', supply_mode: 'text', inventory_sync: 'bool',
  }),
  t('invoice_items', 3, {
    invoice_id: 'text', position: 'int', product_id: 'text', name: 'text', description: 'text', hsn: 'text',
    uom: 'text', quantity_milli: 'int', rate_paise: 'int', tax_category: 'text', gst_rate_bp: 'int',
    cgst_bp: 'int', sgst_bp: 'int', igst_bp: 'int', gross_paise: 'int', discount_paise: 'int',
    taxable_paise: 'int', cgst_paise: 'int', sgst_paise: 'int', igst_paise: 'int', line_total_paise: 'int',
  }),
  t('invoice_tax_summary', 3, {
    invoice_id: 'text', gst_rate_bp: 'int', taxable_paise: 'int', cgst_paise: 'int', sgst_paise: 'int',
    igst_paise: 'int',
  }),
  t('invoice_payments', 3, {
    invoice_id: 'text', customer_id: 'text', payment_date: 'text', amount_paise: 'int', method: 'text',
    reference: 'text', notes: 'text',
  }),
  t('invoice_audit_logs', 3, { invoice_id: 'text', action: 'text', details: 'json' }),
  t('expenses', 1, {
    category: 'text', description: 'text', amount_paise: 'int', expense_date: 'text',
    payment_method: 'text', vendor: 'text', reference: 'text', notes: 'text',
  }),
  t('stock_movements', 2, {
    product_id: 'text', movement_type: 'text', quantity_milli: 'int', movement_date: 'text',
    invoice_id: 'text', purchase_id: 'text', notes: 'text', source_key: 'text', production_id: 'text',
  }),
  t('suppliers', 1, {
    name: 'text', contact_person: 'text', phone: 'text', alt_phone: 'text', email: 'text', address: 'text', city: 'text',
    district: 'text', state: 'text', state_code: 'text', pin_code: 'text', country: 'text', gstin: 'text', pan: 'text',
    registration_type: 'text', bank_name: 'text', bank_account_holder: 'text', bank_account_number: 'text', bank_ifsc: 'text',
    bank_branch: 'text', notes: 'text', archived: 'bool',
  }),
  t('purchases', 2, {
    supplier_id: 'text', supplier_name: 'text', supplier_gstin: 'text', supplier_state_code: 'text', supplier_registration_type: 'text',
    supplier_invoice_no: 'text', purchase_date: 'text', due_date: 'text', purchase_type: 'text', place_of_supply_state_code: 'text',
    supply_type: 'text', status: 'text', payment_method: 'text', notes: 'text',
    gross_paise: 'int', discount_paise: 'int', taxable_paise: 'int', cgst_paise: 'int', sgst_paise: 'int', igst_paise: 'int',
    other_charges_paise: 'int', round_off_paise: 'int', grand_total_paise: 'int',
    itc_eligible_paise: 'int', itc_ineligible_paise: 'int', itc_pending_paise: 'int',
    itc_claim_status: 'text', itc_claim_period: 'text', reconciliation_status: 'text',
    finalized_at: 'text', cancelled_at: 'text', cancel_reason: 'text', archived: 'bool',
  }),
  t('purchase_items', 3, {
    purchase_id: 'text', position: 'int', product_id: 'text', name: 'text', description: 'text', hsn: 'text', uom: 'text',
    quantity_milli: 'int', rate_paise: 'int', discount_paise: 'int', tax_category: 'text', gst_rate_bp: 'int',
    cgst_bp: 'int', sgst_bp: 'int', igst_bp: 'int', gross_paise: 'int', taxable_paise: 'int', cgst_paise: 'int',
    sgst_paise: 'int', igst_paise: 'int', line_total_paise: 'int', itc_status: 'text', itc_reason: 'text',
  }),
  t('purchase_payments', 3, {
    purchase_id: 'text', supplier_id: 'text', payment_date: 'text', amount_paise: 'int', method: 'text', reference: 'text', notes: 'text',
  }),
  t('purchase_returns', 3, {
    purchase_id: 'text', supplier_id: 'text', return_date: 'text', credit_note_no: 'text', reason: 'text',
    taxable_paise: 'int', cgst_paise: 'int', sgst_paise: 'int', igst_paise: 'int', total_paise: 'int',
    itc_reversal_paise: 'int', items: 'json',
  }),
  t('purchase_audit_logs', 3, { purchase_id: 'text', action: 'text', details: 'json' }),
  t('labour_groups', 1, {
    name: 'text', contact_person: 'text', phone: 'text', default_rate_paise: 'int', unit: 'text', work_category: 'text',
    joined_date: 'text', is_active: 'bool', notes: 'text', rate_per: 'int', loading_rate_paise: 'int', loading_rate_per: 'int', loading_unit: 'text',
  }),
  t('labour_members', 1, { name: 'text', phone: 'text', joined_date: 'text', is_active: 'bool', notes: 'text' }),
  t('labour_group_memberships', 2, { member_id: 'text', group_id: 'text', from_date: 'text', to_date: 'text' }),
  t('labour_attendance', 2, {
    attendance_date: 'text', group_id: 'text', member_id: 'text', worker_name: 'text', present: 'bool', minutes: 'int', remarks: 'text',
  }),
  t('production_entries', 2, {
    entry_date: 'text', start_time: 'text', end_time: 'text', group_id: 'text', product_id: 'text', product_name: 'text',
    labourers_present: 'int', quantity_milli: 'int', unit: 'text', rate_paise: 'int', cost_paise: 'int', shift: 'text', notes: 'text', activity: 'text', trip_id: 'text', rate_per: 'int',
  }),
  t('labour_payments', 2, {
    group_id: 'text', payment_date: 'text', amount_paise: 'int', method: 'text', reference: 'text', payment_type: 'text', notes: 'text',
  }),
  t('vehicles', 1, {
    vehicle_type: 'text', registration_no: 'text', capacity_milli: 'int', capacity_unit: 'text', owner_type: 'text',
    transporter_name: 'text', transporter_phone: 'text', is_active: 'bool', notes: 'text',
  }),
  t('transport_trips', 2, {
    trip_date: 'text', direction: 'text', vehicle_id: 'text', vehicle_label: 'text', driver_name: 'text', invoice_id: 'text', purchase_id: 'text',
    party_name: 'text', from_place: 'text', to_place: 'text', product_id: 'text', product_name: 'text', quantity_milli: 'int', unit: 'text',
    freight_paise: 'int', due_date: 'text', has_bill: 'bool', bill_no: 'text', sync_inventory: 'bool', notes: 'text',
  }),
  t('transport_payments', 3, { trip_id: 'text', payment_date: 'text', amount_paise: 'int', method: 'text', reference: 'text', notes: 'text' }),
  t('production_batches', 1, { batch_date: 'text', product_id: 'text', product_name: 'text', bricks_made_milli: 'int', notes: 'text' }),
  t('batch_materials', 2, { batch_id: 'text', product_id: 'text', product_name: 'text', unit: 'text', quantity_milli: 'int', unit_cost_paise: 'int', cost_paise: 'int' }),
  t('maintenance_jobs', 1, {
    job_date: 'text', category: 'text', asset: 'text', item: 'text', vendor: 'text', engineer_name: 'text', engineer_phone: 'text',
    parts_paise: 'int', service_paise: 'int', amount_paise: 'int', paid_on: 'text', next_service_date: 'text', notes: 'text',
  }),
  t('utility_bills', 1, {
    bill_type: 'text', bill_no: 'text', bill_date: 'text', period_from: 'text', period_to: 'text', units_milli: 'int',
    amount_paise: 'int', due_date: 'text', notes: 'text',
  }),
  t('utility_payments', 2, { bill_id: 'text', payment_date: 'text', amount_paise: 'int', method: 'text', reference: 'text', notes: 'text' }),
  t('app_settings', 1, { key: 'text', value: 'json' }),
];

export const TABLE_BY_NAME: Record<string, TableDef> = Object.fromEntries(TABLES.map((x) => [x.name, x]));

export const allCols = (def: TableDef): Record<string, ColKind> => ({ ...COMMON_COLS, ...def.cols });
