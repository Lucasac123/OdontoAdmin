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

export const VARIABLE_EXPENSE_CATEGORIES = new Set<string>([
  'Materiais Odontológicos',
  'Laboratório / Prótese',
  'Repasse / Comissões',
]);

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Math.sign(value) * 1e-9) * 100) / 100;
}

export function isCardPaymentMethod(method?: string | null): boolean {
  return method === 'credit_card' || method === 'debit_card' || method === 'card';
}

export function calculateCardFeeBreakdown(
  amount: number,
  feePercent: number
): { grossAmount: number; feePercent: number; feeAmount: number; netAmount: number } {
  const grossAmount = roundMoney(Math.max(0, Number(amount) || 0));
  const clampedPct = Math.min(100, Math.max(0, Number(feePercent) || 0));
  const feeAmount = roundMoney((grossAmount * clampedPct) / 100);
  const netAmount = roundMoney(Math.max(0, grossAmount - feeAmount));
  return {
    grossAmount,
    feePercent: clampedPct,
    feeAmount,
    netAmount,
  };
}

export interface MonthlyFinancialSummary {
  paidIncomesInMonth: Finance[];
  paidExpensesInMonth: Finance[];
  pendingReceivablesInMonth: Finance[];
  pendingPayablesInMonth: Finance[];
  overdueReceivables: Finance[];
  financesInMonth: Finance[];
  totalIncome: number;
  totalCardFees: number;
  netOperationalIncome: number;
  totalExpense: number;
  balance: number;
  totalPendingReceivable: number;
  totalPendingCardFees: number;
  netPendingReceivable: number;
  totalPendingPayable: number;
  totalOverdueAmount: number;
  projectedBalance: number;
  dreVariableCosts: number;
  dreFixedCosts: number;
  dreContributionMargin: number;
  dreContributionPercent: number;
  dreEbitda: number;
  dreEbitdaPercent: number;
}

/**
 * Single source of truth for cash-basis monthly financial KPIs, forecast, and DRE.
 */
export function calculateMonthlyFinancialSummary(
  finances: Finance[],
  selectedMonth: string,
  todayYmd = toLocalDateString()
): MonthlyFinancialSummary {
  const paidIncomesInMonth = finances.filter(
    f => f.type === 'income' && isFinancePaid(f) && getFinanceCashMonth(f) === selectedMonth
  );
  const paidExpensesInMonth = finances.filter(
    f => f.type === 'expense' && isFinancePaid(f) && getFinanceCashMonth(f) === selectedMonth
  );

  const pendingReceivablesInMonth = finances.filter(
    f => f.type === 'income' && !isFinancePaid(f) && getFinanceDueMonth(f) === selectedMonth
  );
  const pendingPayablesInMonth = finances.filter(
    f => f.type === 'expense' && !isFinancePaid(f) && getFinanceDueMonth(f) === selectedMonth
  );
  const overdueReceivables = finances.filter(
    f => f.type === 'income' && isFinanceOverdue(f, todayYmd)
  );

  const financesInMonth = finances.filter(f => {
    if (isFinancePaid(f)) {
      return getFinanceCashMonth(f) === selectedMonth;
    }
    return getFinanceDueMonth(f) === selectedMonth;
  });

  const totalIncome = roundMoney(
    paidIncomesInMonth.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0)
  );
  const totalCardFees = roundMoney(
    paidIncomesInMonth.reduce((acc, curr) => acc + Math.max(0, Number(curr.feeAmount) || 0), 0)
  );
  const netOperationalIncome = roundMoney(totalIncome - totalCardFees);
  const totalExpense = roundMoney(
    paidExpensesInMonth.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0)
  );
  const balance = roundMoney(netOperationalIncome - totalExpense);

  const totalPendingReceivable = roundMoney(
    pendingReceivablesInMonth.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0)
  );
  const totalPendingCardFees = roundMoney(
    pendingReceivablesInMonth.reduce((acc, curr) => acc + Math.max(0, Number(curr.feeAmount) || 0), 0)
  );
  const netPendingReceivable = roundMoney(totalPendingReceivable - totalPendingCardFees);
  const totalPendingPayable = roundMoney(
    pendingPayablesInMonth.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0)
  );
  const totalOverdueAmount = roundMoney(
    overdueReceivables.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0)
  );
  const projectedBalance = roundMoney(balance + netPendingReceivable - totalPendingPayable);

  const dreVariableCosts = roundMoney(
    paidExpensesInMonth
      .filter(f => f.category && VARIABLE_EXPENSE_CATEGORIES.has(f.category))
      .reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0)
  );
  const dreFixedCosts = roundMoney(totalExpense - dreVariableCosts);
  const dreContributionMargin = roundMoney(netOperationalIncome - dreVariableCosts);
  const dreContributionPercent =
    netOperationalIncome > 0 ? (dreContributionMargin / netOperationalIncome) * 100 : 0;
  const dreEbitda = roundMoney(dreContributionMargin - dreFixedCosts);
  const dreEbitdaPercent =
    netOperationalIncome > 0 ? (dreEbitda / netOperationalIncome) * 100 : 0;

  return {
    paidIncomesInMonth,
    paidExpensesInMonth,
    pendingReceivablesInMonth,
    pendingPayablesInMonth,
    overdueReceivables,
    financesInMonth,
    totalIncome,
    totalCardFees,
    netOperationalIncome,
    totalExpense,
    balance,
    totalPendingReceivable,
    totalPendingCardFees,
    netPendingReceivable,
    totalPendingPayable,
    totalOverdueAmount,
    projectedBalance,
    dreVariableCosts,
    dreFixedCosts,
    dreContributionMargin,
    dreContributionPercent,
    dreEbitda,
    dreEbitdaPercent,
  };
}

/**
 * Allocates patient-level prosthetic lab expenses proportionally across a patient's
 * paid incomes in the competence month, respecting explicit `labCostDeduction` without double counting.
 */
export function allocatePatientLabCosts(
  paidIncomesInMonth: Finance[],
  financesInMonth: Finance[]
): Record<string, number> {
  const labCostByPatient: Record<string, number> = {};
  financesInMonth
    .filter(f => f.type === 'expense' && f.category === 'Laboratório / Prótese' && f.patientId)
    .forEach(f => {
      labCostByPatient[f.patientId!] = roundMoney(
        (labCostByPatient[f.patientId!] || 0) + Math.max(0, Number(f.amount) || 0)
      );
    });

  const result: Record<string, number> = {};
  const incomesByPatient: Record<string, Finance[]> = {};

  for (const inc of paidIncomesInMonth) {
    const explicitLab = Math.max(0, Number(inc.labCostDeduction) || 0);
    if (explicitLab > 0) {
      result[inc.id] = roundMoney(explicitLab);
    }
    if (inc.patientId) {
      if (!incomesByPatient[inc.patientId]) incomesByPatient[inc.patientId] = [];
      incomesByPatient[inc.patientId].push(inc);
    }
  }

  for (const [patientId, patientIncomes] of Object.entries(incomesByPatient)) {
    const totalLab = labCostByPatient[patientId] || 0;
    if (totalLab <= 0) continue;

    const alreadyExplicit = roundMoney(
      patientIncomes.reduce((acc, inc) => acc + (result[inc.id] || 0), 0)
    );
    const remainingLab = roundMoney(Math.max(0, totalLab - alreadyExplicit));
    if (remainingLab <= 0) continue;

    const eligible = patientIncomes.filter(inc => !result[inc.id]);
    if (eligible.length === 0) continue;

    const netWeights = eligible.map(inc =>
      Math.max(0, (Number(inc.amount) || 0) - Math.max(0, Number(inc.feeAmount) || 0))
    );
    const totalWeight = netWeights.reduce((acc, w) => acc + w, 0);

    let allocatedSum = 0;
    eligible.forEach((inc, idx) => {
      const share =
        idx === eligible.length - 1
          ? roundMoney(Math.max(0, remainingLab - allocatedSum))
          : totalWeight > 0
          ? roundMoney((remainingLab * netWeights[idx]) / totalWeight)
          : roundMoney(remainingLab / eligible.length);
      result[inc.id] = share;
      allocatedSum = roundMoney(allocatedSum + share);
    });
  }

  return result;
}

export interface ClinicValuationResult {
  startYearMonth: string;
  monthsSinceStart: number;
  totalPeriodNetProfit: number;
  averageMonthlyNetProfit: number;
  annualizedNetProfit: number;
  tangibleAssetsTotal: number;
  operationalValuation: number;
  companyValuation: number;
}

/**
 * Computes clinic valuation using consistent start-date filtering for both net profit and month count.
 */
export function calculateClinicValuation(params: {
  finances: Finance[];
  inventoryValue: number;
  assetsValue: number;
  inventoryAssetsValue: number;
  valuationStartDate?: string | null;
  valuationMultiple: number;
  now?: Date;
}): ClinicValuationResult {
  const {
    finances,
    inventoryValue,
    assetsValue,
    inventoryAssetsValue,
    valuationStartDate,
    valuationMultiple,
    now = new Date(),
  } = params;

  const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const paidFinances = finances.filter(f => isFinancePaid(f));

  let startYm = currentYm;
  if (valuationStartDate && /^\d{4}-\d{2}$/.test(valuationStartDate)) {
    startYm = valuationStartDate;
  } else if (paidFinances.length > 0) {
    const validMonths = paidFinances
      .map(f => getFinanceCashMonth(f))
      .filter(ym => /^\d{4}-\d{2}$/.test(ym) && ym <= currentYm)
      .sort();
    if (validMonths.length > 0) {
      startYm = validMonths[0];
    }
  }

  const [startY, startM] = startYm.split('-').map(Number);
  const monthsSinceStart = Math.max(
    1,
    (now.getFullYear() - startY) * 12 + (now.getMonth() + 1 - startM) + 1
  );

  const periodFinances = paidFinances.filter(f => {
    const ym = getFinanceCashMonth(f);
    return ym >= startYm && ym <= currentYm;
  });

  const periodNetIncome = roundMoney(
    periodFinances
      .filter(f => f.type === 'income')
      .reduce(
        (acc, curr) => acc + (Number(curr.amount) || 0) - Math.max(0, Number(curr.feeAmount) || 0),
        0
      )
  );
  const periodExpense = roundMoney(
    periodFinances
      .filter(f => f.type === 'expense')
      .reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0)
  );
  const totalPeriodNetProfit = roundMoney(periodNetIncome - periodExpense);
  const averageMonthlyNetProfit = roundMoney(totalPeriodNetProfit / monthsSinceStart);
  const annualizedNetProfit = roundMoney(Math.max(0, averageMonthlyNetProfit * 12));
  const safeMultiple = Math.max(0, Number(valuationMultiple) || 0);
  const tangibleAssetsTotal = roundMoney(
    Math.max(0, inventoryValue) + Math.max(0, assetsValue) + Math.max(0, inventoryAssetsValue)
  );
  const operationalValuation = roundMoney(annualizedNetProfit * safeMultiple);
  const companyValuation = roundMoney(tangibleAssetsTotal + operationalValuation);

  return {
    startYearMonth: startYm,
    monthsSinceStart,
    totalPeriodNetProfit,
    averageMonthlyNetProfit,
    annualizedNetProfit,
    tangibleAssetsTotal,
    operationalValuation,
    companyValuation,
  };
}
