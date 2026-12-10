// Çalışan davet linki: https://…/Puanto/?calisan=KOD
// Link açılınca kod cihazda saklanır (giriş/kayıt sırasında adres değişse de kaybolmasın) ve adres çubuğundan silinir.
// Girişten sonra işletme seçme ekranı doğrudan "Çalışanım" adımında, kod yazılı açılır.
import { SITE_URL } from './auth';

const KEY = 'puanto.calisanKodu';

export const normalizeStaffCode = (c: string) => c.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

/** Uygulama açılırken bir kez çağrılır: adresteki ?calisan= kodunu saklar. */
export function captureStaffInvite(): void {
  try {
    const url = new URL(window.location.href);
    const code = normalizeStaffCode(url.searchParams.get('calisan') ?? '');
    if (!code) return;
    localStorage.setItem(KEY, code);
    url.searchParams.delete('calisan');
    window.history.replaceState(window.history.state, '', url.toString());
  } catch {
    /* tarayıcı izin vermezse kod elle yazılır */
  }
}

export function pendingStaffCode(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearStaffInvite(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* yok say */
  }
}

/** Çalışana gönderilecek link */
export const staffInviteLink = (code: string) => `${SITE_URL}${SITE_URL.includes('?') ? '&' : '?'}calisan=${encodeURIComponent(code)}`;
