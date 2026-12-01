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
  const t = Math.max(0, Number(input.taxesPercent) || 0) / 100;
  const c = Math.max(0, Number(input.cardFeePercent) || 0) / 100;
  const r = Math.max(0, Number(input.commissionPercent) || 0) / 100;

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
