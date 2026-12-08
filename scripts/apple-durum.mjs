// App Store Connect'ten Puanto'nun inceleme/yayın durumunu ve son derlemeleri okur (yalnızca okur, hiçbir şeyi değiştirmez).
// Actions → "Apple durumu" → Run workflow ile çalışır; anahtarlar depo Secrets'tan gelir (TestFlight'takilerle aynı).
// Sonuç Actions sayfasında, çalışmanın özetinde (Summary) Türkçe tablo olarak görünür.
import { createPrivateKey, sign } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const BUNDLE_ID = 'app.puanto';
const { APPSTORE_API_KEY_ID: kid, APPSTORE_API_ISSUER_ID: iss, APPSTORE_API_PRIVATE_KEY: pem, GITHUB_STEP_SUMMARY } = process.env;
if (!kid || !iss || !pem) {
  console.error('APPSTORE_API_KEY_ID / APPSTORE_API_ISSUER_ID / APPSTORE_API_PRIVATE_KEY eksik.');
  process.exit(1);
}

const b64url = (b) => Buffer.from(b).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = b64url(JSON.stringify({ alg: 'ES256', kid, typ: 'JWT' }));
const body = b64url(JSON.stringify({ iss, iat: now, exp: now + 15 * 60, aud: 'appstoreconnect-v1' }));
const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: createPrivateKey(pem), dsaEncoding: 'ieee-p1363' });
const token = `${head}.${body}.${b64url(sig)}`;

async function get(path) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`${path} → ${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.json();
}

const STATE = {
  PREPARE_FOR_SUBMISSION: 'Gönderime hazırlanıyor (henüz gönderilmedi)',
  READY_FOR_REVIEW: 'İncelemeye hazır',
  WAITING_FOR_REVIEW: 'İnceleme sırasında bekliyor',
  IN_REVIEW: 'Şu an inceleniyor',
  PENDING_DEVELOPER_RELEASE: 'ONAYLANDI – senin "Release" demeni bekliyor',
  PENDING_APPLE_RELEASE: 'Onaylandı – Apple yayına alıyor',
  PROCESSING_FOR_DISTRIBUTION: 'Onaylandı – yayına hazırlanıyor',
  READY_FOR_DISTRIBUTION: "YAYINDA (App Store'da)",
  READY_FOR_SALE: "YAYINDA (App Store'da)",
  REJECTED: 'REDDEDİLDİ – sebebi App Store Connect → App Review mesajlarında',
  METADATA_REJECTED: 'Bilgiler reddedildi – App Review mesajına bak',
  DEVELOPER_REJECTED: 'İncelemeden geri çekildi',
  INVALID_BINARY: 'Derleme geçersiz',
  ACCEPTED: 'Kabul edildi',
  COMPLETE: 'Tamamlandı',
  UNRESOLVED_ISSUES: 'ÇÖZÜLMEMİŞ SORUN VAR – App Review mesajına bak',
  CANCELING: 'İptal ediliyor',
};
const tr = (s) => (s ? `${STATE[s] ?? s} (${s})` : '-');
const date = (s) => (s ? new Date(s).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }) : '-');

const apps = await get(`/v1/apps?filter[bundleId]=${BUNDLE_ID}&fields[apps]=name,bundleId`);
const app = apps.data[0];
if (!app) throw new Error(`${BUNDLE_ID} bulunamadı`);

const versions = await get(`/v1/apps/${app.id}/appStoreVersions?limit=5&fields[appStoreVersions]=versionString,appStoreState,appVersionState,createdDate,releaseType`);
const subs = await get(`/v1/reviewSubmissions?filter[app]=${app.id}&limit=5&fields[reviewSubmissions]=state,submittedDate,platform`).catch((e) => ({ data: [], error: e.message }));
const builds = await get(`/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=6&fields[builds]=version,processingState,uploadedDate,expired,preReleaseVersion&include=preReleaseVersion&fields[preReleaseVersions]=version`);
const pre = Object.fromEntries((builds.included ?? []).map((x) => [x.id, x.attributes.version]));

let md = `## ${app.attributes.name} – App Store durumu\n\n_Sorgu: ${date(new Date().toISOString())}_\n\n### App Store sürümleri\n| Sürüm | Durum | Yayın şekli | Oluşturma |\n|---|---|---|---|\n`;
for (const v of versions.data) {
  const a = v.attributes;
  md += `| ${a.versionString} | ${tr(a.appVersionState ?? a.appStoreState)} | ${a.releaseType === 'MANUAL' ? 'Elle (Release düğmesi)' : a.releaseType === 'AFTER_APPROVAL' ? 'Onaydan sonra otomatik' : a.releaseType ?? '-'} | ${date(a.createdDate)} |\n`;
}
md += `\n### İnceleme gönderimleri\n| Gönderim | Durum |\n|---|---|\n`;
for (const s of subs.data) md += `| ${date(s.attributes.submittedDate)} | ${tr(s.attributes.state)} |\n`;
if (subs.error) md += `| (okunamadı) | ${subs.error.slice(0, 120)} |\n`;
md += `\n### Son derlemeler (TestFlight)\n| Sürüm (derleme) | İşlenme | Yükleme |\n|---|---|---|\n`;
for (const b of builds.data) {
  const a = b.attributes;
  const pv = pre[b.relationships?.preReleaseVersion?.data?.id] ?? '?';
  md += `| ${pv} (${a.version}) | ${a.processingState === 'VALID' ? 'Hazır' : a.processingState}${a.expired ? ' · süresi doldu' : ''} | ${date(a.uploadedDate)} |\n`;
}

console.log(md);
if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, md);
