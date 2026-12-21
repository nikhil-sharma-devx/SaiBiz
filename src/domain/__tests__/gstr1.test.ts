import { buildGstr1, b2clLimitPaise, uqcOf, fpOf, type G1Invoice, type G1Item } from '../gstr1';

const item = (o: Partial<G1Item> = {}): G1Item => ({ hsn: '68101190', name: 'Fly ash bricks', uom: 'Nos', quantityMilli: 1_000_000, taxCategory: 'taxable', rateBp: 500, taxablePaise: 1_000_000, cgstPaise: 25_000, sgstPaise: 25_000, igstPaise: 0, ...o });
const inter = (o: Partial<G1Item> = {}) => item({ cgstPaise: 0, sgstPaise: 0, igstPaise: 50_000, ...o });
const inv = (o: Partial<G1Invoice> = {}): G1Invoice => ({ number: 'SSF/001', seq: 1, series: 'SSF', date: '2026-12-05', status: 'issued', buyerGstin: null, buyerName: 'Cash', pos: '27', supply: 'intra', reverseCharge: false, grandPaise: 1_050_000, items: [item()], ...o });
const base = { gstin: '27AAAAA0000A1Z5', stateCode: '27', year: 2026, month: 12 };
const G = '27BBBBB1111B1Z6';

describe('GSTR-1 builder', () => {
  it('puts a registered buyer in b2b with rupee amounts and dd-mm-yyyy dates', () => {
    const r = buildGstr1({ ...base, invoices: [inv({ buyerGstin: G, buyerName: 'ABC' })] });
    expect(r.json.fp).toBe('122026');
    expect(r.json.b2b).toEqual([{ ctin: G, inv: [{ inum: 'SSF/001', idt: '05-12-2026', val: 10500, pos: '27', rchrg: 'N', inv_typ: 'R', itms: [{ num: 1, itm_det: { rt: 5, txval: 10000, iamt: 0, camt: 250, samt: 250, csamt: 0 } }] }] }]);
    expect(r.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });
  it('groups small unregistered sales (b2cs) by supply type, state and rate', () => {
    const r = buildGstr1({ ...base, invoices: [inv(), inv({ number: 'SSF/002', seq: 2 }), inv({ number: 'SSF/003', seq: 3, supply: 'inter', pos: '08', grandPaise: 1_050_000, items: [inter()] })] });
    expect(r.json.b2cs).toEqual([
      { sply_ty: 'INTER', pos: '08', typ: 'OE', rt: 5, txval: 10000, iamt: 500, camt: 0, samt: 0, csamt: 0 },
      { sply_ty: 'INTRA', pos: '27', typ: 'OE', rt: 5, txval: 20000, iamt: 0, camt: 500, samt: 500, csamt: 0 },
    ]);
  });
  it('sends large inter-state unregistered invoices to b2cl, using the limit for the period', () => {
    expect(b2clLimitPaise(2024, 7)).toBe(25_000_000);
    expect(b2clLimitPaise(2024, 8)).toBe(10_000_000);
    const big = inv({ supply: 'inter', pos: '08', grandPaise: 10_500_000, items: [inter({ taxablePaise: 10_000_000, igstPaise: 500_000 })] });
    const r = buildGstr1({ ...base, invoices: [big] });
    expect(r.counts).toMatchObject({ b2cl: 1, b2cs: 0, b2b: 0 });
    expect((r.json.b2cl as { pos: string }[])[0]!.pos).toBe('08');
    const exactly = inv({ supply: 'inter', pos: '08', grandPaise: 10_000_000, items: [inter()] });
    expect(buildGstr1({ ...base, invoices: [exactly] }).counts.b2cl).toBe(0);
  });
  it('reports exempt and nil-rated supplies in nil and keeps them out of the tax sections', () => {
    const r = buildGstr1({ ...base, invoices: [inv({ items: [item({ taxCategory: 'exempt', rateBp: 0, cgstPaise: 0, sgstPaise: 0 })] })] });
    expect(r.json.nil).toEqual({ inv: [{ sply_ty: 'INTRAB2C', expt_amt: 10000, nil_amt: 0, ngsup_amt: 0 }] });
    expect(r.json.b2cs).toBeUndefined();
  });
  it('builds the HSN summary with quantities in units, and codes unknown units as OTH', () => {
    const r = buildGstr1({ ...base, invoices: [inv({ items: [item({ quantityMilli: 2_500_000 }), item({ quantityMilli: 500_000, uom: 'wagon' })] })] });
    const h = (r.json.hsn as { hsn_b2c: { qty: number; uqc: string }[] }).hsn_b2c;
    expect(h.map((x) => [x.uqc, x.qty])).toEqual([['NOS', 2500], ['OTH', 500]]);
    expect(uqcOf('Bricks')).toBe('PCS');
    expect(uqcOf('Ton')).toBe('TON');
  });
  it('lists number ranges, cancelled invoices and gaps in documents issued', () => {
    const list = [inv(), inv({ number: 'SSF/002', seq: 2, status: 'cancelled' }), inv({ number: 'SSF/003', seq: 3 }), inv({ number: 'SSF/005', seq: 5 })];
    const r = buildGstr1({ ...base, invoices: list });
    expect((r.json.doc_issue as { doc_det: { docs: unknown[] }[] }).doc_det[0]!.docs).toEqual([
      { num: 1, from: 'SSF/001', to: 'SSF/003', totnum: 3, cancel: 1, net_issue: 2 },
      { num: 2, from: 'SSF/005', to: 'SSF/005', totnum: 1, cancel: 0, net_issue: 1 },
    ]);
    expect(r.issues.some((i) => /not continuous/.test(i.message))).toBe(true);
    expect(r.counts).toMatchObject({ issued: 3, cancelled: 1 });
  });
  it('flags data the portal would reject', () => {
    const r = buildGstr1({ gstin: '', stateCode: '27', year: 2026, month: 12, invoices: [
      inv({ number: 'THIS-NUMBER-IS-WAY-TOO-LONG', buyerGstin: 'BAD' }),
      inv({ number: 'A2', seq: 2, items: [item({ hsn: '' })] }),
      inv({ number: 'A3', seq: 3, items: [item({ igstPaise: 1000 })] }),
    ] });
    const msgs = r.issues.filter((i) => i.severity === 'error').map((i) => i.message).join('|');
    expect(msgs).toMatch(/business GSTIN/);
    expect(msgs).toMatch(/16 characters/);
    expect(msgs).toMatch(/Buyer GSTIN "BAD"/);
    expect(msgs).toMatch(/no HSN/);
    expect(msgs).toMatch(/has IGST/);
  });
  it('leaves zero-rated lines out with a warning, and fpOf pads the month', () => {
    const r = buildGstr1({ ...base, invoices: [inv({ items: [item({ taxCategory: 'zero_rated' })] })] });
    expect(r.issues.some((i) => /zero-rated/.test(i.message))).toBe(true);
    expect(r.json.b2cs).toBeUndefined();
    expect(fpOf(2026, 3)).toBe('032026');
  });
});
