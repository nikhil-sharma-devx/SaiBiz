import { formatIndianNumber, milliToDecimal, bpToPercent } from '@/domain/money';
import type { InvoiceFull } from '@/services/invoiceService';
import type { Plain } from '@/db/rowStore';
import { sortByInvoiceNumber } from '@/domain/invoiceNumber';

/**
 * Pure HTML builder for the tax invoice (A4 portrait). Every business detail comes from
 * the invoice's own company_snapshot, so old invoices keep their original GSTIN/bank/etc.
 * Used for single PDFs, printing, and the combined bulk PDF.
 */

export type CopyKind = 'original' | 'duplicate';

export interface PdfAssets {
  logoData?: string | null;      // data: URI
  signatureData?: string | null; // data: URI
  /** Size of the logo / signature as a percentage of the standard size (100). */
  logoScale?: number;
  signatureScale?: number;
}

const NAVY = '#2a1f6b';
const MAGENTA = '#e0107a';

export const esc = (v: unknown): string =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const money = (p: unknown) => formatIndianNumber(Number(p ?? 0));
const dmy = (iso: unknown) => {
  const s = String(iso ?? '');
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};
const safeImg = (d?: string | null) => (d && /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(d) ? d : null);

export const PAGE_CSS = `
  @page { size: A4 portrait; margin: 8mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; font-family: Arial, Helvetica, sans-serif; color: #111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .invoice { page-break-after: always; break-after: page; }
  .invoice:last-child { page-break-after: auto; break-after: auto; }
  .sheet { border: 2px solid ${NAVY}; min-height: 280mm; display: flex; flex-direction: column; font-size: 9.5pt; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; padding: 6px 10px 2px; }
  .top .l { font-size: 10pt; line-height: 1.35; }
  .top .r { text-align: right; font-size: 10pt; line-height: 1.35; }
  .top .r .em { color: #d2231c; }
  .badge { background: ${NAVY}; color: #ffd400; font-weight: 700; font-size: 13pt; padding: 3px 12px; border-radius: 6px; margin-top: -2px; }
  .brand { display: flex; align-items: center; padding: 2px 10px 4px; gap: 10px; }
  .brand .logo { width: 70px; height: 70px; object-fit: contain; flex: none; }
  .brand .txt { flex: 1; text-align: center; }
  .brand h1 { margin: 0; font: 700 24pt Georgia, 'Times New Roman', serif; color: #d2231c; line-height: 1.1; }
  .tagline { background: ${NAVY}; color: #fff; font-weight: 600; font-size: 9pt; padding: 3px 8px; margin: 4px 0 3px; display: inline-block; max-width: 100%; }
  .addr { font-size: 10pt; letter-spacing: .2px; }
  .parties { display: flex; border-top: 1px solid ${NAVY}; border-bottom: 1px solid ${NAVY}; }
  .parties .buyer { flex: 1.55; padding: 6px 10px; border-right: 1px solid ${NAVY}; }
  .parties .meta { flex: 1; padding: 6px 10px; }
  .row { display: flex; gap: 6px; padding: 2px 0; align-items: baseline; }
  .row .k { white-space: nowrap; }
  .row .v { flex: 1; border-bottom: 1px solid #555; min-height: 14px; padding: 0 3px; font-weight: 600; overflow-wrap: anywhere; }
  .meta .k { color: ${NAVY}; }
  .meta .inv { color: ${NAVY}; font-weight: 700; font-size: 11pt; }
  table.items { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.items thead { display: table-header-group; }
  table.items th { background: ${MAGENTA}; color: #fff; font-size: 8.5pt; padding: 5px 3px; text-align: center; border-right: 1px solid #fff; }
  table.items td { padding: 3px 4px; vertical-align: top; border-left: 1px solid ${NAVY}; border-right: 1px solid ${NAVY}; font-size: 9pt; }
  table.items tr { page-break-inside: avoid; break-inside: avoid; }
  table.items td.n { text-align: right; font-variant-numeric: tabular-nums; }
  table.items td.c { text-align: center; }
  .grow { flex: 1; display: flex; flex-direction: column; }
  .grow table.items { flex: 1; height: 100%; }
  table.items tr.fill td { height: 100%; }
  .foot { display: flex; border-top: 1px solid ${NAVY}; page-break-inside: avoid; break-inside: avoid; }
  .foot .left { flex: 1.35; border-right: 1px solid ${NAVY}; font-size: 9pt; }
  .bank { padding: 4px 8px; line-height: 1.4; font-size: 10pt; }
  .bank b.k { color: #d2231c; }
  .words { padding: 4px 8px; border-top: 1px solid ${NAVY}; font-size: 9pt; min-height: 34px; }
  .terms { padding: 4px 8px; border-top: 1px solid ${NAVY}; font-size: 8pt; line-height: 1.35; }
  .terms li { list-style: none; } .terms ul { margin: 0; padding: 0; }
  .terms li:before { content: '\\2726 '; color: #1a6fc4; }
  .totals { flex: 1; }
  .totals .t { display: flex; border-bottom: 1px solid ${NAVY}; font-size: 9pt; font-weight: 700; }
  .totals .t:last-child { border-bottom: 0; }
  .totals .t .a { flex: 1; padding: 6px 6px; }
  .totals .t .b { width: 34%; background: #fffbe0; border-left: 1px solid ${NAVY}; text-align: right; padding: 6px 6px; font-variant-numeric: tabular-nums; }
  .totals .t.grand .b { font-size: 11pt; }
  .copies { display: flex; justify-content: space-between; align-items: center; border-top: 1px solid ${NAVY}; padding: 5px 8px; font-size: 10pt; page-break-inside: avoid; }
  .copies .c { color: #1a8fd0; margin-right: 12px; }
  .box { display: inline-block; width: 13px; height: 13px; border: 1px solid #555; background: #fbf0c8; vertical-align: -2px; margin-right: 4px; text-align: center; line-height: 11px; font-size: 11px; color: #111; }
  .sign { display: flex; justify-content: space-between; align-items: flex-end; padding: 4px 10px 8px; min-height: 62px; page-break-inside: avoid; break-inside: avoid; }
  .sign .cs { color: #d2231c; font-weight: 700; }
  .sign .sig { text-align: right; font-size: 10pt; }
  .sign .sig img { height: 34px; display: block; margin-left: auto; }
  .sign .pm { font-weight: 600; }
  .pay { background: ${NAVY}; color: #ffd400; font-weight: 700; font-size: 12pt; padding: 3px 14px; border-radius: 6px; }
  .cancelled { position: absolute; top: 40%; left: 12%; font-size: 64pt; color: rgba(210,35,28,.25); transform: rotate(-20deg); font-weight: 800; letter-spacing: 6px; }
  .wrap { position: relative; }
  .muted { color: #555; }
  .small { font-size: 8pt; }
`;

/** One ADD line per tax head and rate, built from the items so manual CGST/SGST splits print their real rates. */
function taxRows(inv: Plain, items: Plain[]): { label: string; amount: number }[] {
  const out: { label: string; amount: number }[] = [];
  const intra = inv.supply_type === 'intra';
  const heads: { head: string; bp: string; paise: string }[] = intra
    ? [{ head: 'CGST', bp: 'cgst_bp', paise: 'cgst_paise' }, { head: 'SGST', bp: 'sgst_bp', paise: 'sgst_paise' }]
    : [{ head: 'IGST', bp: 'igst_bp', paise: 'igst_paise' }];
  for (const h of heads) {
    const byRate = new Map<number, number>();
    for (const it of items) {
      const paise = Number(it[h.paise]);
      if (paise > 0) byRate.set(Number(it[h.bp]), (byRate.get(Number(it[h.bp])) ?? 0) + paise);
    }
    if (byRate.size === 0) out.push({ label: `ADD : ${h.head} @ 0%`, amount: 0 });
    for (const [bp, amount] of [...byRate.entries()].sort((x, y) => x[0] - y[0])) out.push({ label: `ADD : ${h.head} @ ${bpToPercent(bp)}%`, amount });
  }
  return out;
}

/** A safe size percentage: 50 to 300, 100 when missing. */
const pct = (n?: number): number => (Number.isFinite(n) ? Math.min(300, Math.max(50, Number(n))) : 100);

export function buildInvoiceBody(full: InvoiceFull, copy: CopyKind, assets: PdfAssets = {}): string {
  const inv = full.invoice;
  const c = (inv.company_snapshot ?? {}) as Plain;
  const logo = safeImg(assets.logoData);
  const sign = safeImg(assets.signatureData);
  const addressParts = [c.address_line, c.village, c.city, c.district && `Distt. ${c.district}`, c.state, c.pin_code, c.country]
    .filter((x) => x && String(x).trim()) as string[];
  const phones = [c.phone, c.alt_phone].filter(Boolean).join(' / ');
  const terms = String(c.terms ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
  const gstinLine = c.gstin ? `GSTIN : ${esc(c.gstin)}` : '';
  const stateLine = c.state ? `State-${esc(c.state)}${c.state_code ? `, Code-${esc(c.state_code)}` : ''}` : '';

  const itemRows = full.items.map((it) => {
    const desc = `<b>${esc(it.name)}</b>${it.description ? `<div class="muted small">${esc(it.description)}</div>` : ''}${
      it.tax_category !== 'taxable' ? `<div class="muted small">${it.tax_category === 'exempt' ? 'Exempt' : 'Zero rated'}</div>` : ''}`;
    return `<tr>
      <td>${desc}</td><td class="c">${esc(it.uom)}</td><td class="c">${esc(it.hsn)}</td>
      <td class="n">${esc(milliToDecimal(Number(it.quantity_milli)))}</td>
      <td class="n">${money(it.rate_paise)}</td><td class="n">${money(it.taxable_paise)}</td></tr>`;
  }).join('');

  const tr = taxRows(inv, full.items);
  const totalsRows = [
    `<div class="t"><div class="a">Total Amount Before Tax</div><div class="b">${money(inv.taxable_paise)}</div></div>`,
    ...(Number(inv.discount_paise) > 0 ? [`<div class="t"><div class="a">Less : Discount</div><div class="b">- ${money(inv.discount_paise)}</div></div>`] : []),
    ...tr.map((r) => `<div class="t"><div class="a">${esc(r.label)}</div><div class="b">${money(r.amount)}</div></div>`),
    `<div class="t"><div class="a">${esc(inv.other_charges_label || 'Other Charge')}</div><div class="b">${Number(inv.other_charges_paise) ? money(inv.other_charges_paise) : ''}</div></div>`,
    ...(Number(inv.round_off_paise) !== 0 ? [`<div class="t"><div class="a">Round Off</div><div class="b">${Number(inv.round_off_paise) < 0 ? '- ' : ''}${money(Math.abs(Number(inv.round_off_paise)))}</div></div>`] : []),
    `<div class="t grand"><div class="a">TOTAL AMOUNT</div><div class="b">${money(inv.grand_total_paise)}</div></div>`,
    `<div class="t"><div class="a">GST Payable on Reverse Charge</div><div class="b">${inv.reverse_charge ? money(Number(inv.cgst_paise) + Number(inv.sgst_paise) + Number(inv.igst_paise)) : 'No'}</div></div>`,
  ].join('');

  const box = (on: boolean) => `<span class="box">${on ? '&#10003;' : ''}</span>`;
  const idLabel = inv.buyer_id_type === 'aadhaar' ? 'Aadhar No.' : 'GSTIN';
  const buyerIdLine = inv.buyer_id_number ? esc(inv.buyer_id_number) : '';

  return `<section class="invoice"><div class="wrap">
  ${inv.status === 'cancelled' ? '<div class="cancelled">CANCELLED</div>' : ''}
  <div class="sheet">
    <div class="top">
      <div class="l">${gstinLine}<br>${stateLine}</div>
      <div class="badge">TAX INVOICE</div>
      <div class="r">${phones ? `Mob.: ${esc(phones)}` : ''}<br>${c.email ? `<span class="em">E-mail : ${esc(c.email)}</span>` : ''}</div>
    </div>
    <div class="brand">
      ${logo ? `<img class="logo" src="${logo}" style="width:${Math.round(70 * pct(assets.logoScale) / 100)}px;height:${Math.round(70 * pct(assets.logoScale) / 100)}px" />` : '<div class="logo"></div>'}
      <div class="txt">
        <h1>${esc(c.name)}</h1>
        ${c.tagline ? `<div class="tagline">${esc(c.tagline)}</div>` : ''}
        <div class="addr">${esc(addressParts.join(', ').toUpperCase())}</div>
      </div>
    </div>
    <div class="parties">
      <div class="buyer">
        <div class="row"><span class="k">M/s./Name</span><span class="v">${esc(inv.buyer_name)}</span></div>
        <div class="row"><span class="v" style="min-height:30px">${esc(inv.buyer_address)}${inv.buyer_pin_code ? ` - ${esc(inv.buyer_pin_code)}` : ''}</span></div>
        <div class="row"><span class="k">${inv.buyer_id_type === 'none' ? 'GSTIN / Aadhar No.' : idLabel}</span><span class="v">${buyerIdLine}</span></div>
        <div class="row"><span class="k">State :</span><span class="v">${esc(inv.buyer_state)}</span><span class="k">State Code :</span><span class="v" style="flex:.4">${esc(inv.buyer_state_code)}</span></div>
      </div>
      <div class="meta">
        <div class="row"><span class="inv">Invoice No.: ${esc(inv.invoice_number ?? 'DRAFT')}</span></div>
        <div class="row"><span class="k">Date</span><span class="v">${dmy(inv.invoice_date)}</span></div>
        <div class="row"><span class="k">Challan No.</span><span class="v">${esc(inv.challan_no)}</span></div>
        <div class="row"><span class="k">E-Way Bill No.</span><span class="v">${esc(inv.eway_bill_no)}</span></div>
        <div class="row"><span class="v">${inv.buyer_phone ? `Ph: ${esc(inv.buyer_phone)}` : '&nbsp;'}</span></div>
      </div>
    </div>
    <div class="grow">
    <table class="items">
      <colgroup><col style="width:34%"><col style="width:8%"><col style="width:10%"><col style="width:14%"><col style="width:15%"><col style="width:19%"></colgroup>
      <thead><tr><th>Description of Goods</th><th>UOM</th><th>HSN<br>ACS</th><th>Quantity/<br>Measurement</th><th>Rate Per Pieces<br>/ Rate Sq. Feet</th><th>Taxable Amount</th></tr></thead>
      <tbody>${itemRows}<tr class="fill"><td></td><td></td><td></td><td></td><td></td><td></td></tr></tbody>
    </table>
    </div>
    <div class="foot">
      <div class="left">
        <div class="bank">
          <b class="k">Bank :</b> <b>${esc(c.bank_name)}</b><br>
          <b class="k">Branch :</b> <b>${esc(c.bank_branch)}</b><br>
          <b class="k">A/c. No.:</b> <b>${esc(c.bank_account_number)}</b> &nbsp; <b class="k">IFSC :</b> <b>${esc(c.bank_ifsc)}</b>
        </div>
        <div class="words"><b>Rs.</b> ${esc(inv.amount_in_words)}</div>
        <div class="terms"><ul>${terms.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>${c.payment_instructions ? `<div style="margin-top:3px">${esc(c.payment_instructions)}</div>` : ''}</div>
      </div>
      <div class="totals">${totalsRows}</div>
    </div>
    <div class="copies">
      <div><span class="c">${box(copy === 'original')}Original Copy-Buyer</span><span class="c">${box(copy === 'duplicate')}Duplicate Copy-Suppliers</span></div>
      <div>For : <b style="color:#d2231c;font-family:Georgia,serif">${esc(c.name)}</b></div>
    </div>
    <div class="sign">
      <div class="cs">Customer's Sign.</div>
      <div class="pay">${inv.payment_type === 'cash' ? 'CASH' : 'CREDIT'}</div>
      <div class="sig">${sign ? `<img src="${sign}" style="height:${Math.round(34 * pct(assets.signatureScale) / 100)}px" />` : ''}<span class="pm">${c.owner_name ? esc(c.owner_name) + ' · ' : ''}Prop./Manager</span></div>
    </div>
    ${c.invoice_footer ? `<div class="small muted" style="text-align:center;padding:0 8px 4px">${esc(c.invoice_footer)}</div>` : ''}
  </div></div></section>`;
}

export function wrapDocument(bodies: string[], title = 'Invoice'): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=794, initial-scale=1"><title>${esc(title)}</title><style>${PAGE_CSS}</style></head><body>${bodies.join('')}</body></html>`;
}

export interface BulkPdfOptions {
  copies?: CopyKind[]; // default ['original']
  assets?: PdfAssets;
}

/** Ascending by numeric invoice number (see sortByInvoiceNumber); drafts without a number are excluded upstream. */
export function sortInvoicesAscending<T extends { invoice: Plain }>(list: T[]): T[] {
  return sortByInvoiceNumber(list, (f) => ({
    fiscalYear: String(f.invoice.fiscal_year), series: String(f.invoice.series ?? ''),
    seq: f.invoice.invoice_seq == null ? null : Number(f.invoice.invoice_seq), number: f.invoice.invoice_number == null ? null : String(f.invoice.invoice_number),
  }));
}

/** One document: each invoice starts on a new page, ascending by invoice number; its copies stay together. */
export function buildBulkInvoicesHtml(list: InvoiceFull[], opts: BulkPdfOptions = {}): string {
  const copies = opts.copies?.length ? opts.copies : (['original'] as CopyKind[]);
  const bodies: string[] = [];
  for (const f of sortInvoicesAscending(list)) for (const cp of copies) bodies.push(buildInvoiceBody(f, cp, opts.assets));
  return wrapDocument(bodies, 'Invoices');
}
