// App Store Connect'te Puanto'nun mağaza sürümünü günceller (Actions → "Apple mağaza" → Run workflow).
//   islem=aciklama : docs/APP-STORE.md'deki "Açıklama"yı ve tanıtım metnini Türkçe sayfaya yazar
//   islem=gonder   : sürüm numarasını package.json'dakine çeker, en son işlenmiş derlemeyi seçer ve incelemeye gönderir
// Anahtarlar depo Secrets'tan (TestFlight'takilerle aynı). Sonuç çalışmanın Summary sayfasında.
import { createPrivateKey, sign } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';

const BUNDLE_ID = 'app.puanto';
const islem = process.argv[2];
const { APPSTORE_API_KEY_ID: kid, APPSTORE_API_ISSUER_ID: iss, APPSTORE_API_PRIVATE_KEY: pem, GITHUB_STEP_SUMMARY } = process.env;
if (!kid || !iss || !pem) throw new Error('APPSTORE_API_* Secrets eksik.');
if (!['aciklama', 'gonder', 'tani'].includes(islem)) throw new Error('İşlem: aciklama | gonder | tani');

const b64url = (b) => Buffer.from(b).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = b64url(JSON.stringify({ alg: 'ES256', kid, typ: 'JWT' }));
const body = b64url(JSON.stringify({ iss, iat: now, exp: now + 15 * 60, aud: 'appstoreconnect-v1' }));
const token = `${head}.${body}.${b64url(sign('sha256', Buffer.from(`${head}.${body}`), { key: createPrivateKey(pem), dsaEncoding: 'ieee-p1363' }))}`;

async function api(method, path, data) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify({ data }) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status}\n${text.slice(0, 800)}`);
  return text ? JSON.parse(text) : {};
}
const out = [];
const log = (s) => { console.log(s); out.push(s); };

const app = (await api('GET', `/v1/apps?filter[bundleId]=${BUNDLE_ID}`)).data[0];
// Düzenlenebilir sürüm: yayında olmayan en yeni sürüm
const versions = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?limit=10&filter[platform]=IOS`)).data;
const version = versions.find((v) => !['READY_FOR_SALE', 'READY_FOR_DISTRIBUTION', 'REMOVED_FROM_SALE', 'REPLACED_WITH_NEW_VERSION'].includes(v.attributes.appStoreState));
if (!version) throw new Error('Düzenlenebilir App Store sürümü yok.');
log(`Sürüm: ${version.attributes.versionString} · durum: ${version.attributes.appStoreState}`);

if (islem === 'aciklama') {
  const md = readFileSync(new URL('../docs/APP-STORE.md', import.meta.url), 'utf8');
  const section = (h) => {
    const m = new RegExp(`^## ${h}[^\\n]*\\n([\\s\\S]*?)(?=^## )`, 'm').exec(md);
    if (!m) throw new Error(`APP-STORE.md'de "${h}" yok`);
    return m[1].split('\n').filter((l) => !/^\(.*\)$/.test(l.trim())).join('\n').trim();
  };
  const description = section('Açıklama');
  const promotionalText = section('Tanıtım metni');
  if (/android|google play|windows/i.test(description)) throw new Error('Açıklamada başka platform adı var (Apple 2.3.10).');
  const locs = (await api('GET', `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`)).data;
  for (const l of locs) {
    await api('PATCH', `/v1/appStoreVersionLocalizations/${l.id}`, { type: 'appStoreVersionLocalizations', id: l.id, attributes: { description, promotionalText } });
    log(`Açıklama güncellendi: ${l.attributes.locale} (${description.length} karakter)`);
  }
  // İnceleme notu: "App Review notu" bölümündeki kod bloğu
  const note = /^## App Review notu[^\n]*\n[\s\S]*?```\n([\s\S]*?)\n```/m.exec(md)?.[1]?.trim();
  if (!note) throw new Error("APP-STORE.md'de App Review notu bulunamadı");
  if (note.length > 4000) throw new Error(`İnceleme notu çok uzun (${note.length}/4000)`);
  const detail = await api('GET', `/v1/appStoreVersions/${version.id}/appStoreReviewDetail`).then((x) => x.data).catch(() => null);
  if (!detail) throw new Error('İnceleme bilgisi (App Review Information) bulunamadı; önce App Store Connect\'te bir kez doldurulmalı.');
  await api('PATCH', `/v1/appStoreReviewDetails/${detail.id}`, { type: 'appStoreReviewDetails', id: detail.id, attributes: { notes: note } });
  log(`İnceleme notu güncellendi (${note.length} karakter).`);
}

if (islem === 'gonder') {
  const pkgVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  const builds = await api('GET', `/v1/builds?filter[app]=${app.id}&filter[preReleaseVersion.version]=${pkgVersion}&filter[processingState]=VALID&filter[expired]=false&sort=-uploadedDate&limit=1`);
  const build = builds.data[0];
  if (!build) throw new Error(`${pkgVersion} sürümünde işlenmiş derleme yok (TestFlight'ta "Hazır" olmalı).`);
  await api('PATCH', `/v1/appStoreVersions/${version.id}`, {
    type: 'appStoreVersions', id: version.id, attributes: { versionString: pkgVersion },
    relationships: { build: { data: { type: 'builds', id: build.id } } },
  });
  log(`Sürüm numarası ${pkgVersion}, derleme ${build.attributes.version} seçildi.`);

  // Gönderim: açık (READY_FOR_REVIEW) olan varsa o; reddedilmiş (UNRESOLVED_ISSUES) gönderimdeki eski öğe temizlenip
  // sürüm yeniden eklenir; olmazsa eski gönderim iptal edilip yenisi açılır.
  const subs = (await api('GET', `/v1/reviewSubmissions?filter[app]=${app.id}&filter[platform]=IOS&limit=10`)).data;
  const newSub = async () => (await api('POST', '/v1/reviewSubmissions', { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: app.id } } } })).data;
  const addItem = (sid) => api('POST', '/v1/reviewSubmissionItems', {
    type: 'reviewSubmissionItems',
    relationships: { reviewSubmission: { data: { type: 'reviewSubmissions', id: sid } }, appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } },
  });
  const submit = (sid) => api('PATCH', `/v1/reviewSubmissions/${sid}`, { type: 'reviewSubmissions', id: sid, attributes: { submitted: true } });
  const prepare = async (sid) => {
    const items = (await api('GET', `/v1/reviewSubmissions/${sid}/items?include=appStoreVersion`)).data;
    for (const i of items) {
      if (i.attributes.state === 'REJECTED' || i.attributes.state === 'REMOVED') {
        await api('DELETE', `/v1/reviewSubmissionItems/${i.id}`).then(() => log(`Eski öğe silindi (${i.attributes.state}).`)).catch((e) => log(`Eski öğe silinemedi: ${e.message.split('\n')[0]}`));
      }
    }
    const left = (await api('GET', `/v1/reviewSubmissions/${sid}/items?include=appStoreVersion`)).data;
    if (!left.some((i) => i.relationships?.appStoreVersion?.data?.id === version.id && i.attributes.state !== 'REJECTED')) {
      await addItem(sid).then(() => log('Sürüm gönderime eklendi.')).catch((e) => log(`Sürüm eklenemedi: ${e.message}`));
    }
  };
  let sub = subs.find((s) => s.attributes.state === 'READY_FOR_REVIEW') ?? subs.find((s) => s.attributes.state === 'UNRESOLVED_ISSUES');
  if (!sub) { sub = await newSub(); log('Yeni inceleme gönderimi açıldı.'); } else log(`Mevcut gönderim kullanılıyor (${sub.attributes.state}).`);
  await prepare(sub.id);
  try {
    await submit(sub.id);
  } catch (e) {
    if (sub.attributes.state !== 'UNRESOLVED_ISSUES') throw e;
    log(`Eski gönderimle olmadı (${e.message.split('\n')[0]}); iptal edilip yenisi açılıyor.`);
    await api('PATCH', `/v1/reviewSubmissions/${sub.id}`, { type: 'reviewSubmissions', id: sub.id, attributes: { canceled: true } });
    sub = await newSub();
    // İptal Apple tarafında hemen oturmaz: sürüm bir süre "başka gönderimde" görünür, birkaç kez denenir.
    for (let i = 1; ; i++) {
      try {
        await addItem(sub.id);
        break;
      } catch (err) {
        if (i >= 8 || !/ITEM_PART_OF_ANOTHER_SUBMISSION/.test(err.message)) throw err;
        log(`Eski gönderimin iptali bekleniyor (${i}/8)…`);
        await new Promise((r) => setTimeout(r, 20_000));
      }
    }
    log('Yeni gönderim açıldı, sürüm eklendi.');
    await submit(sub.id);
  }
  log('İNCELEMEYE GÖNDERİLDİ ✅');
}

if (islem === 'tani') {
  const show = (t, x) => console.log(`\n### ${t}\n${JSON.stringify(x, null, 1).slice(0, 4000)}`);
  show('sürüm', version.attributes);
  const b = await api('GET', `/v1/appStoreVersions/${version.id}/build`).catch((e) => e.message);
  show('derleme', b.data?.attributes ?? b);
  if (b.data) show('derleme beta ayrıntı', await api('GET', `/v1/builds/${b.data.id}/buildBetaDetail`).then((x) => x.data.attributes).catch((e) => e.message));
  const subs = (await api('GET', `/v1/reviewSubmissions?filter[app]=${app.id}&limit=10`)).data;
  for (const sb of subs) {
    show(`gönderim ${sb.id}`, sb.attributes);
    show('öğeler', (await api('GET', `/v1/reviewSubmissions/${sb.id}/items`)).data.map((i) => ({ id: i.id, ...i.attributes, v: i.relationships?.appStoreVersion?.data })));
  }
  show('yaş derecesi', await api('GET', `/v1/appStoreVersions/${version.id}/ageRatingDeclaration`).then((x) => x.data.attributes).catch((e) => e.message));
  show('inceleme bilgisi', await api('GET', `/v1/appStoreVersions/${version.id}/appStoreReviewDetail`).then((x) => Object.keys(x.data.attributes).filter((k) => x.data.attributes[k] == null)).catch((e) => e.message));
  show('yerelleştirmeler', (await api('GET', `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`)).data.map((l) => ({ locale: l.attributes.locale, empty: Object.keys(l.attributes).filter((k) => !l.attributes[k]) })));
  show('uygulama bilgisi', (await api('GET', `/v1/apps/${app.id}/appInfos`)).data.map((i) => i.attributes));
}

if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `## Apple mağaza: ${islem}\n\n${out.map((s) => `- ${s}`).join('\n')}\n`);
