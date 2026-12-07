import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileText, FolderOpen, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import type { Project, ProjectDetail, ProjectStatus, Site } from '../../shared/types';
import { formatDate } from '../../shared/dates';
import { FREE_STORAGE_BYTES, MAX_FILE_BYTES, PROJECT_STATUSES, formatBytes, projectStatusLabel } from '../../shared/catalog';
import { api, errorMessage } from '../lib/api';
import { useApp } from '../lib/context';
import { useSites } from '../lib/useSites';
import { ACCOUNTS_ENABLED } from '../lib/auth';
import PageHeader from '../components/PageHeader';
import Modal from '../components/Modal';
import { Field, FormError } from '../components/Fields';
import { SiteSelect } from '../components/SiteSelect';

const STATUS_CLS: Record<ProjectStatus, string> = {
  planned: 'bg-slate-100 text-slate-700',
  active: 'bg-amber-100 text-amber-800',
  completed: 'bg-green-100 text-green-800',
};

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${STATUS_CLS[status]}`}>{projectStatusLabel(status)}</span>;
}

export function ProgressBar({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-2" title={`%${value}`}>
      <div className="h-2 flex-1 overflow-hidden rounded bg-slate-200" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded ${value >= 100 ? 'bg-green-600' : 'bg-red-600'}`} style={{ width: `${value}%` }} />
      </div>
      <span className="w-10 text-right text-xs tabular-nums text-slate-600">%{value}</span>
    </div>
  );
}

/** Depo kullanımı (ücretsiz planda toplam 1 GB) */
export function StorageUsage({ bytes, files }: { bytes: number; files: number }) {
  const pct = Math.min(100, Math.round((bytes / FREE_STORAGE_BYTES) * 100));
  return (
    <div className="text-xs text-slate-600" data-testid="storage-usage">
      <div className="mb-1">Dosya deposu: <b>{formatBytes(bytes)}</b> / {formatBytes(FREE_STORAGE_BYTES)} ({files} dosya)</div>
      <div className="h-1.5 w-full overflow-hidden rounded bg-slate-200">
        <div className={`h-full ${pct >= 90 ? 'bg-red-600' : pct >= 70 ? 'bg-amber-500' : 'bg-green-600'}`} style={{ width: `${Math.max(pct, bytes > 0 ? 1 : 0)}%` }} />
      </div>
    </div>
  );
}

export default function ProjectsPage() {
  const { confirm, toast, showError } = useApp();
  const { sites } = useSites();
  const [rows, setRows] = useState<Project[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [usage, setUsage] = useState({ files: 0, bytes: 0 });
  const [siteId, setSiteId] = useState<number | null>(null);
  const [status, setStatus] = useState<ProjectStatus | ''>('');
  const [type, setType] = useState('');
  const [editing, setEditing] = useState<Project | 'new' | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, t, u] = await Promise.all([
        api.projectsList({ siteId: siteId ?? undefined, status: status || undefined, type: type || undefined }),
        api.projectTypesList(),
        api.storageUsage(),
      ]);
      setRows(list);
      setTypes(t);
      setUsage(u);
      setLoaded(true);
    } catch (e) {
      showError(e);
    }
  }, [siteId, status, type, showError]);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = async (p: Project) => {
    const ok = await confirm({
      title: 'Projeyi sil',
      message: <>“<b>{p.name}</b>” projesi{p.fileCount ? <> ve <b>{p.fileCount} dosyası</b></> : ''} silinsin mi? Bu geri alınamaz.</>,
      confirmText: 'Sil',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.projectDelete(p.id);
      toast('Proje silindi.');
      await load();
    } catch (e) {
      showError(e);
    }
  };

  const counts = PROJECT_STATUSES.map((s) => ({ ...s, n: rows.filter((r) => r.status === s.value).length }));

  return (
    <div>
      <PageHeader
        title="Projeler"
        description="Şantiyelerin proje dosyaları (mimari, statik, elektrik …), durumu ve ilerlemesi."
        actions={<button className="btn-primary" onClick={() => setEditing('new')} disabled={!sites.length} title={sites.length ? undefined : 'Önce bir şantiye ekleyin'}><Plus size={16} /> Yeni proje</button>}
      />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <SiteSelect sites={sites} value={siteId} onChange={setSiteId} emptyLabel="Tüm şantiyeler" className="input w-64 max-md:w-full" />
        <select className="input w-44 max-md:w-full" value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus | '')} aria-label="Durum filtresi">
          <option value="">Tüm durumlar</option>
          {PROJECT_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select className="input w-44 max-md:w-full" value={type} onChange={(e) => setType(e.target.value)} aria-label="Tür filtresi">
          <option value="">Tüm türler</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <div className="flex gap-3 text-xs text-slate-600">
          {counts.map((c) => <span key={c.value}>{c.label}: <b>{c.n}</b></span>)}
        </div>
      </div>
      <div className="card mb-3 p-3"><StorageUsage {...usage} /></div>
      {!sites.length && loaded && <p className="card p-4 text-sm text-slate-600">Proje eklemek için önce Şantiyeler bölümünden bir şantiye ekleyin.</p>}
      {sites.length > 0 && !rows.length && (
        <p className="card p-4 text-sm text-slate-600">{loaded ? 'Seçilen filtrelere uygun proje yok. “Yeni proje” ile ekleyebilirsiniz.' : 'Yükleniyor…'}</p>
      )}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="project-list">
        {rows.map((p) => (
          <div key={p.id} className="card flex flex-col gap-2 p-3" data-testid="project-card">
            <div className="flex items-start gap-2">
              <button className="min-w-0 flex-1 text-left" onClick={() => setOpenId(p.id)}>
                <div className="truncate font-semibold">{p.name}</div>
                <div className="truncate text-xs text-slate-500">{p.companyName} / {p.siteName}</div>
              </button>
              <ProjectStatusBadge status={p.status} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              {p.type && <span className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-700">{p.type}</span>}
              <span><FileText size={12} className="mr-0.5 inline" />{p.fileCount} dosya{p.fileCount ? ` · ${formatBytes(p.totalBytes)}` : ''}</span>
            </div>
            <ProgressBar value={p.progress} />
            <div className="flex gap-1">
              <button className="btn-link" onClick={() => setOpenId(p.id)}><FolderOpen size={14} /> Dosyalar</button>
              <button className="btn-link" onClick={() => setEditing(p)}><Pencil size={14} /> Düzenle</button>
              <button className="btn-link-danger ml-auto" onClick={() => void remove(p)}><Trash2 size={14} /> Sil</button>
            </div>
          </div>
        ))}
      </div>
      {editing && (
        <ProjectForm project={editing === 'new' ? undefined : editing} sites={sites} types={types} initialSiteId={siteId}
          onClose={() => setEditing(null)} onSaved={load} />
      )}
      {openId !== null && <ProjectFilesModal projectId={openId} onClose={() => setOpenId(null)} onChanged={load} onEdit={(p) => { setOpenId(null); setEditing(p); }} />}
    </div>
  );
}

export function ProjectForm({ project, sites, types, initialSiteId, onClose, onSaved }: {
  project?: Project; sites: Site[]; types: string[]; initialSiteId?: number | null; onClose: () => void; onSaved: () => void;
}) {
  const { toast } = useApp();
  const [siteId, setSiteId] = useState<number | null>(project?.siteId ?? initialSiteId ?? (sites.length === 1 ? sites[0].id : null));
  const [name, setName] = useState(project?.name ?? '');
  const [type, setType] = useState(project?.type ?? '');
  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? 'planned');
  const [progress, setProgress] = useState(project?.progress ?? 0);
  const [notes, setNotes] = useState(project?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const typeOptions = type && !types.includes(type) ? [...types, type] : types;

  const changeStatus = (s: ProjectStatus) => {
    setStatus(s);
    if (s === 'completed') setProgress(100);
    else if (s === 'planned') setProgress(0);
    else if (progress === 0 || progress === 100) setProgress(progress === 100 ? 90 : 10);
  };

  const submit = async () => {
    if (saving) return;
    const e: Record<string, string> = {};
    if (!siteId) e.site = 'Şantiye seçin.';
    if (!name.trim()) e.name = 'Proje adını yazın.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    setFormError(null);
    try {
      await api.projectSave({ id: project?.id, input: { siteId: siteId!, name: name.trim(), type, status, progress, notes } });
      toast(project ? 'Proje güncellendi.' : 'Proje eklendi.');
      onSaved();
      onClose();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={project ? 'Projeyi düzenle' : 'Yeni proje'}
      onClose={onClose}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>Vazgeç</button>
          <button className="btn-primary" onClick={() => void submit()} disabled={saving}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</button>
        </>
      }
    >
      <FormError message={formError} />
      <form className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2" onSubmit={(ev) => { ev.preventDefault(); void submit(); }} noValidate>
        <div className="sm:col-span-2">
          <Field label="Şantiye" required error={errors.site}>
            <SiteSelect sites={sites} value={siteId} onChange={setSiteId} emptyLabel="— Şantiye seçin —" />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Proje adı" required error={errors.name} hint="Ör. A Blok statik proje, Elektrik tesisatı">
            <input name="name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} autoFocus />
          </Field>
        </div>
        <Field label="Tür" hint="Liste Ayarlar'dan değiştirilir.">
          <select name="type" className="input" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">— Seçilmedi —</option>
            {typeOptions.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Durum" required>
          <select name="status" className="input" value={status} onChange={(e) => changeStatus(e.target.value as ProjectStatus)}>
            {PROJECT_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label={`İlerleme: %${progress}`} hint={status === 'active' ? undefined : status === 'completed' ? 'Tamamlanan proje %100 sayılır.' : 'Başlamamış proje %0 sayılır.'}>
            <input name="progress" type="range" min={0} max={100} step={5} className="w-full accent-red-600" value={progress}
              disabled={status !== 'active'} onChange={(e) => setProgress(Number(e.target.value))} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Notlar">
            <textarea name="notes" className="input min-h-[60px]" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </Field>
        </div>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

export function ProjectFilesModal({ projectId, onClose, onChanged, onEdit }: {
  projectId: number; onClose: () => void; onChanged: () => void; onEdit?: (p: Project) => void;
}) {
  const { confirm, toast, showError } = useApp();
  const [p, setP] = useState<ProjectDetail | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setP(await api.projectGet(projectId));
    } catch (e) {
      showError(e);
      onClose();
    }
  }, [projectId, showError, onClose]);

  useEffect(() => {
    void load();
  }, [load]);

  const upload = async (list: FileList | null) => {
    if (!list?.length || !p) return;
    const files = Array.from(list);
    const big = files.filter((f) => f.size > MAX_FILE_BYTES);
    if (big.length) showError(new Error(`${big.map((f) => `"${f.name}"`).join(', ')} 50 MB'tan büyük; yüklenmedi.`));
    let ok = 0;
    for (const [i, f] of files.filter((x) => x.size <= MAX_FILE_BYTES).entries()) {
      setUploading(`${f.name} yükleniyor… (${i + 1}/${files.length - big.length})`);
      try {
        await api.projectFileUpload({ projectId: p.id, file: f });
        ok += 1;
      } catch (e) {
        showError(e);
        break;
      }
    }
    setUploading(null);
    if (input.current) input.current.value = '';
    if (ok) toast(`${ok} dosya yüklendi.`);
    await load();
    onChanged();
  };

  const open = async (id: number) => {
    setBusyId(id);
    try {
      const r = await api.projectFileOpen(id);
      if (r.saved && r.path) toast(`Kaydedildi: ${r.path}`);
    } catch (e) {
      showError(e);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (id: number, name: string) => {
    if (!(await confirm({ title: 'Dosyayı sil', message: <>“<b>{name}</b>” silinsin mi? Bu geri alınamaz.</>, confirmText: 'Sil', danger: true }))) return;
    try {
      await api.projectFileDelete(id);
      toast('Dosya silindi.');
      await load();
      onChanged();
    } catch (e) {
      showError(e);
    }
  };

  return (
    <Modal title={p ? p.name : 'Proje'} onClose={onClose} width="w-[680px]"
      footer={<button className="btn-secondary" onClick={onClose}>Kapat</button>}>
      {!p ? <p className="text-sm text-slate-500">Yükleniyor…</p> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-600">{p.companyName} / {p.siteName}</span>
            {p.type && <span className="rounded bg-brand-50 px-1.5 py-0.5 text-xs text-brand-700">{p.type}</span>}
            <ProjectStatusBadge status={p.status} />
            {onEdit && <button className="btn-link ml-auto" onClick={() => onEdit(p)}><Pencil size={14} /> Düzenle</button>}
          </div>
          <ProgressBar value={p.progress} />
          {p.notes && <p className="whitespace-pre-wrap rounded bg-slate-50 px-3 py-2 text-sm text-slate-700">{p.notes}</p>}

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
            <div className="font-semibold">Dosyalar ({p.files.length})</div>
            <input ref={input} type="file" multiple className="hidden" onChange={(e) => void upload(e.target.files)} data-testid="project-file-input" />
            <button className="btn-primary ml-auto" onClick={() => input.current?.click()} disabled={!!uploading || !ACCOUNTS_ENABLED}>
              <Upload size={16} /> Dosya yükle
            </button>
          </div>
          {!ACCOUNTS_ENABLED && <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">Proje dosyaları sunucuda saklanır; yüklemek ve açmak için Puanto'yu hesabınızla kullanın.</p>}
          {uploading && <p className="rounded bg-brand-50 px-3 py-2 text-sm text-brand-700" role="status">{uploading}</p>}
          <p className="text-xs text-slate-500">Her dosya en fazla 50 MB (PDF, DWG, resim, Excel …). Birden çok dosya seçebilirsiniz.</p>
          {p.files.length === 0 ? <p className="text-sm text-slate-500">Henüz dosya yok.</p> : (
            <ul className="divide-y divide-slate-200 rounded border border-slate-200">
              {p.files.map((f) => (
                <li key={f.id} className="flex items-center gap-2 px-3 py-2">
                  <FileText size={18} className="shrink-0 text-slate-400" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium" title={f.name}>{f.name}</div>
                    <div className="truncate text-xs text-slate-500">{formatBytes(f.sizeBytes)} · {formatDate(f.createdAt.slice(0, 10))}{f.uploadedBy ? ` · ${f.uploadedBy}` : ''}</div>
                  </div>
                  <button className="btn-link" onClick={() => void open(f.id)} disabled={busyId === f.id} aria-label={`${f.name} indir`}>
                    <Download size={14} /> {busyId === f.id ? 'Açılıyor…' : 'Aç'}
                  </button>
                  <button className="btn-link-danger" onClick={() => void remove(f.id, f.name)} aria-label={`${f.name} sil`}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
