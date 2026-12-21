import type { Paise } from './money';

/**
 * GSTR-1 (outward supplies) for one month, in the shape of the GST offline tool's JSON.
 * GSTN has not published an official schema, so field names follow the community specification of the offline tool's file
 * (https://gist.github.com/the-solipsist/d60d4ec9dea279406916b604555ac21e). Always run the file through the offline tool or the
 * portal's own upload check, and have your accountant review it before filing.
 *
 * Sections produced: b2b (Table 4), b2cl (5), b2cs (7), nil (8), hsn (12) and doc_issue (13).
 * Not produced: exports and SEZ (6), credit/debit notes (9), advances (11). Lines that belong there are listed as issues.
 */

export type TaxCategory = 'taxable' | 'zero_rated' | 'exempt';

export interface G1Item {
  hsn: string; name: string; uom: string; quantityMilli: number; taxCategory: TaxCategory;
  /** Total GST rate in basis points (cgst+sgst or igst), e.g. 500 = 5%. */
  rateBp: number; taxablePaise: Paise; cgstPaise: Paise; sgstPaise: Paise; igstPaise: Paise;
}
export interface G1Invoice {
  number: string; seq: number | null; series: string; date: string; status: 'issued' | 'cancelled';
  buyerGstin: string | null; buyerName: string; /** Place of supply: 2-digit state code. */ pos: string | null;
  supply: 'intra' | 'inter'; reverseCharge: boolean; grandPaise: Paise; items: G1Item[];
}
export interface G1Input { gstin: string; stateCode: string; year: number; month: number; invoices: G1Invoice[] }

export interface G1Issue { severity: 'error' | 'warning'; invoice?: string; message: string }

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const INUM_RE = /^[A-Za-z0-9/-]{1,16}$/;
const STANDARD_RATES_BP = [0, 10, 25, 100, 150, 300, 500, 750, 1200, 1800, 2800, 4000];
/** Interstate supplies to unregistered buyers above this invoice value go to B2CL (Table 5): ₹1 lakh from August 2024, ₹2.5 lakh before. */
export const b2clLimitPaise = (year: number, month: number): Paise => (year * 100 + month >= 202408 ? 10_000_000 : 25_000_000);

const r2 = (paise: Paise) => paise / 100;
const rate = (bp: number) => bp / 100;
export const fpOf = (year: number, month: number) => `${String(month).padStart(2, '0')}${year}`;
export const idt = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;

/** Official unit quantity codes; anything unrecognised becomes OTH. */
export function uqcOf(uom: string): string {
  const u = uom.trim().toLowerCase().replace(/[.\s]+/g, '');
  const map: Record<string, string> = {
    pcs: 'PCS', pc: 'PCS', piece: 'PCS', pieces: 'PCS', brick: 'PCS', bricks: 'PCS', block: 'PCS', blocks: 'PCS', nos: 'NOS', no: 'NOS', number: 'NOS', numbers: 'NOS',
    kg: 'KGS', kgs: 'KGS', kilogram: 'KGS', kilograms: 'KGS', ton: 'TON', tons: 'TON', tonne: 'TON', tonnes: 'TON', mt: 'TON', bag: 'BAG', bags: 'BAG',
    cbm: 'CBM', cum: 'CBM', m3: 'CBM', sqm: 'SQM', m2: 'SQM', sqft: 'SQF', sqf: 'SQF', mtr: 'MTR', meter: 'MTR', metre: 'MTR', m: 'MTR', box: 'BOX', boxes: 'BOX',
    set: 'SET', sets: 'SET', ltr: 'LTR', litre: 'LTR', liter: 'LTR', l: 'LTR', qtl: 'QTL', quintal: 'QTL', unit: 'UNT', units: 'UNT', pair: 'PRS', pairs: 'PRS', dozen: 'DOZ', doz: 'DOZ',
  };
  return map[u] ?? 'OTH';
}

interface RateLine { rt: number; txval: Paise; iamt: Paise; camt: Paise; samt: Paise }
const sumBy = (items: G1Item[]): RateLine[] => {
  const m = new Map<number, RateLine>();
  for (const it of items) {
    const e = m.get(it.rateBp) ?? { rt: rate(it.rateBp), txval: 0, iamt: 0, camt: 0, samt: 0 };
    e.txval += it.taxablePaise; e.iamt += it.igstPaise; e.camt += it.cgstPaise; e.samt += it.sgstPaise; m.set(it.rateBp, e);
  }
  return [...m.entries()].sort(([a], [b]) => a - b).map(([, v]) => v);
};
const itm = (l: RateLine, num: number) => ({ num, itm_det: { rt: l.rt, txval: r2(l.txval), iamt: r2(l.iamt), camt: r2(l.camt), samt: r2(l.samt), csamt: 0 } });

export interface G1Result {
  json: Record<string, unknown>;
  issues: G1Issue[];
  counts: { b2b: number; b2cl: number; b2cs: number; hsn: number; issued: number; cancelled: number };
  totals: { taxablePaise: Paise; igstPaise: Paise; cgstPaise: Paise; sgstPaise: Paise };
  /** Flat rows for the accountant's Excel copy. */
  rows: {
    b2b: (string | number)[][]; b2cl: (string | number)[][]; b2cs: (string | number)[][]; nil: (string | number)[][]; hsn: (string | number)[][]; docs: (string | number)[][];
  };
}

export function buildGstr1(input: G1Input): G1Result {
  const issues: G1Issue[] = [];
  const err = (message: string, invoice?: string) => issues.push({ severity: 'error', message, invoice });
  const warn = (message: string, invoice?: string) => issues.push({ severity: 'warning', message, invoice });
  const limit = b2clLimitPaise(input.year, input.month);

  if (!GSTIN_RE.test(input.gstin)) err('Your business GSTIN is missing or not valid. Add it in Business profile.');

  const live = input.invoices.filter((i) => i.status === 'issued');
  const cancelled = input.invoices.filter((i) => i.status === 'cancelled');

  const b2b = new Map<string, unknown[]>();
  const b2cl = new Map<string, unknown[]>();
  const b2cs = new Map<string, { sply_ty: 'INTRA' | 'INTER'; pos: string; rt: number; typ: 'OE'; txval: Paise; iamt: Paise; camt: Paise; samt: Paise }>();
  const nil = new Map<string, { sply_ty: string; nil: Paise; expt: Paise }>();
  const hsnMap = { b2b: new Map<string, { hsn: string; desc: string; uqc: string; qty: number; rt: number; txval: Paise; iamt: Paise; camt: Paise; samt: Paise }>(), b2c: new Map<string, { hsn: string; desc: string; uqc: string; qty: number; rt: number; txval: Paise; iamt: Paise; camt: Paise; samt: Paise }>() };
  const rows: G1Result['rows'] = { b2b: [], b2cl: [], b2cs: [], nil: [], hsn: [], docs: [] };
  const totals = { taxablePaise: 0, igstPaise: 0, cgstPaise: 0, sgstPaise: 0 };
  const counts = { b2b: 0, b2cl: 0, b2cs: 0, hsn: 0, issued: live.length, cancelled: cancelled.length };

  for (const inv of live) {
    const n = inv.number;
    if (!INUM_RE.test(n)) err(`Invoice number "${n}" must be 16 characters or fewer, using only letters, numbers, "/" and "-".`, n);
    const registered = !!inv.buyerGstin;
    if (registered && !GSTIN_RE.test(inv.buyerGstin!)) err(`Buyer GSTIN "${inv.buyerGstin}" is not valid.`, n);
    const pos = inv.pos ?? (inv.buyerGstin && /^\d{2}/.test(inv.buyerGstin) ? inv.buyerGstin.slice(0, 2) : null);
    if (!pos && registered) err('Place of supply (buyer state) is missing.', n);
    if (!pos && !registered) warn(`No buyer state, so the sale is treated as made in your own state (${input.stateCode}).`, n);
    const place = pos ?? input.stateCode;
    const sply = inv.supply === 'inter' ? 'INTER' : 'INTRA';

    const taxableItems: G1Item[] = [];
    for (const it of inv.items) {
      if (it.taxCategory === 'zero_rated') { warn(`"${it.name}" is zero-rated (export / SEZ). File it under exports in the portal; it is left out of this file.`, n); continue; }
      if (!it.hsn?.trim()) err(`"${it.name}" has no HSN code.`, n);
      else if (it.hsn.trim().length < 6) warn(`"${it.name}" has a ${it.hsn.trim().length}-digit HSN. Businesses with turnover above ₹5 crore must use at least 6 digits.`, n);
      if (inv.supply === 'inter' && (it.cgstPaise > 0 || it.sgstPaise > 0)) err(`"${it.name}" has CGST/SGST but the sale is inter-state (IGST).`, n);
      if (inv.supply === 'intra' && it.igstPaise > 0) err(`"${it.name}" has IGST but the sale is intra-state (CGST + SGST).`, n);
      if (it.taxCategory === 'taxable' && !STANDARD_RATES_BP.includes(it.rateBp)) warn(`"${it.name}" uses a GST rate of ${rate(it.rateBp)}%, which is not a standard slab.`, n);
      if (it.taxCategory === 'exempt' || it.rateBp === 0) {
        const key = `${inv.supply === 'inter' ? 'INTR' : 'INTRA'}${registered ? 'B2B' : 'B2C'}`;
        const e = nil.get(key) ?? { sply_ty: key, nil: 0, expt: 0 };
        if (it.taxCategory === 'exempt') e.expt += it.taxablePaise; else e.nil += it.taxablePaise;
        nil.set(key, e);
      } else taxableItems.push(it);
      // HSN summary covers every supply, taxable, nil or exempt.
      const hs = registered ? hsnMap.b2b : hsnMap.b2c;
      const uqc = uqcOf(it.uom);
      const hk = `${it.hsn.trim()}|${uqc}|${it.rateBp}`;
      const h = hs.get(hk) ?? { hsn: it.hsn.trim(), desc: (it.name ?? '').trim().slice(0, 30), uqc, qty: 0, rt: rate(it.rateBp), txval: 0, iamt: 0, camt: 0, samt: 0 };
      h.qty += it.quantityMilli; h.txval += it.taxablePaise; h.iamt += it.igstPaise; h.camt += it.cgstPaise; h.samt += it.sgstPaise; hs.set(hk, h);
      totals.taxablePaise += it.taxablePaise; totals.igstPaise += it.igstPaise; totals.cgstPaise += it.cgstPaise; totals.sgstPaise += it.sgstPaise;
    }
    if (taxableItems.length === 0) continue;
    const lines = sumBy(taxableItems);

    if (registered) {
      const entry = { inum: n, idt: idt(inv.date), val: r2(inv.grandPaise), pos: place, rchrg: inv.reverseCharge ? 'Y' : 'N', inv_typ: 'R', itms: lines.map((l, k) => itm(l, k + 1)) };
      const list = b2b.get(inv.buyerGstin!) ?? []; list.push(entry); b2b.set(inv.buyerGstin!, list); counts.b2b++;
      for (const l of lines) rows.b2b.push([inv.buyerGstin!, inv.buyerName, n, idt(inv.date), r2(inv.grandPaise), place, inv.reverseCharge ? 'Y' : 'N', 'R', l.rt, r2(l.txval), r2(l.iamt), r2(l.camt), r2(l.samt), 0]);
    } else if (inv.supply === 'inter' && inv.grandPaise > limit) {
      const entry = { inum: n, idt: idt(inv.date), val: r2(inv.grandPaise), pos: place, rchrg: 'N', inv_typ: 'R', itms: lines.map((l, k) => itm(l, k + 1)) };
      const list = b2cl.get(place) ?? []; list.push(entry); b2cl.set(place, list); counts.b2cl++;
      for (const l of lines) rows.b2cl.push([place, n, idt(inv.date), r2(inv.grandPaise), l.rt, r2(l.txval), r2(l.iamt), 0]);
    } else {
      for (const l of lines) {
        const k = `${sply}|${place}|${l.rt}`;
        const e = b2cs.get(k) ?? { sply_ty: sply, pos: place, rt: l.rt, typ: 'OE', txval: 0, iamt: 0, camt: 0, samt: 0 };
        e.txval += l.txval; e.iamt += l.iamt; e.camt += l.camt; e.samt += l.samt; b2cs.set(k, e);
      }
    }
  }

  const b2csList = [...b2cs.values()].sort((a, b) => (a.pos + a.rt).localeCompare(b.pos + b.rt)).map((e) => ({ sply_ty: e.sply_ty, pos: e.pos, typ: e.typ, rt: e.rt, txval: r2(e.txval), iamt: r2(e.iamt), camt: r2(e.camt), samt: r2(e.samt), csamt: 0 }));
  counts.b2cs = b2csList.length;
  for (const e of b2csList) rows.b2cs.push([e.sply_ty, e.pos, e.rt, e.txval, e.iamt, e.camt, e.samt, 0]);

  const hsnList = (m: Map<string, { hsn: string; desc: string; uqc: string; qty: number; rt: number; txval: Paise; iamt: Paise; camt: Paise; samt: Paise }>) =>
    [...m.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rt - b.rt).map((h, k) => ({
      hsn_sc: h.hsn, num: k + 1, desc: h.desc, uqc: h.uqc, qty: h.hsn.startsWith('99') ? 0 : h.qty / 1000, rt: h.rt, txval: r2(h.txval), iamt: r2(h.iamt), camt: r2(h.camt), samt: r2(h.samt), csamt: 0,
    }));
  const hsnB2b = hsnList(hsnMap.b2b); const hsnB2c = hsnList(hsnMap.b2c);
  counts.hsn = hsnB2b.length + hsnB2c.length;
  for (const [kind, list] of [['B2B', hsnB2b], ['B2C', hsnB2c]] as const) for (const h of list) rows.hsn.push([kind, h.hsn_sc, h.desc, h.uqc, h.qty, h.rt, h.txval, h.iamt, h.camt, h.samt, 0]);

  const nilList = [...nil.values()].map((e) => ({ sply_ty: e.sply_ty, expt_amt: r2(e.expt), nil_amt: r2(e.nil), ngsup_amt: 0 }));
  for (const e of nilList) rows.nil.push([e.sply_ty, e.nil_amt, e.expt_amt, 0]);

  // Documents issued: each unbroken run of numbers in a series is one line. Cancelled numbers count as issued and cancelled.
  const docs: { from: string; to: string; totnum: number; cancel: number }[] = [];
  const bySeries = new Map<string, G1Invoice[]>();
  for (const i of input.invoices) bySeries.set(i.series, [...(bySeries.get(i.series) ?? []), i]);
  for (const list of bySeries.values()) {
    const sorted = [...list].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0) || a.number.localeCompare(b.number));
    let run: G1Invoice[] = [];
    const flush = () => { if (run.length) docs.push({ from: run[0]!.number, to: run[run.length - 1]!.number, totnum: run.length, cancel: run.filter((x) => x.status === 'cancelled').length }); run = []; };
    for (const i of sorted) {
      const prev = run[run.length - 1];
      if (prev && (prev.seq === null || i.seq === null || i.seq !== prev.seq + 1)) flush();
      run.push(i);
    }
    flush();
  }
  const docList = docs.map((d, k) => ({ num: k + 1, from: d.from, to: d.to, totnum: d.totnum, cancel: d.cancel, net_issue: d.totnum - d.cancel }));
  for (const d of docList) rows.docs.push(['Invoices for outward supply', d.num, d.from, d.to, d.totnum, d.cancel, d.net_issue]);
  if (docs.length > 1) warn(`Invoice numbers are not continuous this month (${docs.length} separate ranges). Check no invoice is missing from the books.`);

  const json: Record<string, unknown> = { gstin: input.gstin, fp: fpOf(input.year, input.month) };
  if (b2b.size) json.b2b = [...b2b.entries()].map(([ctin, inv]) => ({ ctin, inv }));
  if (b2cl.size) json.b2cl = [...b2cl.entries()].map(([pos, inv]) => ({ pos, inv }));
  if (b2csList.length) json.b2cs = b2csList;
  if (nilList.length) json.nil = { inv: nilList };
  json.hsn = { hsn_b2b: hsnB2b, ...(hsnB2c.length ? { hsn_b2c: hsnB2c } : {}) };
  json.doc_issue = { doc_det: [{ doc_num: 1, docs: docList }] };

  if (live.length === 0) warn('There are no issued invoices in this month.');
  return { json, issues, counts, totals, rows };
}
