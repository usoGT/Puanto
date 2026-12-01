// Rapor dışa aktarmadan önce: rapora nelerin gireceği seçilir — personel maliyeti (puantajdan),
// mesai kayıtları ve giderler (kategoriye göre gruplu, tek tek). Seçilmeyen hiçbir şey rapora ve toplamlara girmez.
import { useEffect, useMemo, useState } from 'react';
import { FileDown, FileText } from 'lucide-react';
import type { Expense, OvertimeRecord, ReportPick, SiteFilter } from '../../shared/types';
import { formatDate } from '../../shared/dates';
import { formatDays } from '../../shared/attendance';
import { formatHoursDecimal } from '../../shared/overtime';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import Modal from '../components/Modal';

type Row = { key: string; date: string; label: string; sub?: string; kurus: number; unpaid?: boolean; testAttr: Record<string, string | number> };

export default function ReportExpensePicker({ kind, range, filter, laborKurus, laborDays, onClose, onConfirm }: {
  kind: 'csv' | 'pdf';
  range: { from: string; to: string };
  filter: SiteFilter;
  /** Dönemin puantajdan gelen personel maliyeti (bilgi için) */
  laborKurus: number;
  laborDays: number;
  onClose: () => void;
  /** Seçim: verilmeyen alan = hepsi */
  onConfirm: (pick: ReportPick) => void;
}) {
  const { money, showError } = useApp();
  const [expenses, setExpenses] = useState<Expense[] | null>(null);
  const [overtime, setOvertime] = useState<OvertimeRecord[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [includeLabor, setIncludeLabor] = useState(true);

  useEffect(() => {
    void Promise.all([api.expensesList({ ...range, ...filter }), api.overtimeList({ ...range, ...filter })])
      .then(([xs, os]) => {
        const ex = [...xs].sort((a, b) => a.date.localeCompare(b.date));
        const ot = [...os].sort((a, b) => a.date.localeCompare(b.date) || a.employeeName.localeCompare(b.employeeName, 'tr'));
        setExpenses(ex);
        setOvertime(ot);
        setSelected(new Set([...ex.map((e) => `e${e.id}`), ...ot.map((o) => `o${o.id}`)])); // varsayılan: hepsi seçili
      })
      .catch((e) => {
        showError(e);
        onClose();
      });
  }, [range, filter, showError, onClose]);

  /** Gruplar: önce "Mesailer", sonra gider kategorileri */
  const groups = useMemo(() => {
    const out: [string, Row[]][] = [];
    if (overtime?.length) {
      out.push(['Mesailer', overtime.map((o) => ({
        key: `o${o.id}`, date: o.date, label: o.employeeName, kurus: o.totalKurus,
        sub: `${formatHoursDecimal(o.workedMinutes)} saat${o.siteName ? ` · ${o.siteName}` : ''}`, testAttr: { 'data-overtime': o.id },
      }))]);
    }
    const m = new Map<string, Row[]>();
    for (const e of expenses ?? []) {
      m.set(e.categoryName, [...(m.get(e.categoryName) ?? []), {
        key: `e${e.id}`, date: e.date, label: e.name, sub: e.siteName ?? undefined, kurus: e.amountKurus, unpaid: !e.isPaid, testAttr: { 'data-expense': e.id },
      }]);
    }
    return [...out, ...m.entries()];
  }, [expenses, overtime]);

  const toggle = (keys: string[], on: boolean) => setSelected((s) => {
    const n = new Set(s);
    for (const k of keys) {
      if (on) n.add(k);
      else n.delete(k);
    }
    return n;
  });

  const loaded = expenses !== null && overtime !== null;
  const allKeys = groups.flatMap(([, rows]) => rows.map((r) => r.key));
  const setAll = (on: boolean) => {
    toggle(allKeys, on);
    setIncludeLabor(on);
  };
  const expTotal = (expenses ?? []).filter((e) => selected.has(`e${e.id}`)).reduce((s, e) => s + e.amountKurus, 0);
  const count = allKeys.filter((k) => selected.has(k)).length + (includeLabor ? 1 : 0);

  const confirm = () => {
    const ex = expenses ?? [];
    const ot = overtime ?? [];
    const exIds = ex.filter((e) => selected.has(`e${e.id}`)).map((e) => e.id);
    const otIds = ot.filter((o) => selected.has(`o${o.id}`)).map((o) => o.id);
    onConfirm({
      expenseIds: exIds.length === ex.length ? undefined : exIds,
      overtimeIds: otIds.length === ot.length ? undefined : otIds,
      includeLabor,
    });
  };

  return (
    <Modal title="Rapora girecek kalemler" onClose={onClose} width="w-[640px]"
      footer={<>
        <button className="btn-secondary" onClick={onClose}>Vazgeç</button>
        <button className="btn-primary" disabled={!loaded} onClick={confirm} data-testid="picker-confirm">
          {kind === 'pdf' ? <FileText size={16} /> : <FileDown size={16} />} {kind === 'pdf' ? 'PDF oluştur' : 'Excel / CSV oluştur'}
        </button>
      </>}>
      {!loaded ? <p className="text-sm text-slate-500">Yükleniyor…</p> : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <span>Seçili: <b data-testid="picker-count">{count}</b> / {allKeys.length + 1} kalem · Gider: <b className="tabular-nums" data-testid="picker-total">{money(expTotal)}</b></span>
            <span className="ml-auto flex gap-1">
              <button className="btn-link" onClick={() => setAll(true)}>Hepsini seç</button>
              <button className="btn-link" onClick={() => setAll(false)}>Hiçbirini seçme</button>
            </span>
          </div>
          <div className="max-h-[55vh] overflow-y-auto rounded border border-slate-200">
            <label className="flex cursor-pointer items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold">
              <input type="checkbox" className="h-4 w-4" checked={includeLabor} onChange={(e) => setIncludeLabor(e.target.checked)} data-testid="picker-labor" />
              <span className="flex-1">Personel maliyeti (puantajdan)</span>
              <span className="text-xs font-normal text-slate-500">{formatDays(laborDays)} adam-gün · {money(laborKurus)}</span>
            </label>
            {groups.map(([name, rows]) => {
              const keys = rows.map((r) => r.key);
              const on = keys.filter((k) => selected.has(k)).length;
              return (
                <div key={name} className="border-b border-slate-200 last:border-b-0">
                  <label className="flex cursor-pointer items-center gap-2 bg-slate-50 px-3 py-2 text-sm font-semibold">
                    <input type="checkbox" className="h-4 w-4" checked={on === keys.length}
                      ref={(el) => { if (el) el.indeterminate = on > 0 && on < keys.length; }}
                      onChange={(e) => toggle(keys, e.target.checked)} data-category={name} />
                    <span className="flex-1">{name}</span>
                    <span className="text-xs font-normal text-slate-500">{on}/{keys.length} · {money(rows.filter((r) => selected.has(r.key)).reduce((s, r) => s + r.kurus, 0))}</span>
                  </label>
                  {rows.map((r) => (
                    <label key={r.key} className="flex cursor-pointer items-center gap-2 border-t border-slate-100 px-3 py-1.5 pl-8 text-sm hover:bg-brand-50">
                      <input type="checkbox" className="h-4 w-4" checked={selected.has(r.key)} onChange={(ev) => toggle([r.key], ev.target.checked)} {...r.testAttr} />
                      <span className="w-20 shrink-0 text-xs text-slate-500">{formatDate(r.date)}</span>
                      <span className="min-w-0 flex-1 truncate" title={r.label}>{r.label}{r.sub ? <span className="ml-1 text-xs text-slate-500">· {r.sub}</span> : null}</span>
                      {r.unpaid && <span className="rounded bg-amber-100 px-1.5 text-[11px] text-amber-800">Ödenmedi</span>}
                      <span className="tabular-nums">{money(r.kurus)}</span>
                    </label>
                  ))}
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-slate-500">Rapordaki listeler ve bütün toplamlar (maliyet ve gider) yalnızca seçtiğin kalemlerle hesaplanır.</p>
        </>
      )}
    </Modal>
  );
}
