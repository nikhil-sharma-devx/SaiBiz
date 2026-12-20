import { PAGE_CSS, esc, wrapDocument } from './invoiceHtml';

/** Generic tabular PDF (reports, customer statements, expense reports). */
export interface ReportTable {
  title: string;
  subtitle?: string;
  company?: { name?: string; gstin?: string; address?: string };
  columns: { label: string; align?: 'left' | 'right' | 'center'; width?: string }[];
  rows: string[][];
  totalsRow?: string[];
  notes?: string[];
}

const CSS = `
  .rep { font-family: Arial, Helvetica, sans-serif; font-size: 9.5pt; padding: 4mm; }
  .rep h1 { font-size: 15pt; margin: 0 0 2px; color: #2a1f6b; }
  .rep h2 { font-size: 10pt; margin: 0 0 8px; color: #555; font-weight: 400; }
  .rep .co { font-weight: 700; font-size: 11pt; } .rep .co span { font-weight: 400; color: #444; font-size: 9pt; }
  .rep table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  .rep thead { display: table-header-group; }
  .rep th { background: #2a1f6b; color: #fff; padding: 5px 4px; font-size: 8.5pt; text-align: left; }
  .rep td { padding: 4px; border-bottom: 1px solid #ddd; vertical-align: top; }
  .rep tr { page-break-inside: avoid; }
  .rep tr.tot td { font-weight: 700; border-top: 2px solid #2a1f6b; background: #f3f1fb; }
  .rep .note { margin-top: 8px; font-size: 8.5pt; color: #555; }
`;

export function buildReportHtml(t: ReportTable): string {
  const al = (c: { align?: string }) => `text-align:${c.align ?? 'left'}`;
  const head = t.columns.map((c) => `<th style="${al(c)};${c.width ? `width:${c.width}` : ''}">${esc(c.label)}</th>`).join('');
  const body = t.rows.map((r) => `<tr>${r.map((v, i) => `<td style="${al(t.columns[i]!)}">${esc(v)}</td>`).join('')}</tr>`).join('');
  const tot = t.totalsRow ? `<tr class="tot">${t.totalsRow.map((v, i) => `<td style="${al(t.columns[i]!)}">${esc(v)}</td>`).join('')}</tr>` : '';
  const co = t.company?.name ? `<div class="co">${esc(t.company.name)} <span>${esc(t.company.gstin ? `GSTIN ${t.company.gstin}` : '')} ${esc(t.company.address ?? '')}</span></div>` : '';
  const html = `<div class="rep">${co}<h1>${esc(t.title)}</h1>${t.subtitle ? `<h2>${esc(t.subtitle)}</h2>` : ''}
    <table><thead><tr>${head}</tr></thead><tbody>${body}${tot}</tbody></table>
    ${(t.notes ?? []).map((n) => `<div class="note">${esc(n)}</div>`).join('')}</div>`;
  return wrapDocument([html], t.title).replace(PAGE_CSS, () => `${PAGE_CSS}${CSS}`);
}
