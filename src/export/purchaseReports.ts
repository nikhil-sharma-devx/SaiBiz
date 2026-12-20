import { formatIndianNumber } from '@/domain/money';
import { ITC_LABELS } from '@/domain/purchaseCalc';
import type { GstPosition, PurchaseRow, SupplierBalance } from '@/repos/purchaseQueries';
import type { ReportTable } from './reportHtml';
import { isoToDate, paiseToRupees } from './excel';

const dmy = (iso?: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const n = (p: number) => formatIndianNumber(p);

export const GST_DISCLAIMER = 'Indicative GST Summary – Verify before filing. This is not a GSTR-1 or GSTR-3B return and does not file anything.';

export function purchaseRegisterTable(rows: PurchaseRow[], range: { from: string; to: string }): ReportTable {
  const sum = (f: (r: PurchaseRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  return {
    title: 'Purchase register',
    subtitle: `${dmy(range.from)} to ${dmy(range.to)} · ${rows.length} bills`,
    columns: [
      { label: 'Date' }, { label: 'Supplier' }, { label: 'GSTIN' }, { label: 'Bill no.' },
      { label: 'Taxable', align: 'right' }, { label: 'GST', align: 'right' }, { label: 'Total', align: 'right' }, { label: 'Payable', align: 'right' }, { label: 'ITC' },
    ],
    rows: rows.map((r) => [
      dmy(r.purchase_date as string), String(r.supplier_name), String(r.supplier_gstin ?? ''), String(r.supplier_invoice_no ?? ''),
      n(Number(r.taxable_paise)), n(Number(r.cgst_paise) + Number(r.sgst_paise) + Number(r.igst_paise)), n(Number(r.grand_total_paise)), n(r.outstanding_paise),
      Number(r.itc_eligible_paise) > 0 ? ITC_LABELS.eligible : Number(r.itc_pending_paise) > 0 ? ITC_LABELS.pending : Number(r.itc_ineligible_paise) > 0 ? ITC_LABELS.ineligible : ITC_LABELS.not_applicable,
    ]),
    totalsRow: ['', '', '', 'Total', n(sum((r) => Number(r.taxable_paise))), n(sum((r) => Number(r.cgst_paise) + Number(r.sgst_paise) + Number(r.igst_paise))), n(sum((r) => Number(r.grand_total_paise))), n(sum((r) => r.outstanding_paise)), ''],
    notes: ['GST recorded on a purchase is not automatically claimable. ITC column shows the bill\'s current classification.'],
  };
}

export function purchaseRegisterSheet(rows: PurchaseRow[]) {
  return {
    name: 'Purchase register',
    headers: ['Date', 'Supplier', 'GSTIN', 'Supplier invoice no.', 'Taxable', 'CGST', 'SGST', 'IGST', 'Other charges', 'Round off', 'Total', 'Paid', 'Returned', 'Payable', 'ITC eligible', 'ITC ineligible', 'ITC pending', 'ITC claim', 'Status'],
    rows: rows.map((r) => [
      isoToDate(r.purchase_date as string), String(r.supplier_name), String(r.supplier_gstin ?? ''), String(r.supplier_invoice_no ?? ''),
      paiseToRupees(Number(r.taxable_paise)), paiseToRupees(Number(r.cgst_paise)), paiseToRupees(Number(r.sgst_paise)), paiseToRupees(Number(r.igst_paise)),
      paiseToRupees(Number(r.other_charges_paise)), paiseToRupees(Number(r.round_off_paise)), paiseToRupees(Number(r.grand_total_paise)), paiseToRupees(r.paid_paise),
      paiseToRupees(r.returned_paise), paiseToRupees(r.outstanding_paise), paiseToRupees(Number(r.itc_eligible_paise)), paiseToRupees(Number(r.itc_ineligible_paise)),
      paiseToRupees(Number(r.itc_pending_paise)), r.itc_claim_status === 'claimed' ? `Claimed ${String(r.itc_claim_period ?? '')}` : 'Not claimed', String(r.payment_status),
    ] as (string | number | Date)[]),
    formats: { 0: 'date' as const, 4: 'money' as const, 5: 'money' as const, 6: 'money' as const, 7: 'money' as const, 8: 'money' as const, 9: 'money' as const, 10: 'money' as const, 11: 'money' as const, 12: 'money' as const, 13: 'money' as const, 14: 'money' as const, 15: 'money' as const, 16: 'money' as const },
  };
}

export function payablesTable(rows: SupplierBalance[]): ReportTable {
  return {
    title: 'Supplier payables',
    columns: [{ label: 'Supplier' }, { label: 'GSTIN' }, { label: 'Bills', align: 'right' }, { label: 'Purchased', align: 'right' }, { label: 'Paid', align: 'right' }, { label: 'Returned', align: 'right' }, { label: 'You owe', align: 'right' }],
    rows: rows.map((r) => [r.name, r.gstin ?? '', String(r.billCount), n(r.purchasedPaise), n(r.paidPaise), n(r.returnedPaise), n(r.outstandingPaise)]),
    totalsRow: ['Total', '', '', n(rows.reduce((a, r) => a + r.purchasedPaise, 0)), n(rows.reduce((a, r) => a + r.paidPaise, 0)), n(rows.reduce((a, r) => a + r.returnedPaise, 0)), n(rows.reduce((a, r) => a + r.outstandingPaise, 0))],
  };
}

export function gstSummaryTable(g: GstPosition): ReportTable {
  const line = (label: string, h: { cgstPaise: number; sgstPaise: number; igstPaise: number; totalPaise: number }) => [label, n(h.cgstPaise), n(h.sgstPaise), n(h.igstPaise), n(h.totalPaise)];
  return {
    title: 'Indicative GST Summary – Verify before filing',
    subtitle: `${dmy(g.range.from)} to ${dmy(g.range.to)}`,
    columns: [{ label: '' }, { label: 'CGST', align: 'right' }, { label: 'SGST', align: 'right' }, { label: 'IGST', align: 'right' }, { label: 'Total', align: 'right' }],
    rows: [
      line('Output tax (sales)', g.output),
      line('Input tax – eligible', g.input.eligible),
      line('Input tax – ineligible', g.input.ineligible),
      line('Input tax – pending verification', g.input.pending),
      line('Input tax – not applicable', g.input.not_applicable),
      ['Less: ITC reversed on purchase returns', '', '', '', n(g.returns.itcReversalPaise)],
    ],
    totalsRow: [g.netPositionPaise >= 0 ? 'Indicative tax payable' : 'Indicative excess credit', '', '', '', n(Math.abs(g.netPositionPaise))],
    notes: [GST_DISCLAIMER, 'Only ITC marked Eligible is netted against output tax. Expenses are not treated as ITC.'],
  };
}
