/**
 * Plain-language explanations shown behind the little "i" icons.
 * Keep them short, concrete and free of jargon; `example` is always illustrative.
 */
export interface HelpTopic {
  title: string;
  what: string;
  why: string;
  where?: string;
  required: 'Required' | 'Optional' | 'Required for GST invoices';
  example?: string;
}

export const HELP = {
  invoiceNumber: {
    title: 'Invoice number',
    what: 'The number printed on your invoice so you and your customer can refer to it.',
    why: 'GST rules need every invoice to carry a unique number. It is suggested automatically from your last invoice.',
    where: 'Nothing to look up: the app suggests the next one. You can type a different number before issuing.',
    required: 'Required',
    example: 'Last invoice 10, so the next suggestion is 11. If you type 15, the one after that is suggested as 16.',
  },
  startingNumber: {
    title: 'Starting number',
    what: 'The number your first invoice gets.',
    why: 'Useful if you already issued invoices on paper or in another system and want to carry on from there.',
    required: 'Optional',
    example: 'Entering 101 means your first invoice in SaiBiz is 101.',
  },
  prefix: {
    title: 'Prefix',
    what: 'Letters placed in front of every number.',
    why: 'Only if you want numbers like SSFA-1. Plain numbers are perfectly valid.',
    required: 'Optional',
    example: 'Prefix "SS-" gives SS-1, SS-2, SS-3.',
  },
  fyReset: {
    title: 'Restart every financial year',
    what: 'Starts again from the starting number on 1 April each year.',
    why: 'Some businesses prefer a fresh series each year. The year is then shown in the number so two years never share the same number.',
    required: 'Optional',
    example: 'With restart on: 26-27/1, 26-27/2 ... then 27-28/1 from April 2027.',
  },
  deviceSeries: {
    title: 'Phone series letter',
    what: 'A letter that is added to the numbers issued on this phone.',
    why: 'If two phones create invoices while offline, they cannot know about each other. Different letters keep their numbers from ever clashing.',
    required: 'Optional',
    example: 'Phone A issues A1, A2; phone B issues B1, B2.',
  },
  gstin: {
    title: 'GSTIN',
    what: 'The 15-character GST identification number of a business.',
    why: 'It identifies the business on GST invoices and decides which GST applies (same state or another state).',
    where: 'On the GST registration certificate, or printed at the top of the supplier\'s invoice.',
    required: 'Required for GST invoices',
    example: '08ABCDE1234F1Z5',
  },
  hsn: {
    title: 'HSN / SAC code',
    what: 'A standard code that classifies goods (HSN) or services (SAC) for GST.',
    why: 'It helps decide the GST rate and must appear on GST invoices and returns.',
    where: 'Your supplier\'s invoice, product tax documents, or your accountant.',
    required: 'Optional',
    example: 'Fly ash bricks are commonly shown under 6815. Confirm with your accountant.',
  },
  taxableAmount: {
    title: 'Taxable amount',
    what: 'The value of the goods before GST is added.',
    why: 'GST is calculated on this amount.',
    required: 'Required',
    example: '100 bags at ₹350 each: taxable amount ₹35,000 (before any discount).',
  },
  itc: {
    title: 'Input Tax Credit (ITC)',
    what: 'GST you paid on business purchases that may be used to reduce the GST you owe on your sales, subject to GST rules.',
    why: 'It avoids paying tax twice on the same goods.',
    where: 'The GST charged on your supplier\'s bill. Your accountant confirms what is claimable.',
    required: 'Optional',
    example: 'Recording GST on a purchase does not automatically make it claimable. Check eligibility and the supplier\'s invoice with your accountant.',
  },
  ifsc: {
    title: 'IFSC code',
    what: 'An 11-character code that identifies a bank branch.',
    why: 'Used for electronic bank transfers such as NEFT and RTGS.',
    where: 'On a cheque, passbook or bank statement.',
    required: 'Optional',
    example: 'BKID0006667',
  },
} satisfies Record<string, HelpTopic>;

export type HelpKey = keyof typeof HELP;
