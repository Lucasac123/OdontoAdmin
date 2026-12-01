import React from 'react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import { formatCurrencyBRL } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface PricingReportPrintProps {
  workHoursPerDay: number;
  workDaysPerWeek: number;
  hoursPerMonth: number;
  clinicalHourValue: number;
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
    materials: any[];
    finalPrice: number;
    difficultyPercent: number;
    finalPriceWithDifficulty: number;
  }>;
  clinicOverride?: Partial<ClinicProfile>;
}

const PERIODICITY_LABELS: Record<string, string> = {
  monthly: 'Mensal',
  yearly: 'Anual',
  weekly: 'Semanal',
  once: 'Pontual',
};

export const PricingReportPrint: React.FC<PricingReportPrintProps> = ({
  workHoursPerDay,
  workDaysPerWeek,
  hoursPerMonth,
  clinicalHourValue,
  monthlyExpenses,
  expenses,
  procedures,
  clinicOverride,
}) => {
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
                Capacidade Operativa
              </p>
              <p className="text-xs text-slate-700 font-medium">
                Jornada: {workHoursPerDay}h/dia · {workDaysPerWeek} dias/semana
              </p>
              <p className="text-2xl font-serif font-bold text-slate-900 mt-1.5">
                {Math.round(hoursPerMonth)} horas / mês
              </p>
            </div>
            <div className="p-4 rounded-lg border-2 border-slate-900 bg-white">
              <p className="text-[9px] font-black uppercase tracking-widest text-slate-500 mb-1">
                Valor da Hora Clínica (Ponto de Equilíbrio)
              </p>
              <p className="text-xs text-slate-600 font-medium">Custo Operacional Mínimo / Hora</p>
              <p className="text-2xl font-serif font-bold text-slate-900 mt-1.5 font-mono">
                {formatCurrencyBRL(clinicalHourValue)}
              </p>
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
                  <th className="py-2 px-2 font-bold text-right w-28">Valor Médio</th>
                </tr>
              </thead>
              <tbody>
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-6 text-center italic text-slate-400">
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
                      <td className="py-2 px-2 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrencyBRL((exp.minValue + exp.maxValue) / 2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-[1.5px] border-slate-800 bg-slate-50">
                  <td
                    colSpan={3}
                    className="py-2.5 px-2 text-right text-[9.5px] font-black uppercase tracking-wider text-slate-700"
                  >
                    Custo Mensal Total Equivalente
                  </td>
                  <td className="py-2.5 px-2 text-right text-sm font-black font-mono text-slate-900 whitespace-nowrap">
                    {formatCurrencyBRL(monthlyExpenses)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </section>
        </div>

        <PrintFooter clinic={clinicOverride} signatureMode="dentist" />
      </PrintSheet>

      {/* Página 2: Tabela de Procedimentos */}
      <PrintSheet>
        <PrintHeader
          clinic={clinicOverride}
          title="Tabela de Referência de Procedimentos"
          subtitle="Valores Calculados com Base na Hora Clínica e Margem"
        />

        <div className="flex-1">
          <table className="w-full text-left text-[11px] border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b-[1.5px] border-slate-800 text-[8.5px] uppercase tracking-wider text-slate-600">
                <th className="py-2 px-2 font-bold">Procedimento</th>
                <th className="py-2 px-2 font-bold text-center w-20">Duração</th>
                <th className="py-2 px-2 font-bold text-center w-20">Materiais</th>
                <th className="py-2 px-2 font-bold text-right w-28">Valor Base</th>
                <th className="py-2 px-2 font-bold text-right w-32">Alta Complexidade</th>
              </tr>
            </thead>
            <tbody>
              {procedures.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center italic text-slate-400">
                    Nenhum procedimento precificado cadastrado.
                  </td>
                </tr>
              ) : (
                procedures.map((proc) => (
                  <tr key={proc.id} className="border-b border-slate-200 avoid-break">
                    <td className="py-2.5 px-2 font-semibold text-slate-900">{proc.name}</td>
                    <td className="py-2.5 px-2 text-center font-mono text-slate-600">
                      {proc.durationMinutes} min
                    </td>
                    <td className="py-2.5 px-2 text-center text-slate-600">
                      {proc.materials.length} itens
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold text-emerald-800 whitespace-nowrap">
                      {formatCurrencyBRL(proc.finalPrice)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-semibold text-amber-800 whitespace-nowrap">
                      {proc.difficultyPercent > 0
                        ? `${formatCurrencyBRL(proc.finalPriceWithDifficulty)} (+${proc.difficultyPercent}%)`
                        : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PrintFooter clinic={clinicOverride} signatureMode="dentist" />
      </PrintSheet>
    </>
  );
};
