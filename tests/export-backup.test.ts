import { describe, expect, it } from 'vitest';
import { openService } from './helpers';
import { buildReportCsv, buildReportHtml } from '../src/main/db/export';

describe('dışa aktarma', () => {
  it('CSV Türkçe karakterli, BOM ve noktalı virgül ile üretilir', async () => {
    const { svc } = await openService();
    const cat = svc.categoriesList().find((c) => c.name === 'Yemek')!;
    svc.expenseCreate({ input: { date: '2026-10-15', name: 'Öğle; yemeği "özel"', categoryId: cat.id, amountKurus: 125050, isPaid: false } });
    const csv = buildReportCsv(svc.reportData('2026-10-01', '2026-10-31', 'Aylık Rapor'));
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('Diğer giderler;1250,50;Maaş ve ek mesai dışındaki giderler');
    expect(csv).toContain('TOPLAM MALİYET;1250,50');
    expect(csv).toContain('TOPLAM GİDER;1250,50');
    expect(csv).toContain('FARK (maliyet − gider);0,00');
    expect(csv).toContain('15.10.2026;;"Öğle; yemeği ""özel""";Yemek;1250,50;Ödenmedi;');
    expect(csv).toContain('Ödenmemiş (borç);1250,50');
    const html = buildReportHtml(svc.reportData('2026-10-01', '2026-10-31', 'Aylık Rapor'));
    expect(html).toContain('1.250,50 ₺');
    expect(html).toContain('Öğle; yemeği &quot;özel&quot;');
  });
});

describe('rapor seçimi', () => {
  it('yalnızca seçilen gider ve mesailer, istenirse personel maliyeti olmadan', async () => {
    const { svc } = await openService();
    const cat = svc.categoriesList().find((c) => c.name === 'Yemek')!;
    const x1 = svc.expenseCreate({ input: { date: '2026-10-15', name: 'Yemek A', categoryId: cat.id, amountKurus: 10000, isPaid: true } }).item!;
    svc.expenseCreate({ input: { date: '2026-10-16', name: 'Yemek B', categoryId: cat.id, amountKurus: 20000, isPaid: true } });
    const e = svc.employeeCreate({ input: { fullName: 'Mesaici', position: 'Usta', monthlySalaryKurus: 3_000_000, overtimeRateKurus: 0, startDate: null, status: 'active' } }).item!;
    svc.attendanceSet({ entries: [{ employeeId: e.id, date: '2026-10-15', status: 'X' }] }); // 1 gün = 1.000 ₺
    const o1 = svc.overtimeCreate({ input: { employeeId: e.id, date: '2026-10-15', startTime: '18:00', endTime: '20:00', breakMinutes: 0, hourlyRateKurus: 10000 } });
    svc.overtimeCreate({ input: { employeeId: e.id, date: '2026-10-16', startTime: '18:00', endTime: '19:00', breakMinutes: 0, hourlyRateKurus: 10000 } });
    const o1Id = (o1 as { id?: number; item?: { id: number } }).item?.id ?? (o1 as { id: number }).id;

    const full = svc.reportData('2026-10-01', '2026-10-31', 'R');
    expect(full.summary).toMatchObject({ costLaborKurus: 100_000, costOvertimeKurus: 30_000, costOtherKurus: 30_000, costTotalKurus: 160_000 });

    const picked = svc.reportData('2026-10-01', '2026-10-31', 'R', { expenseIds: [x1.id], overtimeIds: [o1Id], includeLabor: false });
    expect(picked.summary).toMatchObject({ laborExcluded: true, costLaborKurus: 0, costOvertimeKurus: 20_000, costOtherKurus: 10_000, costTotalKurus: 30_000, expTotalKurus: 10_000 });
    expect(picked.expenses.map((x) => x.name)).toEqual(['Yemek A']);
    expect(picked.overtime).toHaveLength(1);
    const csv = buildReportCsv(picked);
    expect(csv).not.toContain('Personel maliyeti');
    expect(csv).toContain('TOPLAM MALİYET;300,00;Mesai + Diğer');

    const none = svc.reportData('2026-10-01', '2026-10-31', 'R', { expenseIds: [], overtimeIds: [], includeLabor: false });
    expect(none.summary).toMatchObject({ costTotalKurus: 0, expTotalKurus: 0, overtimeExcluded: true });
    const html = buildReportHtml(none);
    expect(html).not.toContain('Mesailer (');
    expect(buildReportCsv(none)).not.toContain('MESAİLER');
  });
});

describe('yedekleme ve geri yükleme', () => {
  it('yedek alınır ve geri yüklenir', async () => {
    const { svc } = await openService();
    svc.employeeCreate({ input: { fullName: 'Yedekteki Kişi', position: 'Usta', monthlySalaryKurus: 0, overtimeRateKurus: 0, startDate: null, status: 'active' } });
    const backup = svc.backupBytes();
    svc.employeeCreate({ input: { fullName: 'Sonradan Eklenen', position: 'Çırak', monthlySalaryKurus: 0, overtimeRateKurus: 0, startDate: null, status: 'active' } });
    expect(svc.employeesList()).toHaveLength(2);
    svc.restore(backup);
    expect(svc.employeesList().map((e) => e.fullName)).toEqual(['Yedekteki Kişi']);
    expect(svc.dashboard('2026-10-15').recent[0].summary).toMatch(/yedekten geri yüklendi/);
  });

  it('geçersiz dosya reddedilir, mevcut veri bozulmaz', async () => {
    const { svc, db } = await openService();
    svc.employeeCreate({ input: { fullName: 'Kalıcı', position: 'Usta', monthlySalaryKurus: 0, overtimeRateKurus: 0, startDate: null, status: 'active' } });
    expect(() => svc.restore(new TextEncoder().encode('bu bir veritabanı değil'.repeat(10)))).toThrow(/geçerli bir Puanto yedeği değil/);
    // Başka bir SQLite dosyası (EroMec tabloları yok)
    const foreign = new db.SQL.Database();
    foreign.exec('CREATE TABLE x (a)');
    expect(() => svc.restore(foreign.export())).toThrow(/gerekli tablolar/);
    expect(svc.employeesList()).toHaveLength(1);
  });
});
