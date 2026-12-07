// Uçtan uca: gelirler (firma ya da elle kaynak, ödeme şekli, toplam) ve projeler (şantiyeye bağlı, durum/ilerleme, türler).
import { _electron as electron, expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const SHOTS = process.env.EROMEC_SHOTS_DIR;
const nav = (page: Page, label: string) => page.getByRole('navigation', { name: 'Ana menü' }).getByRole('button', { name: label }).click();
const dialog = (page: Page, title: string | RegExp) => page.getByRole('dialog', { name: title });
async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

test('gelirler ve projeler', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eromec-e2e-gelir-'));
  const app = await electron.launch({ args: [ROOT, '--no-sandbox'], env: { ...process.env, EROMEC_DATA_DIR: dataDir, VITE_DEV_SERVER_URL: '' } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1366, height: 860 });
  await expect(page.getByTestId('app-name')).toHaveText('Puanto');

  // --- Gelirler
  await nav(page, 'Gelirler');
  await expect(page.getByTestId('income-total')).toContainText('0,00');
  await page.getByRole('button', { name: 'Yeni gelir' }).click();
  let d = dialog(page, 'Yeni gelir');
  await d.locator('input[name=amount]').fill('150.000');
  await d.getByRole('button', { name: 'Kaydet' }).click();
  await expect(d.getByText('Gelirin nereden geldiğini seçin.')).toBeVisible();
  await expect(d.getByText('Açıklama yazın.')).toBeVisible();
  await d.locator('select[name=source]').selectOption({ label: 'Firmam' });
  await d.locator('textarea[name=description]').fill('1. hakediş');
  await d.getByRole('button', { name: 'Kaydet' }).click();
  await expect(d).toBeHidden();

  await page.getByRole('button', { name: 'Yeni gelir' }).click();
  d = dialog(page, 'Yeni gelir');
  await d.locator('input[name=amount]').fill('2.500,50');
  await d.locator('select[name=source]').selectOption({ label: 'Başka (elle yaz)…' });
  await d.locator('input[name=sourceText]').fill('Hurda satışı');
  await d.locator('select[name=method]').selectOption({ label: 'Nakit' });
  await d.locator('textarea[name=description]').fill('Demir hurdası');
  await d.getByRole('button', { name: 'Kaydet' }).click();
  await expect(d).toBeHidden();

  const table = page.getByRole('table', { name: 'Gelirler' });
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table).toContainText('Hurda satışı');
  await expect(table).toContainText('Havale / EFT');
  await expect(page.getByTestId('income-total')).toContainText('152.500,50');
  await page.getByLabel('Ödeme şekli filtresi').selectOption({ label: 'Nakit' });
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(page.getByTestId('income-total')).toContainText('2.500,50');
  await page.getByLabel('Ödeme şekli filtresi').selectOption({ label: 'Tüm ödeme şekilleri' });
  await shot(page, '40-gelirler');

  // --- Projeler: önce şantiye gerekir
  await nav(page, 'Projeler');
  await expect(page.getByRole('button', { name: 'Yeni proje' })).toBeDisabled();
  await nav(page, 'Şantiyeler');
  await page.getByRole('button', { name: 'Yeni şantiye' }).click();
  d = dialog(page, 'Yeni şantiye');
  await d.locator('input[name=name]').fill('Ataşehir Konutları');
  await d.getByRole('button', { name: 'Kaydet' }).click();
  await expect(d).toBeHidden();

  await nav(page, 'Projeler');
  await page.getByRole('button', { name: 'Yeni proje' }).click();
  d = dialog(page, 'Yeni proje');
  await d.locator('input[name=name]').fill('A Blok statik');
  await d.locator('select[name=type]').selectOption('Statik');
  await d.locator('select[name=status]').selectOption({ label: 'Devam ediyor' });
  await d.locator('input[name=progress]').fill('40');
  await d.getByRole('button', { name: 'Kaydet' }).click();
  await expect(d).toBeHidden();
  const card = page.getByTestId('project-card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('A Blok statik');
  await expect(card).toContainText('Devam ediyor');
  await expect(card).toContainText('%40');

  // Aynı şantiyede aynı ad olmaz
  await page.getByRole('button', { name: 'Yeni proje' }).click();
  d = dialog(page, 'Yeni proje');
  await d.locator('input[name=name]').fill('a blok STATİK');
  await d.getByRole('button', { name: 'Kaydet' }).click();
  await expect(d.getByRole('alert')).toContainText('zaten var');
  await d.getByRole('button', { name: 'Vazgeç' }).click();

  // Dosyalar penceresi: hesapsız masaüstünde yükleme kapalı
  await card.getByRole('button', { name: 'Dosyalar' }).click();
  d = dialog(page, 'A Blok statik');
  await expect(d.getByText('Henüz dosya yok.')).toBeVisible();
  await expect(d.getByRole('button', { name: 'Dosya yükle' })).toBeDisabled();
  await shot(page, '41-proje-dosyalar');
  await d.getByRole('button', { name: 'Kapat', exact: true }).last().click();

  // Tamamlandı → %100
  await card.getByRole('button', { name: 'Düzenle' }).click();
  d = dialog(page, 'Projeyi düzenle');
  await d.locator('select[name=status]').selectOption({ label: 'Tamamlandı' });
  await d.getByRole('button', { name: 'Kaydet' }).click();
  await expect(card).toContainText('%100');
  await shot(page, '42-projeler');

  // Projesi olan şantiye silinmez; şantiye detayında projeler görünür
  await nav(page, 'Şantiyeler');
  await page.getByRole('table', { name: 'Şantiyeler' }).getByRole('button', { name: /Sil/ }).click();
  await dialog(page, 'Şantiyeyi sil').getByRole('button', { name: 'Sil' }).click();
  await expect(page.getByText(/1 proje var/)).toBeVisible();

  // --- Ayarlar: proje türü ekle
  await dialog(page, 'Şantiye silinemez').getByRole('button', { name: 'Vazgeç' }).click();
  await nav(page, 'Ayarlar');
  await page.getByLabel('Yeni proje türü').fill('Asansör');
  await page.getByRole('button', { name: 'Tür ekle' }).click();
  await expect(page.getByLabel('Proje türleri')).toContainText('Asansör');
  await expect(page.getByTestId('storage-usage')).toContainText('0 dosya');

  await app.close();
});
