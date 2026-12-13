import { InventoryItem, InventoryKit } from '../types';

export interface PricingMaterialInput {
  inventoryItemId: string;
  name: string;
  quantity: number | '';
  unitCost: number | '';
  dosesPerUnit?: number;
  packageCost?: number;
}

export interface ProcedurePricingInput {
  materials: PricingMaterialInput[];
  durationMinutes: number | '';
  sessionsCount?: number | '';
  biosafetyCostPerSession?: number | '';
  labCost?: number | '';
  commissionPercent?: number | '';
  taxesPercent: number | '';
  cardFeePercent: number | '';
  profitMarginPercent: number | '';
  difficultyPercent: number | '';
}

export interface ProcedurePricingResult {
  materialsCost: number;
  biosafetyTotalCost: number;
  timeCost: number;
  labCost: number;
  baseDirectCost: number;
  denominator: number;
  denominatorPix: number;
  denominatorBreakEven: number;
  isValidMargins: boolean;
  finalPrice: number;
  pixPrice: number;
  breakEvenPrice: number;
  finalPriceWithDifficulty: number;
}

/**
 * Pure dental procedure pricing formula:
 * Commission applies on net revenue after card fee and prosthetic lab cost:
 *   Commission = [P * (1 - c) - labCost] * r
 *   P * (1 - t - c - r*(1 - c) - m) = materials + biosafety + time + labCost*(1 - r)
 */
export function calculateProcedurePricing(
  input: ProcedurePricingInput,
  clinicalHourValue: number
): ProcedurePricingResult {
  const materialsCost = (input.materials || []).reduce(
    (acc, mat) => acc + (Number(mat.quantity) || 0) * (Number(mat.unitCost) || 0),
    0
  );
  const sessions = Math.max(1, Number(input.sessionsCount) || 1);
  const biosafetyTotalCost = sessions * Math.max(0, Number(input.biosafetyCostPerSession) || 0);
  const timeCost = (Math.max(0, Number(input.durationMinutes) || 0) / 60) * clinicalHourValue;
  const labCost = Math.max(0, Number(input.labCost) || 0);
  const baseDirectCost = materialsCost + biosafetyTotalCost + timeCost + labCost;

  const t = Math.max(0, Number(input.taxesPercent) || 0) / 100;
  const c = Math.max(0, Number(input.cardFeePercent) || 0) / 100;
  const m = Math.max(0, Number(input.profitMarginPercent) || 0) / 100;
  const r = Math.max(0, Number(input.commissionPercent) || 0) / 100;
  const diff = Math.max(0, Number(input.difficultyPercent) || 0) / 100;

  const numerator = materialsCost + biosafetyTotalCost + timeCost + labCost * (1 - r);
  const denominator = 1 - t - c - r * (1 - c) - m;
  const denominatorPix = 1 - t - r - m;
  const denominatorBreakEven = 1 - t - c - r * (1 - c);

  const isValidMargins = denominator > 0.05 && denominatorPix > 0.05 && denominatorBreakEven > 0.05;

  const finalPrice = denominator > 0.05 ? numerator / denominator : baseDirectCost;
  const pixPrice = denominatorPix > 0.05 ? numerator / denominatorPix : baseDirectCost;
  const breakEvenPrice =
    denominatorBreakEven > 0.05 ? numerator / denominatorBreakEven : baseDirectCost;
  const finalPriceWithDifficulty = finalPrice * (1 + diff);

  return {
    materialsCost,
    biosafetyTotalCost,
    timeCost,
    labCost,
    baseDirectCost,
    denominator,
    denominatorPix,
    denominatorBreakEven,
    isValidMargins,
    finalPrice,
    pixPrice,
    breakEvenPrice,
    finalPriceWithDifficulty,
  };
}

export type PaymentMethod = 'card' | 'pix';

/**
 * Computes the effective net profit margin (%) of an observed selling price against current costs.
 * The payment method matters: PIX has no card fee, so its margin is
 * calculated with a 0% card fee instead of always assuming card payment.
 */
export function computeActualMarginPercent(
  sellingPrice: number,
  input: ProcedurePricingInput,
  clinicalHourValue: number,
  paymentMethod: PaymentMethod = 'card'
): number {
  if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) return -100;
  const { materialsCost, biosafetyTotalCost, timeCost, labCost } = calculateProcedurePricing(
    input,
    clinicalHourValue
  );
  const t = Math.max(0, Number(input.taxesPercent) || 0) / 100;
  const c = paymentMethod === 'pix' ? 0 : Math.max(0, Number(input.cardFeePercent) || 0) / 100;
  const r = Math.max(0, Number(input.commissionPercent) || 0) / 100;

  const taxes = sellingPrice * t;
  const cardFee = sellingPrice * c;
  const commission = Math.max(0, sellingPrice * (1 - c) - labCost) * r;
  const totalCosts =
    materialsCost + biosafetyTotalCost + timeCost + labCost + taxes + cardFee + commission;
  const netProfit = sellingPrice - totalCosts;
  return (netProfit / sellingPrice) * 100;
}

/** Official table price saved for a procedure: the charged price when set, otherwise the saved final price. This is the single price shown in cards, global search and treatment plans. */
export function getProcedureTablePrice(proc: {
  chargedPrice?: number;
  finalPrice: number;
}): number {
  return proc.chargedPrice ?? proc.finalPrice;
}

/**
 * Live suggested table price. Difficulty, when informed (> 0%), is part of
 * the suggested table price explicitly — it is no longer a separate,
 * never-applied number. The base (no-difficulty) price stays available in
 * `finalPrice` of the calculation result for transparency.
 */
export function getSuggestedTablePrice(
  result: ProcedurePricingResult,
  input: ProcedurePricingInput
): number {
  const diff = Math.max(0, Number(input.difficultyPercent) || 0);
  return diff > 0 ? result.finalPriceWithDifficulty : result.finalPrice;
}

/** Clinical hour value: total monthly cost divided by productive hours in the month. */
export function calculateClinicalHourValue(monthlyExpenses: number, hoursPerMonth: number): number {
  if (!Number.isFinite(monthlyExpenses) || !Number.isFinite(hoursPerMonth) || hoursPerMonth <= 0) return 0;
  return monthlyExpenses / hoursPerMonth;
}

export interface MonthlyExpenseInput {
  minValue: number;
  maxValue: number;
  periodicity: string;
}

/**
 * Converts one expense to its monthly equivalent (rateio rule, shown on
 * screen and in the printed report):
 * monthly = average value; weekly = average x 4.33; yearly = average / 12;
 * one-time (pontual) = average / 12, spread over 12 months.
 * Variable expenses use the average of min/max, like the rest of the app.
 */
export function expenseToMonthlyValue(exp: MonthlyExpenseInput): number {
  const avg = ((Number(exp.minValue) || 0) + (Number(exp.maxValue) || 0)) / 2;
  switch (exp.periodicity) {
    case 'yearly':
      return avg / 12;
    case 'weekly':
      return avg * 4.33;
    case 'one-time':
    case 'once':
      return avg / 12;
    case 'monthly':
    default:
      return avg;
  }
}

/** Sum of the monthly equivalents of every expense line (all periodicities). */
export function sumMonthlyExpenses(expenses: MonthlyExpenseInput[]): number {
  return expenses.reduce((acc, exp) => acc + expenseToMonthlyValue(exp), 0);
}

/** Applies a percent discount, never below zero. */
export function applyPercentDiscount(total: number, discountPercent: number): number {
  const cleanTotal = Math.max(0, Number(total) || 0);
  const cleanPercent = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  return Number((cleanTotal * (1 - cleanPercent / 100)).toFixed(2));
}

/**
 * Splits a total into N installments (cents). The last installment absorbs
 * rounding so the parts always sum exactly to the total.
 */
export function calculateInstallments(total: number, count: number): number[] {
  const cleanTotal = Math.max(0, Number(total) || 0);
  const n = Math.max(1, Math.floor(Number(count) || 1));
  const base = Math.floor((cleanTotal * 100) / n) / 100;
  const installments = Array.from({ length: n }, () => Number(base.toFixed(2)));
  const missingCents = Math.round((cleanTotal - installments.reduce((a, b) => a + b, 0)) * 100);
  installments[n - 1] = Number((installments[n - 1] + missingCents / 100).toFixed(2));
  return installments;
}

export interface PricingValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

const PERCENT_FIELDS: Array<{
  key: 'taxesPercent' | 'cardFeePercent' | 'profitMarginPercent' | 'commissionPercent' | 'difficultyPercent';
  label: string;
  required: boolean;
}> = [
  { key: 'taxesPercent', label: 'Impostos', required: true },
  { key: 'cardFeePercent', label: 'Taxa do cartão', required: true },
  { key: 'profitMarginPercent', label: 'Margem de lucro', required: true },
  { key: 'commissionPercent', label: 'Comissão do executor', required: false },
  { key: 'difficultyPercent', label: 'Dificuldade', required: false },
];

/**
 * Validates pricing inputs BEFORE saving, with plain-language messages in
 * Portuguese. Negative percents used to be clamped to zero silently and an
 * invalid denominator used to fall back to the direct cost without warning;
 * both cases are now explicit errors and invalid values must not be saved.
 */
export function validateProcedurePricingInput(
  input: ProcedurePricingInput,
  clinicalHourValue: number
): PricingValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const field of PERCENT_FIELDS) {
    const raw = input[field.key];
    if (raw === '' || raw === undefined || raw === null) {
      if (field.required) errors.push(`${field.label} é obrigatório. Informe um valor maior ou igual a zero.`);
      continue;
    }
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      errors.push(`${field.label}: valor inválido (${String(raw)}%).`);
      continue;
    }
    if (value < 0) errors.push(`${field.label} não pode ser negativo (valor digitado: ${value}%). Corrija para continuar.`);
    if (value > 100) errors.push(`${field.label} não pode passar de 100% (valor digitado: ${value}%).`);
  }

  const duration = Number(input.durationMinutes) || 0;
  if (duration < 0) errors.push('Duração não pode ser negativa.');
  const sessions = Number(input.sessionsCount) || 0;
  if (input.sessionsCount !== '' && sessions < 1) errors.push('Número de sessões deve ser pelo menos 1.');

  (input.materials || []).forEach((mat, idx) => {
    const hasName = Boolean(mat.name?.trim() || mat.inventoryItemId);
    const hasQuantity = mat.quantity !== '' && Number(mat.quantity) > 0;
    const hasCost = mat.unitCost !== '' && mat.unitCost !== undefined && Number(mat.unitCost) >= 0;
    if (!hasName || !hasQuantity || !hasCost) {
      errors.push(
        `Material ${idx + 1} está incompleto (sem item, quantidade ou custo por dose). Preencha a linha ou remova-a — ela não será descartada em silêncio.`
      );
    }
  });

  if (!Number.isFinite(clinicalHourValue) || clinicalHourValue < 0) {
    errors.push('Hora clínica inválida. Confira despesas e horas produtivas na aba Hora Clínica.');
  } else if (clinicalHourValue === 0 && duration > 0) {
    warnings.push(
      'Hora clínica está zerada: o custo do tempo do procedimento entrará como R$ 0,00 e o preço pode ficar abaixo do necessário. Cadastre despesas e horas na aba Hora Clínica.'
    );
  }

  const calc = calculateProcedurePricing(input, Number.isFinite(clinicalHourValue) ? clinicalHourValue : 0);
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  if (!(calc.denominator > 0.05)) {
    errors.push(
      `Com esses percentuais, sobra só ${pct(Math.max(calc.denominator, 0))} do preço no cartão para cobrir custos e margem (imposto + cartão + comissão + margem). Reduza um deles para salvar.`
    );
  }
  if (!(calc.denominatorPix > 0.05)) {
    errors.push(
      `Com esses percentuais, sobra só ${pct(Math.max(calc.denominatorPix, 0))} do preço no PIX para cobrir custos e margem (imposto + comissão + margem). Reduza um deles para salvar.`
    );
  }
  if (!(calc.denominatorBreakEven > 0.05)) {
    errors.push(
      `Com esses percentuais, sobra só ${pct(Math.max(calc.denominatorBreakEven, 0))} do preço até o ponto mínimo no cartão (imposto + cartão + comissão). Reduza um deles para salvar.`
    );
  }

  return { isValid: errors.length === 0, errors, warnings };
}

/**
 * Computes unit cost per clinical use/dose from an InventoryItem.
 */
export function getInventoryDoseCost(item: InventoryItem): number {
  const price = Number(item.price) || 0;
  const doses = Math.max(1, Number(item.dosesPerUnit) || 1);
  return Number((price / doses).toFixed(4));
}

/**
 * Sums the per-session consumable cost of all non-reusable items belonging to a kit.
 */
export function calculateKitCostPerSession(
  kitId: string,
  inventory: InventoryItem[]
): number {
  if (!kitId) return 0;
  return inventory
    .filter(item => item.kitId === kitId && item.isReusable !== true)
    .reduce((sum, item) => sum + getInventoryDoseCost(item), 0);
}

export function getKitDisplayLabel(kit: InventoryKit): string {
  return `${kit.icon ? `${kit.icon} ` : ''}${kit.name}`;
}
