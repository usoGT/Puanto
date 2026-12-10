// Ayarlar → Çalışan girişi (çevrimiçi): çalışan kodu / davet linki (sahip ve şefler gönderir),
// başvuruları personel listesindeki çalışanlarla eşleştirme (yalnızca sahip).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Link2, RefreshCw, Share2, Trash2, UserCheck, UserX } from 'lucide-react';
import type { StaffRequest } from '../../web/webApi';
import type { Employee } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { useApp } from '../lib/context';
import { useSession } from '../lib/session';
import { staffInviteLink } from '../lib/staffInvite';
import { FormError } from './Fields';

/** Sunucu zamanı (ISO, saat dilimli) → gg.aa.yyyy ss:dd */
const stamp = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return Number.isNaN(d.getTime()) ? iso : `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

const norm = (s: string) => s.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim();

export default function StaffSection() {
  const { me, readOnly } = useSession();
  const { toast, confirm } = useApp();
  const sync = window.eromecSync!;
  const isOwner = me?.workspaceRole === 'owner';
  const [code, setCode] = useState<string | null>(null);
  const [requests, setRequests] = useState<StaffRequest[] | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  /** Başvuru → seçilen çalışan */
  const [pick, setPick] = useState<Record<string, number | ''>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setCode(await sync.staffCode());
      if (isOwner) {
        const [reqs, emps] = await Promise.all([sync.staffRequests(), api.employeesList()]);
        setRequests(reqs);
        setEmployees(emps);
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [sync, isOwner]);
  useEffect(() => {
    if (!readOnly) void load();
  }, [load, readOnly]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const link = code ? staffInviteLink(code) : '';
  const message = code ? `Puanto'da kendi puantajını ve maaşını görmek için bu linke gir, kayıt ol, adını soyadını yaz:\n${link}\n(Çalışan kodu: ${code})` : '';

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} kopyalandı.`);
    } catch {
      toast(text, 'info');
    }
  };
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Puanto çalışan girişi', text: message });
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return;
      }
    }
    await copy(message, 'Davet mesajı');
  };

  const resetCode = () => void run(async () => {
    const ok = await confirm({
      title: 'Çalışan kodunu yenile',
      message: <>Eski kod (<b>{code}</b>) ve eski link artık çalışmaz. Eşleşmiş çalışanlar etkilenmez.</>,
      confirmText: 'Yenile',
    });
    if (!ok) return;
    setCode(await sync.staffResetCode());
    toast('Yeni çalışan kodu oluşturuldu.');
  });

  // Zaten bir hesaba bağlı çalışan kartları (başka başvuruya önerilmez)
  const taken = useMemo(() => new Map((requests ?? []).filter((r) => r.employeeId != null).map((r) => [r.employeeId!, r.userId])), [requests]);
  const suggestion = (r: StaffRequest) => {
    const full = norm(`${r.firstName} ${r.lastName}`);
    return employees.find((e) => norm(e.fullName) === full && !taken.has(e.id))?.id ?? '';
  };

  const match = (r: StaffRequest) => {
    const emp = pick[r.userId] ?? suggestion(r);
    if (emp === '') return setError(`${r.firstName} ${r.lastName} için personel listesinden bir çalışan seç.`);
    void run(async () => {
      await sync.staffMatch(r.userId, Number(emp));
      toast(`${r.firstName} ${r.lastName} eşleştirildi; artık kendi puantajını ve maaşını görür.`);
      await load();
    });
  };
  const unmatch = (r: StaffRequest) => void run(async () => {
    const ok = await confirm({
      title: 'Eşleşmeyi kaldır',
      message: <><b>{r.firstName} {r.lastName}</b> artık puantajını ve maaşını göremeyecek (başvurusu bekleyen olarak kalır).</>,
      confirmText: 'Kaldır',
      danger: true,
    });
    if (!ok) return;
    await sync.staffMatch(r.userId, null);
    await load();
  });
  const remove = (r: StaffRequest) => void run(async () => {
    const ok = await confirm({
      title: 'Başvuruyu sil',
      message: <><b>{r.firstName} {r.lastName}</b> ({r.email}) başvurusu silinsin mi? Hiçbir şey göremez; isterse kodla yeniden başvurur.</>,
      confirmText: 'Sil',
      danger: true,
    });
    if (!ok) return;
    await sync.staffRemove(r.userId);
    await load();
  });

  if (!me || readOnly) return null;
  const waiting = (requests ?? []).filter((r) => r.employeeId == null);
  const matched = (requests ?? []).filter((r) => r.employeeId != null);
  const empLabel = (e: Employee) => `${e.fullName} · ${e.position}${e.status === 'left' ? ' (ayrıldı)' : ''}`;

  return (
    <section className="card mb-4 px-5 py-4" data-testid="staff-section">
      <h2 className="mb-1 font-semibold">Çalışan girişi</h2>
      <p className="mb-3 text-sm text-slate-600">
        Çalışanların kendi telefonundan <b>yalnızca kendi puantajını ve maaşını</b> görür; işletmenin paneline giremez.
        Linki ya da kodu çalışana gönder; çalışan kayıt olup adını soyadını yazar.{isOwner ? ' Sen eşleştirene kadar hiçbir şey göremez.' : ' İşletme sahibi eşleştirene kadar hiçbir şey göremez.'}
      </p>
      <FormError message={error} />
      {code && (
        <div className="mb-4 rounded border border-slate-200 bg-slate-50 px-3 py-3" data-testid="staff-code-box">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-600">Çalışan kodu:</span>
            <span className="rounded bg-white px-3 py-1.5 font-mono text-lg font-bold tracking-[0.25em] text-slate-900 ring-1 ring-slate-300" data-testid="staff-code-value">{code}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button className="btn-primary" onClick={() => void share()}><Share2 size={15} /> Linki gönder</button>
            <button className="btn-secondary" onClick={() => void copy(link, 'Link')}><Link2 size={15} /> Linki kopyala</button>
            <button className="btn-secondary" onClick={() => void copy(code, 'Çalışan kodu')}><Copy size={15} /> Kodu kopyala</button>
            {isOwner && <button className="btn-link" disabled={busy} onClick={resetCode}><RefreshCw size={14} /> Kodu yenile</button>}
          </div>
        </div>
      )}

      {isOwner && (
        !requests ? <p className="text-sm text-slate-500">Yükleniyor…</p> : (
          <>
            <h3 className="mb-1.5 text-sm font-semibold">Eşleşme bekleyenler {waiting.length > 0 && <span className="ml-1 rounded bg-red-600 px-1.5 text-xs text-white">{waiting.length}</span>}</h3>
            {waiting.length === 0 ? <p className="mb-3 text-sm text-slate-500">Bekleyen başvuru yok.</p> : (
              <ul className="mb-4 divide-y divide-slate-100 rounded border border-slate-200" data-testid="staff-waiting-list">
                {waiting.map((r) => (
                  <li key={r.userId} className="grid gap-2 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{r.firstName} {r.lastName}</div>
                      <div className="truncate text-xs text-slate-500">{r.email} · {stamp(r.createdAt)}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select className="input w-full min-w-0 sm:w-auto sm:flex-1" aria-label={`${r.firstName} ${r.lastName} için çalışan`} data-testid="staff-pick"
                        value={pick[r.userId] ?? suggestion(r)} onChange={(e) => setPick({ ...pick, [r.userId]: e.target.value === '' ? '' : Number(e.target.value) })}>
                        <option value="">Personel listesinden seç…</option>
                        {employees.map((e) => (
                          <option key={e.id} value={e.id} disabled={taken.has(e.id)}>{empLabel(e)}{taken.has(e.id) ? ' — başka hesaba bağlı' : ''}</option>
                        ))}
                      </select>
                      <button className="btn-primary" disabled={busy} onClick={() => match(r)} data-testid="staff-match"><UserCheck size={15} /> Eşleştir</button>
                      <button className="btn-link-danger" disabled={busy} onClick={() => remove(r)}><Trash2 size={14} /> Sil</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {matched.length > 0 && (
              <>
                <h3 className="mb-1.5 text-sm font-semibold">Eşleşmiş çalışanlar</h3>
                <ul className="divide-y divide-slate-100 rounded border border-slate-200" data-testid="staff-matched-list">
                  {matched.map((r) => (
                    <li key={r.userId} className="flex items-center gap-2 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{r.employeeName ?? '—'}</div>
                        <div className="truncate text-xs text-slate-500">{r.firstName} {r.lastName} · {r.email}</div>
                      </div>
                      <button className="btn-link-danger" disabled={busy} onClick={() => unmatch(r)}><UserX size={14} /> Kaldır</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )
      )}
    </section>
  );
}
