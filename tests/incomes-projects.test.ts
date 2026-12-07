import { describe, expect, it } from 'vitest';
import { openService } from './helpers';
import { buildIncomeHtml, buildIncomeXlsx } from '../src/main/db/income-export';

async function setup() {
  const { svc, db } = await openService();
  const company = svc.companiesList()[0];
  const site = svc.siteSave({ input: { companyId: company.id, name: 'Merkez Atölye', address: '', startDate: null, endDate: null, status: 'active', notes: '' } });
  return { svc, db, company, site };
}

describe('gelirler', () => {
  it('firmadan ya da elle yazılan kaynaktan gelir; açıklama ve ödeme şekli şart; liste ve toplam', async () => {
    const { svc, company } = await setup();
    const a = svc.incomeCreate({ input: { date: '2026-12-01', amountKurus: 1500000, companyId: company.id, source: '', paymentMethod: 'transfer', description: 'Hakediş 1' } });
    expect(a.item?.companyName).toBe(company.name);
    svc.incomeCreate({ input: { date: '2026-12-05', amountKurus: 25000, companyId: null, source: 'Hurda satışı', paymentMethod: 'cash', description: 'Demir hurdası' } });

    expect(() => svc.incomeCreate({ input: { date: '2026-12-05', amountKurus: 100, companyId: null, source: ' ', paymentMethod: 'cash', description: 'x' } })).toThrow(/Nereden geldiği/);
    expect(() => svc.incomeCreate({ input: { date: '2026-12-05', amountKurus: 100, companyId: null, source: 'Kira', paymentMethod: 'cash', description: '' } })).toThrow(/Açıklama/);
    expect(() => svc.incomeCreate({ input: { date: '2026-12-05', amountKurus: 100, companyId: null, source: 'Kira', paymentMethod: 'bitcoin' as never, description: 'x' } })).toThrow(/Ödeme şekli/);
    expect(() => svc.incomeCreate({ input: { date: '2026-12-05', amountKurus: 0, companyId: null, source: 'Kira', paymentMethod: 'cash', description: 'x' } })).toThrow(/0 olamaz/);

    // Aynısı tekrar girilirse sorar
    const dup = svc.incomeCreate({ input: { date: '2026-12-05', amountKurus: 25000, companyId: null, source: 'Hurda satışı', paymentMethod: 'cash', description: 'yine' } });
    expect(dup.duplicate).toMatch(/Yine de eklensin mi/);

    expect(svc.incomesList({}).map((i) => i.description)).toEqual(['Demir hurdası', 'Hakediş 1']);
    expect(svc.incomesList({ paymentMethod: 'cash' })).toHaveLength(1);
    expect(svc.incomesList({ search: 'HURDA' })).toHaveLength(1);
    expect(svc.incomesList({ from: '2026-12-02' })).toHaveLength(1);
    expect(svc.incomesList({ companyId: company.id })).toHaveLength(1);

    const u = svc.incomeUpdate({ id: a.item!.id, input: { date: '2026-12-01', amountKurus: 2000000, companyId: null, source: 'Elden', paymentMethod: 'check', description: 'Değişti' } });
    expect(u).toMatchObject({ companyId: null, companyName: null, source: 'Elden', paymentMethod: 'check', amountKurus: 2000000 });

    // Firmanın geliri varken firma silinemez
    svc.incomeUpdate({ id: a.item!.id, input: { ...u, companyId: company.id, source: '' } });
    expect(() => svc.companyDelete(company.id)).toThrow();

    const data = svc.incomeExportData({}, 'Aralık 2026');
    expect(data.totalKurus).toBe(2025000);
    expect(buildIncomeHtml(data)).toContain('Demir hurdası');
    expect((await buildIncomeXlsx(data)).length).toBeGreaterThan(1000);

    svc.incomeDelete(a.item!.id);
    expect(svc.incomesList({})).toHaveLength(1);
  });
});

describe('projeler', () => {
  it('şantiyeye bağlı, durum/ilerleme, dosyalar, türler', async () => {
    const { svc, site } = await setup();
    const p = svc.projectSave({ input: { siteId: site.id, name: 'Statik proje', type: 'Statik', status: 'active', progress: 45, notes: '' } });
    expect(p).toMatchObject({ siteName: 'Merkez Atölye', progress: 45, fileCount: 0 });
    expect(() => svc.projectSave({ input: { siteId: site.id, name: 'STATİK proje', type: '', status: 'planned', progress: 0, notes: '' } })).toThrow(/zaten var/);
    // Tamamlanan %100, başlamayan %0
    expect(svc.projectSave({ id: p.id, input: { siteId: site.id, name: 'Statik proje', type: 'Statik', status: 'completed', progress: 10, notes: '' } }).progress).toBe(100);
    expect(svc.projectSave({ id: p.id, input: { siteId: site.id, name: 'Statik proje', type: 'Statik', status: 'planned', progress: 70, notes: '' } }).progress).toBe(0);

    const f1 = svc.projectFileAdd({ projectId: p.id, name: 'kat-1.pdf', sizeBytes: 1000, mime: 'application/pdf', storagePath: '1/1/a-kat-1.pdf', uploadedBy: 'Ali' });
    svc.projectFileAdd({ projectId: p.id, name: 'kat-2.dwg', sizeBytes: 3000, mime: '', storagePath: '1/1/b-kat-2.dwg', uploadedBy: 'Ali' });
    expect(() => svc.projectFileAdd({ projectId: p.id, name: 'büyük.zip', sizeBytes: 60 * 1024 * 1024, mime: '', storagePath: '1/1/c', uploadedBy: '' })).toThrow(/50 MB/);
    expect(svc.projectGet(p.id).files).toHaveLength(2);
    expect(svc.projectsList({ siteId: site.id })[0]).toMatchObject({ fileCount: 2, totalBytes: 4000 });
    expect(svc.storageUsage()).toEqual({ files: 2, bytes: 4000 });
    expect(svc.projectsList({ status: 'active' })).toHaveLength(0);

    expect(svc.projectFileDelete(f1.id)).toEqual({ storagePath: '1/1/a-kat-1.pdf' });
    // Projesi olan şantiye silinmez
    expect(svc.siteDelete(site.id)).toMatchObject({ deleted: false, reason: expect.stringMatching(/1 proje/) });
    expect(svc.projectDelete(p.id)).toEqual({ storagePaths: ['1/1/b-kat-2.dwg'] });
    expect(svc.storageUsage()).toEqual({ files: 0, bytes: 0 });

    expect(svc.projectTypesList()).toContain('Mimari');
    expect(svc.projectTypesSave(['Peyzaj', ' peyzaj', 'Zemin etüdü'])).toEqual(['Peyzaj', 'Zemin etüdü']);
    expect(svc.projectTypesList()).toEqual(['Peyzaj', 'Zemin etüdü']);
  });
});
