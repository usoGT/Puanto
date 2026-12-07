// Projeler: şantiyeye bağlı çizim/dosya projeleri (mimari, statik, elektrik ...), durumu ve ilerleme yüzdesiyle.
// Dosyaların içeriği sunucu deposunda (Supabase Storage) durur; burada yalnızca adı, boyutu ve deposundaki yolu tutulur.
import type { Project, ProjectDetail, ProjectFile, ProjectFileInput, ProjectInput, ProjectStatus } from '../../shared/types';
import type { Db } from './connection';
import { logActivity } from './activity';
import { fail, id, requiredText, text, trKey } from './validation';
import { DEFAULT_PROJECT_TYPES, MAX_FILE_BYTES, PROJECT_STATUSES } from '../../shared/catalog';

export { PROJECT_STATUSES, DEFAULT_PROJECT_TYPES, MAX_FILE_BYTES };
const TYPES_KEY = 'projectTypes';

const SELECT = `
  SELECT p.id, p.site_id AS siteId, s.name AS siteName, c.name AS companyName, p.name, p.type, p.status, p.progress, p.notes,
         p.updated_at AS updatedAt,
         (SELECT COUNT(*) FROM project_files f WHERE f.project_id = p.id) AS fileCount,
         (SELECT IFNULL(SUM(f.size_bytes), 0) FROM project_files f WHERE f.project_id = p.id) AS totalBytes
  FROM projects p JOIN sites s ON s.id = p.site_id JOIN companies c ON c.id = s.company_id`;

export function listProjects(db: Db, f?: { siteId?: number; status?: ProjectStatus; type?: string }): Project[] {
  const parts: string[] = [];
  const params: (string | number)[] = [];
  if (f?.siteId) { parts.push('p.site_id = ?'); params.push(Number(f.siteId)); }
  if (f?.status && PROJECT_STATUSES.some((x) => x.value === f.status)) { parts.push('p.status = ?'); params.push(f.status); }
  if (f?.type) { parts.push('p.type = ?'); params.push(String(f.type)); }
  return db.all<Project>(
    `${SELECT}${parts.length ? ` WHERE ${parts.join(' AND ')}` : ''}
     ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END, s.name COLLATE NOCASE, p.name COLLATE NOCASE`,
    params,
  );
}

function getProjectRow(db: Db, projectId: number): Project {
  const r = db.get<Project>(`${SELECT} WHERE p.id = ?`, [id(projectId, 'Proje')]);
  if (!r) fail('Proje bulunamadı.');
  return r;
}

export function listProjectFiles(db: Db, projectId: number): ProjectFile[] {
  return db.all<ProjectFile>(
    `SELECT id, project_id AS projectId, name, size_bytes AS sizeBytes, mime, storage_path AS storagePath, uploaded_by AS uploadedBy, created_at AS createdAt
     FROM project_files WHERE project_id = ? ORDER BY created_at DESC, id DESC`,
    [projectId],
  );
}

export function getProject(db: Db, projectId: number): ProjectDetail {
  const p = getProjectRow(db, projectId);
  return { ...p, files: listProjectFiles(db, p.id) };
}

function validate(db: Db, input: ProjectInput) {
  if (!input || typeof input !== 'object') fail('Proje bilgileri eksik.');
  const siteId = id(input.siteId, 'Şantiye');
  if (!db.get('SELECT 1 FROM sites WHERE id = ?', [siteId])) fail('Seçilen şantiye bulunamadı.');
  const status = input.status;
  if (!PROJECT_STATUSES.some((x) => x.value === status)) fail('Proje durumu geçersiz.');
  let progress = Number(input.progress ?? 0);
  if (!Number.isFinite(progress)) fail('İlerleme yüzdesi geçersiz.');
  progress = Math.min(100, Math.max(0, Math.round(progress)));
  // Tamamlanan proje %100'dür; başlamamış proje %0
  if (status === 'completed') progress = 100;
  if (status === 'planned') progress = 0;
  return {
    siteId,
    name: requiredText(input.name, 'Proje adı', 150),
    type: text(input.type, 60),
    status,
    progress,
    notes: text(input.notes, 1000),
  };
}

export function saveProject(db: Db, projectId: number | undefined, raw: ProjectInput): Project {
  const v = validate(db, raw);
  // Büyük/küçük harf Türkçe kurallarıyla (İ/i, I/ı) karşılaştırılır; sunucudaki benzersizlik de aynı adları yakalar
  const same = db.all<{ id: number; name: string }>('SELECT id, name FROM projects WHERE site_id = ?', [v.siteId]).find((r) => trKey(r.name) === trKey(v.name) || r.name.toLowerCase() === v.name.toLowerCase());
  if (same && same.id !== projectId) fail(`Bu şantiyede "${v.name}" adında bir proje zaten var.`);
  if (projectId) {
    const existing = getProjectRow(db, projectId);
    db.tx(() => {
      db.run(
        `UPDATE projects SET site_id = ?, name = ?, type = ?, status = ?, progress = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`,
        [v.siteId, v.name, v.type, v.status, v.progress, v.notes, existing.id],
      );
      logActivity(db, 'project', existing.id, 'update', `Proje güncellendi: ${v.name} (%${v.progress})`);
    });
    return getProjectRow(db, existing.id);
  }
  const newId = db.tx(() => {
    const { lastId } = db.run(
      'INSERT INTO projects (site_id, name, type, status, progress, notes) VALUES (?, ?, ?, ?, ?, ?)',
      [v.siteId, v.name, v.type, v.status, v.progress, v.notes],
    );
    logActivity(db, 'project', lastId, 'create', `Proje eklendi: ${v.name}`);
    return lastId;
  });
  return getProjectRow(db, newId);
}

/** Projeyi dosya kayıtlarıyla birlikte siler; depodan silinecek dosya yollarını döndürür. */
export function deleteProject(db: Db, projectId: number): { storagePaths: string[] } {
  const p = getProject(db, projectId);
  db.tx(() => {
    db.run('DELETE FROM project_files WHERE project_id = ?', [p.id]);
    db.run('DELETE FROM projects WHERE id = ?', [p.id]);
    logActivity(db, 'project', p.id, 'delete', `Proje silindi: ${p.name}${p.files.length ? ` (${p.files.length} dosya)` : ''}`);
  });
  return { storagePaths: p.files.map((f) => f.storagePath) };
}

export function addProjectFile(db: Db, input: ProjectFileInput): ProjectFile {
  if (!input || typeof input !== 'object') fail('Dosya bilgileri eksik.');
  const p = getProjectRow(db, input.projectId);
  const name = requiredText(input.name, 'Dosya adı', 200);
  const size = Number(input.sizeBytes);
  if (!Number.isInteger(size) || size < 0) fail('Dosya boyutu geçersiz.');
  if (size > MAX_FILE_BYTES) fail('Dosya en fazla 50 MB olabilir.');
  const path = requiredText(input.storagePath, 'Dosya yolu', 500);
  const newId = db.tx(() => {
    const { lastId } = db.run(
      'INSERT INTO project_files (project_id, name, size_bytes, mime, storage_path, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)',
      [p.id, name, size, text(input.mime, 150), path, text(input.uploadedBy, 150)],
    );
    db.run(`UPDATE projects SET updated_at = datetime('now') WHERE id = ?`, [p.id]);
    logActivity(db, 'project', p.id, 'update', `Projeye dosya eklendi: ${p.name} – ${name}`);
    return lastId;
  });
  return listProjectFiles(db, p.id).find((f) => f.id === newId)!;
}

export function getProjectFile(db: Db, fileId: number): ProjectFile {
  const f = db.get<ProjectFile>(
    `SELECT id, project_id AS projectId, name, size_bytes AS sizeBytes, mime, storage_path AS storagePath, uploaded_by AS uploadedBy, created_at AS createdAt
     FROM project_files WHERE id = ?`, [id(fileId, 'Dosya')]);
  if (!f) fail('Dosya bulunamadı.');
  return f;
}

/** Dosya kaydını siler; depodan silinecek yolu döndürür. */
export function deleteProjectFile(db: Db, fileId: number): { storagePath: string } {
  const f = getProjectFile(db, fileId);
  const p = getProjectRow(db, f.projectId);
  db.tx(() => {
    db.run('DELETE FROM project_files WHERE id = ?', [f.id]);
    db.run(`UPDATE projects SET updated_at = datetime('now') WHERE id = ?`, [p.id]);
    logActivity(db, 'project', p.id, 'update', `Projeden dosya silindi: ${p.name} – ${f.name}`);
  });
  return { storagePath: f.storagePath };
}

/** Bütün dosyaların toplam boyutu (Ayarlar'da depo kullanımı) */
export function storageUsage(db: Db): { files: number; bytes: number } {
  return db.get<{ files: number; bytes: number }>('SELECT COUNT(*) AS files, IFNULL(SUM(size_bytes), 0) AS bytes FROM project_files')!;
}

export function listProjectTypes(db: Db): string[] {
  const raw = db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [TYPES_KEY])?.value;
  if (!raw) return [...DEFAULT_PROJECT_TYPES];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [...DEFAULT_PROJECT_TYPES];
  } catch {
    return [...DEFAULT_PROJECT_TYPES];
  }
}

export function saveProjectTypes(db: Db, types: string[]): string[] {
  if (!Array.isArray(types)) fail('Proje türleri geçersiz.');
  const out: string[] = [];
  for (const t of types) {
    const name = requiredText(t, 'Proje türü', 60);
    if (!out.some((x) => trKey(x) === trKey(name))) out.push(name);
  }
  if (out.length > 50) fail('En fazla 50 proje türü olabilir.');
  db.tx(() => {
    db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [TYPES_KEY, JSON.stringify(out)]);
    logActivity(db, 'settings', null, 'update', 'Proje türleri güncellendi');
  });
  return out;
}
