// Gelirler: tarih, tutar, nereden geldiği (kayıtlı firma ya da elle yazılan kaynak), ödeme şekli ve açıklama.
import type { CreateResult, Income, IncomeFilter, IncomeInput } from '../../shared/types';
import { formatDate, isValidIsoDate } from '../../shared/dates';
import { formatMoney } from '../../shared/money';
import type { Db } from './connection';
import { logActivity } from './activity';
import { fail, id, isoDate, kurus, requiredText } from './validation';
import { PAYMENT_METHODS, paymentLabel } from '../../shared/catalog';

export { PAYMENT_METHODS, paymentLabel };

const SELECT = `
  SELECT i.id, i.date, i.amount_kurus AS amountKurus, i.company_id AS companyId, c.name AS companyName,
         i.source, i.payment_method AS paymentMethod, i.description, i.created_at AS createdAt
  FROM incomes i LEFT JOIN companies c ON c.id = i.company_id`;

/** Gelirin nereden geldiği (ekranda ve dışa aktarmada) */
export const incomeSource = (i: Pick<Income, 'companyName' | 'source'>) => i.companyName ?? i.source;

export function listIncomes(db: Db, f: IncomeFilter): Income[] {
  const parts: string[] = [];
  const params: (string | number)[] = [];
  if (f?.from && isValidIsoDate(f.from)) { parts.push('i.date >= ?'); params.push(f.from); }
  if (f?.to && isValidIsoDate(f.to)) { parts.push('i.date <= ?'); params.push(f.to); }
  if (f?.companyId) { parts.push('i.company_id = ?'); params.push(Number(f.companyId)); }
  if (f?.paymentMethod && PAYMENT_METHODS.some((p) => p.value === f.paymentMethod)) { parts.push('i.payment_method = ?'); params.push(f.paymentMethod); }
  let rows = db.all<Income>(`${SELECT}${parts.length ? ` WHERE ${parts.join(' AND ')}` : ''} ORDER BY i.date DESC, i.id DESC`, params);
  const q = f?.search?.trim().toLocaleLowerCase('tr-TR');
  if (q) rows = rows.filter((r) => `${incomeSource(r)} ${r.description}`.toLocaleLowerCase('tr-TR').includes(q));
  return rows;
}

export function getIncome(db: Db, incomeId: number): Income {
  const r = db.get<Income>(`${SELECT} WHERE i.id = ?`, [id(incomeId)]);
  if (!r) fail('Gelir kaydı bulunamadı.');
  return r;
}

function validate(db: Db, input: IncomeInput) {
  if (!input || typeof input !== 'object') fail('Gelir bilgileri eksik.');
  const amountKurus = kurus(input.amountKurus, 'Tutar');
  if (amountKurus === 0) fail('Tutar 0 olamaz.');
  let companyId: number | null = null;
  let source = '';
  if (input.companyId) {
    companyId = id(input.companyId, 'Firma');
    if (!db.get('SELECT 1 FROM companies WHERE id = ?', [companyId])) fail('Seçilen firma bulunamadı.');
  } else {
    source = requiredText(input.source, 'Nereden geldiği', 150);
  }
  if (!PAYMENT_METHODS.some((p) => p.value === input.paymentMethod)) fail('Ödeme şeklini seçin.');
  return {
    date: isoDate(input.date, 'Tarih'),
    amountKurus,
    companyId,
    source,
    paymentMethod: input.paymentMethod,
    description: requiredText(input.description, 'Açıklama', 500),
  };
}

const sourceName = (db: Db, v: { companyId: number | null; source: string }) =>
  v.companyId ? db.get<{ name: string }>('SELECT name FROM companies WHERE id = ?', [v.companyId])!.name : v.source;

export function createIncome(db: Db, raw: IncomeInput, force = false): CreateResult<Income> {
  const v = validate(db, raw);
  const from = sourceName(db, v);
  if (!force) {
    const same = db.get(
      'SELECT 1 FROM incomes WHERE date = ? AND amount_kurus = ? AND IFNULL(company_id, 0) = ? AND source = ?',
      [v.date, v.amountKurus, v.companyId ?? 0, v.source],
    );
    if (same) return { duplicate: `${formatDate(v.date)} tarihinde ${from} kaynağından aynı tutarda (${formatMoney(v.amountKurus)}) bir gelir zaten var. Yine de eklensin mi?` };
  }
  const newId = db.tx(() => {
    const { lastId } = db.run(
      'INSERT INTO incomes (date, amount_kurus, company_id, source, payment_method, description) VALUES (?, ?, ?, ?, ?, ?)',
      [v.date, v.amountKurus, v.companyId, v.source, v.paymentMethod, v.description],
    );
    logActivity(db, 'income', lastId, 'create', `Gelir eklendi: ${from}, ${formatMoney(v.amountKurus)}`);
    return lastId;
  });
  return { item: getIncome(db, newId) };
}

export function updateIncome(db: Db, incomeId: number, raw: IncomeInput): Income {
  const existing = getIncome(db, incomeId);
  const v = validate(db, raw);
  db.tx(() => {
    db.run(
      `UPDATE incomes SET date = ?, amount_kurus = ?, company_id = ?, source = ?, payment_method = ?, description = ?, updated_at = datetime('now') WHERE id = ?`,
      [v.date, v.amountKurus, v.companyId, v.source, v.paymentMethod, v.description, existing.id],
    );
    logActivity(db, 'income', existing.id, 'update', `Gelir güncellendi: ${sourceName(db, v)}, ${formatMoney(v.amountKurus)}`);
  });
  return getIncome(db, existing.id);
}

export function deleteIncome(db: Db, incomeId: number) {
  const i = getIncome(db, incomeId);
  db.tx(() => {
    db.run('DELETE FROM incomes WHERE id = ?', [i.id]);
    logActivity(db, 'income', i.id, 'delete', `Gelir silindi: ${incomeSource(i)}, ${formatMoney(i.amountKurus)}`);
  });
}

export function incomeTotal(rows: Income[]): number {
  return rows.reduce((a, r) => a + r.amountKurus, 0);
}
