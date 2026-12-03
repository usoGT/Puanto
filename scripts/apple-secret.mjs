// Apple ile giriş için Supabase'e girilen "Secret Key (for OAuth)" değerini üretir.
// .p8 dosyası yalnızca bu bilgisayarda okunur, hiçbir yere gönderilmez.
// Kullanım:  node apple-secret.mjs C:\Users\...\AuthKey_4W4M5598W2.p8
// Apple bu anahtarı en fazla 6 ay geçerli sayar: süresi dolmadan yeniden üretip Supabase'e yapıştır.
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const TEAM_ID = 'W49B54RC6F';
const CLIENT_ID = 'app.puanto.web'; // Services ID
const file = process.argv[2];
if (!file) {
  console.error('Kullanım: node apple-secret.mjs <AuthKey_XXXXXXXXXX.p8 dosyasının yolu>');
  process.exit(1);
}
const keyId = process.argv[3] ?? /AuthKey_([A-Z0-9]{10})\.p8$/i.exec(basename(file))?.[1];
if (!keyId) {
  console.error('Key ID dosya adından okunamadı. İkinci değer olarak yaz: node apple-secret.mjs dosya.p8 4W4M5598W2');
  process.exit(1);
}

const b64url = (b) => Buffer.from(b).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const exp = now + 180 * 24 * 60 * 60; // 180 gün (Apple sınırı ~6 ay)
const header = b64url(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
const payload = b64url(JSON.stringify({ iss: TEAM_ID, iat: now, exp, aud: 'https://appleid.apple.com', sub: CLIENT_ID }));
const key = createPrivateKey(readFileSync(file, 'utf8'));
const signature = sign('sha256', Buffer.from(`${header}.${payload}`), { key, dsaEncoding: 'ieee-p1363' });

const d = new Date(exp * 1000);
const p = (n) => String(n).padStart(2, '0');
console.log('\nSupabase → Apple → "Secret Key (for OAuth)" kutusuna şunu yapıştır:\n');
console.log(`${header}.${payload}.${b64url(signature)}`);
console.log(`\nSon geçerlilik: ${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} — bu tarihten önce yeniden üret.\n`);
