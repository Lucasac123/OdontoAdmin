import { Finance } from '../types';
import { getFinanceCashMonth, isFinancePaid } from './financeUtils';

/**
 * Fiscal module preparation (no official tax calculation yet).
 *
 * What exists today is a paid-period cash summary: paid incomes and paid
 * expenses of the selected month, and their difference (balance). There is
 * NO income-tax table, rate, deduction parcel, INSS or base-year loaded in
 * the app, so nothing here computes a tax due. The fiscal settings below
 * only prepare the ground: regime not defined by default, simulation
 * clearly labelled, and no official calculation until the user picks a
 * regime, informs a base year and an accountant confirms — plus an
 * official, versioned table for that year is loaded (future PR).
 * This is a tool preparation, not tax advice.
 */

export interface PaidPeriodSummary {
  /** Period in YYYY-MM. */
  periodMonth: string;
  incomes: Finance[];
  expenses: Finance[];
  /** Sum of paid income amounts in the period (gross, as launched). */
  totalIncomePaid: number;
  /** Sum of paid expense amounts in the period. */
  totalExpensePaid: number;
  /** totalIncomePaid - totalExpensePaid. */
  balance: number;
}

const round2 = (v: number) => Number(v.toFixed(2));

/**
 * Builds the paid-period summary from the same rules used on screen:
 * paid entries only (legacy entries without paymentStatus count as paid),
 * month taken from the cash date (paidAt, falling back to date).
 * The printed report sums the very same rows through this function, so
 * screen and print always show the same numbers.
 */
export function buildPaidPeriodSummary(finances: Finance[], periodMonth: string): PaidPeriodSummary {
  const incomes = finances.filter(
    f => f.type === 'income' && isFinancePaid(f) && getFinanceCashMonth(f) === periodMonth
  );
  const expenses = finances.filter(
    f => f.type === 'expense' && isFinancePaid(f) && getFinanceCashMonth(f) === periodMonth
  );
  const totalIncomePaid = round2(incomes.reduce((acc, f) => acc + (Number(f.amount) || 0), 0));
  const totalExpensePaid = round2(expenses.reduce((acc, f) => acc + (Number(f.amount) || 0), 0));
  return {
    periodMonth,
    incomes,
    expenses,
    totalIncomePaid,
    totalExpensePaid,
    balance: round2(totalIncomePaid - totalExpensePaid),
  };
}

/** Totals for already-selected paid rows (used by the printed report). */
export function summarizePaidRows(rows: Array<{ amount: number }>): number {
  return round2(rows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0));
}

// --- Fiscal settings (preparation; simulation only, no official table loaded) ---

export type FiscalRegime =
  | 'not_defined'
  | 'pf_carneliao'
  | 'mei'
  | 'simples_nacional'
  | 'other';

export interface FiscalSettings {
  regime: FiscalRegime;
  /** Base year the future official table will refer to ('' = not informed). */
  baseYear: number | '';
  /** Municipality, only shown when the regime uses it (Simples Nacional). */
  municipality: string;
  /** Annex label for Simples Nacional, to be confirmed with an accountant (no rates stored). */
  annex: string;
  inssMonthly: number | '';
  dependents: number | '';
  deductibleExpensesAnnual: number | '';
  grossRevenueAccumulated: number | '';
  payrollMonthly: number | '';
  /** True only after an accountant confirms regime, annex, base year and deductions. */
  accountantConfirmed: boolean;
}

export const DEFAULT_FISCAL_SETTINGS: FiscalSettings = {
  regime: 'not_defined',
  baseYear: '',
  municipality: '',
  annex: '',
  inssMonthly: '',
  dependents: '',
  deductibleExpensesAnnual: '',
  grossRevenueAccumulated: '',
  payrollMonthly: '',
  accountantConfirmed: false,
};

export const FISCAL_REGIME_OPTIONS: Array<{
  value: FiscalRegime;
  label: string;
  disabled: boolean;
  availabilityNote: string;
}> = [
  {
    value: 'not_defined',
    label: 'Ainda não definido',
    disabled: false,
    availabilityNote: 'Sem regime escolhido: módulo fiscal desligado, nenhum imposto é calculado.',
  },
  {
    value: 'pf_carneliao',
    label: 'Pessoa física — carnê-leão',
    disabled: false,
    availabilityNote:
      'Tabela progressiva oficial ainda não carregada: confirme ano-base e tabela com um contador antes de qualquer uso real.',
  },
  {
    value: 'mei',
    label: 'MEI',
    disabled: false,
    availabilityNote:
      'Regras e tetos oficiais ainda não carregados: confirme com um contador antes de qualquer uso real.',
  },
  {
    value: 'simples_nacional',
    label: 'Simples Nacional (com anexo)',
    disabled: false,
    availabilityNote:
      'Anexo e tabela oficial ainda não carregados: confirme anexo, ano-base e município com um contador.',
  },
  {
    value: 'other',
    label: 'Outro regime (futuro)',
    disabled: true,
    availabilityNote: 'Opção futura desativada: nenhuma regra implementada sem fonte oficial confirmada.',
  },
];

/** Fields each regime actually uses. A field the regime does not use is not shown for that regime. */
export const FISCAL_REGIME_FIELDS: Record<FiscalRegime, string[]> = {
  not_defined: [],
  pf_carneliao: ['inssMonthly', 'dependents', 'deductibleExpensesAnnual'],
  mei: ['grossRevenueAccumulated'],
  simples_nacional: ['municipality', 'annex', 'grossRevenueAccumulated', 'payrollMonthly'],
  other: [],
};

export type FiscalMode = 'simulation_off' | 'simulation';

export interface FiscalAvailability {
  mode: FiscalMode;
  /** Official calculation is never available until an official versioned table is loaded. */
  officialCalculationAvailable: boolean;
  reasons: string[];
}

/**
 * Decides the fiscal mode. Official calculation requires: regime chosen,
 * base year informed, accountant confirmation AND an official table loaded
 * for that year. No table is loaded yet, so the result is always
 * simulation (off when no regime/base year is set), with the reasons listed.
 */
export function getFiscalAvailability(settings: FiscalSettings): FiscalAvailability {
  const reasons: string[] = [];
  if (settings.regime === 'not_defined') reasons.push('Regime ainda não definido.');
  if (settings.regime === 'other') reasons.push('Regime “outro” desativado: nenhuma regra implementada.');
  if (!settings.baseYear) reasons.push('Ano-base não informado.');
  if (!settings.accountantConfirmed)
    reasons.push('Um contador ainda precisa confirmar regime, anexo (se houver), ano-base e deduções.');
  reasons.push('Tabela oficial versionada por ano ainda não carregada (nenhuma alíquota é presumida).');
  return {
    mode: settings.regime === 'not_defined' || !settings.baseYear ? 'simulation_off' : 'simulation',
    officialCalculationAvailable: false,
    reasons,
  };
}

// --- Tax classification of existing entries (never classified silently) ---

export type TaxClassification =
  | 'taxable'
  | 'non_taxable'
  | 'deductible'
  | 'non_deductible'
  | 'unclassified';

/**
 * Classifies an entry only from an explicit taxClassification field.
 * Legacy entries without it are 'unclassified' and must be reviewed by the
 * user — they are never silently treated as taxable/deductible.
 */
export function classifyFinanceForTax(f: Pick<Finance, 'taxClassification'>): TaxClassification {
  const c = f.taxClassification;
  if (c === 'taxable' || c === 'non_taxable' || c === 'deductible' || c === 'non_deductible') return c;
  return 'unclassified';
}

/** Entries still awaiting the user's tax classification review. */
export function listUnclassifiedFinances(finances: Finance[]): Finance[] {
  return finances.filter(f => classifyFinanceForTax(f) === 'unclassified');
}