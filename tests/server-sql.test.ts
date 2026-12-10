// Sunucu SQL'i (supabase/*.sql) gerçek Postgres'te (PGlite) kurulur ve yetki kuralları denenir.
import { beforeAll, describe, expect, it } from 'vitest';
import { openPg, type Pg } from './pg';

let pg: Pg;
beforeAll(async () => {
  pg = await openPg();
}, 60_000);

let seq = 0;
/** Yeni üye açar ve kendi işletmesini kurdurur (sahip) */
async function owner(email: string, ws = `İşletme ${++seq}`) {
  const id = await pg.addUser(email, email.split('@')[0]);
  await pg.rpc(id, 'workspace_create', { ws_name: ws });
  return id;
}
/** Yeni üye açar ve verilen sahibin işletmesine ekletir */
async function member(email: string, ownerId: string) {
  const id = await pg.addUser(email, email.split('@')[0]);
  await pg.rpc(ownerId, 'workspace_add_member', { member_email: email });
  return id;
}
const firstCompany = async (u: string) => (await pg.as<{ id: number }>(u, 'select id from companies order by id limit 1'))[0].id;

describe('işletmeler', () => {
  it('işletme açınca varsayılan listeler kopyalanır; işletmeler birbirini görmez', async () => {
    const a = await owner('ws-a@x.com', 'Yılmaz İnşaat');
    const b = await owner('ws-b@x.com', 'Demir Yapı');

    const full = await pg.rpc<{ data: Record<string, Record<string, unknown>[]>; me: { workspaceName: string; workspaceRole: string; role: string } }>(a, 'pull_all');
    expect(full.me).toMatchObject({ workspaceName: 'Yılmaz İnşaat', workspaceRole: 'owner', role: 'admin' });
    expect(full.data.companies.map((c) => c.name)).toEqual(['Yılmaz İnşaat']);
    expect(full.data.settings.find((s) => s.key === 'companyName')?.value).toBe('Yılmaz İnşaat');
    expect(full.data.settings.find((s) => s.key === 'appName')?.value).toBe('Puanto');
    expect(full.data.expense_categories).toHaveLength(6);
    expect(full.data.attendance_statuses).toHaveLength(8);
    expect(Object.keys(full.data.companies[0])).not.toContain('workspace_id');

    // Aynı ad, aynı ayar anahtarı, aynı çalışan numarası iki işletmede ayrı ayrı olabilir
    await pg.rpc(a, 'apply_changes', { changes: { deletes: [], upserts: [{ t: 'settings', row: { key: 'companyName', value: 'Yılmaz Ltd.' } }] } });
    expect((await pg.as<{ value: string }>(b, `select value from settings where key = 'companyName'`))[0].value).toBe('Demir Yapı');
    expect(await pg.rpc(a, 'next_employee_no')).toBe('P0001');
    await pg.as(a, `insert into employees (employee_no, full_name, position) values ('P0001', 'A Usta', 'Usta')`);
    expect(await pg.rpc(a, 'next_employee_no')).toBe('P0002');
    expect(await pg.rpc(b, 'next_employee_no')).toBe('P0001');
    await pg.as(b, `insert into employees (employee_no, full_name, position) values ('P0001', 'B Usta', 'Usta')`);

    // B, A'nın hiçbir kaydını görmez ve değiştiremez
    for (const t of ['companies', 'employees', 'expense_categories', 'attendance_statuses']) {
      const rowsB = await pg.as<{ workspace_id: number }>(b, `select workspace_id from ${t}`);
      expect(new Set(rowsB.map((r) => r.workspace_id)).size).toBe(1);
    }
    const aCompany = await firstCompany(a);
    await expect(pg.rpc(b, 'apply_changes', { changes: { deletes: [], upserts: [{ t: 'companies', row: { id: aCompany, name: 'Ele geçirildi' } }] } })).rejects.toThrow();
    await pg.rpc(b, 'apply_changes', { changes: { deletes: [{ t: 'companies', pk: String(aCompany) }], upserts: [] } });
    expect((await pg.as(a, 'select * from companies where id = $1', [aCompany])).length).toBe(1);

    // Puantaj fırçası bağı işletme içinde çalışır
    const [e] = await pg.as<{ id: number }>(a, `select id from employees limit 1`);
    await pg.as(a, `insert into attendance (employee_id, date, status) values ($1, '2026-11-02', 'X')`, [e.id]);
  });

  it('işletmesi olmayan kişi hiçbir şey göremez ve yazamaz', async () => {
    await owner('ws-c@x.com');
    const lone = await pg.addUser('yalniz@x.com');
    const full = await pg.rpc<{ data: Record<string, unknown[]>; me: { workspaceId: number | null } }>(lone, 'pull_all');
    expect(full.me.workspaceId).toBeNull();
    expect(Object.values(full.data).every((rows) => rows.length === 0)).toBe(true);
    await expect(pg.rpc(lone, 'apply_changes', { changes: { deletes: [], upserts: [{ t: 'settings', row: { key: 'x', value: 'y' } }] } })).rejects.toThrow(/işletme açın/);
  });

  it('üye ekleme, davet, çıkarma ve ayrılma', async () => {
    const o = await owner('ws-sahip@x.com', 'Kaya Mekanik');
    const m = await member('ws-uye@x.com', o);
    expect((await pg.rpc<{ workspaceRole: string }>(m, 'me_json')).workspaceRole).toBe('member');

    // Kayıtlı olmayan e-posta: davet bekler, kayıt olunca katılır
    expect(await pg.rpc(o, 'workspace_add_member', { member_email: 'Yeni@X.com' })).toMatchObject({ pending: true });
    const list = await pg.as<{ email: string; pending: boolean }>(o, 'select * from workspace_members()');
    expect(list.map((r) => [r.email, r.pending])).toEqual(expect.arrayContaining([['ws-sahip@x.com', false], ['ws-uye@x.com', false], ['yeni@x.com', true]]));
    const n = await pg.addUser('yeni@x.com');
    expect((await pg.rpc<{ workspaceName: string }>(n, 'me_json')).workspaceName).toBe('Kaya Mekanik');

    // Üye ekleyemez; başka işletmedeki kişi eklenemez
    await expect(pg.rpc(m, 'workspace_add_member', { member_email: 'kim@x.com' })).rejects.toThrow(/yalnızca işletme sahibi/);
    await owner('ws-baska@x.com');
    await expect(pg.rpc(o, 'workspace_add_member', { member_email: 'ws-baska@x.com' })).rejects.toThrow(/başka bir işletmede/);

    // Sahip çıkarılamaz; üye ayrılabilir; sahip üyeyi çıkarabilir
    await expect(pg.rpc(m, 'workspace_remove_member', { member_id: o })).rejects.toThrow(/çıkarılamaz/);
    await pg.rpc(n, 'workspace_remove_member', { member_id: n });
    expect((await pg.rpc<{ workspaceId: number | null }>(n, 'me_json')).workspaceId).toBeNull();
    await pg.rpc(o, 'workspace_remove_member', { member_id: m });
    expect((await pg.as(m, 'select * from companies')).length).toBe(0);
    await expect(pg.rpc(o, 'workspace_create', { ws_name: 'İkinci' })).rejects.toThrow(/Zaten/);
  });
});

describe('ekip görünürlüğü (ekip.sql)', () => {
  it('şef firmadaki her şeyi görür ve düzenler; başka firma hiçbir şey görmez; çıkarılınca göremez', async () => {
    const boss = await owner('p-patron@x.com');
    const chief = await member('p-sef@x.com', boss);
    const other = await owner('p-yabanci@x.com');
    const c = await firstCompany(boss);
    const [s] = await pg.as<{ id: number }>(boss, `insert into sites (company_id, name) values ($1, 'Sahibin Şantiyesi') returning id`, [c]);
    await pg.as(boss, `insert into employees (employee_no, full_name, position, site_id) values ('P9001', 'Usta Bir', 'Usta', $1)`, [s.id]);
    await pg.as(boss, `insert into employees (employee_no, full_name, position) values ('P9003', 'Şantiyesiz Usta', 'Usta')`);

    // Şef hiçbir paylaşım olmadan sahibin şantiyesini ve bütün çalışanları görür
    expect((await pg.as(chief, 'select * from sites')).length).toBe(1);
    expect((await pg.as(chief, 'select * from employees')).length).toBe(2);
    expect((await pg.rpc<{ data: Record<string, unknown[]> }>(chief, 'pull_all')).data.employees).toHaveLength(2);
    // ve düzenleyebilir
    await pg.as(chief, `insert into employees (employee_no, full_name, position, site_id) values ('P9002', 'Usta İki', 'Usta', $1)`, [s.id]);
    expect((await pg.as(boss, 'select * from employees')).length).toBe(3);

    // Başka firma görmez, kayıt da ekleyemez
    expect((await pg.as(other, 'select * from employees')).length).toBe(0);
    expect((await pg.as(other, 'select * from sites')).length).toBe(0);
    await expect(pg.as(other, `insert into employees (employee_no, full_name, position, site_id) values ('P9100', 'Sızma', 'Usta', $1)`, [s.id])).rejects.toThrow();

    // Üye yönetimi ve firma kodu hâlâ yalnızca sahipte
    await expect(pg.rpc(chief, 'workspace_code')).rejects.toThrow(/yalnızca işletme sahibi/);
    await expect(pg.rpc(chief, 'workspace_add_member', { member_email: 'x@x.com' })).rejects.toThrow(/yalnızca işletme sahibi/);

    // Firmadan çıkarılan şef artık hiçbir şey görmez
    await pg.rpc(boss, 'workspace_remove_member', { member_id: chief });
    expect((await pg.as(chief, 'select * from employees')).length).toBe(0);
  });
});

describe('artımlı indirme', () => {
  it('pull_since yalnızca değişenleri ve silinenleri verir; başka işletmenin silmeleri görünmez', async () => {
    const a = await owner('art-a@x.com');
    const b = await owner('art-b@x.com');
    const c = await firstCompany(a);
    const [s] = await pg.as<{ id: number }>(a, `insert into sites (company_id, name) values ($1, 'Ş-art') returning id`, [c]);
    const full = await pg.rpc<{ serverTime: string; data: Record<string, unknown[]> }>(a, 'pull_all');
    expect(Object.keys(full.data.sites[0] as object)).not.toContain('_changed_at');

    const t0 = full.serverTime;
    const [e] = await pg.as<{ id: number }>(a, `insert into employees (employee_no, full_name, position, site_id) values ('P7001', 'Yeni', 'Usta', $1) returning id`, [s.id]);
    await pg.as(a, `update sites set address = 'Yeni adres' where id = $1`, [s.id]);

    const inc = await pg.rpc<{ data: Record<string, { id: number }[]>; me: { siteIds: number[] } }>(a, 'pull_since', { since: t0 });
    expect(inc.data.employees.map((r) => r.id)).toEqual([e.id]);
    expect(inc.data.sites.map((r) => r.id)).toEqual([s.id]);
    expect(inc.data.companies).toBeUndefined();
    expect(inc.me.siteIds).toContain(s.id);
    expect((await pg.rpc<{ data: Record<string, unknown[]> }>(b, 'pull_since', { since: t0 })).data.employees).toBeUndefined();

    await pg.as(a, 'delete from employees where id = $1', [e.id]);
    expect((await pg.rpc<{ deletes: { t: string; pk: string }[] }>(a, 'pull_since', { since: t0 })).deletes).toContainEqual({ t: 'employees', pk: String(e.id) });
    expect((await pg.rpc<{ deletes: unknown[] }>(b, 'pull_since', { since: t0 })).deletes).toEqual([]);
    await expect(pg.rpc(a, 'pull_since', { since: '2020-01-01T00:00:00Z' })).rejects.toThrow(/baştan/);
  });

  it('apply_changes ile gelen satırlar da değişmiş sayılır; tablolar realtime yayınında', async () => {
    const a = await owner('art-c@x.com');
    const t0 = (await pg.rpc<{ serverTime: string }>(a, 'pull_all')).serverTime;
    await pg.rpc(a, 'apply_changes', { changes: { deletes: [], upserts: [{ t: 'expense_categories', row: { id: 9101, name: 'Artımlı Kategori', kind: 'other', is_system: false, sort_order: 99 } }] } });
    const inc = await pg.rpc<{ data: Record<string, { id: number }[]> }>(a, 'pull_since', { since: t0 });
    expect(inc.data.expense_categories.map((r) => r.id)).toContain(9101);
    const pub = await pg.db.query<{ tablename: string }>(`select tablename from pg_publication_tables where pubname = 'supabase_realtime'`);
    expect(pub.rows.map((r) => r.tablename)).toEqual(expect.arrayContaining(['employees', 'attendance', 'site_members', 'profiles']));
  });
});

describe('kurulum', () => {
  it("isletme.sql'den calisan.sql'e kadar (sırayla) tekrar çalıştırılabilir; veriler korunur", async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const a = await owner('tekrar@x.com', 'Tekrar Ltd.');
    for (const f of ['isletme.sql', 'kvkk.sql', 'ekip.sql', 'hesap.sql', 'ayrilis.sql', 'sosyal.sql', 'gelir-proje.sql', 'calisan.sql']) await pg.db.exec(fs.readFileSync(path.join(__dirname, '..', 'supabase', f), 'utf8'));
    expect((await pg.as<{ name: string }>(a, 'select name from companies')).map((c) => c.name)).toEqual(['Tekrar Ltd.']);
  });
});

describe('firma kodu', () => {
  it('sahip kodu görür; şef kodla katılır; yanlış kod reddedilir; kod yenilenince eskisi çalışmaz', async () => {
    const o = await owner('kod-sahip@x.com', 'Kod İnşaat');
    const code = await pg.rpc<string>(o, 'workspace_code');
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);

    const sef = await pg.addUser('kod-sef@x.com');
    await expect(pg.rpc(sef, 'workspace_code')).rejects.toThrow(/yalnızca işletme sahibi/);
    expect(await pg.rpc(sef, 'workspace_join', { code: 'YANLIS' })).toMatchObject({ error: expect.stringMatching(/bulunamadı/) });
    expect(await pg.rpc(sef, 'workspace_join', { code: ` ${code.slice(0, 3).toLowerCase()}-${code.slice(3)} ` })).toMatchObject({ name: 'Kod İnşaat' });
    expect((await pg.rpc<{ workspaceRole: string }>(sef, 'me_json')).workspaceRole).toBe('member');
    await expect(pg.rpc(sef, 'workspace_join', { code })).rejects.toThrow(/Zaten/);
    await expect(pg.rpc(sef, 'workspace_reset_code')).rejects.toThrow(/yalnızca işletme sahibi/);

    const yeni = await pg.rpc<string>(o, 'workspace_reset_code');
    expect(yeni).not.toBe(code);
    const sef2 = await pg.addUser('kod-sef2@x.com');
    expect(await pg.rpc(sef2, 'workspace_join', { code })).toMatchObject({ error: expect.stringMatching(/bulunamadı/) });
    await pg.rpc(sef2, 'workspace_join', { code: yeni });
  });

  it('bir hesap saatte en fazla 10 yanlış kod deneyebilir', async () => {
    const o = await owner('sinir-sahip@x.com', 'Sınır Ltd.');
    const code = await pg.rpc<string>(o, 'workspace_code');
    const deneyen = await pg.addUser('deneyen@x.com');
    for (let i = 0; i < 10; i++) {
      expect(await pg.rpc(deneyen, 'workspace_join', { code: `ZZZZ${String(i).padStart(2, '2')}` })).toMatchObject({ error: expect.stringMatching(/bulunamadı/) });
    }
    // 11. denemede doğru kod bile kabul edilmez
    expect(await pg.rpc(deneyen, 'workspace_join', { code })).toMatchObject({ error: expect.stringMatching(/Çok fazla/) });
    expect((await pg.rpc<{ workspaceId: number | null }>(deneyen, 'me_json')).workspaceId).toBeNull();
    // Bir saat geçince yeniden denenebilir
    await pg.db.query(`update public.workspace_join_attempts set at = now() - interval '2 hours'`);
    expect(await pg.rpc(deneyen, 'workspace_join', { code })).toMatchObject({ name: 'Sınır Ltd.' });
  });
});

describe('KVKK', () => {
  it('kan grubu sunucuda saklanamaz', async () => {
    const o = await owner('kan@x.com');
    await expect(pg.as(o, `insert into employees (employee_no, full_name, position, blood_type) values ('P8001', 'Kan Test', 'Usta', 'A Rh+')`)).rejects.toThrow(/employees_no_blood_type/);
    await pg.as(o, `insert into employees (employee_no, full_name, position) values ('P8002', 'Kan Yok', 'Usta')`);
  });

  it('kayıtta verilen açık rıza profilde tarihle saklanır', async () => {
    const id = '00000000-0000-4000-8000-00000000c0de';
    await pg.db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'riza@x.com', $2)`,
      [id, JSON.stringify({ full_name: 'Rıza', kvkk_consent_at: '2026-11-16T10:00:00Z', kvkk_version: '2026-11-16' })]);
    const [p] = (await pg.db.query<{ kvkk_consent_at: Date | null; kvkk_version: string }>('select kvkk_consent_at, kvkk_version from profiles where id = $1', [id])).rows;
    expect(p.kvkk_consent_at).not.toBeNull();
    expect(p.kvkk_version).toBe('2026-11-16');
    await pg.addUser('rizasiz@x.com');
    const [q] = (await pg.db.query<{ kvkk_consent_at: Date | null }>(`select kvkk_consent_at from profiles where email = 'rizasiz@x.com'`)).rows;
    expect(q.kvkk_consent_at).toBeNull();
  });
});

describe('Google / Apple ile giriş (sosyal.sql)', () => {
  it('ad "name" alanından alınır; rıza sonradan verilir ve me_json bunu söyler', async () => {
    const id = '00000000-0000-4000-8000-00000000900d';
    await pg.db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'google@x.com', $2)`,
      [id, JSON.stringify({ name: 'Ayşe Google', email_verified: true })]);
    const [p] = (await pg.db.query<{ full_name: string; kvkk_consent_at: Date | null }>('select full_name, kvkk_consent_at from profiles where id = $1', [id])).rows;
    expect(p.full_name).toBe('Ayşe Google');
    expect(p.kvkk_consent_at).toBeNull();
    expect((await pg.rpc<{ kvkkConsent: boolean }>(id, 'me_json')).kvkkConsent).toBe(false);
    await expect(pg.rpc(id, 'kvkk_consent', { version: '' })).rejects.toThrow(/Geçersiz/);
    await pg.rpc(id, 'kvkk_consent', { version: '2026-11-16' });
    const [q] = (await pg.db.query<{ kvkk_consent_at: Date | null; kvkk_version: string }>('select kvkk_consent_at, kvkk_version from profiles where id = $1', [id])).rows;
    expect(q.kvkk_consent_at).not.toBeNull();
    expect(q.kvkk_version).toBe('2026-11-16');
    expect((await pg.rpc<{ kvkkConsent: boolean }>(id, 'me_json')).kvkkConsent).toBe(true);
  });
});

describe('hesap silme (hesap.sql)', () => {
  it('e-posta eşleşmezse silinmez; şef silinince kayıtları firmada kalır', async () => {
    const o = await owner('hs-sahip@x.com', 'Silme Ltd.');
    const m = await member('hs-sef@x.com', o);
    await pg.as(m, `insert into employees (employee_no, full_name, position) values ('P7001', 'Şefin Yazdığı', 'Usta')`);
    await expect(pg.rpc(m, 'account_delete', { confirm_email: 'baska@x.com' })).rejects.toThrow(/eşleşmiyor/);

    expect(await pg.rpc(m, 'account_delete', { confirm_email: ' HS-Sef@x.com ' })).toEqual({ workspaceDeleted: false });
    expect((await pg.db.query('select 1 from auth.users where id = $1', [m])).rows).toHaveLength(0);
    expect((await pg.db.query('select 1 from profiles where id = $1', [m])).rows).toHaveLength(0);
    const rows = await pg.as<{ full_name: string; owner_id: string | null }>(o, `select full_name, owner_id from employees where employee_no = 'P7001'`);
    expect(rows).toEqual([{ full_name: 'Şefin Yazdığı', owner_id: null }]);
  });

  it('sahip silinince işletme bütün verisiyle gider; diğer üyeler işletmesiz kalır; başka işletmeye dokunulmaz', async () => {
    const o = await owner('hs-sahip2@x.com', 'Kapanan Ltd.');
    const m = await member('hs-sef2@x.com', o);
    const other = await owner('hs-baska@x.com', 'Kalan Ltd.');
    await pg.as(o, `insert into employees (employee_no, full_name, position) values ('P7101', 'Usta', 'Usta')`);
    const [e] = await pg.as<{ id: number }>(o, `select id from employees where employee_no = 'P7101'`);
    await pg.as(o, `insert into attendance (employee_id, date, status) values ($1, '2026-11-03', 'X')`, [e.id]);
    const [{ id: ws }] = (await pg.db.query<{ id: number }>(`select id from workspaces where name = 'Kapanan Ltd.'`)).rows;

    expect(await pg.rpc(o, 'account_delete', { confirm_email: 'hs-sahip2@x.com' })).toEqual({ workspaceDeleted: true });
    expect((await pg.db.query('select 1 from workspaces where id = $1', [ws])).rows).toHaveLength(0);
    for (const t of ['employees', 'attendance', 'companies', 'settings', 'attendance_statuses', 'expense_categories']) {
      expect((await pg.db.query(`select 1 from ${t} where workspace_id = $1`, [ws])).rows).toHaveLength(0);
    }
    expect((await pg.rpc<{ workspaceId: number | null }>(m, 'me_json')).workspaceId).toBeNull();
    expect((await pg.as(other, 'select name from companies')).length).toBe(1);
  });
});

describe('gelirler ve projeler (gelir-proje.sql)', () => {
  it('eşitlenir, işletmeye özeldir, başka işletmenin firmasına/şantiyesine bağlanamaz', async () => {
    const a = await owner('gp-a@x.com', 'Gelir A');
    const b = await owner('gp-b@x.com', 'Gelir B');
    const sef = await member('gp-sef@x.com', a);
    const ca = await firstCompany(a);
    const cb = await firstCompany(b);
    const wsA = (await pg.rpc<{ workspaceId: number }>(a, 'me_json')).workspaceId;
    const t0 = (await pg.rpc<{ serverTime: string }>(a, 'pull_all')).serverTime;

    await pg.rpc(a, 'apply_changes', { changes: { deletes: [], upserts: [
      { t: 'sites', row: { id: 7701, company_id: ca, name: 'Gelir Şantiyesi' } },
      { t: 'incomes', row: { id: 7801, date: '2026-12-01', amount_kurus: 150000, company_id: ca, source: '', payment_method: 'transfer', description: 'Hakediş 1' } },
      { t: 'incomes', row: { id: 7802, date: '2026-12-02', amount_kurus: 5000, company_id: null, source: 'Hurda satışı', payment_method: 'cash', description: 'Demir' } },
      { t: 'projects', row: { id: 7901, site_id: 7701, name: 'Statik proje', type: 'Statik', status: 'active', progress: 40, notes: '' } },
      { t: 'project_files', row: { id: 7951, project_id: 7901, name: 'kat-1.pdf', size_bytes: 1200, mime: 'application/pdf', storage_path: `${wsA}/7901/x-kat-1.pdf`, uploaded_by: 'A' } },
    ] } });

    // Şef de görür; artımlı indirmede gelir ve projeler gelir
    expect((await pg.as(sef, 'select id from incomes')).length).toBe(2);
    const inc = await pg.rpc<{ data: Record<string, { id: number; workspace_id?: number }[]> }>(a, 'pull_since', { since: t0 });
    expect(inc.data.incomes.map((r) => r.id).sort()).toEqual([7801, 7802]);
    expect(inc.data.projects[0]).not.toHaveProperty('workspace_id');
    expect(inc.data.project_files.map((r) => r.id)).toEqual([7951]);

    // B hiçbirini görmez; A'nın firmasına gelir, A'nın şantiyesine proje bağlayamaz
    for (const t of ['incomes', 'projects', 'project_files']) expect(await pg.as(b, `select * from ${t}`)).toEqual([]);
    await expect(pg.rpc(b, 'apply_changes', { changes: { deletes: [], upserts: [
      { t: 'incomes', row: { id: 7811, date: '2026-12-01', amount_kurus: 100, company_id: ca, source: '', payment_method: 'cash', description: 'x' } }] } })).rejects.toThrow(/başka bir işletmeye/);
    await expect(pg.rpc(b, 'apply_changes', { changes: { deletes: [], upserts: [
      { t: 'projects', row: { id: 7911, site_id: 7701, name: 'Sızma', type: '', status: 'planned', progress: 0, notes: '' } }] } })).rejects.toThrow();
    await pg.rpc(b, 'apply_changes', { changes: { deletes: [], upserts: [
      { t: 'incomes', row: { id: 7812, date: '2026-12-01', amount_kurus: 100, company_id: cb, source: '', payment_method: 'card', description: 'B geliri' } }] } });

    // Kurallar: kaynak ya da firma şart, açıklama şart, aynı şantiyede aynı proje adı olmaz
    await expect(pg.as(a, `insert into incomes (date, amount_kurus, source, payment_method, description) values ('2026-12-03', 100, '', 'cash', 'x')`)).rejects.toThrow();
    await expect(pg.as(a, `insert into incomes (date, amount_kurus, source, payment_method, description) values ('2026-12-03', 100, 'Kira', 'cash', ' ')`)).rejects.toThrow();
    await expect(pg.as(a, `insert into projects (site_id, name) values (7701, 'Mimari proje')`)).resolves.toBeDefined();
    await expect(pg.as(a, `insert into projects (site_id, name) values (7701, 'MIMARI PROJE')`)).rejects.toThrow(/ux_projects_site_name/);
    // Dosya yolu işletmenin klasöründe olmalı
    await expect(pg.as(a, `insert into project_files (project_id, name, storage_path) values (7901, 'y.pdf', '999999/7901/y.pdf')`)).rejects.toThrow(/başka bir işletmeye/);

    // Firmanın geliri varken firma silinemez; proje silinince dosyaları da gider ve silme izi kalır
    await expect(pg.rpc(a, 'apply_changes', { changes: { deletes: [{ t: 'companies', pk: String(ca) }], upserts: [] } })).rejects.toThrow();
    const t1 = (await pg.rpc<{ serverTime: string }>(a, 'pull_all')).serverTime;
    await pg.rpc(a, 'apply_changes', { changes: { deletes: [{ t: 'project_files', pk: '7951' }, { t: 'projects', pk: '7901' }], upserts: [] } });
    const del = await pg.rpc<{ deletes: { t: string; pk: string }[] }>(a, 'pull_since', { since: t1 });
    expect(del.deletes).toEqual(expect.arrayContaining([{ t: 'projects', pk: '7901' }, { t: 'project_files', pk: '7951' }]));

    const pub = await pg.db.query<{ tablename: string }>(`select tablename from pg_publication_tables where pubname = 'supabase_realtime'`);
    expect(pub.rows.map((r) => r.tablename)).toEqual(expect.arrayContaining(['incomes', 'projects', 'project_files']));

    // Sahip hesabını silince işletmenin gelir ve projeleri de gider
    await pg.rpc(b, 'account_delete', { confirm_email: 'gp-b@x.com' });
    expect((await pg.db.query(`select 1 from incomes where id = 7812`)).rows).toEqual([]);
  });
});

describe('çalışan girişi (calisan.sql)', () => {
  type StaffMe = { matched: boolean; workspaceName: string; employee?: { fullName: string }; attendance?: { date: string; status: string }[];
    overtime?: unknown[]; statuses?: unknown[]; payroll?: unknown; dailyMinWageKurus?: number } | null;

  it('çalışan kodla başvurur; eşleşene kadar hiçbir şey görmez; eşleşince yalnızca kendi puantajını görür', async () => {
    const o = await owner('cg-sahip@x.com', 'Çalışan İnşaat');
    const sef = await member('cg-sef@x.com', o);
    const other = await owner('cg-baska@x.com', 'Başka Ltd.');
    await pg.as(o, `insert into employees (id, employee_no, full_name, position, monthly_salary_kurus) values (8801, 'P8801', 'Ali Yılmaz', 'Usta', 3000000), (8802, 'P8802', 'Veli Kaya', 'Kalfa', 2400000)`);
    await pg.as(o, `insert into attendance (employee_id, date, status) values (8801, '2026-11-03', 'X'), (8801, '2026-11-04', 'Y'), (8801, '2026-10-30', 'X'), (8802, '2026-11-03', 'X')`);
    await pg.as(o, `insert into overtime_records (employee_id, date, start_time, end_time, worked_minutes, hourly_rate_kurus, total_kurus) values (8801, '2026-11-03', '18:00', '20:00', 120, 25000, 50000)`);
    await pg.as(other, `insert into employees (id, employee_no, full_name, position) values (8803, 'P8803', 'Yabancı', 'Usta')`);

    // Kodu şef de görür; 8 karakterdir ve firma kodundan farklıdır; yenilemek sahibe özel
    const code = await pg.rpc<string>(sef, 'staff_code');
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(await pg.rpc<string>(o, 'staff_code')).toBe(code);
    await expect(pg.rpc(sef, 'staff_reset_code')).rejects.toThrow(/yalnızca işletme sahibi/);
    await expect(pg.as(sef, 'select * from staff_requests()')).rejects.toThrow(/yalnızca işletme sahibi/);

    const ali = await pg.addUser('cg-ali@x.com');
    expect(await pg.rpc(ali, 'staff_join', { code: 'YANLISKD', first_name: 'Ali', last_name: 'Yılmaz' })).toMatchObject({ error: expect.stringMatching(/bulunamadı/) });
    await expect(pg.rpc(ali, 'staff_join', { code, first_name: ' ', last_name: 'Yılmaz' })).rejects.toThrow(/Adınızı/);
    // Firma kodu çalışan kodu yerine geçmez (ve tersi)
    const joinCode = await pg.rpc<string>(o, 'workspace_code');
    expect(await pg.rpc(ali, 'staff_join', { code: joinCode, first_name: 'Ali', last_name: 'Yılmaz' })).toMatchObject({ error: expect.any(String) });
    expect(await pg.rpc(ali, 'workspace_join', { code })).toMatchObject({ error: expect.any(String) });
    expect(await pg.rpc(ali, 'staff_join', { code: code.toLowerCase(), first_name: ' Ali ', last_name: 'Yılmaz' })).toEqual({ name: 'Çalışan İnşaat' });

    // Eşleşmeden: me_json'da başvuru var, işletme yok; hiçbir tablo görünmez
    const me = await pg.rpc<{ workspaceId: number | null; staff: { matched: boolean; firstName: string; workspaceName: string } }>(ali, 'me_json');
    expect(me.workspaceId).toBeNull();
    expect(me.staff).toEqual({ workspaceName: 'Çalışan İnşaat', firstName: 'Ali', lastName: 'Yılmaz', matched: false });
    expect(await pg.rpc<StaffMe>(ali, 'staff_me', { period: '2026-11' })).toEqual({ workspaceName: 'Çalışan İnşaat', firstName: 'Ali', lastName: 'Yılmaz', matched: false });
    for (const t of ['employees', 'attendance', 'payrolls', 'expenses', 'staff_links', 'overtime_records']) expect(await pg.as(ali, `select * from ${t}`)).toEqual([]);
    expect((await pg.rpc<{ data: { employees: unknown[] } }>(ali, 'pull_all')).data.employees).toEqual([]);
    await expect(pg.rpc(ali, 'staff_code')).rejects.toThrow();
    await expect(pg.rpc(ali, 'staff_match', { member: ali, emp: 8801 })).rejects.toThrow(/yalnızca işletme sahibi/);

    // Sahip başvuruları görür; başka işletmenin çalışanıyla eşleştiremez
    const reqs = await pg.as<{ user_id: string; email: string; first_name: string; employee_id: number | null }>(o, 'select * from staff_requests()');
    expect(reqs).toEqual([expect.objectContaining({ user_id: ali, email: 'cg-ali@x.com', first_name: 'Ali', employee_id: null })]);
    expect(await pg.as(other, 'select * from staff_requests()')).toEqual([]);
    await expect(pg.rpc(other, 'staff_match', { member: ali, emp: 8803 })).rejects.toThrow(/bulunamadı/);
    await expect(pg.rpc(o, 'staff_match', { member: ali, emp: 8803 })).rejects.toThrow(/işletmenizde yok/);
    await pg.rpc(o, 'staff_match', { member: ali, emp: 8801 });

    // Eşleşince yalnızca kendi kartı ve o ayın kayıtları gelir
    const data = await pg.rpc<StaffMe>(ali, 'staff_me', { period: '2026-11' });
    expect(data).toMatchObject({ matched: true, employee: { fullName: 'Ali Yılmaz', monthlySalaryKurus: 3000000 }, payroll: null, dailyMinWageKurus: 0 });
    expect(data!.attendance).toEqual([{ date: '2026-11-03', status: 'X' }, { date: '2026-11-04', status: 'Y' }]);
    expect(data!.overtime).toEqual([expect.objectContaining({ date: '2026-11-03', totalKurus: 50000, workedMinutes: 120 })]);
    expect(data!.statuses).toHaveLength(8);
    await expect(pg.rpc(ali, 'staff_me', { period: '2026-13' })).rejects.toThrow(/Geçersiz/);
    // Tablolara doğrudan erişim hâlâ kapalı
    expect(await pg.as(ali, 'select * from employees')).toEqual([]);

    // Bir çalışan kartına ikinci hesap bağlanamaz
    const sahte = await pg.addUser('cg-sahte@x.com');
    await pg.rpc(sahte, 'staff_join', { code, first_name: 'Ali', last_name: 'Yılmaz' });
    await expect(pg.rpc(o, 'staff_match', { member: sahte, emp: 8801 })).rejects.toThrow(/başka bir hesapla/);
    await pg.rpc(o, 'staff_remove', { member: sahte });
    expect((await pg.rpc<{ staff: unknown }>(sahte, 'me_json')).staff).toBeNull();

    // Eşleşme kaldırılınca yine hiçbir şey görmez
    await pg.rpc(o, 'staff_match', { member: ali, emp: null });
    expect((await pg.rpc<StaffMe>(ali, 'staff_me', { period: '2026-11' }))!.matched).toBe(false);
    await pg.rpc(o, 'staff_match', { member: ali, emp: 8801 });

    // Kod yenilenince eskisiyle başvurulamaz; mevcut eşleşme etkilenmez
    const yeni = await pg.rpc<string>(o, 'staff_reset_code');
    const ayse = await pg.addUser('cg-ayse@x.com');
    expect(await pg.rpc(ayse, 'staff_join', { code, first_name: 'Ayşe', last_name: 'Demir' })).toMatchObject({ error: expect.any(String) });
    expect(await pg.rpc(ayse, 'staff_join', { code: yeni, first_name: 'Ayşe', last_name: 'Demir' })).toEqual({ name: 'Çalışan İnşaat' });
    expect((await pg.rpc<StaffMe>(ali, 'staff_me', { period: '2026-11' }))!.matched).toBe(true);

    // Çalışan şef olarak bir işletmeye girerse başvurusu düşer; yönetim hesabı çalışan başvurusu yapamaz
    await pg.rpc(o, 'workspace_add_member', { member_email: 'cg-ayse@x.com' });
    expect((await pg.db.query(`select 1 from staff_links where user_id = $1`, [ayse])).rows).toHaveLength(0);
    await expect(pg.rpc(sef, 'staff_join', { code: yeni, first_name: 'Şef', last_name: 'Bey' })).rejects.toThrow(/yönetim panelinde/);

    // Çalışan kendi başvurusunu geri alabilir; çalışan kartı silinince eşleşme boşalır
    await pg.rpc(ali, 'staff_leave');
    expect((await pg.rpc<{ staff: unknown }>(ali, 'me_json')).staff).toBeNull();
  });

  it('kayıtlı bordro ve ödeme durumu görünür; sahip hesabını silince başvurular da gider', async () => {
    const o = await owner('cg2-sahip@x.com', 'Bordro Ltd.');
    await pg.as(o, `insert into employees (id, employee_no, full_name, position, monthly_salary_kurus) values (8811, 'P8811', 'Hasan Er', 'Usta', 3000000)`);
    const [{ id: cat }] = await pg.as<{ id: number }>(o, `select id from expense_categories where kind = 'salary' limit 1`);
    await pg.as(o, `insert into expenses (id, date, name, category_id, amount_kurus, is_paid, employee_id, salary_period) values (8821, '2026-11-30', 'Maaş', $1, 100000, true, 8811, '2026-11')`, [cat]);
    await pg.as(o, `insert into payrolls (employee_id, period, expense_id, paid_half_days, monthly_salary_kurus, normal_kurus, overtime_kurus, total_kurus, official_kurus, cash_kurus)
                    values (8811, '2026-11', 8821, 2, 3000000, 100000, 0, 100000, 0, 100000)`);
    const code = await pg.rpc<string>(o, 'staff_code');
    const hasan = await pg.addUser('cg2-hasan@x.com');
    await pg.rpc(hasan, 'staff_join', { code, first_name: 'Hasan', last_name: 'Er' });
    await pg.rpc(o, 'staff_match', { member: hasan, emp: 8811 });
    const d = await pg.rpc<StaffMe>(hasan, 'staff_me', { period: '2026-11' });
    expect(d!.payroll).toEqual({ paidHalfDays: 2, monthlySalaryKurus: 3000000, normalKurus: 100000, overtimeMinutes: 0, overtimeKurus: 0, totalKurus: 100000, isPaid: true });
    expect(d!.payroll).not.toHaveProperty('cashKurus');

    await pg.rpc(o, 'account_delete', { confirm_email: 'cg2-sahip@x.com' });
    expect((await pg.rpc<{ staff: unknown }>(hasan, 'me_json')).staff).toBeNull();
    expect(await pg.rpc(hasan, 'staff_me', { period: '2026-11' })).toBeNull();
  });
});
