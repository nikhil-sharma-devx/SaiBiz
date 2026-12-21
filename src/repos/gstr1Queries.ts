import type { Db, Row } from '@/db/types';
import { getRow } from '@/db/rowStore';
import { queryExportInvoices } from '@/export/exportData';
import { buildGstr1, type G1Input, type G1Invoice, type TaxCategory } from '@/domain/gstr1';

const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Issued and cancelled invoices of one month, shaped for the GSTR-1 builder. */
export async function loadGstr1Input(db: Db, companyId: string, year: number, month: number): Promise<G1Input> {
  const company = await getRow(db, 'companies', companyId);
  const mm = String(month).padStart(2, '0');
  const fulls = await queryExportInvoices(db, { from: `${year}-${mm}-01`, to: `${year}-${mm}-${lastDay(year, month)}`, includeCancelled: true });
  const invoices: G1Invoice[] = fulls.map(({ invoice: i, items }) => ({
    number: String(i.invoice_number ?? ''), seq: i.invoice_seq === null || i.invoice_seq === undefined ? null : Number(i.invoice_seq), series: String(i.series ?? ''),
    date: String(i.invoice_date), status: i.status === 'cancelled' ? 'cancelled' : 'issued',
    buyerGstin: i.buyer_id_type === 'gstin' && i.buyer_id_number ? String(i.buyer_id_number).trim().toUpperCase() : null,
    buyerName: String(i.buyer_name ?? ''), pos: i.buyer_state_code ? String(i.buyer_state_code).padStart(2, '0') : null,
    supply: i.supply_type === 'inter' ? 'inter' : 'intra', reverseCharge: !!i.reverse_charge, grandPaise: Number(i.grand_total_paise),
    items: items.map((it) => ({
      hsn: String(it.hsn ?? ''), name: String(it.name ?? ''), uom: String(it.uom ?? ''), quantityMilli: Number(it.quantity_milli), taxCategory: (it.tax_category as TaxCategory) ?? 'taxable',
      rateBp: Number(it.gst_rate_bp ?? (Number(it.cgst_bp ?? 0) + Number(it.sgst_bp ?? 0) + Number(it.igst_bp ?? 0))), taxablePaise: Number(it.taxable_paise),
      cgstPaise: Number(it.cgst_paise), sgstPaise: Number(it.sgst_paise), igstPaise: Number(it.igst_paise),
    })),
  }));
  // A cancelled invoice that was later deleted still used up its number, so it stays in the documents-issued table.
  const gone = await db.all<Row>(
    `SELECT invoice_number, invoice_seq, series, invoice_date FROM invoices WHERE deleted_at IS NOT NULL AND status = 'cancelled' AND invoice_number IS NOT NULL AND invoice_date BETWEEN ? AND ?`,
    [`${year}-${mm}-01`, `${year}-${mm}-${lastDay(year, month)}`],
  );
  for (const g of gone) {
    invoices.push({
      number: String(g.invoice_number), seq: g.invoice_seq === null || g.invoice_seq === undefined ? null : Number(g.invoice_seq), series: String(g.series ?? ''), date: String(g.invoice_date),
      status: 'cancelled', buyerGstin: null, buyerName: '', pos: null, supply: 'intra', reverseCharge: false, grandPaise: 0, items: [],
    });
  }
  return { gstin: String(company?.gstin ?? '').trim().toUpperCase(), stateCode: String(company?.state_code ?? '').padStart(2, '0'), year, month, invoices };
}

export async function gstr1For(db: Db, companyId: string, year: number, month: number) {
  return buildGstr1(await loadGstr1Input(db, companyId, year, month));
}
