import React from 'react';
import { ClinicProfile, useClinicProfile } from '../../../hooks/useClinicProfile';
import {
  formatCroDisplay,
  formatCurrencyBRL,
  formatDateBR,
} from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';
import { summarizePaidRows } from '../../../utils/fiscalReportUtils';

export interface TaxReportIncomeRow {
  id?: string;
  date: unknown;
  patientName: string;
  patientCpf?: string;
  payerName?: string;
  payerCpf?: string;
  description?: string;
  amount: number;
}

export interface TaxReportExpenseRow {
  id?: string;
  date: unknown;
  description: string;
  amount: number;
}

export interface TaxReportPrintProps {
  periodLabel: string;
  incomes: TaxReportIncomeRow[];
  expenses: TaxReportExpenseRow[];
  clinicOverride?: Partial<ClinicProfile>;
}

export const TaxReportPrint: React.FC<TaxReportPrintProps> = ({
  periodLabel,
  incomes,
  expenses,
  clinicOverride,
}) => {
  const profile = useClinicProfile(clinicOverride);
  // Same sums as the on-screen paid-period summary (buildPaidPeriodSummary).
  const totalIncome = summarizePaidRows(incomes);
  const totalExpense = summarizePaidRows(expenses);
  const netIncome = totalIncome - totalExpense;
  const croLabel = formatCroDisplay(profile.cro);

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        title="Resumo de Receitas e Despesas Pagas"
        subtitle={`Resumo financeiro do período · ${periodLabel} · Sem cálculo de imposto`}
        meta={[
          { label: 'Profissional', value: profile.dentistName },
          ...(croLabel ? [{ label: 'Registro', value: croLabel }] : []),
          ...(profile.cpfCnpj ? [{ label: 'CPF / CNPJ', value: profile.cpfCnpj }] : []),
          { label: 'Período', value: periodLabel },
        ]}
      />

      <div className="flex-1 space-y-2">
        {/* Cards Resumo */}
        <div className="grid grid-cols-3 gap-2.5 avoid-break">
          <div className="border border-emerald-300 bg-emerald-50/70 rounded-lg px-2.5 py-1.5 text-center">
            <span className="text-[8px] font-bold uppercase tracking-wider text-emerald-800 block mb-0.5">
              (+) Receitas pagas
            </span>
            <span className="text-sm font-black font-mono text-emerald-900 whitespace-nowrap">
              {formatCurrencyBRL(totalIncome)}
            </span>
          </div>
          <div className="border border-rose-300 bg-rose-50/70 rounded-lg px-2.5 py-1.5 text-center">
            <span className="text-[8px] font-bold uppercase tracking-wider text-rose-800 block mb-0.5">
              (-) Despesas pagas
            </span>
            <span className="text-sm font-black font-mono text-rose-900 whitespace-nowrap">
              {formatCurrencyBRL(totalExpense)}
            </span>
          </div>
          <div className="border border-indigo-300 bg-indigo-50/70 rounded-lg px-2.5 py-1.5 text-center">
            <span className="text-[8px] font-bold uppercase tracking-wider text-indigo-800 block mb-0.5">
              Saldo do período
            </span>
            <span className="text-sm font-black font-mono text-indigo-900 whitespace-nowrap">
              {formatCurrencyBRL(netIncome)}
            </span>
          </div>
        </div>

        {/* Aviso */}
        <div className="bg-amber-50/80 border border-amber-200 border-l-4 border-l-amber-600 rounded-r-md p-1.5 text-[8.5px] text-amber-950 leading-snug text-justify avoid-break">
          <strong>O que este relatório é:</strong> um resumo das receitas pagas e despesas pagas
          do período e do saldo entre elas — os mesmos números da tela Financeiro. Ele não
          calcula imposto de renda: o módulo fiscal está desligado/em simulação até você
          escolher o regime, informar o ano-base e um contador confirmar. Não é consultoria fiscal.
          Guarde recibos e notas fiscais originais para conferência.
        </div>

        {/* Tabela de Receitas */}
        <section>
          <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-900 border-b-2 border-emerald-600 pb-0.5 mb-1">
            Receitas pagas — detalhe ({incomes.length})
          </h3>
          {incomes.length === 0 ? (
            <p className="text-xs italic text-slate-400 py-3 text-center border border-dashed border-slate-200 rounded">
              Nenhuma receita registrada neste período.
            </p>
          ) : (
            <table className="w-full text-left text-[9.5px] leading-tight border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b-[1.5px] border-slate-800 text-[8.5px] uppercase tracking-wider text-slate-600">
                  <th className="py-1.5 px-2 font-bold w-20">Data</th>
                  <th className="py-1.5 px-2 font-bold">Pagador / Paciente</th>
                  <th className="py-1.5 px-2 font-bold w-28">CPF Pagador</th>
                  <th className="py-1.5 px-2 font-bold">Descrição</th>
                  <th className="py-1.5 px-2 font-bold w-24 text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {incomes.map((inc, idx) => {
                  const effectivePayer = inc.payerName?.trim() || inc.patientName;
                  const effectiveCpf = inc.payerCpf?.trim() || inc.patientCpf;
                  const hasDistinctPatient =
                    Boolean(inc.payerName?.trim()) &&
                    inc.payerName!.trim() !== inc.patientName.trim();
                  return (
                    <tr
                      key={`${inc.id || 'inc'}-${idx}`}
                      className="border-b border-slate-200 avoid-break"
                    >
                      <td className="py-[3px] px-2 font-mono text-[9px] text-slate-600 whitespace-nowrap">
                        {formatDateBR(inc.date)}
                      </td>
                      <td className="py-[3px] px-2 font-semibold text-slate-900">
                        {effectivePayer}
                        {hasDistinctPatient && (
                          <span className="block text-[8px] font-normal text-slate-500">
                            Beneficiário: {inc.patientName}
                            {inc.patientCpf ? ` (${inc.patientCpf})` : ''}
                          </span>
                        )}
                      </td>
                      <td className="py-[3px] px-2 font-mono text-[9px] text-slate-700 whitespace-nowrap">
                        {effectiveCpf || 'Não cadastrado'}
                      </td>
                      <td className="py-[3px] px-2 text-slate-600">
                        {inc.description || 'Consulta Odontológica'}
                      </td>
                      <td className="py-[3px] px-2 text-right font-mono font-bold text-emerald-800 whitespace-nowrap">
                        + {formatCurrencyBRL(inc.amount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-[1.5px] border-slate-800 bg-slate-50">
                  <td
                    colSpan={4}
                    className="py-1 px-2 text-right text-[9px] font-bold uppercase tracking-wider text-slate-600"
                  >
                    Subtotal Receitas
                  </td>
                  <td className="py-1 px-2 text-right font-mono font-black text-emerald-900 whitespace-nowrap">
                    {formatCurrencyBRL(totalIncome)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </section>

        {/* Tabela de Despesas */}
        <section>
          <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-900 border-b-2 border-rose-600 pb-0.5 mb-1">
            Despesas pagas — detalhe ({expenses.length})
          </h3>
          {expenses.length === 0 ? (
            <p className="text-xs italic text-slate-400 py-3 text-center border border-dashed border-slate-200 rounded">
              Nenhuma despesa operacional registrada neste período.
            </p>
          ) : (
            <table className="w-full text-left text-[9.5px] leading-tight border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b-[1.5px] border-slate-800 text-[8.5px] uppercase tracking-wider text-slate-600">
                  <th className="py-1.5 px-2 font-bold w-24">Data</th>
                  <th className="py-1.5 px-2 font-bold">Descrição da Despesa</th>
                  <th className="py-1.5 px-2 font-bold w-28 text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((exp, idx) => (
                  <tr
                    key={`${exp.id || 'exp'}-${idx}`}
                    className="border-b border-slate-200 avoid-break"
                  >
                    <td className="py-[3px] px-2 font-mono text-[9px] text-slate-600 whitespace-nowrap">
                      {formatDateBR(exp.date)}
                    </td>
                    <td className="py-[3px] px-2 font-semibold text-slate-900">
                      {exp.description}
                    </td>
                    <td className="py-[3px] px-2 text-right font-mono font-bold text-rose-800 whitespace-nowrap">
                      - {formatCurrencyBRL(exp.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-[1.5px] border-slate-800 bg-slate-50">
                  <td
                    colSpan={2}
                    className="py-1 px-2 text-right text-[9px] font-bold uppercase tracking-wider text-slate-600"
                  >
                    Subtotal Despesas Pagas
                  </td>
                  <td className="py-1 px-2 text-right font-mono font-black text-rose-900 whitespace-nowrap">
                    {formatCurrencyBRL(totalExpense)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </section>
      </div>

      <PrintFooter
        clinic={clinicOverride}
        signatureMode="dentist"
        showCpfCnpj
        dentistLabelOverride="Cirurgião-Dentista Responsável"
      />
    </PrintSheet>
  );
};
