// Gelir ve proje için sabit listeler (arayüz ve veritabanı katmanı birlikte kullanır).
import type { PaymentMethod, ProjectStatus } from './types';

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Nakit' },
  { value: 'transfer', label: 'Havale / EFT' },
  { value: 'check', label: 'Çek' },
  { value: 'note', label: 'Senet' },
  { value: 'card', label: 'Kredi kartı' },
  { value: 'other', label: 'Diğer' },
];
export const paymentLabel = (m: PaymentMethod) => PAYMENT_METHODS.find((p) => p.value === m)?.label ?? m;

export const PROJECT_STATUSES: { value: ProjectStatus; label: string }[] = [
  { value: 'planned', label: 'Başlamadı' },
  { value: 'active', label: 'Devam ediyor' },
  { value: 'completed', label: 'Tamamlandı' },
];
export const projectStatusLabel = (s: ProjectStatus) => PROJECT_STATUSES.find((p) => p.value === s)?.label ?? s;

/** Varsayılan proje türleri; işletme Ayarlar'dan değiştirebilir */
export const DEFAULT_PROJECT_TYPES = ['Mimari', 'Statik', 'Elektrik', 'Mekanik / Tesisat', 'Zemin etüdü', 'Peyzaj', 'Diğer'];

/** Tek dosya sınırı (Supabase ücretsiz planı 50 MB) */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Supabase ücretsiz planındaki toplam dosya alanı */
export const FREE_STORAGE_BYTES = 1024 * 1024 * 1024;

/** 1536 → "1,5 KB" */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return `${v.toLocaleString('tr-TR', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}
