// Çevrimiçi hesap (Supabase Auth): e-posta ile giriş, kayıt ve çıkış.
// Sunucu adresi .env.web dosyasındaki VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY değerlerinden gelir;
// boşsa hesap özelliği "bağlı değil" durumunda kalır ve uygulama yalnızca cihazdaki veriyle çalışır.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

const URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

/** Sunucu adresi ve anahtarı girilmiş mi (masaüstünde de: o zaman masaüstü de girişle çalışır) */
export const SERVER_CONFIGURED = URL !== '' && KEY !== '';
/** Hesap düğmesi görünsün mü: tarayıcı/telefon sürümünde her zaman, masaüstünde sunucu varsa */
export const ACCOUNTS_ENABLED = import.meta.env.MODE === 'web' || SERVER_CONFIGURED;
/** Onay / şifre yenileme maillerinin döneceği adres. Masaüstünde (file://) web sitesine döner. */
export const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined)?.trim() || 'https://usogt.github.io/Puanto/';
/** KVKK aydınlatma metni (herkese açık sayfa) ve sürümü: metin değişirse sürüm güncellenir */
export const PRIVACY_URL = `${SITE_URL}gizlilik.html`;
export const KVKK_VERSION = '2026-11-16';
/** Telefon uygulaması (Capacitor) içinde mi */
export const isIos = () => (window as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.() === 'ios';
export const isNativeApp = () => !!(window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
/** Telefon uygulamasında Google/Apple girişinden dönüş adresi (AndroidManifest ve Info.plist'te tanımlı) */
export const NATIVE_AUTH_REDIRECT = 'app.puanto://auth';
const redirectUrl = () => (/^https?:/.test(window.location.protocol) && !isNativeApp() ? window.location.origin + window.location.pathname : SITE_URL);

let clientPromise: Promise<SupabaseClient> | null = null;
/** Supabase istemcisi yalnızca gerektiğinde yüklenir. */
export function getSupabase(): Promise<SupabaseClient> {
  if (!SERVER_CONFIGURED) return Promise.reject(new Error('Sunucu bağlantısı henüz kurulmadı.'));
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }));
  return clientPromise;
}

export type OAuthProvider = 'google' | 'apple';
/** Google/Apple girişi bu ortamda yapılabilir mi: web sitesi ve telefon uygulaması evet, masaüstü (file://) hayır */
export const oauthSupported = () => SERVER_CONFIGURED && (isNativeApp() || /^https?:/.test(window.location.protocol));

let providersPromise: Promise<OAuthProvider[]> | null = null;
/** Supabase'de açık olan Google/Apple girişleri (panelde açılmadıkça düğme görünmez) */
export function enabledProviders(): Promise<OAuthProvider[]> {
  if (!oauthSupported()) return Promise.resolve([]);
  providersPromise ??= fetch(`${URL}/auth/v1/settings`, { headers: { apikey: KEY } })
    .then((r) => (r.ok ? r.json() : { external: {} }))
    .then((s: { external?: Record<string, boolean> }) => {
      const on = (['google', 'apple'] as const).filter((p) => s.external?.[p] === true);
      // Apple kuralı: iPhone'da Google girişi varsa Apple girişi de olmalı; Apple açılmadıysa ikisi de gösterilmez.
      return isIos() && !on.includes('apple') ? [] : on;
    })
    .catch(() => {
      providersPromise = null;
      return [];
    });
  return providersPromise;
}

// Kayıt formunda rıza kutusu işaretlenip Google/Apple'a gidildiyse, dönüşte rıza yeniden sorulmadan kaydedilir.
const PENDING_CONSENT = 'puanto:pendingConsent';
const PENDING_CONSENT_MS = 60 * 60_000;
export function rememberConsent() {
  try { localStorage.setItem(PENDING_CONSENT, JSON.stringify({ at: Date.now(), version: KVKK_VERSION })); } catch { /* depolama yoksa rıza ekranı sorar */ }
}
/** Bekleyen (yakın zamanda verilmiş) rıza varsa alır ve siler */
export function takePendingConsent(): boolean {
  try {
    const raw = localStorage.getItem(PENDING_CONSENT);
    localStorage.removeItem(PENDING_CONSENT);
    const v = raw ? (JSON.parse(raw) as { at: number; version: string }) : null;
    return !!v && v.version === KVKK_VERSION && Date.now() - v.at < PENDING_CONSENT_MS;
  } catch {
    return false;
  }
}

/** Telefonda Google/Apple'dan dönen adresteki oturum bilgisini alır (#access_token=…&refresh_token=… ya da ?error=…) */
export function parseAuthCallback(url: string): { accessToken: string; refreshToken: string } | { error: string } | null {
  if (!url.startsWith(NATIVE_AUTH_REDIRECT)) return null;
  const params = new URLSearchParams([url.split('#')[1] ?? '', url.split('?')[1]?.split('#')[0] ?? ''].filter(Boolean).join('&'));
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken) return { accessToken, refreshToken };
  return { error: params.get('error_description') || params.get('error') || 'Giriş tamamlanamadı.' };
}

export interface Account { id: string; email: string; fullName: string }

interface AuthValue {
  /** Giriş yapan kullanıcı; yoksa null */
  account: Account | null;
  /** İlk oturum kontrolü sürüyor */
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  /** true dönerse hesap açıldı ama e-posta onayı bekleniyor */
  signUp: (fullName: string, email: string, password: string) => Promise<{ needsConfirm: boolean }>;
  resetPassword: (email: string) => Promise<void>;
  /** Google / Apple ile giriş: web'de sayfa oraya gider ve geri döner; telefonda tarayıcı açılır */
  signInWith: (provider: OAuthProvider) => Promise<void>;
  /** KVKK açık rızasını sunucuya kaydeder */
  giveConsent: () => Promise<void>;
  /** Telefonda Google/Apple dönüşünde oluşan hata (gösterilince temizlenir) */
  oauthError: string | null;
  clearOAuthError: () => void;
  signOut: () => Promise<void>;
  /** Hesabı kalıcı olarak siler (sahipse işletmeyi de); onay için e-posta yazılır. Sonra oturum kapanır. */
  deleteAccount: (confirmEmail: string) => Promise<void>;
  /** Şifre yenileme bağlantısıyla gelindi: yeni şifre istenmeli */
  recovering: boolean;
  updatePassword: (password: string) => Promise<void>;
  endRecovery: () => void;
}

const Ctx = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider eksik');
  return v;
}

// Supabase'in İngilizce hata mesajlarının Türkçe karşılıkları
const ERRORS: [RegExp, string][] = [
  [/invalid login credentials/i, 'E-posta veya şifre hatalı.'],
  [/email not confirmed/i, 'E-posta adresiniz henüz onaylanmamış. Gelen kutunuzdaki onay bağlantısına tıklayın.'],
  [/already registered|already been registered|user already exists/i, 'Bu e-posta ile zaten bir hesap var. Giriş yapmayı deneyin.'],
  [/should be different from the old password/i, 'Yeni şifre eskisiyle aynı olamaz.'],
  [/password should be at least|weak password/i, 'Şifre çok kısa veya zayıf. En az 8 karakter kullanın.'],
  [/signups? (are )?(not allowed|disabled)/i, 'Yeni kayıt şu an kapalı. Yöneticinizden davet isteyin.'],
  [/rate limit|too many requests|security purposes/i, 'Çok fazla deneme yapıldı. Biraz bekleyip tekrar deneyin.'],
  [/unable to validate email|invalid email|invalid format/i, 'Geçerli bir e-posta adresi girin.'],
  [/provider is not enabled|unsupported provider/i, 'Bu giriş yöntemi şu an kapalı. E-posta ile giriş yapın.'],
  [/access_denied|cancel/i, 'Giriş iptal edildi.'],
  [/failed to fetch|networkerror|load failed/i, 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.'],
];

export function authErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return ERRORS.find(([re]) => re.test(msg))?.[1] ?? msg;
}

type RawUser = { id: string; email?: string; user_metadata?: Record<string, unknown> } | null | undefined;
const toAccount = (u: RawUser): Account | null =>
  u ? { id: u.id, email: u.email ?? '', fullName: String(u.user_metadata?.full_name ?? '') } : null;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(SERVER_CONFIGURED);
  const [recovering, setRecovering] = useState(false);
  const [oauthError, setOAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!SERVER_CONFIGURED) return;
    // Web: Google/Apple girişi iptal edildi ya da hata verdiyse adres #error_description=… ile döner
    const back = new URLSearchParams(window.location.hash.replace(/^#/, '') || window.location.search);
    const backError = back.get('error_description') || back.get('error');
    if (backError && /^https?:/.test(window.location.protocol)) {
      setOAuthError(authErrorMessage(new Error(backError)));
      history.replaceState(null, '', window.location.pathname);
    }
    let off: (() => void) | undefined;
    let cancelled = false;
    void getSupabase()
      .then(async (sb) => {
        const { data } = await sb.auth.getSession();
        if (cancelled) return;
        setAccount(toAccount(data.session?.user));
        const sub = sb.auth.onAuthStateChange((event, session) => {
          setAccount(toAccount(session?.user));
          if (event === 'PASSWORD_RECOVERY') setRecovering(true);
        });
        off = () => sub.data.subscription.unsubscribe();
      })
      .catch((e) => console.error('[Puanto] oturum kontrolü:', e))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
      off?.();
    };
  }, []);

  // Telefon: Google/Apple girişinden app.puanto://auth adresiyle uygulamaya dönülür.
  useEffect(() => {
    if (!SERVER_CONFIGURED || !isNativeApp()) return;
    let remove: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      const [{ App }, { Browser }] = await Promise.all([import('@capacitor/app'), import('@capacitor/browser')]);
      const handle = await App.addListener('appUrlOpen', ({ url }) => {
        const res = parseAuthCallback(url);
        if (!res) return;
        void Browser.close().catch(() => undefined);
        if ('error' in res) return setOAuthError(authErrorMessage(new Error(res.error)));
        void getSupabase()
          .then((sb) => sb.auth.setSession({ access_token: res.accessToken, refresh_token: res.refreshToken }))
          .then(({ error }) => error && setOAuthError(authErrorMessage(error)))
          .catch((e) => setOAuthError(authErrorMessage(e)));
      });
      if (cancelled) void handle.remove();
      else remove = () => void handle.remove();
    })();
    return () => {
      cancelled = true;
      remove?.();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const sb = await getSupabase();
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async (fullName: string, email: string, password: string) => {
    const sb = await getSupabase();
    // Açık rıza kayıt formunda zorunludur; sunucu, rızanın verildiği anı ve metin sürümünü profile yazar (kvkk.sql).
    const { data, error } = await sb.auth.signUp({
      email, password,
      options: { data: { full_name: fullName, kvkk_consent_at: new Date().toISOString(), kvkk_version: KVKK_VERSION }, emailRedirectTo: redirectUrl() },
    });
    if (error) throw error;
    // Aynı e-posta zaten kayıtlıysa Supabase hata vermez, kimliksiz bir kullanıcı döndürür.
    if (data.user && data.user.identities?.length === 0) throw new Error('user already exists');
    return { needsConfirm: !data.session };
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    const sb = await getSupabase();
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl() });
    if (error) throw error;
  }, []);

  const signInWith = useCallback(async (provider: OAuthProvider) => {
    const sb = await getSupabase();
    const native = isNativeApp();
    const { data, error } = await sb.auth.signInWithOAuth({
      provider,
      options: { redirectTo: native ? NATIVE_AUTH_REDIRECT : redirectUrl(), skipBrowserRedirect: native },
    });
    if (error) throw error;
    if (native && data.url) {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url: data.url, presentationStyle: 'popover' });
    }
  }, []);

  const giveConsent = useCallback(async () => {
    const sb = await getSupabase();
    const { error } = await sb.rpc('kvkk_consent', { version: KVKK_VERSION });
    if (error) throw new Error(error.message);
  }, []);
  const clearOAuthError = useCallback(() => setOAuthError(null), []);

  const signOut = useCallback(async () => {
    const sb = await getSupabase();
    const { error } = await sb.auth.signOut();
    if (error) throw error;
  }, []);

  const deleteAccount = useCallback(async (confirmEmail: string) => {
    const sb = await getSupabase();
    const { error } = await sb.rpc('account_delete', { confirm_email: confirmEmail });
    if (error) throw new Error(error.message);
    // Sunucudaki oturum hesapla birlikte gitti; yalnızca bu cihazdaki oturum kapatılır.
    await sb.auth.signOut({ scope: 'local' });
    setAccount(null);
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    const sb = await getSupabase();
    const { error } = await sb.auth.updateUser({ password });
    if (error) throw error;
    setRecovering(false);
  }, []);
  const endRecovery = useCallback(() => setRecovering(false), []);

  const value = useMemo(() => ({ account, loading, signIn, signUp, resetPassword, signInWith, giveConsent, oauthError, clearOAuthError, signOut, deleteAccount, recovering, updatePassword, endRecovery }),
    [account, loading, signIn, signUp, resetPassword, signInWith, giveConsent, oauthError, clearOAuthError, signOut, deleteAccount, recovering, updatePassword, endRecovery]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
