# Puanto – devir belgesi (yeni Claude hesabı için)

Bu belge, projeyi başka bir Claude hesabında kaldığı yerden sürdürmek için gereken her şeyi anlatır.
Önce bunu, sonra `CLAUDE.md` (çalışma kuralları) ve `docs/YOL-HARITASI.md` dosyalarını oku.
Şifre, gizli anahtar, `.p8` dosyası gibi gizli bilgiler burada YOKTUR ve hiçbir zaman depoya yazılmaz.

Son güncelleme: 03.12.2026 (akşam) · Son commit: `main` dalının ucu (bu belgeyi ekleyen commit)

---

## 1. Proje nedir

**Puanto** (eski adı **EroMec**): inşaat, şantiye, atölye gibi sahada ekip çalıştıran işletmeler için
personel, **puantaj** (günlük devam), **mesai**, **bordro** ve **gider** takibi. Arayüz tamamen Türkçe.

- Depo: https://github.com/usoGT/Puanto (dal `main`; herkese açık depo)
- Web: https://usogt.github.io/Puanto/ (GitHub Pages)
- Gizlilik/KVKK sayfası: https://usogt.github.io/Puanto/gizlilik.html
- Masaüstü (Windows, Electron), Android (Capacitor, APK) ve iPhone (Capacitor, TestFlight/App Store) sürümleri var.
- Paket kimliği: `app.puanto` · Sürüm: `2.0.0` (package.json)

## 2. Kullanıcıyla çalışma kuralları (çok önemli)

- Kısa, samimi Türkçe yaz ("kanka"). Kullanıcı teknik değil; komutları tek tek ver, Windows'ta `npm.cmd`.
- Commit yazarı: `usoGT <usoGT@users.noreply.github.com>`. Commit mesajına **Claude imzası / Co-Authored-By EKLEME**.
- Doğrudan `main`'e push edilir (ayrı dal / PR yok).
- Değişiklikten sonra: typecheck + birim testler + e2e geçmeli, sonra commit + push.
- Şifre, API anahtarı, `.p8` içeriği, Supabase `service_role` / `sb_secret_` anahtarı **asla** istenmez, yazılmaz, bir alana girilmez.
  Bu tür değerleri kullanıcı kendisi yapıştırır. Şartları/sözleşmeleri (Apple, Supabase) kullanıcı kendisi onaylar.
- Veri silen SQL'i Supabase'de çalıştırmadan önce kullanıcıdan açık onay alınır.

## 3. Başlangıç (yeni hesapta ilk iş)

1. Depoyu klonla (bu bilgisayarda eski oturumun klasörü silinmiş olabilir):
   ```
   git clone https://github.com/usoGT/Puanto.git Puanto
   cd Puanto
   npm.cmd ci
   npm.cmd test
   ```
   Beklenen: 100 birim testi geçer. e2e: `$env:EROMEC_OFFLINE='1'; npm.cmd run build; npx.cmd playwright test` → 3 test geçer.
2. Windows'ta bazı Android/iOS dosya yolları çok uzun; git uyarı verirse: `git config core.longpaths true`.
3. Tarayıcı sürümünü yerelde çalıştırmak için `.env.web` gerekir (depoda yok; `.env.web.example`'a bak):
   `VITE_SUPABASE_URL=https://bpaeriysvjwhvyszjoxh.supabase.co` ve `VITE_SUPABASE_ANON_KEY=<publishable anahtar>`.
   Publishable anahtarı kullanıcı Supabase panelinden (Project Settings → API Keys) kopyalar.

## 4. Mimari (kısa)

- `src/main/db/*` – bütün iş mantığı (sql.js/SQLite); masaüstünde ve tarayıcıda aynı kod.
- `src/main` – Electron ana süreç. Derlemede Supabase değerleri varsa masaüstü de girişle çalışır; yoksa tamamen çevrimdışı.
- `src/renderer` – React + Tailwind arayüz; telefonda (<768px) alt menü ve kart listeler.
- `src/web` – tarayıcı/telefon sürümü (`webApi.ts`, `engine.ts`, `sync.ts`: Supabase eşitleme).
- `supabase/*.sql` – sunucu şeması, RLS ve eşitleme işlevleri. Çalışma sırası:
  `schema → sync → uyelik → paylasim → artimli → isletme → kvkk → ekip → hesap → ayrilis → sosyal → gelir-proje → calisan`.
  **Hepsi Supabase'de çalıştırıldı ve doğrulandı.** Sunucu SQL'i `tests/pg.ts` + `tests/server-sql.test.ts` ile PGlite'ta test edilir.
- Telefon: Capacitor (`android/`, `ios/`, webDir `dist-web`), telefona özel kod `src/web/native.ts`.
- Ayrıntı: `CLAUDE.md`, `docs/TELEFON.md`.

## 5. Dış hizmetler ve kimlikler (gizli olmayan bilgiler)

| Hizmet | Bilgi |
|---|---|
| Supabase | Proje ref `bpaeriysvjwhvyszjoxh`, bölge Frankfurt (AB). SQL çalıştırmak için kullanıcı tarayıcıda supabase.com'a giriş yapar. |
| GitHub depo değişkenleri | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (ayarlı) |
| GitHub Secrets (iPhone) | `APPLE_TEAM_ID`, `APPSTORE_API_KEY_ID`, `APPSTORE_API_ISSUER_ID`, `APPSTORE_API_PRIVATE_KEY` (hepsi ekli) |
| Apple Developer | Team ID `W49B54RC6F`, Bundle ID `app.puanto` kayıtlı |
| App Store Connect | Uygulama "Puanto: Puantaj ve Bordro" (Apple ID `6841550661`), dil Türkçe, SKU `puanto` |
| App Store Connect API anahtarı | Ad "GitHub Actions", Admin, Key ID `WK23X53JMC`, Issuer ID `323effea-93ce-4b5c-a360-9fea5e26a69f` (`.p8` dosyası kullanıcıda) |
| Uygulama e-postası | `usouygulama@gmail.com` (gizlilik metnindeki iletişim adresi, ileride SMTP göndericisi) |

GitHub Actions iş akışları: `web.yml` (Pages, her push'ta), `desktop.yml` (Windows kurulum), `android.yml` (APK/AAB),
`ios.yml` (TestFlight; elle çalıştırılır: Actions → iPhone (TestFlight) → Run workflow). Hepsi yeşil.

## 6. Tarihçe

### EroMec dönemi (14–15.11.2026)
- **EroMec 1.8.0**: Windows masaüstü uygulaması (çevrimdışı), telefon arayüzü, giriş ekranı.
- Çevrimiçi sürüm: veriler Supabase ile eşitlenir (girişte indir, her kayıtta gönder, reddedilirse geri al).
- Yetki denemeleri: önce herkes yönetici; sonra her üye kendi şantiyelerini/kayıtlarını görür (uyelik.sql).
- **Faz 3**: şantiye paylaşma (paylasim.sql, sonra kullanımdan kalktı), masaüstü yedeğini hesaba aktarma
  (`src/web/importBackup.ts`), GitHub Pages yayını, şifre yenileme ekranı, Türkçe mail şablonları (`supabase/mail-sablonlari.md`).
- **Faz 4**: masaüstü girişle Supabase'e bağlanır, PC'ye günlük otomatik yedek (son 30 gün), internetsiz salt okunur açılış.
- **Faz 5–6**: Android/iPhone (Capacitor) projeleri ve iş akışları, uygulama ikonu, KVKK/gizlilik metni,
  artımlı indirme (artimli.sql), Supabase Realtime ile anlık güncelleme, telefonda PDF/Excel paylaşma.

### Puanto dönemi (15.11.2026 →)
- **Puanto 2.0**: yeni ad ve logo, paket kimliği `app.puanto`, depo `usoGT/Puanto`.
- **Çok firmalı yapı** (isletme.sql): her firma kendi işletmesi; işletmeler birbirini görmez.
  İlk girişte "Firma sahibiyim / Şef-çalışanım" seçimi; şefler 6 haneli **firma kodu** ile katılır.
- **KVKK** (kvkk.sql): kayıtta aydınlatma linki + ayrı açık rıza kutusu (zaman ve sürüm profilde), kan grubu kaldırıldı,
  firma koduna saatte 10 yanlış deneme sınırı, ihlal planı `docs/IHLAL-PROSEDURU.md`.
- **Ekip** (ekip.sql): şefler firmadaki her şeyi görür ve düzenler; üye yönetimi ve firma kodu yalnızca sahipte.
- Ana sayfada firma/şantiye seçici ve "Toplam maliyet" kartı; puantaj fırçası yalnızca tıklama ile.
- Rapor dışa aktarmada gider seçimi.

### App Store hazırlığı (01–02.12.2026)
- **Hesabımı sil** (hesap.sql, `account_delete`): Hesabım penceresinde; e-posta yazarak onay.
  Şef silinirse yalnızca hesabı gider; sahip silinirse işletme bütün verisiyle silinir. (Apple şartı + KVKK)
- iOS: yalnızca iPhone (`TARGETED_DEVICE_FAMILY = 1`), `ITSAppUsesNonExemptEncryption = false`.
- **Puantaj işe giriş–ayrılış sınırı** (ayrilis.sql, `employees.end_date`): çalışan kartında "İşten ayrılış tarihi";
  girişten önceki ve ayrılıştan sonraki günler puantajda taralı ve kilitli; sunucu da yazdırmaz. "Ayrıldı" yapılınca tarih yoksa bugün.
- **Rapor seçimi** (`ReportPick`): dışa aktarmadan önce personel maliyeti, mesai kayıtları ve giderler tek tek seçilir;
  seçilmeyen hiçbir şey listelere ve toplamlara girmez.
- Mağaza metinleri `docs/APP-STORE.md`; ekran görüntüsü betiği `scripts/store-shots.mjs`
  (çevrimdışı derlemeyi örnek verilerle 402×874 @3x = 1206×2622 açar; önce `$env:EROMEC_OFFLINE='1'; npm.cmd run build`).
- `ios.yml` düzeltmeleri: arşiv imzasız derlenir (geliştirme imzası kayıtlı test cihazı ister, hesapta cihaz yok),
  dağıtım imzası yükleme adımında API anahtarıyla atılır; Intel Mac (`macos-15-intel`, arm64 kuyruğu dolu kalıyordu);
  sunucudaki en yeni **Xcode 26+** seçilir (Apple iOS 26 SDK şartı; Nisan 2027'den itibaren Xcode 27 isteyecek).
- **iPhone çalışması #6 başarılı: derleme TestFlight'a yüklendi** (02.12.2026).

### Google / Apple ile giriş (03.12.2026)
- Kod hazır, `sosyal.sql` Supabase'de çalıştırıldı. Kurulum adımları: `docs/SOSYAL-GIRIS.md`.
- **Google ve Apple açıldı ve web'de denendi** (03.12.2026). Google Cloud projesi `puanto-516616`, OAuth client "Puanto Supabase".
  Apple: Services ID `app.puanto.web`, Key ID `4W4M5598W2` (`.p8` kullanıcıda).
- ⚠️ **Apple gizli anahtarı 01.06.2027'de sona erer**: öncesinde `node scripts/apple-secret.mjs AuthKey_4W4M5598W2.p8` ile yenile, Supabase → Apple'a yapıştır.

### Windows otomatik güncelleme (03.12.2026)
- electron-updater + GitHub Releases. Sürüm çıkarmak: package.json `version` artır → commit/push → Actions → "Masaüstü kurulumu" → Run workflow, **yayinla** işaretli (ya da `vX.Y.Z` etiketi).
  `desktop.yml` derleyip Release'i yayınlar; kurulu uygulama açılışta (ve 6 saatte bir) denetler, indirir, "yeniden başlat" diye sorar.
- İlk otomatik güncellemeli sürüm **2.0.1** (eski sürümlerden bir kez elle kurulur). Uygulama imzasız: ilk kurulumda SmartScreen uyarısı çıkar.
- **Denendi** (03.12.2026): kullanıcının bilgisayarında 2.0.1 → 2.0.2 otomatik güncellendi.
- Mac masaüstü uygulaması yok; Mac'te web sürümü (Safari → Dosya → Dock'a Ekle).

### Gelirler ve projeler (07.12.2026, sürüm 2.1.0)
- **Gelirler** (`incomes`): tarih, tutar, firma (`company_id`) ya da elle kaynak (`source`), ödeme şekli (nakit/havale/çek/senet/kart/diğer), açıklama zorunlu.
  Gelir-gider karşılaştırması yok (kullanıcı istemedi); projeye/şantiyeye bağlı değil.
- **Projeler** (`projects` + `project_files`): proje = yüklenen dosyalar (çizim/belge), şantiyeye bağlı; tür listesi Ayarlar'da (`settings.projectTypes`).
  Dosya içeriği Supabase Storage `projeler` kovasında, yol `{workspace_id}/{proje}/{uuid}-{güvenli ad}`; politikalar işletme klasörüne göre.
  Yükleme/açma yalnızca hesapla (çevrimiçi); hesapsız masaüstünde düğme kapalı. Sahip hesabını silince önce depodaki dosyalar silinir (`removeAllProjectFiles`).
- Sunucu: `supabase/gelir-proje.sql` (Supabase'e MCP ile uygulandı ve doğrulandı). Eski uygulamalar bilmedikleri tabloları yok sayar.

### Çalışan girişi (10.12.2026, web'de yayında; telefon için yeni derleme gerekir)
- Çalışan kendi hesabıyla **yalnızca kendi puantajını, mesaisini ve maaşını** görür (`StaffPortal.tsx`); işletme panelini hiç görmez.
- Her işletmenin ayrı **çalışan kodu** var (8 karakter, `workspaces.staff_code`; 6 karakterli firma kodundan ayrı). Sahip ve şefler
  Ayarlar → **Çalışan girişi**'nden linki (`…/Puanto/?calisan=KOD`) ya da kodu gönderir (`StaffSection.tsx`, `staffInvite.ts`).
- Çalışan kayıt olur → ilk ekranda "Çalışanım" → kod + ad + soyad → başvuru (`staff_links`). **Sahip** personel listesinden eşleştirene
  kadar hiçbir şey göremez (ad soyad aynıysa liste o çalışanı önerir). Bir çalışan kartına tek hesap bağlanır.
- Güvenlik: çalışanın profilinde `workspace_id` boş → bütün tablo politikaları ona kapalı; veriyi yalnızca `staff_me(period)` verir.
  `staff_links`'e politika yok (yalnızca işlevler). Şef olarak işletmeye girerse başvurusu düşer (tetik). Bordrodaki resmi/elden ayrımı çalışana gösterilmez.
- Sunucu: `supabase/calisan.sql` (Supabase'e MCP ile uygulandı ve doğrulandı, 10.12.2026). Testler `tests/server-sql.test.ts` → "çalışan girişi".

## 7. App Store Connect'te yapılanlar

- Alt başlık "Personel, mesai, gider takibi", kategori İş + Verimlilik.
- Tanıtım metni, açıklama, anahtar kelimeler, destek/pazarlama linkleri, telif "2026 Puanto" (metinler `docs/APP-STORE.md`).
- 6 ekran görüntüsü (iPhone 6,3", 1206×2622) yüklendi.
- Uygulama Gizliliği: 6 veri türü (Ad, E-posta, Telefon, Diğer finansal bilgi, Diğer kullanıcı içeriği, Kullanıcı kimliği);
  hepsi "Uygulama işlevi", "kişiye bağlı", "takip yok". **Henüz Publish edilmedi.**
- Gizlilik politikası linki girildi. Yaş derecesi **4+**. İçerik hakları: üçüncü taraf içerik yok.
- Fiyat ücretsiz; yalnızca **Türkiye** (bu yüzden AB tüccar bilgisi gerekmedi).
- İnceleme notu (İngilizce) yazıldı: uygulamanın ne yaptığı, ekranlar, hesap silme yeri, reklam/takip olmadığı.

## 8. Açık işler (sırayla)

1. ~~**TestFlight**~~ ✅ Tamam (03.12.2026): kullanıcı telefonda TestFlight ile denedi.
2. ~~**Apple inceleme için deneme hesabı**~~ ✅ Tamam (03.12.2026): `usouygulama+apple@gmail.com`, firma "Yılmaz Yapı İnşaat"
   (workspace 4), örnek veri aktarıldı ve Supabase'de dosyayla birebir doğrulandı (8 çalışan, 228 puantaj, 8 mesai, 6 gider). Şifre kullanıcıda.
3. ~~App Review Information~~ ✅ deneme hesabı, iletişim ve İngilizce not girildi (not: `docs/APP-STORE.md`).
4. **App Store incelemesi – SIRADAKİ: Apple'ın cevabını bekle. 2.2.0 (10) 17.12.2026 ~08:45'te incelemeye gönderildi** (çalışan girişi dahil).
   - 2.1.0 (9) 16.12.2026'da REDDEDİLDİ: **Guideline 3.1.1** ("işletme hesabı açma = dışarıda satın alma"). Kullanıcı App Review'a
     "tamamen ücretsiz" cevabını yazdı; inceleme notunun ilk paragrafı da bunu söylüyor (`aciklama` notu da yazar).
   - Plan A (önerilen): uygulama tamamen ücretsiz olduğunu App Review'a cevap yaz + inceleme notunun ilk paragrafı (docs/APP-STORE.md) + 2.2.0 ile yeniden gönder.
   - Plan B (A da reddedilirse): iPhone uygulamasında "Firma sahibiyim / firma oluştur" gizlenir, firma yalnızca web'den açılır (link vermeden).
   - Kullanıcıdan App Review mesajının ekran görüntüsü istendi. Kullanıcı kararı: düzeltmeyle birlikte çalışan girişi de gitsin →
     package.json **2.2.0** yapıldı (gonder, App Store sürüm numarasını package.json'dan alır). Sıra: sebebi düzelt → iPhone derlemesi (ios.yml) →
     TestFlight'ta "Hazır" → Apple mağaza `aciklama` (yeni "çalışan" bölümü) → App Review notunu ASC'de elle güncelle (docs/APP-STORE.md) → `gonder`.
   - 03.12.2026 ilk gönderim (1.0 / derleme 7) → **09.12.2026 reddedildi**: Guideline 2.3.10, açıklamada "Android" geçiyordu.
   - Düzeltildi: açıklamada başka platform/uygulama adı yok (`docs/APP-STORE.md`; Android, Windows, Google Play, WhatsApp, Drive yazma).
   - **09.12.2026 20:46 yeniden gönderildi**: sürüm **2.1.0, derleme 9** (gelirler, projeler, "// built by Üso" imzası). Onaydan sonra otomatik yayın.
   - Gizlilik formu (App Privacy): "Photos or Videos" + "Other User Content" eklendi (App Functionality, kullanıcıya bağlı, takip yok), Publish edildi.
   - Gizlilik metni (`gizlilik.html`, sürüm 2026-12-09 = `KVKK_VERSION`): gelirler, proje dosyaları, kamera/galeri izni eklendi.
   - Durum: Actions → **"Apple durumu"** (Summary'de Türkçe tablo). Açıklama yazma / derleme seçip gönderme / tanı: Actions → **"Apple mağaza"**
     (`aciklama` | `gonder` | `tani`, `scripts/apple-magaza.mjs`). Bu oturum bulutta: kullanıcının Chrome'una erişilemiyor; App Privacy formu API'de yok, onu kullanıcı yapar.
   - Ret gelirse: kullanıcıdan App Review mesajının ekran görüntüsünü iste, düzelt, `gonder` ile yeniden gönder (eski reddedilen gönderim iptal edilip yenisi açılır).
   - Not: telefonda Google/Apple ile girişten uygulamaya dönüş gerçek cihazda henüz denenmedi.
4b. ~~Google/Apple girişi kurulumu~~ ✅ Supabase'de açık. Google/Apple düğmeli iPhone derlemesi **#7** TestFlight'a yüklendi (03.12.2026); App Store'a gönderirken bu derleme seçilecek.
5. ~~**Gmail SMTP**~~ ✅ Tamam (03.12.2026): `smtp.gmail.com:465`, gönderen `usouygulama@gmail.com` / Puanto (Gmail uygulama şifresi kullanıcıda),
   Türkçe şablonlar yerleştirildi, saatlik mail sınırı 30. Şifre yenileme maili denendi, geldi.
6. **Gerçek kullanıcı denemesi**: kayıt → firma oluştur → şef firma koduyla katılır.
7. **Avukat kontrolü**: kayıt formundaki açık rıza metni ve `src/renderer/public/gizlilik.html`.
8. Android Play Store: **şimdilik gerekmiyor** (kullanıcı kararı, 03.12.2026). İleride istenirse: Play Console hesabı + imza anahtarı + 4 Secret (`docs/TELEFON.md`).
8b. **Çalışan girişi telefona**: 2.2.0 ile App Store'a gidecek (madde 4). Masaüstü **v2.2.0** GitHub Releases'ta yayında (17.12.2026). iPhone 2.2.0 derleme 10.
9. ~~Gelirler/Projeler yayını~~ ✅ Masaüstü **v2.1.0** GitHub Releases'ta yayında. iPhone 2.1.0 (9) TestFlight'ta ve incelemede.
   Dosya yükleme gerçekte denendi: kullanıcı 5 DWG dosyası yükledi (Türkçe adlar), Supabase'de kayıtlarla eşleşiyor.
10. **GitHub "Contributors 2" (claude görünüyor)**: depoda Claude'un izi yok (59 commit, hepsi usoGT; contributors ve stats API'si yalnız usoGT).
   Kenar çubuğu eski önbellek. Düzelmezse kullanıcı support.github.com'a "refresh contributors cache" diye yazacak. Depoyu silme/yeniden adlandırma:
   Pages adresi (gizlilik linki, Apple), güncelleme (Releases) buna bağlı.

11. **Nisan 2027'den önce: iPhone derlemesini Xcode 27 (iOS 27 SDK) ile yap.** Apple 2.2.0 (10) yüklemesinde ITMS-90725 uyarısı verdi
   (iOS 26.2 SDK ile derlenmiş; Nisan 2027'den sonra yükleme kabul edilmez). Şu an `ios.yml` `macos-15-intel` → Xcode 26.3.
   Xcode 27 macOS 26 ister: `runs-on`'u `macos-26` (ya da intel karşılığı) yapıp "Xcode 2[6-9]" seçimini 27'ye çekmek, bir TestFlight derlemesiyle denemek gerekir.
   Mevcut incelemeyi etkilemez.

12. **App Store ret riski denetimi (18.12.2026)** — yapılanlar ve kalan riskler:
   - ✅ Rıza ekranında ve firma seçme ekranında da "Hesabım / hesabı sil" (5.1.1(v)); önceden bu ekranlarda hesap silinemiyordu.
   - ✅ iPhone uygulamasında "Masaüstü yedeğini aktar" gizli (başka platform anılmasın, 2.3.10).
   - ✅ Gizlilik metnine çalışan girişi eklendi (sürüm 2026-12-18 = `KVKK_VERSION`).
   - ✅ Deneme hesabına (workspace 4) 2–18 Aralık puantajı, 3 gelir, 3 proje eklendi (boş ekran görünmesin).
   - Bu kod düzeltmeleri incelemedeki 2.2.0 (10)'da YOK; sonraki derlemeye girer (web'de yayında).
   - Kalan riskler: 3.1.1 (firma açma; B planı hazır), Apple ile girişte hesap silinirken Apple token'ının iptal edilmemesi
     (Apple bunu istiyor; Supabase Edge Function + Apple anahtarı gerekir, henüz yok), 4.2 (web tabanlı uygulama; şimdiye kadar sorun çıkmadı).
   - Uygulama yalnızca iPhone (TARGETED_DEVICE_FAMILY=1); Apple iPad'de iPhone uyumluluk modunda dener.

## 9. Bilinen notlar

- GitHub Actions'ta Node 20 uyarısı var (checkout@v4, setup-node@v4); şimdilik zararsız, ileride v5'e geçilebilir.
- Supabase varsayılan mail servisi saatte birkaç mail gönderir; SMTP kurulana kadar kayıt onay mailleri gecikebilir.
- İç adlarda "eromec" geçer (`window.eromec`, `EROMEC_*`, `eromec.db`); bilerek değiştirilmedi.
- Masaüstü ilk açılışta eski `%APPDATA%\EroMec` verisini yeni klasöre kopyalar.
