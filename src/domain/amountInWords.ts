const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven',
  'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} Hundred`);
    n %= 100;
  }
  if (n >= 20) {
    parts.push(TENS[Math.floor(n / 10)]! + (n % 10 ? ` ${ONES[n % 10]}` : ''));
  } else if (n > 0) parts.push(ONES[n]!);
  return parts.join(' ');
}

function integerInWords(n: number): string {
  if (n === 0) return 'Zero';
  const units: [number, string][] = [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand']];
  const out: string[] = [];
  for (const [value, name] of units) {
    if (n >= value) {
      out.push(`${integerInWords(Math.floor(n / value))} ${name}`);
      n %= value;
    }
  }
  if (n > 0) out.push(below1000(n));
  return out.join(' ');
}

/** 2512550 paise -> "Rupees Twenty Five Thousand One Hundred Twenty Five and Fifty Paise Only" */
export function amountInWords(paise: number): string {
  if (!Number.isInteger(paise) || paise < 0) throw new Error('Amount must be a non-negative integer paise');
  const rupees = Math.floor(paise / 100);
  const ps = paise % 100;
  let s = `Rupees ${integerInWords(rupees)}`;
  if (ps > 0) s += ` and ${integerInWords(ps)} Paise`;
  return `${s} Only`;
}
