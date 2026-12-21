import { formToInput, fullToForm, liveCalc, previewFull } from '../invoiceForm';
import { invoiceFormSchema, type InvoiceFormValues } from '@/validation/schemas';
import { buildInvoiceBody } from '@/export/invoiceHtml';

const form = (over: Partial<InvoiceFormValues> = {}): InvoiceFormValues => ({
  customerId: null, buyerName: 'ABC', buyerAddress: '', buyerIdType: 'none', buyerIdNumber: '', buyerState: '', buyerStateCode: '08', buyerPhone: '', buyerEmail: '', buyerPinCode: '',
  invoiceDate: '2026-06-10', dueDate: '', paymentType: 'cash', challanNo: '', ewayBillNo: '', reverseCharge: false, discount: '', otherCharges: '', otherChargesLabel: '', notes: '',
  items: [
    { key: 'new-1', productId: null, name: 'Bricks', description: '', hsn: '6815', uom: 'Pcs', quantity: '1000', rate: '5', tax_category: 'taxable', gst_rate: '5' },
    { key: 'new-2', productId: null, name: 'CLC', description: '', hsn: '6810', uom: 'Pcs', quantity: '200', rate: '35.50', tax_category: 'taxable', gst_rate: '18' },
  ], ...over,
});

describe('invoice form', () => {
  it('validates and converts strings to paise/milli/bp without float error', () => {
    const v = invoiceFormSchema.parse(form());
    const input = formToInput(v, 'co');
    expect(input.items[1]).toMatchObject({ quantityMilli: 200000, ratePaise: 3550, gstRateBp: 1800 });
    expect(input.items[0]!.id).toBeUndefined(); // new rows get fresh ids
  });

  it('rejects bad GSTIN, empty items, bad quantity and due date before invoice date', () => {
    const r = invoiceFormSchema.safeParse(form({ buyerIdType: 'gstin', buyerIdNumber: '08BQXPS5785C1ZX', dueDate: '2026-06-01', items: [] }));
    expect(r.success).toBe(false);
    const msgs = r.success ? [] : r.error.issues.map((i) => i.message);
    expect(msgs.join('|')).toMatch(/checksum/);
    expect(msgs.join('|')).toMatch(/at least one item/);
    expect(msgs.join('|')).toMatch(/Due date/);
    expect(invoiceFormSchema.safeParse(form({ items: [{ ...form().items[0]!, quantity: '0' }] })).success).toBe(false);
  });

  it('does not force GSTIN for unregistered buyers', () => {
    expect(invoiceFormSchema.safeParse(form({ buyerIdType: 'none', buyerIdNumber: '' })).success).toBe(true);
  });

  it('live-calculates totals and switches to IGST for another state', () => {
    const v = form();
    const intra = liveCalc(v.items, '', '', '08', '08', '');
    expect(intra.totals.taxablePaise).toBe(500000 + 710000);
    expect(intra.totals.igstPaise).toBe(0);
    const inter = liveCalc(v.items, '', '', '08', '09', '');
    expect(inter.supply).toBe('inter');
    expect(inter.totals.cgstPaise).toBe(0);
    expect(inter.totals.igstPaise).toBe(25000 + 127800);
    expect(liveCalc([{ ...v.items[0]!, quantity: 'abc' }], '', '', '08', '08', '').totals.grandTotalPaise).toBe(0);
    expect(liveCalc(v.items, '9999999', '', '08', '08', '').warnings.join()).toMatch(/Discount/);
    expect(liveCalc(v.items, '', '', '08', '', '').warnings.join()).toMatch(/state is not set/);
  });

  it('builds a preview that renders exactly like the PDF and round-trips to the form', () => {
    const v = invoiceFormSchema.parse(form({ discount: '100', otherCharges: '50', otherChargesLabel: 'Freight' }));
    const input = formToInput(v, 'co');
    const full = previewFull(input, { name: 'Shree Sai Fly Ash Industries', gstin: '08BQXPS5785C1ZY', state_code: '08', bank_ifsc: 'BKID0006667' }, 'SSFA/26-27/0007');
    const html = buildInvoiceBody(full, 'original');
    expect(html).toContain('SSFA/26-27/0007');
    expect(html).toContain('BKID0006667');
    expect(html).toContain('Freight');
    expect(html).toContain('Less : Discount');
    const back = fullToForm({ ...full, items: full.items.map((it, n) => ({ ...it, id: `id${n}`, product_id: null, gst_rate_bp: n ? 1800 : 500, tax_category: 'taxable' })) });
    expect(back.items[1]).toMatchObject({ quantity: '200', rate: '35.50', gst_rate: '18' });
    expect(back.discount).toBe('100.00');
  });
});

describe('IGST option and manual CGST/SGST on the form', () => {
  const line = (over = {}) => ({ key: 'new-1', productId: null, name: 'Bricks', description: '', hsn: '', uom: 'Pcs', quantity: '100', rate: '10', tax_category: 'taxable' as const, gst_rate: '18', cgst_rate: '', sgst_rate: '', ...over });

  it('IGST override beats a same-state buyer; auto follows the state', () => {
    expect(liveCalc([line()], '', '', '08', '08', '').supply).toBe('intra');
    expect(liveCalc([line()], '', '', '08', '08', '', 'inter')).toMatchObject({ supply: 'inter', totals: { igstPaise: 18_000, cgstPaise: 0 } });
    expect(liveCalc([line()], '', '', '08', '27', '', 'intra').supply).toBe('intra');
  });

  it('manual CGST/SGST rates change the split live and print their real rates on the PDF', () => {
    const calc = liveCalc([line({ cgst_rate: '6', sgst_rate: '3' })], '', '', '08', '08', '');
    expect(calc.totals).toMatchObject({ cgstPaise: 6_000, sgstPaise: 3_000 });
    const input = formToInput({ ...form(), items: [line({ cgst_rate: '6', sgst_rate: '3' })] }, 'co');
    const html = buildInvoiceBody(previewFull(input, { state_code: '08', name: 'Co' }, 'INV/1'), 'original');
    expect(html).toContain('CGST @ 6%');
    expect(html).toContain('SGST @ 3%');
  });
});
