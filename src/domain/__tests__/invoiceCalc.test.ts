import { calculateInvoice, computePaymentStatus } from '../invoiceCalc';
import { formatINR, parseQtyToMilli, parseRupeesToPaise, roundDiv, formatIndianNumber } from '../money';
import { determineSupplyType, splitGstRate, validateGstin } from '../gst';
import { amountInWords } from '../amountInWords';
import { DEFAULT_NUMBER_FORMAT, financialYearOf, formatInvoiceNumber, validateInvoiceNumberFormat } from '../invoiceNumber';

const line = (qty: number, rupees: number, gstPct: number) => ({
  quantityMilli: qty * 1000,
  ratePaise: rupees * 100,
  gstRateBp: gstPct * 100,
});

describe('money', () => {
  it('parses decimals without float error', () => {
    expect(parseRupeesToPaise('0.1')).toBe(10);
    expect(parseRupeesToPaise('1,234.567')).toBe(123457);
    expect(parseQtyToMilli('12.5')).toBe(12500);
    expect(parseRupeesToPaise('abc')).toBeNull();
  });
  it('rounds half away from zero', () => {
    expect(roundDiv(5, 2)).toBe(3);
    expect(roundDiv(-5, 2)).toBe(-3);
    expect(roundDiv(4, 3)).toBe(1);
  });
  it('formats with Indian grouping', () => {
    expect(formatIndianNumber(123456789)).toBe('12,34,567.89');
    expect(formatINR(500, false)).toBe('₹5');
    expect(formatIndianNumber(-100000)).toBe('-1,000.00');
  });
});

describe('calculateInvoice', () => {
  it('computes per-line taxes with different GST rates (intra-state)', () => {
    const r = calculateInvoice({
      supply: 'intra',
      lines: [line(1000, 5, 5), line(200, 35, 18)],
    });
    // 5000 @5% => 125 + 125 ; 7000 @18% => 630 + 630
    expect(r.lines[0]).toMatchObject({ taxablePaise: 500000, cgstPaise: 12500, sgstPaise: 12500, igstPaise: 0 });
    expect(r.lines[1]).toMatchObject({ taxablePaise: 700000, cgstPaise: 63000, sgstPaise: 63000 });
    expect(r.totals.taxablePaise).toBe(1200000);
    expect(r.totals.totalTaxPaise).toBe(12500 * 2 + 63000 * 2);
    expect(r.totals.grandTotalPaise).toBe(1200000 + 151000);
    expect(r.taxSummary.map((s) => s.gstRateBp)).toEqual([500, 1800]);
  });

  it('uses IGST only for inter-state', () => {
    const r = calculateInvoice({ supply: 'inter', lines: [line(1000, 5, 5)] });
    expect(r.lines[0]).toMatchObject({ cgstPaise: 0, sgstPaise: 0, igstPaise: 25000 });
  });

  it('handles exempt and zero-rated lines', () => {
    const r = calculateInvoice({
      supply: 'intra',
      lines: [
        { ...line(10, 100, 18), taxCategory: 'exempt' },
        { ...line(10, 100, 18), taxCategory: 'zero_rated' },
      ],
    });
    expect(r.totals.totalTaxPaise).toBe(0);
    expect(r.totals.grandTotalPaise).toBe(200000);
  });

  it('handles decimal quantities and rounds tax to the paisa', () => {
    const r = calculateInvoice({
      supply: 'intra',
      lines: [{ quantityMilli: 12345, ratePaise: 1333, gstRateBp: 1800 }],
    });
    // 12.345 * 13.33 = 164.56 (164.55885 -> 16456 paise)
    expect(r.lines[0]!.taxablePaise).toBe(16456);
    expect(r.lines[0]!.cgstPaise).toBe(1481); // 16456*9% = 1481.04
    expect(r.lines[0]!.totalPaise).toBe(16456 + 1481 * 2);
  });

  it('allocates discount pro-rata and sums exactly', () => {
    const r = calculateInvoice({
      supply: 'intra',
      discountPaise: 10001,
      lines: [line(1, 100, 5), line(1, 100, 5), line(1, 100, 5)],
    });
    expect(r.lines.reduce((a, l) => a + l.discountPaise, 0)).toBe(10001);
    expect(r.totals.taxablePaise).toBe(30000 - 10001);
  });

  it('applies other charges and round-off to the grand total', () => {
    const r = calculateInvoice({
      supply: 'intra',
      otherChargesPaise: 5000,
      lines: [{ quantityMilli: 1000, ratePaise: 1033, gstRateBp: 500 }],
    });
    // taxable 1033, cgst 26 (25.825), sgst 26 => 1085 + 5000 = 6085 -> 6100
    expect(r.totals.roundOffPaise).toBe(15);
    expect(r.totals.grandTotalPaise).toBe(6100);
    const r2 = calculateInvoice({ supply: 'intra', roundToRupee: false, lines: [line(1, 1, 5)] });
    expect(r2.totals.roundOffPaise).toBe(0);
  });

  it('rejects invalid input', () => {
    expect(() => calculateInvoice({ supply: 'intra', lines: [line(1, 1, 5)], discountPaise: 99999 })).toThrow();
    expect(() => calculateInvoice({ supply: 'intra', lines: [line(-1, 1, 5)] })).toThrow();
  });

  it('is exact for classic float traps', () => {
    const r = calculateInvoice({ supply: 'intra', roundToRupee: false, lines: [{ quantityMilli: 3000, ratePaise: 10, gstRateBp: 0 }] });
    expect(r.totals.grandTotalPaise).toBe(30); // 3 * 0.10 = 0.30 exactly
  });
});

describe('payments', () => {
  it('derives outstanding and status without touching totals', () => {
    expect(computePaymentStatus(100000, 0, null)).toEqual({ outstandingPaise: 100000, status: 'unpaid' });
    expect(computePaymentStatus(100000, 40000, null).status).toBe('partial');
    expect(computePaymentStatus(100000, 100000, null).status).toBe('paid');
    expect(computePaymentStatus(100000, 40000, '2026-01-01', '2026-02-01').status).toBe('overdue');
    expect(computePaymentStatus(100000, 100000, '2026-01-01', '2026-02-01').status).toBe('paid');
  });
});

describe('gst helpers', () => {
  it('decides supply type', () => {
    expect(determineSupplyType('08', '08')).toBe('intra');
    expect(determineSupplyType('08', '09')).toBe('inter');
    expect(determineSupplyType('08', '')).toBe('intra');
  });
  it('never mixes CGST/SGST with IGST', () => {
    expect(splitGstRate(1800, 'intra')).toEqual({ cgstBp: 900, sgstBp: 900, igstBp: 0 });
    expect(splitGstRate(1800, 'inter')).toEqual({ cgstBp: 0, sgstBp: 0, igstBp: 1800 });
    expect(splitGstRate(250, 'intra')).toEqual({ cgstBp: 125, sgstBp: 125, igstBp: 0 });
  });
  it('validates the company GSTIN including checksum', () => {
    expect(validateGstin('08BQXPS5785C1ZY').valid).toBe(true);
    expect(validateGstin('08BQXPS5785C1ZX').valid).toBe(false);
    expect(validateGstin('99BQXPS5785C1ZY').valid).toBe(false);
    expect(validateGstin('abc').valid).toBe(false);
  });
});

describe('amountInWords', () => {
  it('uses the Indian numbering system', () => {
    expect(amountInWords(0)).toBe('Rupees Zero Only');
    expect(amountInWords(2512500)).toBe('Rupees Twenty Five Thousand One Hundred Twenty Five Only');
    expect(amountInWords(12345678900)).toBe('Rupees Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine Only');
    expect(amountInWords(10050)).toBe('Rupees One Hundred and Fifty Paise Only');
  });
});

describe('invoice numbering', () => {
  it('derives the Indian financial year', () => {
    expect(financialYearOf('2026-03-31')).toBe('2025-26');
    expect(financialYearOf('2026-04-01')).toBe('2026-27');
    expect(financialYearOf('2026-12-20')).toBe('2026-27');
  });
  it('defaults to plain numbers and still supports prefix, year and series formats', () => {
    expect(formatInvoiceNumber(DEFAULT_NUMBER_FORMAT, '2026-27', 7)).toBe('7');
    const legacy = { prefix: 'SSFA', format: '{PREFIX}/{FYS}/{SEQ}', seqPadding: 4 };
    const n = formatInvoiceNumber(legacy, '2026-27', 7);
    expect(n).toBe('SSFA/26-27/0007');
    expect(validateInvoiceNumberFormat(n)).toBeNull();
    expect(validateInvoiceNumberFormat('X'.repeat(17))).not.toBeNull();
    expect(formatInvoiceNumber({ ...legacy, format: '{PREFIX}{DEV}/{SEQ}' }, '2026-27', 3, 'B')).toBe('SSFAB/0003');
  });
});
