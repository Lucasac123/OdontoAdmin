import { ClinicSettings, FixedExpense, InventoryItem, InventoryKit } from '../types';

export const WEEKS_PER_MONTH = 52 / 12;

export interface ClinicalHourMetrics {
  baseMonthlyExpenses: number;
  inventoryPatrimonyValue: number;
  totalEquipmentAssets: number;
  monthlyDepreciation: number;
  monthlyVacationReserve: number;
  monthlyExpenses: number;
  numberOfChairs: number;
  occupancyRate: number;
  availableHoursPerMonth: number;
  hoursPerMonth: number;
  grossClinicalHourValue: number;
  clinicalHourValue: number;
}

/**
 * Converts a registered clinic expense to its recurring monthly equivalent.
 * One-time expenses return 0 so isolated purchases do not distort recurring clinical hour cost.
 */
export function getExpenseMonthlyEquivalent(
  exp: Pick<FixedExpense, 'minValue' | 'maxValue' | 'periodicity'>
): number {
  const minVal = Math.max(0, Number(exp.minValue) || 0);
  const maxVal = Math.max(0, Number(exp.maxValue) || 0);
  const avgValue = (minVal + maxVal) / 2;
  if (exp.periodicity === 'monthly') return avgValue;
  if (exp.periodicity === 'yearly') return avgValue / 12;
  if (exp.periodicity === 'weekly') return avgValue * WEEKS_PER_MONTH;
  return 0;
}

/**
 * Computes productive clinical hour cost and monthly fixed cost breakdown.
 */
export function calculateClinicalHourMetrics(
  settings: Partial<ClinicSettings>,
  expenses: Array<Pick<FixedExpense, 'minValue' | 'maxValue' | 'periodicity'>>,
  inventory: Array<Pick<InventoryItem, 'category' | 'quantity' | 'price'>>
): ClinicalHourMetrics {
  const baseMonthlyExpenses = expenses.reduce(
    (acc, exp) => acc + getExpenseMonthlyEquivalent(exp),
    0
  );

  const inventoryPatrimonyValue = inventory.reduce((acc, item) => {
    const cat = (item.category || '').normalize('NFC').trim().toLowerCase();
    const qty = Math.max(0, Number(item.quantity) || 0);
    const price = Math.max(0, Number(item.price) || 0);
    if ((cat.includes('patrim') || cat.includes('maquin')) && qty > 0 && price > 0) {
      return acc + qty * price;
    }
    return acc;
  }, 0);

  const totalEquipmentAssets = Math.max(0, Number(settings.assetsValue || 0)) + inventoryPatrimonyValue;
  const lifespanMonths = Math.max(1, Number(settings.equipmentLifespanYears || 8)) * 12;
  const monthlyDepreciation =
    settings.includeEquipmentDepreciation !== false ? totalEquipmentAssets / lifespanMonths : 0;
  const monthlyVacationReserve =
    settings.includeVacationReserve !== false ? baseMonthlyExpenses / 12 : 0;

  const monthlyExpenses = baseMonthlyExpenses + monthlyDepreciation + monthlyVacationReserve;
  const numberOfChairs = Math.max(1, Number(settings.numberOfChairs || 1));
  const occupancyRate = Math.min(100, Math.max(20, Number(settings.occupancyRate ?? 75)));
  const availableHoursPerMonth =
    Math.max(0, Number(settings.workHoursPerDay || 0)) *
    Math.max(0, Number(settings.workDaysPerWeek || 0)) *
    WEEKS_PER_MONTH *
    numberOfChairs;
  const hoursPerMonth = availableHoursPerMonth * (occupancyRate / 100);
  const grossClinicalHourValue =
    availableHoursPerMonth > 0 ? monthlyExpenses / availableHoursPerMonth : 0;
  const clinicalHourValue = hoursPerMonth > 0 ? monthlyExpenses / hoursPerMonth : 0;

  return {
    baseMonthlyExpenses,
    inventoryPatrimonyValue,
    totalEquipmentAssets,
    monthlyDepreciation,
    monthlyVacationReserve,
    monthlyExpenses,
    numberOfChairs,
    occupancyRate,
    availableHoursPerMonth,
    hoursPerMonth,
    grossClinicalHourValue,
    clinicalHourValue,
  };
}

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
  const safeHourValue = Number.isFinite(clinicalHourValue) ? Math.max(0, clinicalHourValue) : 0;
  const materialsCost = (input.materials || []).reduce(
    (acc, mat) =>
      acc + Math.max(0, Number(mat.quantity) || 0) * Math.max(0, Number(mat.unitCost) || 0),
    0
  );
  const sessions = Math.max(1, Number(input.sessionsCount) || 1);
  const biosafetyTotalCost = sessions * Math.max(0, Number(input.biosafetyCostPerSession) || 0);
  const timeCost = (Math.max(0, Number(input.durationMinutes) || 0) / 60) * safeHourValue;
  const labCost = Math.max(0, Number(input.labCost) || 0);
  const baseDirectCost = materialsCost + biosafetyTotalCost + timeCost + labCost;

  const t = Math.min(100, Math.max(0, Number(input.taxesPercent) || 0)) / 100;
  const c = Math.min(100, Math.max(0, Number(input.cardFeePercent) || 0)) / 100;
  const m = Math.min(100, Math.max(0, Number(input.profitMarginPercent) || 0)) / 100;
  const r = Math.min(100, Math.max(0, Number(input.commissionPercent) || 0)) / 100;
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

/**
 * Computes the effective net profit margin (%) of an observed selling price against current costs.
 */
export function computeActualMarginPercent(
  sellingPrice: number,
  input: ProcedurePricingInput,
  clinicalHourValue: number
): number {
  if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) return -100;
  const { materialsCost, biosafetyTotalCost, timeCost, labCost } = calculateProcedurePricing(
    input,
    clinicalHourValue
  );
  const t = Math.min(100, Math.max(0, Number(input.taxesPercent) || 0)) / 100;
  const c = Math.min(100, Math.max(0, Number(input.cardFeePercent) || 0)) / 100;
  const r = Math.min(100, Math.max(0, Number(input.commissionPercent) || 0)) / 100;

  const taxes = sellingPrice * t;
  const cardFee = sellingPrice * c;
  const commission = Math.max(0, sellingPrice * (1 - c) - labCost) * r;
  const totalCosts =
    materialsCost + biosafetyTotalCost + timeCost + labCost + taxes + cardFee + commission;
  const netProfit = sellingPrice - totalCosts;
  return (netProfit / sellingPrice) * 100;
}

/**
 * Computes unit cost per clinical use/dose from an InventoryItem.
 */
export function getInventoryDoseCost(item: InventoryItem): number {
  const price = Math.max(0, Number(item.price) || 0);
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
