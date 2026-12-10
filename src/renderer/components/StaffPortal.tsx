// Çalışan ekranı: işletmenin panelinden tamamen ayrı. Çalışan yalnızca KENDİ puantajını, mesaisini ve maaşını görür.
// İşletme sahibi başvuruyu personel listesindeki bir çalışanla eşleştirene kadar hiçbir veri görünmez.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock, Hourglass, LogOut, RefreshCw, Undo2 } from 'lucide-react';
import type { StaffInfo } from '../../web/engine';
import type { StaffMe } from '../../web/webApi';
import { attendanceTotals, employedOn, textColorFor, toStatusMap } from '../../shared/attendance';
import { computePay } from '../../shared/payroll';
import { formatDate, formatPeriod, todayIso } from '../../shared/dates';
import { formatMoney } from '../../shared/money';
import { formatMinutes } from '../../shared/overtime';
import { errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useApp } from '../lib/context';
import Logo, { Wordmark } from './Logo';
import AccountModal from './AccountModal';

const WEEKDAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const pad = (n: number) => String(n).padStart(2, '0');

const shiftPeriod = (period: string, delta: number) => {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

/** Ayın günleri, Pazartesi'den başlayan haftalara dizilmiş (ay dışı günler null) */
export function monthGrid(period: string): (string | null)[] {
  const [y, m] = period.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(`${period}-${pad(d)}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

export default function StaffPortal({ staff, onReady }: { staff: StaffInfo; onReady: () => Promise<void> }) {
  const { signOut, account } = useAuth();
  const { showError, confirm, toast } = useApp();
  const thisMonth = todayIso().slice(0, 7);
  const [period, setPeriod] = useState(thisMonth);
  const [data, setData] = useState<StaffMe | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!staff.matched) return;
    setLoading(true);
    setError(null);
    try {
      setData(await window.eromecSync!.staffMe(period));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [period, staff.matched]);

  useEffect(() => {
    void load();
  }, [load]);

  // Eşleşme bekleniyorsa ara ara sorulur; eşleşince ekran kendiliğinden açılır.
  useEffect(() => {
    if (staff.matched) return;
    const t = setInterval(() => void onReady().catch(() => undefined), 20_000);
    return () => clearInterval(t);
  }, [staff.matched, onReady]);

  // Uygulamaya dönünce güncel puantaj
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void onReady().then(load).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [onReady, load]);

  const leave = async () => {
    const ok = await confirm({
      title: 'Başvuruyu geri al',
      message: <>“<b>{staff.workspaceName}</b>” işletmesine yaptığın çalışan başvurusu silinsin mi? İstersen sonra kodla yeniden başvurabilirsin.</>,
      confirmText: 'Geri al',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await window.eromecSync!.staffLeave();
      toast('Başvuru geri alındı.', 'info');
      await onReady();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const view = useMemo(() => {
    if (!data?.matched || !data.employee || !data.statuses) return null;
    const statuses = toStatusMap(data.statuses);
    const cells: Record<string, string> = {};
    for (const a of data.attendance ?? []) cells[a.date] = a.status;
    const overtime = data.overtime ?? [];
    const overtimeKurus = overtime.reduce((s, o) => s + o.totalKurus, 0);
    const overtimeMinutes = overtime.reduce((s, o) => s + o.workedMinutes, 0);
    const live = computePay({ cells, statuses, monthlySalaryKurus: data.employee.monthlySalaryKurus, overtimeKurus, dailyMinWageKurus: data.dailyMinWageKurus ?? 0 });
    const totals = attendanceTotals(cells, statuses);
    const used = data.statuses.filter((s) => totals.counts[s.code]);
    return { statuses, cells, overtime, overtimeKurus, overtimeMinutes, live, totals, used, employee: data.employee, payroll: data.payroll ?? null };
  }, [data]);

  const today = todayIso();
  const header = (
    <header className="safe-top shrink-0 border-b-2 border-red-700 bg-[#0d0d0d] text-white">
      <div className="mx-auto flex max-w-2xl items-center gap-2 px-3 py-2">
        <Logo size={30} />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[17px]"><Wordmark /></div>
          <div className="truncate text-[11px] text-white/60">{staff.workspaceName}</div>
        </div>
        <button onClick={() => setAccountOpen(true)} aria-label="Hesabım" title={account?.email} data-testid="account-button"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-600 text-sm font-bold text-white">
          {(staff.firstName || account?.email || '?').charAt(0).toLocaleUpperCase('tr-TR')}
        </button>
      </div>
    </header>
  );

  return (
    <div className="flex h-full flex-col bg-slate-100" data-testid="staff-portal">
      {header}
      <main className="safe-bottom min-h-0 flex-1 overflow-y-auto px-3 pb-8 pt-3">
        <div className="mx-auto max-w-2xl">
          {!staff.matched ? (
            <section className="card px-5 py-6 text-center" data-testid="staff-waiting">
              <Hourglass size={36} className="mx-auto mb-3 text-red-600" />
              <h1 className="mb-2 text-lg font-semibold">Merhaba {staff.firstName}!</h1>
              <p className="text-sm text-slate-600">
                <b>{staff.workspaceName}</b> işletmesine başvurun alındı. İşletme sahibi seni personel listesinden eşleştirince
                kendi puantajını ve maaşını burada görürsün. Bu ekran kendiliğinden yenilenir.
              </p>
              <p className="mt-2 text-xs text-slate-500">Başvurudaki adın: {staff.firstName} {staff.lastName}</p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <button className="btn-secondary" disabled={busy} onClick={() => void onReady().catch(showError)}><RefreshCw size={15} /> Yenile</button>
                <button className="btn-link-danger" disabled={busy} onClick={() => void leave()} data-testid="staff-leave"><Undo2 size={14} /> Başvuruyu geri al</button>
              </div>
            </section>
          ) : (
            <>
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h1 className="truncate text-lg font-semibold" data-testid="staff-name">{view?.employee.fullName ?? `${staff.firstName} ${staff.lastName}`}</h1>
                  {view && <div className="truncate text-sm text-slate-500">{view.employee.position}</div>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button className="btn-secondary !px-2" aria-label="Önceki ay" onClick={() => setPeriod((p) => shiftPeriod(p, -1))}><ChevronLeft size={18} /></button>
                  <span className="min-w-[7.5rem] text-center font-medium" data-testid="staff-period">{formatPeriod(period)}</span>
                  <button className="btn-secondary !px-2" aria-label="Sonraki ay" disabled={period >= thisMonth} onClick={() => setPeriod((p) => shiftPeriod(p, 1))}><ChevronRight size={18} /></button>
                </div>
              </div>

              {error && (
                <p className="mb-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
                  {error} <button className="btn-link" onClick={() => void load()}>Tekrar dene</button>
                </p>
              )}
              {!view ? (
                <p className="text-sm text-slate-500">{loading ? 'Yükleniyor…' : ''}</p>
              ) : (
                <div className={loading ? 'opacity-60' : ''}>
                  {/* Maaş özeti */}
                  <section className="card mb-3 px-4 py-3" data-testid="staff-pay">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h2 className="font-semibold">Maaşım</h2>
                      {view.payroll ? (
                        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${view.payroll.isPaid ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`} data-testid="staff-paid">
                          {view.payroll.isPaid ? 'Ödendi' : 'Ödenmedi'}
                        </span>
                      ) : (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Tahmini · bordro kesilmedi</span>
                      )}
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                      <dt className="text-slate-500">Aylık maaş</dt>
                      <dd className="text-right">{formatMoney(view.payroll?.monthlySalaryKurus ?? view.employee.monthlySalaryKurus)}</dd>
                      <dt className="text-slate-500">Ücretli gün</dt>
                      <dd className="text-right">{String((view.payroll ? view.payroll.paidHalfDays : view.live.paidHalfDays) / 2).replace('.', ',')}</dd>
                      <dt className="text-slate-500">Normal maaş</dt>
                      <dd className="text-right">{formatMoney(view.payroll?.normalKurus ?? view.live.normalKurus)}</dd>
                      <dt className="text-slate-500">Mesai ({formatMinutes(view.payroll?.overtimeMinutes ?? view.overtimeMinutes)})</dt>
                      <dd className="text-right">{formatMoney(view.payroll?.overtimeKurus ?? view.overtimeKurus)}</dd>
                    </dl>
                    <div className="mt-1.5 flex items-baseline justify-between border-t border-slate-200 pt-1.5 text-sm">
                      <span className="font-semibold">Toplam</span>
                      <span className="text-base font-bold" data-testid="staff-total">{formatMoney(view.payroll?.totalKurus ?? view.live.totalKurus)}</span>
                    </div>
                    {!view.payroll && <p className="mt-2 text-xs text-slate-500">Ay bitip bordro kesilince kesin tutar ve ödeme durumu burada görünür.</p>}
                  </section>

                  {/* Puantaj takvimi */}
                  <section className="card mb-3 px-3 py-3" data-testid="staff-attendance">
                    <div className="mb-2 flex items-center justify-between px-1">
                      <h2 className="font-semibold">Puantajım</h2>
                      <span className="text-sm text-slate-500">Çalışılan: <b className="text-slate-800">{String(view.totals.workedDays).replace('.', ',')} gün</b></span>
                    </div>
                    <div className="grid grid-cols-7 gap-1 text-center">
                      {WEEKDAYS.map((w) => <div key={w} className="pb-1 text-[11px] font-medium text-slate-500">{w}</div>)}
                      {monthGrid(period).map((d, i) => {
                        if (!d) return <div key={`b${i}`} />;
                        const st = view.cells[d] ? view.statuses[view.cells[d]] : undefined;
                        const off = !employedOn(view.employee, d);
                        const color = st?.color ?? '';
                        return (
                          <div key={d} title={st ? `${formatDate(d)} · ${st.label}` : formatDate(d)}
                            className={`flex aspect-square flex-col items-center justify-center rounded text-xs ${d === today ? 'ring-2 ring-red-600 ring-offset-1' : ''} ${st ? '' : off ? 'bg-slate-200/70 text-slate-400' : 'bg-slate-100 text-slate-500'}`}
                            style={st ? { backgroundColor: color, color: textColorFor(color) } : undefined}>
                            <span className="text-[10px] leading-none opacity-80">{Number(d.slice(8))}</span>
                            <span className="text-sm font-bold leading-tight">{st?.short ?? ''}</span>
                          </div>
                        );
                      })}
                    </div>
                    {view.used.length > 0 && (
                      <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 px-1 text-xs text-slate-600">
                        {view.used.map((s) => (
                          <li key={s.code} className="flex items-center gap-1">
                            <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: s.color }} />
                            {s.label}: <b>{view.totals.counts[s.code]}</b>
                          </li>
                        ))}
                      </ul>
                    )}
                    {view.used.length === 0 && <p className="mt-2 px-1 text-sm text-slate-500">Bu ay için henüz puantaj girilmemiş.</p>}
                  </section>

                  {/* Mesailer */}
                  <section className="card px-4 py-3" data-testid="staff-overtime">
                    <h2 className="mb-2 flex items-center gap-1.5 font-semibold"><Clock size={16} /> Mesailerim</h2>
                    {view.overtime.length === 0 ? <p className="text-sm text-slate-500">Bu ay mesai yok.</p> : (
                      <ul className="divide-y divide-slate-100 text-sm">
                        {view.overtime.map((o, i) => (
                          <li key={`${o.date}-${o.startTime}-${i}`} className="flex items-center justify-between gap-2 py-1.5">
                            <span className="min-w-0">
                              <span className="font-medium">{formatDate(o.date)}</span>
                              <span className="ml-2 text-slate-500">{o.startTime}–{o.endTime} · {formatMinutes(o.workedMinutes)}</span>
                              {o.description && <span className="block truncate text-xs text-slate-500">{o.description}</span>}
                            </span>
                            <span className="shrink-0 font-medium">{formatMoney(o.totalKurus)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              )}
            </>
          )}

          <div className="mt-6 flex justify-center">
            <button className="btn-secondary" onClick={() => void signOut().catch(showError)}><LogOut size={15} /> Çıkış yap</button>
          </div>
        </div>
      </main>
      {accountOpen && <AccountModal onClose={() => setAccountOpen(false)} />}
    </div>
  );
}
