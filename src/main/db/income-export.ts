// Gelir listesi dışa aktarma: Excel (.xlsx) ve PDF (yazdırılabilir HTML).
import ExcelJS from 'exceljs';
import type { Income } from '../../shared/types';
import { formatDate } from '../../shared/dates';
import { formatMoney } from '../../shared/money';
import { paymentLabel } from '../../shared/catalog';

export interface IncomeExportData {
  incomes: Income[];
  totalKurus: number;
  /** Başlık altındaki açıklama (dönem, filtre) */
  title: string;
  companyName: string;
  currencySymbol: string;
  generatedAt: Date;
}

const source = (i: Income) => i.companyName ?? i.source;

export async function buildIncomeXlsx(d: IncomeExportData): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Puanto';
  const ws = wb.addWorksheet('Gelirler', {
    pageSetup: { orientation: 'portrait', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  const head = ['Sıra', 'Tarih', 'Nereden geldi', 'Ödeme şekli', 'Açıklama', `Tutar (${d.currencySymbol})`];
  ws.mergeCells(1, 1, 1, head.length);
  ws.getCell(1, 1).value = 'GELİRLER';
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, head.length);
  ws.getCell(2, 1).value = `${d.companyName}   ·   ${d.title}`;
  ws.getCell(2, 1).font = { size: 10, color: { argb: 'FF475569' } };
  const thin = { style: 'thin' as const, color: { argb: 'FFB0B7C3' } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const hr = ws.getRow(4);
  head.forEach((h, i) => {
    const c = hr.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, size: 10 };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = border;
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  });
  d.incomes.forEach((r, i) => {
    const row = ws.addRow([i + 1, formatDate(r.date), source(r), paymentLabel(r.paymentMethod), r.description, r.amountKurus / 100]);
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.border = border;
      c.alignment = { vertical: 'middle', wrapText: col === 5, horizontal: col === 6 ? 'right' : col <= 2 ? 'center' : 'left' };
      if (col === 6) c.numFmt = '#,##0.00';
    });
  });
  const total = ws.addRow(['', '', `TOPLAM (${d.incomes.length} gelir)`, '', '', d.totalKurus / 100]);
  total.eachCell({ includeEmpty: true }, (c, col) => {
    c.border = border;
    c.font = { bold: true };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    if (col === 6) { c.numFmt = '#,##0.00'; c.alignment = { horizontal: 'right' }; }
  });
  [6, 12, 30, 14, 45, 16].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function buildIncomeHtml(d: IncomeExportData): string {
  const m = (k: number) => esc(formatMoney(k, d.currencySymbol));
  const body = d.incomes.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(formatDate(r.date))}</td><td class="l">${esc(source(r))}</td>
    <td>${esc(paymentLabel(r.paymentMethod))}</td><td class="l">${esc(r.description)}</td><td class="r">${m(r.amountKurus)}</td></tr>`).join('');
  const g = d.generatedAt;
  const p = (n: number) => String(n).padStart(2, '0');
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Gelirler</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; font-size: 10px; color: #111; margin: 0; }
  h1 { font-size: 16px; margin: 0 0 2px; } .sub { color: #444; font-size: 10px; margin-bottom: 10px; }
  table { width: 100%; border-collapse: collapse; } th, td { border: 1px solid #9aa3b2; padding: 4px 5px; text-align: center; vertical-align: middle; }
  th { background: #e2e8f0; } .l { text-align: left; } .r { text-align: right; white-space: nowrap; }
  tfoot td { background: #f1f5f9; font-weight: bold; }
</style></head><body>
<h1>GELİRLER</h1>
<div class="sub">${esc(d.companyName)} · ${esc(d.title)} · Oluşturma: ${p(g.getDate())}.${p(g.getMonth() + 1)}.${g.getFullYear()} ${p(g.getHours())}:${p(g.getMinutes())}</div>
<table>
  <thead><tr><th>#</th><th>Tarih</th><th class="l">Nereden geldi</th><th>Ödeme şekli</th><th class="l">Açıklama</th><th>Tutar</th></tr></thead>
  <tbody>${body || '<tr><td colspan="6">Bu seçimde gelir yok.</td></tr>'}</tbody>
  <tfoot><tr><td></td><td></td><td class="l">TOPLAM (${d.incomes.length} gelir)</td><td></td><td></td><td class="r">${m(d.totalKurus)}</td></tr></tfoot>
</table>
</body></html>`;
}
