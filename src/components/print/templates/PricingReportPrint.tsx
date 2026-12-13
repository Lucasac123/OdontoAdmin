import React from 'react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import { formatCurrencyBRL } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';
import {
  calculateProcedurePricing,
  computeActualMarginPercent,
  expenseToMonthlyValue,
} from '../../../utils/pricingUtils';

export interface PricingReportPrintProps {
  workHoursPerDay: number;
  workDaysPerWeek: number;
  numberOfChairs?: number;
  occupancyRate?: number;
  availableHoursPerMonth?: number;
  hoursPerMonth: number;
  clinicalHourValue: number;
  baseMonthlyExpenses?: number;
  monthlyDepreciation?: number;
  monthlyVacationReserve?: number;
  monthlyExpenses: number;
  expenses: Array<{
    id: string;
    name: string;
    costType?: 'fixed' | 'variable';
    periodicity: string;
    minValue: number;
    maxValue: number;
  }>;
  procedures: Array<{
    id: string;
    name: string;
    durationMinutes: number;
    sessionsCount?: number;
    biosafetyCostPerSession?: number;
    labCost?: number;
    commissionPercent?: number;
    taxesPercent: number;
    cardFeePercent: number;
    profitMarginPercent: number;
    difficultyPercent: number;
    materials: any[];
    finalPrice: number;
    finalPriceWithDifficulty: number;
    chargedPrice?: number;
  }>;
  clinicOverride?: Partial<ClinicProfile>;
}

const PERIODICITY_LABELS: Record<string, string> = {
  monthly: 'Mensal',
  yearly: 'Anual',
  weekly: 'Semanal',
  once: 'Pontual',
  'one-time': 'Pontual',
};

export const PricingReportPrint: React.FC<PricingReportPrintProps> = ({
  workHoursPerDay,
  workDaysPerWeek,
  numberOfChairs = 1,
  occupancyRate = 75,
  availableHoursPerMonth,
  hoursPerMonth,
  clinicalHourValue,
  baseMonthlyExpenses,
  monthlyDepreciation = 0,
  monthlyVacationReserve = 0,
  monthlyExpenses,
  expenses,
  procedures,
  clinicOverride,
}) => {
  // Subtotal is the sum of the "Equivale/mês" column below (same rateio rule as the screen).
  const effectiveBaseExpenses = expenses.reduce((acc, exp) => acc + expenseToMonthlyValue(exp), 0);

  return (
    <>
      {/* Página 1: Hora Clínica & Custos */}
      <PrintSheet>
        <PrintHeader
          clinic={clinicOverride}
          title="Análise de Custos e Hora Clínica"
          subtitle="Relatório Detalhado de Manutenção Operacional do Consultório"
        />

        <div className="flex-1 space-y-5">
          <div className="grid grid-cols-2 gap-4 avoid-break">
            <div className="p-4 rounded-lg border border-slate-300 bg-slate-50">
              <p className="text-[9px] font-black uppercase tracking-widest text-slate-500 mb-1">
                Capacidade Produtiva Real
              </p>
              <p className="text-xs text-slate-700 font-medium">
                {workHoursPerDay}h/dia · {workDaysPerWeek} dias/sem · {numberOfChairs}{' '}
                {numberOfChairs === 1 ? 'cadeira' : 'cadeiras'} · Ocupação {occupancyRate}%
              </p>
              <p className="text-2xl font-serif font-bold text-slate-900 mt-1.5">
                {Math.round(hoursPerMonth)} horas produtivas / mês
              </p>
              {availableHoursPerMonth !== undefined && (
                <p className="text-[10px] text-slate-500 mt-0.5">
                  De {Math.round(availableHoursPerMonth)}h totais disponíveis no mês
                </p>
              )}
            </div>
            <div className="p-4 rounded-lg border-2 border-slate-900 bg-white">
              <p className="text-[9px] font-black uppercase tracking-widest text-slate-500 mb-1">
                Valor da Hora Clínica Produtiva
              </p>
              <p className="text-xs text-slate-600 font-medium">
                Custo Fixo + Provisões / Hora Ocupada
              </p>
              <p className="text-2xl font-serif font-bold text-slate-900 mt-1.5 font-mono">
                {formatCurrencyBRL(clinicalHourValue)}
              </p>
              {(monthlyDepreciation > 0 || monthlyVacationReserve > 0) && (
                <p className="text-[10px] text-slate-500 mt-0.5">
                  Inclui depreciação ({formatCurrencyBRL(monthlyDepreciation)}) e férias (
                  {formatCurrencyBRL(monthlyVacationReserve)})
                </p>
              )}
            </div>
          </div>

          <section>
            <h3 className="text-[10.5px] font-black uppercase tracking-widest text-slate-900 border-b-[1.5px] border-slate-800 pb-1 mb-2.5">
              Detalhamento de Custos Fixos e Variáveis ({expenses.length})
            </h3>
            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b-[1.5px] border-slate-800 text-[8.5px] uppercase tracking-wider text-slate-600">
                  <th className="py-2 px-2 font-bold">Despesa</th>
                  <th className="py-2 px-2 font-bold text-center w-24">Tipo</th>
                  <th className="py-2 px-2 font-bold text-center w-24">Periodicidade</th>
                  <th className="py-2 px-2 font-bold text-right w-24">Valor Médio</th>
                  <th className="py-2 px-2 font-bold text-right w-28">Equivale /mês</th>
                </tr>
              </thead>
              <tbody>
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center italic text-slate-400">
                      Nenhum custo cadastrado.
                    </td>
                  </tr>
                ) : (
                  expenses.map((exp) => (
                    <tr key={exp.id} className="border-b border-slate-200 avoid-break">
                      <td className="py-2 px-2 font-semibold text-slate-900">{exp.name}</td>
                      <td className="py-2 px-2 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[8px] font-bold uppercase border ${
                            exp.costType === 'variable'
                              ? 'bg-orange-50 text-orange-800 border-orange-200'
                              : 'bg-blue-50 text-blue-800 border-blue-200'
                          }`}
                        >
                          {exp.costType === 'variable' ? 'Variável' : 'Fixo'}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-center text-slate-600">
                        {PERIODICITY_LABELS[exp.periodicity] || exp.periodicity}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-600 whitespace-nowrap">
                        {formatCurrencyBRL((exp.minValue + exp.maxValue) / 2)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrencyBRL(expenseToMonthlyValue(exp))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-300 bg-slate-50/70">
                  <td
                    colSpan={4}
                    className="py-1.5 px-2 text-right text-[9px] font-bold uppercase tracking-wider text-slate-600"
                  >
                    Subtotal Despesas Operacionais / Mês
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                    {formatCurrencyBRL(effectiveBaseExpenses)}
                  </td>
                </tr>
                <tr className="border-t-[1.5px] border-slate-800 bg-slate-50">
                  <td
                    colSpan={4}
                    className="py-2.5 px-2 text-right text-[9.5px] font-black uppercase tracking-wider text-slate-700"
                  >
                    Custo Mensal Total (com Provisões)
                  </td>
                  <td className="py-2.5 px-2 text-right text-sm font-black font-mono text-slate-900 whitespace-nowrap">
                    {formatCurrencyBRL(monthlyExpenses)}
                  </td>
                </tr>
              </tfoot>
            </table>
            <p className="text-[9px] text-slate-500 mt-2">
              Rateio por mês: Mensal = valor · Semanal = valor × 4,33 · Anual = valor ÷ 12 · Pontual = valor ÷ 12 (rateado em 12 meses). A coluna “Equivale/mês” soma o subtotal acima.
            </p>
          </section>
        </div>

        <PrintFooter clinic={clinicOverride} signatureMode="dentist" />
      </PrintSheet>

      {/* Página 2: Tabela de Procedimentos */}
      <PrintSheet>
        <PrintHeader
          clinic={clinicOverride}
          title="Tabela de Referência de Procedimentos"
          subtitle="Valores Calculados com Base na Hora Clínica Produtiva, Biossegurança, Protético e Margem"
        />

        <div className="flex-1">
          <table className="w-full text-left text-[10px] border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b-[1.5px] border-slate-800 text-[8px] uppercase tracking-wider text-slate-600">
                <th className="py-2 px-2 font-bold">Procedimento</th>
                <th className="py-2 px-2 font-bold text-center w-16">Tempo</th>
                <th className="py-2 px-2 font-bold text-right w-24">Mínimo (0%)</th>
                <th className="py-2 px-2 font-bold text-right w-24">PIX / À Vista</th>
                <th className="py-2 px-2 font-bold text-right w-24">Tabela</th>
                <th className="py-2 px-2 font-bold text-center w-24">Margem cartão · Margem PIX</th>
              </tr>
            </thead>
            <tbody>
              {procedures.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center italic text-slate-400">
                    Nenhum procedimento precificado cadastrado.
                  </td>
                </tr>
              ) : (
                procedures.map((proc) => {
                  const calc = calculateProcedurePricing(proc, clinicalHourValue);
                  const tablePrice = proc.chargedPrice ?? proc.finalPrice;
                  const actualMargin = computeActualMarginPercent(
                    tablePrice,
                    proc,
                    clinicalHourValue
                  );
                  const pixMargin = computeActualMarginPercent(calc.pixPrice, proc, clinicalHourValue, 'pix');
                  const targetMargin = Number(proc.profitMarginPercent) || 0;
                  const healthLabel =
                    actualMargin <= 0
                      ? `Prejuízo (${actualMargin.toFixed(0)}%)`
                      : actualMargin < targetMargin - 2
                      ? `Comprimida (${actualMargin.toFixed(0)}%)`
                      : `Saudável (${actualMargin.toFixed(0)}%)`;
                  const marginLabel = `${healthLabel} · PIX ${pixMargin.toFixed(0)}%`;

                  return (
                    <tr key={proc.id} className="border-b border-slate-200 avoid-break">
                      <td className="py-2 px-2 font-semibold text-slate-900">
                        {proc.name}
                        {!calc.isValidMargins && (
                          <span className="text-[8px] text-red-600 ml-1">(percentuais inválidos)</span>
                        )}
                        {(proc.sessionsCount || 1) > 1 && (
                          <span className="text-[8px] text-slate-500 ml-1">
                            ({proc.sessionsCount} sessões)
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-center font-mono text-slate-600">
                        {proc.durationMinutes}m
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-600 whitespace-nowrap">
                        {formatCurrencyBRL(calc.breakEvenPrice)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono font-semibold text-teal-800 whitespace-nowrap">
                        {formatCurrencyBRL(calc.pixPrice)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono font-bold text-emerald-800 whitespace-nowrap">
                        {formatCurrencyBRL(tablePrice)}
                      </td>
                      <td className="py-2 px-2 text-center text-[8.5px] font-bold">
                        {marginLabel}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <PrintFooter clinic={clinicOverride} signatureMode="dentist" />
      </PrintSheet>
    </>
  );
};
