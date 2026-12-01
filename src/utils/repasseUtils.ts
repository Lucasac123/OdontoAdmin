import { CommissionMode, Dentist, Finance, SplitCategory } from '../types';
import { getFinanceCashMonth, isFinancePaid } from './financeUtils';

export interface RepasseModeOption {
  id: CommissionMode;
  label: string;
  shortSubtitle: string;
  description: string;
}

export const REPASSE_MODES: readonly RepasseModeOption[] = [
  {
    id: 'production',
    label: 'Comissão sobre Produção',
    shortSubtitle: 'Por produção recebida',
    description: 'Percentual calculado sobre o valor líquido que o dentista produziu',
  },
  {
    id: 'fixed',
    label: 'Valor Fixo',
    shortSubtitle: 'Por valor fixo mensal',
    description: 'Valor fixo em reais definido individualmente para cada dentista',
  },
  {
    id: 'mixed',
    label: 'Misto (Fixo + Comissão)',
    shortSubtitle: 'Valor fixo + comissão',
    description: 'Soma do valor fixo mensal com comissão sobre a produção recebida',
  },
  {
    id: 'global_split',
    label: 'Distribuição Global',
    shortSubtitle: 'Rateio igualitário do fundo',
    description: 'Total destinado aos dentistas dividido igualmente entre todos',
  },
  {
    id: 'percentage_split',
    label: 'Distribuição Percentual',
    shortSubtitle: 'Rateio em % editáveis',
    description: 'Total destinado aos dentistas distribuído em porcentagens editáveis',
  },
] as const;

export const VALID_COMMISSION_MODES: readonly CommissionMode[] = REPASSE_MODES.map(m => m.id);

export function isValidCommissionMode(value: unknown): value is CommissionMode {
  return typeof value === 'string' && VALID_COMMISSION_MODES.includes(value as CommissionMode);
}

export function getRepasseModeOption(mode: CommissionMode): RepasseModeOption {
  return REPASSE_MODES.find(m => m.id === mode) ?? REPASSE_MODES[0];
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Math.sign(value) * 1e-9) * 100) / 100;
}

/**
 * Parses decimal user input supporting both Brazilian (1.500,50) and dot (1500.50) formats.
 */
export function parseLocaleDecimal(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return 0;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized = cleaned;

  if (lastComma !== -1 && lastDot !== -1) {
    normalized =
      lastComma > lastDot
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
  } else if (lastComma !== -1) {
    normalized = cleaned.replace(',', '.');
  }

  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, roundCurrency(value)));
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatPercentLabel(value: number): string {
  return `${roundCurrency(value).toString().replace('.', ',')}%`;
}

export function getDentistCommissionPercentage(dentist: Dentist): number {
  return clampPercent(Number(dentist.commissionPercentage) || 0);
}

export function getDentistFixedAmount(dentist: Dentist): number {
  return Math.max(0, roundCurrency(Number(dentist.fixedAmount) || 0));
}

export function getDentistDistributionPercentage(dentist: Dentist): number {
  if (dentist.distributionPercentage !== undefined) {
    return clampPercent(Number(dentist.distributionPercentage) || 0);
  }
  return clampPercent(Number(dentist.commissionPercentage) || 0);
}

export function findDentistPoolSplit(splits: SplitCategory[]): SplitCategory | undefined {
  return splits.find(
    s =>
      s.name.toLowerCase().includes('dentista') ||
      s.id === '1'
  );
}

export function calculateDentistPoolInfo(
  totalIncome: number,
  splits: SplitCategory[]
): { poolAmount: number; poolPercent: number; splitName?: string; hasDedicatedSplit: boolean } {
  const dentistSplit = findDentistPoolSplit(splits);
  if (!dentistSplit) {
    return {
      poolAmount: roundCurrency(totalIncome),
      poolPercent: 100,
      hasDedicatedSplit: false,
    };
  }
  return {
    poolAmount: roundCurrency((totalIncome * dentistSplit.percentage) / 100),
    poolPercent: dentistSplit.percentage,
    splitName: dentistSplit.name,
    hasDedicatedSplit: true,
  };
}

export interface PaidRepasseAmounts {
  paidFixed: number;
  paidPool: number;
}

/**
 * Aggregates fixed and pool repasse expenses already paid in the competence month.
 */
export function getPaidRepasseByDentistInMonth(
  finances: Finance[],
  selectedMonth: string
): Record<string, PaidRepasseAmounts> {
  const result: Record<string, PaidRepasseAmounts> = {};

  for (const f of finances) {
    if (
      f.type !== 'expense' ||
      f.category !== 'Repasse / Comissões' ||
      !isFinancePaid(f) ||
      !f.responsibleDentistId
    ) {
      continue;
    }

    const competenceMonth = f.repasseMonth || getFinanceCashMonth(f);
    if (competenceMonth !== selectedMonth) continue;

    if (!result[f.responsibleDentistId]) {
      result[f.responsibleDentistId] = { paidFixed: 0, paidPool: 0 };
    }

    if (f.repasseMode === 'fixed' || f.repasseMode === 'mixed') {
      const fixedPart = Number(
        f.repasseFixedAmount ?? (f.repasseMode === 'fixed' ? f.amount : 0)
      );
      if (Number.isFinite(fixedPart) && fixedPart > 0) {
        result[f.responsibleDentistId].paidFixed = roundCurrency(
          result[f.responsibleDentistId].paidFixed + fixedPart
        );
      }
    } else if (f.repasseMode === 'global_split' || f.repasseMode === 'percentage_split') {
      const poolPart = Number(f.amount) || 0;
      if (Number.isFinite(poolPart) && poolPart > 0) {
        result[f.responsibleDentistId].paidPool = roundCurrency(
          result[f.responsibleDentistId].paidPool + poolPart
        );
      }
    }
  }

  return result;
}

export interface DentistRepasseSummary {
  mode: CommissionMode;
  fixedAmount: number;
  commissionPercent: number;
  productionCommission: number;
  pendingProductionCommission: number;
  sharePercent: number;
  totalMonth: number;
  pendingFixedPortion: number;
  pendingAmount: number;
  alreadyPaidAmount: number;
}

export function calculateDentistRepasseSummary(params: {
  dentist: Dentist;
  dentistsCount: number;
  mode: CommissionMode;
  productionTotalCommission: number;
  productionPendingCommission: number;
  poolAmount: number;
  paidFixed: number;
  paidPool: number;
}): DentistRepasseSummary {
  const {
    dentist,
    dentistsCount,
    mode,
    productionTotalCommission,
    productionPendingCommission,
    poolAmount,
    paidFixed,
    paidPool,
  } = params;

  const fixedAmount = getDentistFixedAmount(dentist);
  const commissionPercent = getDentistCommissionPercentage(dentist);
  const prodTotal = roundCurrency(productionTotalCommission);
  const prodPending = roundCurrency(productionPendingCommission);
  const prodPaid = Math.max(0, roundCurrency(prodTotal - prodPending));
  const pendingFixedPortion =
    mode === 'fixed' || mode === 'mixed' ? Math.max(0, roundCurrency(fixedAmount - paidFixed)) : 0;

  if (mode === 'fixed') {
    return {
      mode,
      fixedAmount,
      commissionPercent,
      productionCommission: 0,
      pendingProductionCommission: 0,
      sharePercent: 0,
      totalMonth: fixedAmount,
      pendingFixedPortion,
      pendingAmount: pendingFixedPortion,
      alreadyPaidAmount: roundCurrency(paidFixed),
    };
  }

  if (mode === 'mixed') {
    const totalMonth = roundCurrency(fixedAmount + prodTotal);
    return {
      mode,
      fixedAmount,
      commissionPercent,
      productionCommission: prodTotal,
      pendingProductionCommission: prodPending,
      sharePercent: commissionPercent,
      totalMonth,
      pendingFixedPortion,
      pendingAmount: roundCurrency(pendingFixedPortion + prodPending),
      alreadyPaidAmount: roundCurrency(paidFixed + prodPaid),
    };
  }

  if (mode === 'global_split') {
    const sharePercent = dentistsCount > 0 ? roundCurrency(100 / dentistsCount) : 0;
    const totalMonth = dentistsCount > 0 ? roundCurrency(poolAmount / dentistsCount) : 0;
    return {
      mode,
      fixedAmount,
      commissionPercent,
      productionCommission: 0,
      pendingProductionCommission: 0,
      sharePercent,
      totalMonth,
      pendingFixedPortion: 0,
      pendingAmount: Math.max(0, roundCurrency(totalMonth - paidPool)),
      alreadyPaidAmount: roundCurrency(paidPool),
    };
  }

  if (mode === 'percentage_split') {
    const sharePercent = getDentistDistributionPercentage(dentist);
    const totalMonth = roundCurrency((poolAmount * sharePercent) / 100);
    return {
      mode,
      fixedAmount,
      commissionPercent,
      productionCommission: 0,
      pendingProductionCommission: 0,
      sharePercent,
      totalMonth,
      pendingFixedPortion: 0,
      pendingAmount: Math.max(0, roundCurrency(totalMonth - paidPool)),
      alreadyPaidAmount: roundCurrency(paidPool),
    };
  }

  // Default: 'production'
  return {
    mode: 'production',
    fixedAmount,
    commissionPercent,
    productionCommission: prodTotal,
    pendingProductionCommission: prodPending,
    sharePercent: commissionPercent,
    totalMonth: prodTotal,
    pendingFixedPortion: 0,
    pendingAmount: prodPending,
    alreadyPaidAmount: prodPaid,
  };
}
