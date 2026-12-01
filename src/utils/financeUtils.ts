import { Finance, Patient } from '../types';
import { parseSafeDate } from './printUtils';

export const FINANCE_INCOME_CATEGORIES = [
  'Procedimento Clínico',
  'Consulta / Avaliação',
  'Ortodontia',
  'Implantodontia',
  'Prótese / Estética',
  'Endodontia',
  'Convênio',
  'Outras Receitas',
] as const;

export const FINANCE_EXPENSE_CATEGORIES = [
  'Materiais Odontológicos',
  'Laboratório / Prótese',
  'Repasse / Comissões',
  'Aluguel / Condomínio',
  'Energia / Água / Internet',
  'Folha / Encargos',
  'Impostos / Taxas / CRO',
  'Marketing',
  'Manutenção / Equipamentos',
  'Outras Despesas',
] as const;

/**
 * Removes keys whose value is `undefined` so Firestore writes never fail.
 */
export function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result as T;
}

/**
 * Formats a date (or today if omitted) as local YYYY-MM-DD without UTC -1 day shifts.
 */
export function toLocalDateString(value?: unknown): string {
  const d = value === undefined ? new Date() : parseSafeDate(value);
  const safe = d ?? new Date();
  const year = safe.getFullYear();
  const month = String(safe.getMonth() + 1).padStart(2, '0');
  const day = String(safe.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns local YYYY-MM for any supported date representation.
 */
export function getYearMonth(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const ymMatch = /^(\d{4})-(\d{2})/.exec(trimmed);
    if (ymMatch && !trimmed.includes('T')) {
      return `${ymMatch[1]}-${ymMatch[2]}`;
    }
  }
  const d = parseSafeDate(value);
  if (!d) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Returns the previous YYYY-MM month using pure calendar arithmetic.
 */
export function getPreviousYearMonth(ym: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!match) return ym;
  let year = Number(match[1]);
  let month = Number(match[2]) - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Adds months to a YYYY-MM-DD local date string, clamping to the target month's last day.
 */
export function addMonthsLocal(ymd: string, monthsToAdd: number): string {
  const d = parseSafeDate(ymd) ?? new Date();
  const targetDay = d.getDate();
  const baseYear = d.getFullYear();
  const baseMonth = d.getMonth() + monthsToAdd;
  const firstOfTarget = new Date(baseYear, baseMonth, 1);
  const lastDayOfTarget = new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth() + 1,
    0
  ).getDate();
  const clampedDay = Math.min(targetDay, lastDayOfTarget);
  const finalDate = new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth(),
    clampedDay
  );
  return toLocalDateString(finalDate);
}

/**
 * Legacy records without `paymentStatus` are considered paid.
 */
export function isFinancePaid(f: Pick<Finance, 'paymentStatus'>): boolean {
  return f.paymentStatus !== 'pendente';
}

export function getFinanceCashMonth(f: Finance): string {
  return getYearMonth(f.paidAt || f.date);
}

export function getFinanceDueMonth(f: Finance): string {
  return getYearMonth(f.dueDate || f.date);
}

export function isFinanceOverdue(
  f: Finance,
  todayYmd = toLocalDateString()
): boolean {
  if (isFinancePaid(f)) return false;
  const dueYmd = toLocalDateString(f.dueDate || f.date);
  return dueYmd < todayYmd;
}

export function calculateMoMChange(
  current: number,
  previous: number
): { percent: number; isUp: boolean; label: string } {
  if (previous <= 0) {
    if (current > 0) {
      return { percent: 100, isUp: true, label: '+100%' };
    }
    return { percent: 0, isUp: true, label: '0%' };
  }
  const raw = ((current - previous) / previous) * 100;
  const rounded = Math.round(raw * 10) / 10;
  const isUp = rounded >= 0;
  const sign = rounded > 0 ? '+' : '';
  return {
    percent: rounded,
    isUp,
    label: `${sign}${rounded.toFixed(1)}%`,
  };
}

/**
 * Extracts financial payer name/CPF from patient legal representative fields when present.
 */
export function extractPatientLegalPayer(
  patient?: Partial<Patient> | null
): { payerName: string; payerCpf: string } {
  if (!patient) return { payerName: '', payerCpf: '' };
  let payerName = (patient.legalRepresentative || '').trim();
  let payerCpf = '';

  if (patient.legalRepDetails) {
    try {
      const parsed =
        typeof patient.legalRepDetails === 'string'
          ? JSON.parse(patient.legalRepDetails)
          : patient.legalRepDetails;
      if (parsed && typeof parsed === 'object') {
        if (!payerName && typeof parsed.name === 'string') {
          payerName = parsed.name.trim();
        }
        if (typeof parsed.cpf === 'string') {
          payerCpf = parsed.cpf.trim();
        }
      }
    } catch {
      // Ignore malformed JSON in legacy records
    }
  }

  return { payerName, payerCpf };
}
