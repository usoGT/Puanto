import { useCallback, useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { Company, Income, IncomeFilter, PaymentMethod } from '../../shared/types';
import { formatDate, monthRange, todayIso } from '../../shared/dates';
import { PAYMENT_METHODS, paymentLabel } from '../../shared/catalog';
import { api, errorMessage } from '../lib/api';
import { useApp } from '../lib/context';
import { useSites } from '../lib/useSites';
import PageHeader from '../components/PageHeader';
import DataTable, { type Column } from '../components/DataTable';
import DateRangeFilter, { type Range } from '../components/DateRangeFilter';
import Modal from '../components/Modal';
import { Field, FormError, MoneyInput } from '../components/Fields';

const sourceOf = (i: Income) => i.companyName ?? i.source;

function rangeTitle(r: Range): string {
  if (!r.from && !r.to) return 'Tüm zamanlar';
  if (r.from && r.to) return r.from === r.to ? formatDate(r.from) : `${formatDate(r.from)} – ${formatDate(r.to)}`;
  return r.from ? `${formatDate(r.from)} sonrası` : `${formatDate(r.to)} öncesi`;
}

export default function IncomesPage() {
  const { money, toast, confirm, showError } = useApp();
  const { companies } = useSites();
  const [rows, setRows] = useState<Income[]>([]);
  const [range, setRange] = useState<Range>(monthRange(todayIso()));
  const [companyId, setCompanyId] = useState(0);
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Income | 'new' | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  const filter: IncomeFilter = {
    from: range.from || undefined, to: range.to || undefined, companyId: companyId || undefined, paymentMethod: method || undefined, search: search || undefined,
  };
  const filterKey = JSON.stringify(filter);

  const load = useCallback(async () => {
    try {
      setRows(await api.incomesList(JSON.parse(filterKey) as IncomeFilter));
      setLoaded(true);
    } catch (e) {
      showError(e);
    }
  }, [filterKey, showError]);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = async (x: Income) => {
    const ok = await confirm({
      title: 'Geliri sil',
      message: <>{formatDate(x.date)} tarihli “<b>{sourceOf(x)}</b>” ({money(x.amountKurus)}) geliri silinsin mi?</>,
      confirmText: 'Sil',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.incomeDelete(x.id);
      toast('Gelir silindi.');
      await load();
    } catch (e) {
      showError(e);
    }
  };

  const exportAs = async (format: 'xlsx' | 'pdf') => {
    if (busy) return;
    setBusy(true);
    try {
      const extra = [
        companyId ? companies.find((c) => c.id === companyId)?.name : '',
        method ? paymentLabel(method) : '',
        search ? `“${search}”` : '',
      ].filter(Boolean).join(' · ');
      const r = await api.incomeExport({ format, filter, title: `${rangeTitle(range)}${extra ? ` · ${extra}` : ''}` });
      if (r.saved) toast(`Kaydedildi: ${r.path ?? ''}`);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Income>[] = [
    { key: 'date', header: 'Tarih', width: '110px', sortValue: (r) => r.date, render: (r) => formatDate(r.date) },
    {
      key: 'source', header: 'Nereden geldi', title: true, sortValue: (r) => sourceOf(r),
      render: (r) => <span className="font-medium">{sourceOf(r)}{r.companyId && <span className="ml-1 rounded bg-brand-50 px-1 text-xs font-normal text-brand-700">firma</span>}</span>,
    },
    { key: 'method', header: 'Ödeme şekli', width: '130px', sortValue: (r) => paymentLabel(r.paymentMethod), render: (r) => paymentLabel(r.paymentMethod) },
    { key: 'desc', header: 'Açıklama', sortValue: (r) => r.description, render: (r) => r.description },
    { key: 'amount', header: 'Tutar', width: '140px', align: 'right', sortValue: (r) => r.amountKurus, render: (r) => <span className="font-medium text-green-700">{money(r.amountKurus)}</span> },
    {
      key: 'actions', header: 'İşlemler', width: '150px',
      render: (r) => (
        <div className="flex gap-1">
          <button className="btn-link" onClick={() => setEditing(r)}><Pencil size={14} /> Düzenle</button>
          <button className="btn-link-danger" onClick={() => void remove(r)}><Trash2 size={14} /> Sil</button>
        </div>
      ),
    },
  ];

  const total = rows.reduce((s, r) => s + r.amountKurus, 0);
  const byMethod = PAYMENT_METHODS.map((m) => ({ ...m, sum: rows.filter((r) => r.paymentMethod === m.value).reduce((s, r) => s + r.amountKurus, 0) })).filter((m) => m.sum > 0);

  return (
    <div>
      <PageHeader
        title="Gelirler"
        description="Gelen paralar: nereden geldiği, nasıl ödendiği ve açıklamasıyla."
        actions={
          <>
            <button className="btn-secondary" onClick={() => void exportAs('xlsx')} disabled={busy}><FileSpreadsheet size={16} /> Excel</button>
            <button className="btn-secondary" onClick={() => void exportAs('pdf')} disabled={busy}><FileDown size={16} /> PDF</button>
            <button className="btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> Yeni gelir</button>
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative w-64 max-md:w-full">
          <Search size={16} className="absolute left-2.5 top-2.5 text-slate-400" />
          <input className="input pl-8" placeholder="Kaynak ya da açıklamada ara…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Gelir ara" />
        </div>
        <DateRangeFilter value={range} onChange={setRange} />
        <select className="input w-52 max-md:w-full" value={companyId} onChange={(e) => setCompanyId(Number(e.target.value))} aria-label="Firma filtresi">
          <option value={0}>Tüm kaynaklar</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="input w-44 max-md:w-full" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod | '')} aria-label="Ödeme şekli filtresi">
          <option value="">Tüm ödeme şekilleri</option>
          {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </div>
      <div className="mb-3 rounded-lg border border-green-200 bg-green-50 px-4 py-3">
        <div className="text-sm text-slate-600">Toplam gelir ({rows.length} kayıt)</div>
        <div className="text-2xl font-bold tabular-nums text-green-700" data-testid="income-total">{money(total)}</div>
        {byMethod.length > 1 && (
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            {byMethod.map((m) => <span key={m.value}>{m.label}: <b>{money(m.sum)}</b></span>)}
          </div>
        )}
      </div>
      <DataTable
        label="Gelirler"
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        onError={showError}
        defaultSort={{ key: 'date', dir: 'desc' }}
        emptyText={!loaded ? 'Yükleniyor…' : 'Seçilen filtrelere uygun gelir yok. “Yeni gelir” ile ekleyebilirsiniz.'}
        footer={
          <tr>
            <td colSpan={4}>Filtrelenen {rows.length} gelirin toplamı</td>
            <td className="text-right tabular-nums">{money(total)}</td>
            <td />
          </tr>
        }
      />
      {editing && <IncomeForm income={editing === 'new' ? undefined : editing} companies={companies} onClose={() => setEditing(null)} onSaved={load} />}
    </div>
  );
}

function IncomeForm({ income, companies, onClose, onSaved }: { income?: Income; companies: Company[]; onClose: () => void; onSaved: () => void }) {
  const { toast, confirm } = useApp();
  const [date, setDate] = useState(income?.date ?? todayIso());
  const [amount, setAmount] = useState<number | null>(income?.amountKurus ?? null);
  const [amountRaw, setAmountRaw] = useState('');
  // Kaynak: kayıtlı firma ("c:<id>") ya da elle yazılan ("other")
  const [pick, setPick] = useState(income ? (income.companyId ? `c:${income.companyId}` : 'other') : '');
  const [source, setSource] = useState(income?.companyId ? '' : income?.source ?? '');
  const [method, setMethod] = useState<PaymentMethod>(income?.paymentMethod ?? 'transfer');
  const [description, setDescription] = useState(income?.description ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (saving) return;
    const e: Record<string, string> = {};
    if (!date) e.date = 'Tarih seçin.';
    if (amount === null) e.amount = amountRaw.trim() ? 'Geçerli bir tutar girin (ör. 1.250,50).' : 'Tutar girin.';
    else if (amount <= 0) e.amount = 'Tutar 0’dan büyük olmalı.';
    if (!pick) e.source = 'Gelirin nereden geldiğini seçin.';
    else if (pick === 'other' && !source.trim()) e.source = 'Nereden geldiğini yazın.';
    if (!description.trim()) e.description = 'Açıklama yazın.';
    setErrors(e);
    if (Object.keys(e).length) return;
    const companyId = pick.startsWith('c:') ? Number(pick.slice(2)) : null;
    const input = { date, amountKurus: amount!, companyId, source: companyId ? '' : source.trim(), paymentMethod: method, description: description.trim() };
    setSaving(true);
    setFormError(null);
    try {
      if (income) {
        await api.incomeUpdate({ id: income.id, input });
        toast('Gelir güncellendi.');
      } else {
        let res = await api.incomeCreate({ input });
        if (res.duplicate) {
          const ok = await confirm({ title: 'Aynı gelir zaten var', message: res.duplicate, confirmText: 'Yine de ekle' });
          if (!ok) return;
          res = await api.incomeCreate({ input, force: true });
        }
        toast('Gelir eklendi.');
      }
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
      title={income ? 'Geliri düzenle' : 'Yeni gelir'}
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
        <Field label="Tarih" required error={errors.date}>
          <input name="date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Tutar" required error={errors.amount}>
          <MoneyInput name="amount" value={amount} invalid={!!errors.amount} onChange={(k, raw) => { setAmount(k); setAmountRaw(raw); }} autoFocus />
        </Field>
        <Field label="Nereden geldi" required error={errors.source}>
          <select name="source" className="input" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">— Seçin —</option>
            {companies.length > 0 && (
              <optgroup label="Kayıtlı firmalar">
                {companies.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.name}</option>)}
              </optgroup>
            )}
            <option value="other">Başka (elle yaz)…</option>
          </select>
        </Field>
        <Field label="Ödeme şekli" required>
          <select name="method" className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </Field>
        {pick === 'other' && (
          <div className="sm:col-span-2">
            <Field label="Kaynak" required hint="Ör. Ahmet Bey, hurda satışı, kira geliri">
              <input name="sourceText" className="input" value={source} onChange={(e) => setSource(e.target.value)} maxLength={150} autoFocus />
            </Field>
          </div>
        )}
        <div className="sm:col-span-2">
          <Field label="Açıklama" required error={errors.description} hint="Ne için geldi? Ör. 3. hakediş, avans, malzeme iadesi">
            <textarea name="description" className="input min-h-[70px]" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
          </Field>
        </div>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
