import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaidPeriodSummary,
  classifyFinanceForTax,
  DEFAULT_FISCAL_SETTINGS,
  FISCAL_REGIME_FIELDS,
  getFiscalAvailability,
  listUnclassifiedFinances,
  summarizePaidRows,
} from './fiscalReportUtils';
import { Finance } from '../types';

const fin = (partial: Partial<Finance>): Finance =>
  ({ id: 'x', date: '2026-03-10', amount: 100, type: 'income', ...partial } as Finance);

test('paid period summary: paid income, paid expense, balance and period', () => {
  const finances: Finance[] = [
    fin({ id: '1', type: 'income', amount: 1000, paidAt: '2026-03-05', paymentStatus: 'pago' }),
    fin({ id: '2', type: 'income', amount: 250.5, date: '2026-03-20' }), // legacy, no status = paid
    fin({ id: '3', type: 'income', amount: 999, paidAt: '2026-03-06', paymentStatus: 'pendente' }),
    fin({ id: '4', type: 'income', amount: 777, paidAt: '2026-02-28', paymentStatus: 'pago' }),
    fin({ id: '5', type: 'expense', amount: 300, paidAt: '2026-03-08', paymentStatus: 'pago' }),
    fin({ id: '6', type: 'expense', amount: 888, paidAt: '2026-03-08', paymentStatus: 'pendente' }),
  ];
  const summary = buildPaidPeriodSummary(finances, '2026-03');
  assert.equal(summary.periodMonth, '2026-03');
  assert.equal(summary.totalIncomePaid, 1250.5);
  assert.equal(summary.totalExpensePaid, 300);
  assert.equal(summary.balance, 950.5);
  assert.deepEqual(summary.incomes.map(f => f.id), ['1', '2']);
  assert.deepEqual(summary.expenses.map(f => f.id), ['5']);
});

test('printed report totals use the same rows and sums as the screen summary', () => {
  const finances: Finance[] = [
    fin({ id: '1', type: 'income', amount: 500, paidAt: '2026-03-05', paymentStatus: 'pago' }),
    fin({ id: '2', type: 'expense', amount: 200, paidAt: '2026-03-07', paymentStatus: 'pago' }),
  ];
  const summary = buildPaidPeriodSummary(finances, '2026-03');
  assert.equal(summarizePaidRows(summary.incomes), summary.totalIncomePaid);
  assert.equal(summarizePaidRows(summary.expenses), summary.totalExpensePaid);
  assert.equal(summarizePaidRows(summary.incomes) - summarizePaidRows(summary.expenses), summary.balance);
});

test('no regime defined: simulation off and no official calculation', () => {
  const availability = getFiscalAvailability(DEFAULT_FISCAL_SETTINGS);
  assert.equal(availability.mode, 'simulation_off');
  assert.equal(availability.officialCalculationAvailable, false);
  assert.ok(availability.reasons.some(r => r.includes('Regime ainda não definido')));
  assert.ok(availability.reasons.some(r => r.includes('Ano-base não informado')));
});

test('regime + base year without accountant confirmation stays simulation, never official', () => {
  const availability = getFiscalAvailability({ ...DEFAULT_FISCAL_SETTINGS, regime: 'mei', baseYear: 2026 });
  assert.equal(availability.mode, 'simulation');
  assert.equal(availability.officialCalculationAvailable, false);
  assert.ok(availability.reasons.some(r => r.includes('contador')));
});

test('regime fields: a field the regime does not use is not listed for it', () => {
  assert.deepEqual(FISCAL_REGIME_FIELDS.not_defined, []);
  assert.ok(FISCAL_REGIME_FIELDS.pf_carneliao.includes('dependents'));
  assert.ok(!FISCAL_REGIME_FIELDS.pf_carneliao.includes('municipality'));
  assert.ok(FISCAL_REGIME_FIELDS.simples_nacional.includes('municipality'));
  assert.ok(FISCAL_REGIME_FIELDS.simples_nacional.includes('annex'));
  assert.ok(!FISCAL_REGIME_FIELDS.mei.includes('dependents'));
});

test('legacy entry without classification is unclassified, never classified silently', () => {
  const legacy = fin({ id: 'old', type: 'income', amount: 100 });
  assert.equal(classifyFinanceForTax(legacy), 'unclassified');
  const classified = fin({ id: 'new', type: 'expense', taxClassification: 'deductible' });
  assert.equal(classifyFinanceForTax(classified), 'deductible');
  assert.deepEqual(listUnclassifiedFinances([legacy, classified]).map(f => f.id), ['old']);
});
