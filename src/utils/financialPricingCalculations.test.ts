import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WEEKS_PER_MONTH,
  calculateClinicalHourMetrics,
  calculateProcedurePricing,
  computeActualMarginPercent,
  getExpenseMonthlyEquivalent,
  getInventoryDoseCost,
} from './pricingUtils';
import {
  allocatePatientLabCosts,
  calculateCardFeeBreakdown,
  calculateClinicValuation,
  calculateMonthlyFinancialSummary,
  isCardPaymentMethod,
} from './financeUtils';
import {
  computeDashboardKpis,
  computeFinancialTrend6Months,
} from './dashboardMetrics';
import {
  calculateDentistPoolInfo,
  calculateDentistRepasseSummary,
} from './repasseUtils';
import type { Dentist, Finance } from '../types';

test('getExpenseMonthlyEquivalent handles monthly, yearly, weekly, and excludes one-time', () => {
  assert.equal(
    getExpenseMonthlyEquivalent({ minValue: 2000, maxValue: 2400, periodicity: 'monthly' }),
    2200
  );
  assert.equal(
    getExpenseMonthlyEquivalent({ minValue: 1200, maxValue: 1200, periodicity: 'yearly' }),
    100
  );
  assert.ok(
    Math.abs(
      getExpenseMonthlyEquivalent({ minValue: 300, maxValue: 300, periodicity: 'weekly' }) -
        300 * WEEKS_PER_MONTH
    ) < 1e-6
  );
  assert.equal(
    getExpenseMonthlyEquivalent({ minValue: 5000, maxValue: 5000, periodicity: 'one-time' }),
    0
  );
});

test('calculateClinicalHourMetrics includes depreciation, vacation reserve, and occupancy accurately', () => {
  const metrics = calculateClinicalHourMetrics(
    {
      workHoursPerDay: 8,
      workDaysPerWeek: 5,
      numberOfChairs: 2,
      occupancyRate: 75,
      assetsValue: 60000,
      equipmentLifespanYears: 5, // 60 months -> R$ 1000/month
      includeEquipmentDepreciation: true,
      includeVacationReserve: true,
    },
    [
      { minValue: 12000, maxValue: 12000, periodicity: 'monthly' },
      { minValue: 2400, maxValue: 2400, periodicity: 'yearly' }, // R$ 200/month
      { minValue: 3000, maxValue: 3000, periodicity: 'one-time' }, // R$ 0/month
    ],
    [
      { category: 'Patrimônio', quantity: 2, price: 15000 }, // R$ 30000 -> +R$ 500/month depreciation
      { category: 'Consumo', quantity: 10, price: 50 }, // ignored for depreciation
    ]
  );

  assert.equal(metrics.baseMonthlyExpenses, 12200);
  assert.equal(metrics.inventoryPatrimonyValue, 30000);
  assert.equal(metrics.totalEquipmentAssets, 90000);
  assert.equal(metrics.monthlyDepreciation, 1500);
  assert.ok(Math.abs(metrics.monthlyVacationReserve - 12200 / 12) < 1e-6);
  assert.ok(Math.abs(metrics.monthlyExpenses - (12200 + 1500 + 12200 / 12)) < 1e-6);

  const expectedAvailableHours = 8 * 5 * WEEKS_PER_MONTH * 2;
  const expectedProductiveHours = expectedAvailableHours * 0.75;
  assert.ok(Math.abs(metrics.availableHoursPerMonth - expectedAvailableHours) < 1e-6);
  assert.ok(Math.abs(metrics.hoursPerMonth - expectedProductiveHours) < 1e-6);
  assert.ok(
    Math.abs(metrics.clinicalHourValue - metrics.monthlyExpenses / expectedProductiveHours) < 1e-6
  );
  assert.ok(metrics.clinicalHourValue > metrics.grossClinicalHourValue);
});

test('calculateProcedurePricing is algebraically consistent with computeActualMarginPercent', () => {
  const input = {
    materials: [
      { inventoryItemId: 'm1', name: 'Resina', quantity: 2, unitCost: 15 },
      { inventoryItemId: 'm2', name: 'Anestésico', quantity: 1, unitCost: 4.5 },
    ],
    durationMinutes: 90,
    sessionsCount: 2,
    biosafetyCostPerSession: 15,
    labCost: 250,
    commissionPercent: 30,
    taxesPercent: 6,
    cardFeePercent: 3.5,
    profitMarginPercent: 25,
    difficultyPercent: 20,
  };
  const clinicalHourValue = 120;
  const res = calculateProcedurePricing(input, clinicalHourValue);

  assert.equal(res.isValidMargins, true);
  assert.equal(res.materialsCost, 34.5);
  assert.equal(res.biosafetyTotalCost, 30);
  assert.equal(res.timeCost, 180);
  assert.equal(res.labCost, 250);
  assert.equal(res.baseDirectCost, 494.5);

  // Selling at finalPrice MUST yield exact 25% net profit margin
  const marginAtSuggested = computeActualMarginPercent(res.finalPrice, input, clinicalHourValue);
  assert.ok(Math.abs(marginAtSuggested - 25) < 1e-6);

  // Selling at breakEvenPrice MUST yield exact 0% net profit margin
  const marginAtBreakEven = computeActualMarginPercent(
    res.breakEvenPrice,
    input,
    clinicalHourValue
  );
  assert.ok(Math.abs(marginAtBreakEven) < 1e-6);

  // Selling at pixPrice with 0% card fee MUST yield exact 25% net profit margin
  const marginAtPix = computeActualMarginPercent(
    res.pixPrice,
    { ...input, cardFeePercent: 0 },
    clinicalHourValue
  );
  assert.ok(Math.abs(marginAtPix - 25) < 1e-6);

  // Difficulty surcharge
  assert.ok(Math.abs(res.finalPriceWithDifficulty - res.finalPrice * 1.2) < 1e-6);
});

test('getInventoryDoseCost guards zero/negative values', () => {
  assert.equal(getInventoryDoseCost({ price: 100, dosesPerUnit: 40 } as any), 2.5);
  assert.equal(getInventoryDoseCost({ price: -50, dosesPerUnit: 10 } as any), 0);
  assert.equal(getInventoryDoseCost({ price: 80, dosesPerUnit: 0 } as any), 80);
});

test('calculateCardFeeBreakdown clamps feePercent to 0..100 and keeps gross = fee + net', () => {
  const normal = calculateCardFeeBreakdown(1000, 3.49);
  assert.equal(normal.grossAmount, 1000);
  assert.equal(normal.feeAmount, 34.9);
  assert.equal(normal.netAmount, 965.1);
  assert.equal(normal.feeAmount + normal.netAmount, normal.grossAmount);

  const clampedHigh = calculateCardFeeBreakdown(500, 150);
  assert.equal(clampedHigh.feePercent, 100);
  assert.equal(clampedHigh.feeAmount, 500);
  assert.equal(clampedHigh.netAmount, 0);

  const clampedNeg = calculateCardFeeBreakdown(500, -10);
  assert.equal(clampedNeg.feePercent, 0);
  assert.equal(clampedNeg.feeAmount, 0);
  assert.equal(clampedNeg.netAmount, 500);

  assert.equal(isCardPaymentMethod('credit_card'), true);
  assert.equal(isCardPaymentMethod('debit_card'), true);
  assert.equal(isCardPaymentMethod('card'), true);
  assert.equal(isCardPaymentMethod('pix'), false);
  assert.equal(isCardPaymentMethod('boleto'), false);
});

const CREATED_AT = '2026-01-01T00:00:00.000Z';
const makeFinance = (
  f: Omit<Finance, 'createdAt'> & { createdAt?: string }
): Finance => ({
  createdAt: CREATED_AT,
  ...f,
});

test('Financial summary, DRE, projected balance, and Dashboard KPIs agree 100% on cash basis', () => {
  const finances: Finance[] = [
    // Paid income in Feb (created in Jan, paid in Feb, with R$ 40 card fee)
    makeFinance({
      id: 'inc1',
      dentistId: 'u1',
      description: 'Coroa',
      amount: 1000,
      feeAmount: 40,
      type: 'income',
      category: 'Prótese / Estética',
      paymentStatus: 'pago',
      date: '2026-01-25',
      dueDate: '2026-01-25',
      paidAt: '2026-02-05',
    }),
    // Paid variable expense in Feb (Lab)
    makeFinance({
      id: 'exp1',
      dentistId: 'u1',
      description: 'Protético',
      amount: 300,
      type: 'expense',
      category: 'Laboratório / Prótese',
      paymentStatus: 'pago',
      date: '2026-02-10',
      dueDate: '2026-02-10',
      paidAt: '2026-02-10',
    }),
    // Paid fixed expense in Feb (Rent)
    makeFinance({
      id: 'exp2',
      dentistId: 'u1',
      description: 'Aluguel',
      amount: 200,
      type: 'expense',
      category: 'Aluguel / Condomínio',
      paymentStatus: 'pago',
      date: '2026-02-12',
      dueDate: '2026-02-12',
      paidAt: '2026-02-12',
    }),
    // Pending expense due in Feb (MUST NOT count in cash-basis paid expenses on either Financial or Dashboard!)
    makeFinance({
      id: 'exp3',
      dentistId: 'u1',
      description: 'Energia pendente',
      amount: 150,
      type: 'expense',
      category: 'Energia / Água / Internet',
      paymentStatus: 'pendente',
      date: '2026-02-01',
      dueDate: '2026-02-28',
      paidAt: null,
    }),
    // Pending income due in Feb with R$ 20 card fee
    makeFinance({
      id: 'inc2',
      dentistId: 'u1',
      description: 'Parcela cartão',
      amount: 500,
      feeAmount: 20,
      type: 'income',
      category: 'Procedimento Clínico',
      paymentStatus: 'pendente',
      date: '2026-01-15',
      dueDate: '2026-02-25',
      paidAt: null,
    }),
  ];

  const summary = calculateMonthlyFinancialSummary(finances, '2026-02', '2026-02-20');
  assert.equal(summary.totalIncome, 1000);
  assert.equal(summary.totalCardFees, 40);
  assert.equal(summary.netOperationalIncome, 960);
  assert.equal(summary.totalExpense, 500);
  assert.equal(summary.balance, 460);

  // Forecast deducts pending card fee (500 - 20 = 480) and pending payable (150)
  assert.equal(summary.totalPendingReceivable, 500);
  assert.equal(summary.totalPendingCardFees, 20);
  assert.equal(summary.netPendingReceivable, 480);
  assert.equal(summary.totalPendingPayable, 150);
  assert.equal(summary.projectedBalance, 460 + 480 - 150);

  // DRE uses consistent netOperationalIncome denominator
  assert.equal(summary.dreVariableCosts, 300);
  assert.equal(summary.dreFixedCosts, 200);
  assert.equal(summary.dreContributionMargin, 660);
  assert.ok(Math.abs(summary.dreContributionPercent - (660 / 960) * 100) < 1e-6);
  assert.equal(summary.dreEbitda, 460);
  assert.ok(Math.abs(summary.dreEbitdaPercent - (460 / 960) * 100) < 1e-6);

  // Pending item created in Jan with dueDate in Feb must NOT leak into Jan history
  const janSummary = calculateMonthlyFinancialSummary(finances, '2026-01', '2026-02-20');
  assert.equal(janSummary.financesInMonth.length, 0);

  // Dashboard KPIs and 6-month trend MUST match Financial to the cent!
  const now = new Date(2026, 1, 20); // Feb 20, 2026
  const dashKpis = computeDashboardKpis({ appointments: [], finances, patients: [], now });
  assert.equal(dashKpis.monthlyIncome, summary.totalIncome);
  assert.equal(dashKpis.monthlyExpense, summary.totalExpense);
  assert.equal(dashKpis.monthlyBalance, summary.balance);
  assert.equal(dashKpis.profitMarginPercent, Math.round(summary.dreEbitdaPercent));

  const trend = computeFinancialTrend6Months(finances, now);
  const febTrend = trend.find(p => p.key === '2026-02');
  assert.ok(febTrend);
  assert.equal(febTrend.income, summary.totalIncome);
  assert.equal(febTrend.expense, summary.totalExpense);
  assert.equal(febTrend.balance, summary.balance);
});

test('allocatePatientLabCosts splits proportionally by net income and avoids double counting', () => {
  const paidIncomes: Finance[] = [
    makeFinance({
      id: 'i1',
      dentistId: 'u1',
      patientId: 'p1',
      description: 'Consulta',
      amount: 100,
      feeAmount: 0,
      type: 'income',
      paymentStatus: 'pago',
      date: '2026-02-05',
    }),
    makeFinance({
      id: 'i2',
      dentistId: 'u1',
      patientId: 'p1',
      description: 'Coroa',
      amount: 900,
      feeAmount: 0,
      type: 'income',
      paymentStatus: 'pago',
      date: '2026-02-10',
    }),
  ];
  const labExpense: Finance = makeFinance({
    id: 'l1',
    dentistId: 'u1',
    patientId: 'p1',
    description: 'Lab Prótese',
    amount: 400,
    type: 'expense',
    category: 'Laboratório / Prótese',
    paymentStatus: 'pago',
    date: '2026-02-10',
  });

  const allocated = allocatePatientLabCosts(paidIncomes, [...paidIncomes, labExpense]);
  // 100/1000 = 10% -> 40; 900/1000 = 90% -> 360. Total = 400, neither exceeds income!
  assert.equal(allocated.i1, 40);
  assert.equal(allocated.i2, 360);
  assert.equal(allocated.i1 + allocated.i2, 400);

  // Explicit labCostDeduction on i2 covers full R$ 400 -> i1 gets R$ 0 (no double counting!)
  const explicitIncomes = [
    paidIncomes[0],
    { ...paidIncomes[1], labCostDeduction: 400 },
  ];
  const allocatedExplicit = allocatePatientLabCosts(explicitIncomes, [
    ...explicitIncomes,
    labExpense,
  ]);
  assert.equal(allocatedExplicit.i2, 400);
  assert.equal(allocatedExplicit.i1 || 0, 0);
});

test('calculateClinicValuation filters net profit by valuationStartDate consistently with month count', () => {
  const finances: Finance[] = [
    // Old year profit that must be excluded when valuationStartDate = 2026-01
    makeFinance({
      id: 'old1',
      dentistId: 'u1',
      description: 'Antigo',
      amount: 100000,
      type: 'income',
      paymentStatus: 'pago',
      date: '2025-05-10',
      paidAt: '2025-05-10',
    }),
    // Jan 2026 net income = 10000 - 2000 = 8000
    makeFinance({
      id: 'cur1',
      dentistId: 'u1',
      description: 'Jan',
      amount: 10000,
      type: 'income',
      paymentStatus: 'pago',
      date: '2026-01-10',
      paidAt: '2026-01-10',
    }),
    makeFinance({
      id: 'cur2',
      dentistId: 'u1',
      description: 'Desp Jan',
      amount: 2000,
      type: 'expense',
      paymentStatus: 'pago',
      date: '2026-01-15',
      paidAt: '2026-01-15',
    }),
    // Feb 2026 net income = 12000 - 4000 = 8000
    makeFinance({
      id: 'cur3',
      dentistId: 'u1',
      description: 'Fev',
      amount: 12000,
      type: 'income',
      paymentStatus: 'pago',
      date: '2026-02-10',
      paidAt: '2026-02-10',
    }),
    makeFinance({
      id: 'cur4',
      dentistId: 'u1',
      description: 'Desp Fev',
      amount: 4000,
      type: 'expense',
      paymentStatus: 'pago',
      date: '2026-02-15',
      paidAt: '2026-02-15',
    }),
  ];

  const val = calculateClinicValuation({
    finances,
    inventoryValue: 5000,
    assetsValue: 45000,
    inventoryAssetsValue: 10000,
    valuationStartDate: '2026-01',
    valuationMultiple: 2.5,
    now: new Date(2026, 1, 20), // Feb 2026 -> 2 months (Jan + Feb)
  });

  assert.equal(val.monthsSinceStart, 2);
  assert.equal(val.totalPeriodNetProfit, 16000); // Excludes 2025's 100,000!
  assert.equal(val.averageMonthlyNetProfit, 8000);
  assert.equal(val.annualizedNetProfit, 96000);
  assert.equal(val.tangibleAssetsTotal, 60000);
  assert.equal(val.operationalValuation, 240000);
  assert.equal(val.companyValuation, 300000);
});

test('Dentist pool and repasse calculations work cleanly on net operational income', () => {
  const pool = calculateDentistPoolInfo(9600, [
    { id: '1', name: 'Dentista', percentage: 50 },
    { id: '2', name: 'Clínica', percentage: 50 },
  ]);
  assert.equal(pool.poolAmount, 4800);

  const dentist: Dentist = {
    id: 'd1',
    dentistId: 'u1',
    name: 'Dr. Lucas',
    commissionPercentage: 40,
    fixedAmount: 1500,
    distributionPercentage: 60,
    createdAt: CREATED_AT,
  };

  const mixed = calculateDentistRepasseSummary({
    dentist,
    dentistsCount: 2,
    mode: 'mixed',
    productionTotalCommission: 2000,
    productionPendingCommission: 800,
    poolAmount: pool.poolAmount,
    paidFixed: 500,
    paidPool: 0,
  });
  assert.equal(mixed.totalMonth, 3500);
  assert.equal(mixed.pendingFixedPortion, 1000);
  assert.equal(mixed.pendingAmount, 1800);
  assert.equal(mixed.alreadyPaidAmount, 1700);
});
