/**
 * INITIAL values used once, to pre-fill the Business Profile the first time a user signs in.
 * They are copied into the `companies` table and are fully editable in the app.
 * Nothing in the PDF/Excel code reads this file: they read the stored profile/snapshot.
 */
export const INITIAL_COMPANY = {
  name: 'Shree Sai Fly Ash Industries',
  tagline: 'MANUFACTURES : Fly Ash Bricks, CLC Block, Paver Block & Vibrating Block',
  gstin: '08BQXPS5785C1ZY',
  village: 'Patan',
  city: 'Kishangarh',
  district: 'Ajmer',
  state: 'Rajasthan',
  state_code: '08',
  country: 'India',
  phone: '+91 92527 91000',
  email: 'p.sharma12379@gmail.com',
  bank_name: 'Bank of India',
  bank_branch: 'Central University of Rajasthan',
  bank_account_number: '66672110000022',
  bank_ifsc: 'BKID0006667',
  // Plain numbers by default (1, 2, 3 ...). Prefix / year / series are optional (Settings > Invoice numbering).
  invoice_prefix: '',
  invoice_number_format: '{PREFIX}{SEQ}',
  invoice_seq_padding: 0,
  invoice_numbering_mode: 'auto',
  invoice_start_number: 1,
  invoice_fy_reset: false,
  default_payment_type: 'cash',
  default_uom: 'Pcs',
  terms: [
    'No Claim Once Goods Accepted',
    'Interest Will Be Charged @ 18% From The Date Of Bill.',
    'All Disputes Subject To Kishangarh Jurisdiction Only.',
    'Goods Once Sold Will Not Be Taken Back.',
  ].join('\n'),
} as const;

/** Starter catalogue. GST rates are intentionally NOT pre-filled: the owner must confirm each. */
export const INITIAL_PRODUCTS = [
  { name: 'Fly Ash Bricks', uom: 'Pcs' },
  { name: 'CLC Blocks', uom: 'Pcs' },
  { name: 'Paver Blocks', uom: 'Sq.Ft' },
  { name: 'Vibrating Blocks', uom: 'Pcs' },
] as const;
