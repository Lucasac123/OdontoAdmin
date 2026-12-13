import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPercentDiscount,
  calculateClinicalHourValue,
  calculateInstallments,
  calculateProcedurePricing,
  computeActualMarginPercent,
  expenseToMonthlyValue,
  getProcedureTablePrice,
  getSuggestedTablePrice,
  sumMonthlyExpenses,
  validateProcedurePricingInput,
  ProcedurePricingInput,
} from './pricingUtils';

const round2 = (v: number) => Number(v.toFixed(2));

// Canonical example from the 13/12/2026 pricing analysis:
// direct costs R$ 724 (R$ 424 of clinical time at R$ 424/h for 60 min),
// lab R$ 300, tax 6%, card fee 3.5%, margin 25%, commission 20%.
const canonicalInput: ProcedurePricingInput = {
  materials: [],
  durationMinutes: 60,
  sessionsCount: 1,
  biosafetyCostPerSession: 0,
  labCost: 300,
  commissionPercent: 20,
  taxesPercent: 6,
  cardFeePercent: 3.5,
  profitMarginPercent: 25,
  difficultyPercent: 0,
};
const canonicalHour = 424;

test('canonical example: card R$ 1.437,23, PIX R$ 1.355,10, minimum R$ 932,58', () => {
  const result = calculateProcedurePricing(canonicalInput, canonicalHour);
  assert.equal(round2(result.baseDirectCost), 724);
  assert.equal(round2(result.labCost), 300);
  assert.equal(round2(result.finalPrice), 1437.23);
  assert.equal(round2(result.pixPrice), 1355.1);
  assert.equal(round2(result.breakEvenPrice), 932.58);
  assert.equal(result.isValidMargins, true);
});

test('clinical hour: monthly cost divided by productive hours enters the time cost', () => {
  assert.equal(calculateClinicalHourValue(8480, 20), 424);
  assert.equal(calculateClinicalHourValue(1000, 0), 0);
  const result = calculateProcedurePricing({ ...canonicalInput, durationMinutes: 30 }, 424);
  assert.equal(round2(result.timeCost), 212);
});

test('discount and installments: parts always sum to the total', () => {
  assert.equal(applyPercentDiscount(1000, 10), 900);
  assert.equal(applyPercentDiscount(100, 150), 0);
  const parts = calculateInstallments(1000, 3);
  assert.equal(parts.length, 3);
  assert.equal(round2(parts.reduce((a, b) => a + b, 0)), 1000);
  assert.deepEqual(calculateInstallments(100, 1), [100]);
});

test('difficulty becomes part of the explicitly suggested table price', () => {
  const input = { ...canonicalInput, difficultyPercent: 20 };
  const result = calculateProcedurePricing(input, canonicalHour);
  assert.equal(round2(getSuggestedTablePrice(result, input)), round2(result.finalPrice * 1.2));
  // Without difficulty, suggested table price is the base final price.
  const base = calculateProcedurePricing(canonicalInput, canonicalHour);
  assert.equal(round2(getSuggestedTablePrice(base, canonicalInput)), 1437.23);
});

test('table price rule is chargedPrice when set, otherwise saved finalPrice', () => {
  assert.equal(getProcedureTablePrice({ chargedPrice: 1500, finalPrice: 1437.23 }), 1500);
  assert.equal(getProcedureTablePrice({ finalPrice: 1437.23 }), 1437.23);
});

test('margin per payment method: PIX price earns the target margin in PIX, less if assumed card', () => {
  const result = calculateProcedurePricing(canonicalInput, canonicalHour);
  const cardMarginAtCardPrice = computeActualMarginPercent(result.finalPrice, canonicalInput, canonicalHour, 'card');
  const pixMarginAtPixPrice = computeActualMarginPercent(result.pixPrice, canonicalInput, canonicalHour, 'pix');
  const cardMarginAtPixPrice = computeActualMarginPercent(result.pixPrice, canonicalInput, canonicalHour, 'card');
  assert.ok(Math.abs(cardMarginAtCardPrice - 25) < 0.05, `card margin was ${cardMarginAtCardPrice}`);
  assert.ok(Math.abs(pixMarginAtPixPrice - 25) < 0.05, `pix margin was ${pixMarginAtPixPrice}`);
  assert.ok(cardMarginAtPixPrice < pixMarginAtPixPrice - 1);
});

test('one-time expense is spread over 12 months and lines sum to the monthly subtotal', () => {
  assert.equal(expenseToMonthlyValue({ minValue: 1000, maxValue: 1000, periodicity: 'monthly' }), 1000);
  assert.equal(expenseToMonthlyValue({ minValue: 1200, maxValue: 1200, periodicity: 'yearly' }), 100);
  assert.equal(round2(expenseToMonthlyValue({ minValue: 100, maxValue: 100, periodicity: 'weekly' })), 433);
  assert.equal(expenseToMonthlyValue({ minValue: 1200, maxValue: 1200, periodicity: 'one-time' }), 100);
  const total = sumMonthlyExpenses([
    { minValue: 1000, maxValue: 1000, periodicity: 'monthly' },
    { minValue: 1200, maxValue: 1200, periodicity: 'yearly' },
    { minValue: 100, maxValue: 100, periodicity: 'weekly' },
    { minValue: 1200, maxValue: 1200, periodicity: 'one-time' },
  ]);
  assert.equal(round2(total), 1633);
});

test('validation rejects negative percent with a clear message instead of clamping silently', () => {
  const validation = validateProcedurePricingInput({ ...canonicalInput, profitMarginPercent: -5 }, canonicalHour);
  assert.equal(validation.isValid, false);
  assert.ok(validation.errors.some(e => e.includes('Margem de lucro') && e.includes('negativo')));
});

test('validation explains the real denominator limit instead of a generic 95% message', () => {
  const validation = validateProcedurePricingInput(
    { ...canonicalInput, taxesPercent: 50, cardFeePercent: 40, commissionPercent: 20 },
    canonicalHour
  );
  assert.equal(validation.isValid, false);
  assert.ok(validation.errors.some(e => e.includes('sobra só')));
  assert.ok(!validation.errors.some(e => e.includes('95%')));
});

test('validation rejects an incomplete material line instead of discarding it silently', () => {
  const validation = validateProcedurePricingInput(
    { ...canonicalInput, materials: [{ inventoryItemId: '', name: '', quantity: 1, unitCost: 0 }] },
    canonicalHour
  );
  assert.equal(validation.isValid, false);
  assert.ok(validation.errors.some(e => e.includes('Material 1')));
});

test('validation warns when the clinical hour is zero', () => {
  const validation = validateProcedurePricingInput(canonicalInput, 0);
  assert.ok(validation.warnings.some(w => w.includes('Hora clínica está zerada')));
});

test('canonical example is valid', () => {
  const validation = validateProcedurePricingInput(canonicalInput, canonicalHour);
  assert.equal(validation.isValid, true);
  assert.deepEqual(validation.errors, []);
});
