// App Store ekran görüntüleri: çevrimdışı masaüstü derlemesini (EROMEC_OFFLINE=1 npm run build) örnek verilerle,
// iPhone 6,3" boyutunda (402×874, 3x = 1206×2622 piksel; App Store Connect'in istediği ana boyut) açar ve ekranların görüntüsünü alır.
// Kullanım: node scripts/store-shots.mjs <çıktı klasörü>
import { _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'store-shots'));
fs.mkdirSync(OUT, { recursive: true });
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'puanto-shots-'));

const app = await electron.launch({
  args: [ROOT, '--no-sandbox', '--force-device-scale-factor=3'],
  env: { ...process.env, EROMEC_DATA_DIR: DATA_DIR, VITE_DEV_SERVER_URL: '' },
});
const page = await app.firstWindow();
// 3x piksel yoğunluğu (Apple 6,3" ekran: 1206×2622)
const cdp = await page.context().newCDPSession(page);
const emulate = () => cdp.send('Emulation.setDeviceMetricsOverride', { width: 402, height: 874, deviceScaleFactor: 3, mobile: false });
await emulate();
await page.waitForSelector('[data-testid="app-name"]', { state: 'attached' });

// ───────── Örnek veri (pencere içindeki API ile) ─────────
await page.evaluate(async () => {
  const api = window.eromec;
  const s = await api.settingsGet();
  await api.settingsSave({ ...s, companyName: 'Yılmaz Yapı İnşaat', dailyMinWageKurus: 110_000, theme: 'light' });
  const company = (await api.companiesList())[0];
  await api.companySave({ id: company.id, input: { name: 'Yılmaz Yapı İnşaat', taxOffice: '', taxNo: '', phone: '', address: '', notes: '' } });
  const site = await api.siteSave({ input: { companyId: company.id, name: 'Kadıköy Konut Projesi', address: '', startDate: '2026-09-01', endDate: null, status: 'active', notes: '' } });
  const site2 = await api.siteSave({ input: { companyId: company.id, name: 'Ataşehir Ofis', address: '', startDate: '2026-10-01', endDate: null, status: 'active', notes: '' } });
  const people = [
    ['Mehmet Yıldırım', 'Şantiye Şefi', 6_500_000, 45_000, site.id, '2026-09-01'],
    ['Ali Kaya', 'Kalıpçı Ustası', 4_800_000, 35_000, site.id, '2026-09-01'],
    ['Hasan Demir', 'Demirci', 4_500_000, 32_000, site.id, '2026-09-01'],
    ['Mustafa Çelik', 'Kaynakçı', 4_600_000, 33_000, site.id, '2026-09-01'],
    ['İbrahim Şahin', 'Elektrikçi', 4_700_000, 34_000, site2.id, '2026-10-01'],
    ['Emre Aydın', 'Sıvacı', 4_200_000, 30_000, site2.id, '2026-10-01'],
    ['Murat Öztürk', 'Boyacı', 4_000_000, 28_000, site2.id, '2026-11-10'],
    ['Burak Arslan', 'Düz İşçi', 3_300_000, 24_000, site.id, '2026-09-01'],
  ];
  const ids = [];
  for (const [fullName, position, sal, rate, siteId, startDate] of people) {
    const r = await api.employeeCreate({ input: { fullName, position, monthlySalaryKurus: sal, overtimeRateKurus: rate, startDate, status: 'active', siteId, phone: '', notes: '' } });
    ids.push(r.item.id);
  }
  // Burak 20 Kasım'da ayrıldı
  const burak = (await api.employeesList()).find((e) => e.fullName === 'Burak Arslan');
  await api.employeeUpdate({ id: burak.id, input: { ...burak, status: 'left', endDate: '2026-11-20' } });

  await api.attendanceFill({ month: '2026-11', employeeIds: ids, workSaturday: true, untilToday: false, today: '2026-11-30' });
  await api.attendanceSet({ entries: [
    { employeeId: ids[1], date: '2026-11-12', status: 'R' }, { employeeId: ids[1], date: '2026-11-13', status: 'R' },
    { employeeId: ids[3], date: '2026-11-18', status: 'Y' }, { employeeId: ids[5], date: '2026-11-25', status: 'I' },
    { employeeId: ids[2], date: '2026-11-07', status: 'D' },
  ] });
  await api.attendanceFill({ month: '2026-12', employeeIds: ids, workSaturday: true, untilToday: true, today: '2026-12-01' });

  const ot = [[0, '2026-11-05'], [1, '2026-11-05'], [2, '2026-11-05'], [3, '2026-11-14'], [1, '2026-11-19'], [4, '2026-11-21'], [5, '2026-11-21'], [3, '2026-11-26']];
  for (const [i, date] of ot) {
    await api.overtimeCreate({ input: { employeeId: ids[i], date, startTime: '17:00', endTime: '20:00', breakMinutes: 0, hourlyRateKurus: people[i][3] }, force: true });
  }
  const cats = await api.categoriesList();
  const cat = (n) => cats.find((c) => c.name === n).id;
  const exp = [
    ['2026-11-03', 'Çimento ve kum', 'Yedek parça ve malzeme', 2_450_000, site.id, true],
    ['2026-11-08', 'Öğle yemeği (haftalık)', 'Yemek', 680_000, site.id, true],
    ['2026-11-15', 'Öğle yemeği (haftalık)', 'Yemek', 720_000, site.id, true],
    ['2026-11-12', 'Servis aracı yakıt', 'Yol ve ulaşım', 390_000, site2.id, true],
    ['2026-11-20', 'Boya ve fırça', 'Yedek parça ve malzeme', 1_180_000, site2.id, false],
    ['2026-11-22', 'Öğle yemeği (haftalık)', 'Yemek', 700_000, site2.id, false],
  ];
  for (const [date, name, c, amountKurus, siteId, isPaid] of exp) {
    await api.expenseCreate({ input: { date, name, categoryId: cat(c), amountKurus, isPaid, siteId, description: '' }, force: true });
  }
});
await page.reload();
await emulate();
await page.waitForSelector('[data-testid="app-name"]', { state: 'attached' });
// Kaydırma çubukları görüntüde görünmesin
await page.addStyleTag({ content: '*::-webkit-scrollbar{display:none!important} *{scrollbar-width:none!important}' });
await page.waitForTimeout(800);

const shot = async (name) => {
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log('görüntü:', name);
};
// Telefonda alt menü: düğme adına göre
const go = async (label) => {
  await page.getByRole('button', { name: label, exact: true }).first().click();
  await page.waitForTimeout(500);
};

await shot('01-ana-sayfa');
await go('Puantaj');
await page.getByRole('button', { name: 'Önceki ay' }).click();
await page.waitForTimeout(600);
await page.getByRole('button', { name: 'Boş günleri doldur' }).evaluate((b) => {
  const box = b.getBoundingClientRect();
  const main = document.querySelector('main');
  (main && main.scrollHeight > main.clientHeight ? main : document.scrollingElement).scrollBy(0, box.top - 70);
});
await shot('02-puantaj');
const top = () => page.evaluate(() => { document.querySelector('main')?.scrollTo(0, 0); window.scrollTo(0, 0); });
const more = async (label) => {
  await go('Diğer');
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: label }).last().click();
  await page.waitForTimeout(600);
  await top();
};
await more('Bordro');
await page.getByRole('button', { name: 'Önceki ay' }).first().click().catch(() => {});
await shot('03-bordro');
await go('Mesailer');
await page.getByRole('button', { name: 'Tümü', exact: true }).first().click().catch(() => {});
await top();
await shot('04-mesailer');
await go('Giderler');
await page.getByRole('button', { name: 'Tümü', exact: true }).first().click().catch(() => {});
await top();
await shot('05-giderler');
await more('Raporlar');
await page.locator('input[type=month]').first().fill('2026-11').catch(() => {});
await page.evaluate(() => document.activeElement?.blur());
await page.waitForTimeout(600);
await shot('06-raporlar');
await app.close();
