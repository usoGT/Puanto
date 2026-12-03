# Google ve Apple ile giriş – kurulum

Kod hazır (03.12.2026). Düğmeler Supabase'de ilgili yöntem **açılınca** kendiliğinden görünür; kapalıyken hiçbir şey değişmez.
iPhone'da Apple kuralı gereği Google düğmesi yalnızca Apple girişi de açıksa görünür.
Telefon uygulamalarında düğmeler için **yeni derleme** gerekir (dönüş adresi `app.puanto://auth` yeni derlemede).

Gizli değerleri (client secret, `.p8`) kullanıcı kendisi yapıştırır; depoya ya da sohbete yazılmaz.

Supabase dönüş adresi (her iki sağlayıcıda da girilecek):
`https://bpaeriysvjwhvyszjoxh.supabase.co/auth/v1/callback`

## 1. Supabase → Authentication → URL Configuration
- **Site URL**: `https://usogt.github.io/Puanto/`
- **Redirect URLs**: `https://usogt.github.io/Puanto/**` ve `app.puanto://auth` (yoksa ekle)

## 2. Google
1. https://console.cloud.google.com → yeni proje "Puanto".
2. **Google Auth Platform → Branding**: uygulama adı Puanto, destek e-postası `usouygulama@gmail.com`,
   gizlilik linki `https://usogt.github.io/Puanto/gizlilik.html`, yetkili alan `supabase.co` ve `usogt.github.io`.
   Audience: **External**, sonra **Publish app** (Testing'de kalırsa yalnızca test kullanıcıları girebilir).
3. **Clients → Create client → Web application**, Authorized redirect URI: yukarıdaki Supabase dönüş adresi.
4. Client ID ve Client secret → Supabase → Authentication → Sign In / Providers → **Google** → aç, yapıştır, Save.

## 3. Apple (Apple Developer hesabı)
1. **Identifiers → App IDs → app.puanto** → Capabilities'de **Sign In with Apple** işaretle → Save.
2. **Identifiers → +** → **Services IDs** → açıklama "Puanto Web", kimlik `app.puanto.web` → Register.
   Sonra aç → **Sign In with Apple** işaretle → Configure: Primary App ID `app.puanto`,
   Domains `bpaeriysvjwhvyszjoxh.supabase.co`, Return URL yukarıdaki Supabase dönüş adresi → Save.
3. **Keys → +** → ad "Puanto Sign in with Apple", **Sign In with Apple** işaretle (Configure → app.puanto) → indir (`.p8`, bir kez inebilir).
4. Supabase → Authentication → Sign In / Providers → **Apple** → aç:
   Client IDs: `app.puanto.web,app.puanto`; Secret Key: `.p8`'den üretilen gizli anahtar:
   `node scripts/apple-secret.mjs C:\...\AuthKey_4W4M5598W2.p8` (Key ID `4W4M5598W2`; .p8 yalnızca bilgisayarda okunur).
   **Bu gizli anahtar 6 ayda bir yenilenmeli** (Apple kuralı; betik 180 gün verir ve son tarihi yazar); yenilenmezse Apple girişi durur.

## 4. Telefonlar
- iPhone: Actions → iPhone (TestFlight) → Run workflow; Android: Android iş akışı.

## KVKK
Google/Apple ile kayıtta form olmadığı için rıza ayrıca alınır: kayıt sekmesinde kutu işaretlenmeden düğme çalışmaz
(işaretliyse dönüşte rıza kendiliğinden kaydedilir); giriş sekmesinden gelen yeni hesaba girişten sonra
"Son bir adım" ekranında rıza sorulur (`ConsentSetup`, `kvkk_consent`, sosyal.sql). Rızası olmayan eski hesaplar da bu ekranı bir kez görür.
