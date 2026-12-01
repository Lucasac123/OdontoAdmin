import React from 'react';
import { CommissionMode } from '../../../types';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/printUtils';
import { formatPercentLabel, getRepasseModeOption } from '../../../utils/repasseUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface CommissionReportItem {
  id: string;
  date: string;
  patientName: string;
  description: string;
  grossAmount: number;
  feeAmount: number;
  labCost: number;
  netBase: number;
  commissionAmount: number;
  settled: boolean;
}

export interface CommissionReportPrintProps {
  periodLabel: string;
  dentistName: string;
  dentistCro?: string;
  commissionPercent: number;
  items: CommissionReportItem[];
  clinicOverride?: Partial<ClinicProfile>;
  mode?: CommissionMode;
  fixedAmount?: number;
  poolTotalAmount?: number;
  poolCategoryPercent?: number;
  sharePercent?: number;
  shareAmount?: number;
  alreadyPaidAmount?: number;
  pendingAmount?: number;
}

export const CommissionReportPrint: React.FC<CommissionReportPrintProps> = ({
  periodLabel,
  dentistName,
  dentistCro,
  commissionPercent,
  items,
  clinicOverride,
  mode = 'production',
  fixedAmount = 0,
  poolTotalAmount = 0,
  poolCategoryPercent = 100,
  sharePercent = 0,
  shareAmount = 0,
  alreadyPaidAmount = 0,
  pendingAmount,
}) => {
  const modeOption = getRepasseModeOption(mode);
  const totalGross = items.reduce((s, i) => s + i.grossAmount, 0);
  const totalFees = items.reduce((s, i) => s + i.feeAmount, 0);
  const totalLab = items.reduce((s, i) => s + i.labCost, 0);
  const totalBase = items.reduce((s, i) => s + i.netBase, 0);
  const totalCommission = items.reduce((s, i) => s + i.commissionAmount, 0);
  const pendingProduction = items
    .filter(i => !i.settled)
    .reduce((s, i) => s + i.commissionAmount, 0);

  const isProductionBased = mode === 'production' || mode === 'mixed';
  const isPoolBased = mode === 'global_split' || mode === 'percentage_split';

  const totalMonthAmount =
    mode === 'fixed'
      ? fixedAmount
      : mode === 'mixed'
      ? fixedAmount + totalCommission
      : isPoolBased
      ? shareAmount
      : totalCommission;

  const openBalance =
    pendingAmount !== undefined
      ? pendingAmount
      : isProductionBased
      ? Math.max(0, pendingProduction + (mode === 'mixed' ? fixedAmount - alreadyPaidAmount : 0))
      : Math.max(0, totalMonthAmount - alreadyPaidAmount);

  const headerMeta = [
    { label: 'Profissional', value: dentistName },
    ...(dentistCro ? [{ label: 'CRO', value: dentistCro }] : []),
    { label: 'Modalidade', value: modeOption.label },
    ...(isProductionBased
      ? [{ label: 'Comissão', value: formatPercentLabel(commissionPercent) }]
      : []),
    ...(isPoolBased ? [{ label: 'Cota', value: formatPercentLabel(sharePercent) }] : []),
    { label: 'Competência', value: periodLabel },
  ];

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        title="Extrato de Repasse Profissional"
        subtitle={`${modeOption.label} · Competência: ${periodLabel}`}
        meta={headerMeta}
      />

      <div className="flex-1 space-y-4">
        {isProductionBased && (
          <>
            <div className={`grid ${mode === 'mixed' ? 'grid-cols-5' : 'grid-cols-4'} gap-2.5 avoid-break`}>
              <div className="border border-slate-300 bg-slate-50 rounded-lg px-2.5 py-2 text-center">
                <span className="text-[8px] font-bold uppercase text-slate-500 block">
                  Bruto Recebido
                </span>
                <span className="text-xs font-black font-mono text-slate-900">
                  {formatCurrencyBRL(totalGross)}
                </span>
              </div>
              <div className="border border-slate-300 bg-slate-50 rounded-lg px-2.5 py-2 text-center">
                <span className="text-[8px] font-bold uppercase text-slate-500 block">
                  (-) Taxas + Lab
                </span>
                <span className="text-xs font-black font-mono text-rose-700">
                  {formatCurrencyBRL(totalFees + totalLab)}
                </span>
              </div>
              <div className="border border-slate-300 bg-slate-50 rounded-lg px-2.5 py-2 text-center">
                <span className="text-[8px] font-bold uppercase text-slate-500 block">
                  Base Líquida
                </span>
                <span className="text-xs font-black font-mono text-slate-900">
                  {formatCurrencyBRL(totalBase)}
                </span>
              </div>
              <div className="border border-emerald-400 bg-emerald-50 rounded-lg px-2.5 py-2 text-center">
                <span className="text-[8px] font-bold uppercase text-emerald-800 block">
                  Comissão ({formatPercentLabel(commissionPercent)})
                </span>
                <span className="text-xs font-black font-mono text-emerald-900">
                  {formatCurrencyBRL(totalCommission)}
                </span>
              </div>
              {mode === 'mixed' && (
                <div className="border border-indigo-400 bg-indigo-50 rounded-lg px-2.5 py-2 text-center">
                  <span className="text-[8px] font-bold uppercase text-indigo-800 block">
                    Fixo + Comissão
                  </span>
                  <span className="text-xs font-black font-mono text-indigo-950">
                    {formatCurrencyBRL(totalMonthAmount)}
                  </span>
                </div>
              )}
            </div>

            <table className="w-full text-left text-[9.5px] leading-tight border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b-[1.5px] border-slate-800 text-[8px] uppercase tracking-wider text-slate-600">
                  <th className="py-1.5 px-2 font-bold w-20">Data</th>
                  <th className="py-1.5 px-2 font-bold">Paciente / Procedimento</th>
                  <th className="py-1.5 px-2 font-bold text-right w-20">Bruto</th>
                  <th className="py-1.5 px-2 font-bold text-right w-20">Taxas/Lab</th>
                  <th className="py-1.5 px-2 font-bold text-right w-20">Base</th>
                  <th className="py-1.5 px-2 font-bold text-right w-24">Comissão</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center italic text-slate-400">
                      Nenhuma produção recebida vinculada a este profissional no período.
                    </td>
                  </tr>
                ) : (
                  items.map(item => (
                    <tr key={item.id} className="border-b border-slate-200 avoid-break">
                      <td className="py-1.5 px-2 font-mono text-slate-600 whitespace-nowrap">
                        {formatDateBR(item.date)}
                      </td>
                      <td className="py-1.5 px-2">
                        <span className="font-semibold text-slate-900 block">{item.patientName}</span>
                        <span className="text-[8.5px] text-slate-600">{item.description}</span>
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-slate-700 whitespace-nowrap">
                        {formatCurrencyBRL(item.grossAmount)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-rose-700 whitespace-nowrap">
                        {formatCurrencyBRL(item.feeAmount + item.labCost)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-slate-800 whitespace-nowrap">
                        {formatCurrencyBRL(item.netBase)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-bold text-emerald-800 whitespace-nowrap">
                        {formatCurrencyBRL(item.commissionAmount)}
                        {item.settled && (
                          <span className="block text-[7.5px] font-sans uppercase text-slate-500">
                            Quitado
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                {mode === 'mixed' && (
                  <>
                    <tr className="border-t border-slate-300 bg-slate-50/70">
                      <td
                        colSpan={5}
                        className="py-1.5 px-2 text-right text-[9px] font-semibold uppercase tracking-wider text-slate-600"
                      >
                        Valor Fixo Mensal
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                        {formatCurrencyBRL(fixedAmount)}
                      </td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td
                        colSpan={5}
                        className="py-1.5 px-2 text-right text-[9px] font-semibold uppercase tracking-wider text-slate-600"
                      >
                        Total do Período (Fixo + Comissão)
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                        {formatCurrencyBRL(totalMonthAmount)}
                      </td>
                    </tr>
                  </>
                )}
                {alreadyPaidAmount > 0 && (
                  <tr className="bg-slate-50/70">
                    <td
                      colSpan={5}
                      className="py-1.5 px-2 text-right text-[9px] font-semibold uppercase tracking-wider text-slate-600"
                    >
                      (-) Já Quitado no Período
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-700 whitespace-nowrap">
                      {formatCurrencyBRL(alreadyPaidAmount)}
                    </td>
                  </tr>
                )}
                <tr className="border-t-[1.5px] border-slate-800 bg-slate-50">
                  <td
                    colSpan={5}
                    className="py-1.5 px-2 text-right text-[9px] font-bold uppercase tracking-wider text-slate-700"
                  >
                    Saldo em Aberto a Repassar
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono font-black text-emerald-900 whitespace-nowrap">
                    {formatCurrencyBRL(openBalance)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </>
        )}

        {mode === 'fixed' && (
          <>
            <div className="grid grid-cols-3 gap-2.5 avoid-break">
              <div className="border border-slate-300 bg-slate-50 rounded-lg px-2.5 py-2 text-center">
                <span className="text-[8px] font-bold uppercase text-slate-500 block">
                  Valor Fixo Mensal
                </span>
                <span className="text-xs font-black font-mono text-slate-900">
                  {formatCurrencyBRL(fixedAmount)}
                </span>
              </div>
              <div className="border border-slate-300 bg-slate-50 rounded-lg px-2.5 py-2 text-center">
                <span className="text-[8px] font-bold uppercase text-slate-500 block">
                  Já Pago no Período
                </span>
                <span className="text-xs font-black font-mono text-slate-800">
                  {formatCurrencyBRL(alreadyPaidAmount)}
                </span>
              </div>
              <div className="border border-emerald-400 bg-emerald-50 rounded-lg px-2.5 py-2 text-center">
                <span className="text-[8px] font-bold uppercase text-emerald-800 block">
                  Saldo em Aberto
                </span>
                <span className="text-xs font-black font-mono text-emerald-900">
                  {formatCurrencyBRL(openBalance)}
                </span>
              </div>
            </div>

            <table className="w-full text-left text-[9.5px] leading-tight border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b-[1.5px] border-slate-800 text-[8px] uppercase tracking-wider text-slate-600">
                  <th className="py-1.5 px-2 font-bold">Descrição</th>
                  <th className="py-1.5 px-2 font-bold text-right w-28">Valor</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-200">
                  <td className="py-2 px-2 font-semibold text-slate-900">
                    Remuneração fixa acordada ({periodLabel})
                  </td>
                  <td className="py-2 px-2 text-right font-mono font-bold text-slate-900">
                    {formatCurrencyBRL(fixedAmount)}
                  </td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="py-2 px-2 text-slate-700">Pagamentos já realizados na competência</td>
                  <td className="py-2 px-2 text-right font-mono text-rose-700">
                    - {formatCurrencyBRL(alreadyPaidAmount)}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="border-t-[1.5px] border-slate-800 bg-slate-50">
                  <td className="py-1.5 px-2 text-right text-[9px] font-bold uppercase tracking-wider text-slate-700">
                    Saldo em Aberto a Repassar
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono font-black text-emerald-900 whitespace-nowrap">
                    {formatCurrencyBRL(openBalance)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </>
        )}

        {isPoolBased && (
          <>
            <div className="grid grid-cols-4 gap-2.5 avoid-break">
              <div className="border border-slate-300 bg-slate-50 rounded-lg px-2.5 py-2 text-center">
                <span className="text-[8px] font-bold uppercase text-slate-500 block">
                  Fundo ({formatPercentLabel(poolCategoryPercent)})
                </span>
                <span className="text-xs font-black font-mono text-slate-900">
                  {formatCurrencyBRL(poolTotalAmount)}
                </span>
              </div>
              <div className="border border-slate-300 bg-slate-50 rounded-lg px-2.5 py-2 text-center">
                <span className="text-[8px] font-bold uppercase text-slate-500 block">
                  Cota do Dentista
                </span>
                <span className="text-xs font-black font-mono text-indigo-700">
                  {formatPercentLabel(sharePercent)}
                </span>
              </div>
              <div className="border border-slate-300 bg-slate-50 rounded-lg px-2.5 py-2 text-center">
                <span className="text-[8px] font-bold uppercase text-slate-500 block">
                  Já Pago no Período
                </span>
                <span className="text-xs font-black font-mono text-slate-800">
                  {formatCurrencyBRL(alreadyPaidAmount)}
                </span>
              </div>
              <div className="border border-emerald-400 bg-emerald-50 rounded-lg px-2.5 py-2 text-center">
                <span className="text-[8px] font-bold uppercase text-emerald-800 block">
                  Valor do Repasse
                </span>
                <span className="text-xs font-black font-mono text-emerald-900">
                  {formatCurrencyBRL(shareAmount)}
                </span>
              </div>
            </div>

            <table className="w-full text-left text-[9.5px] leading-tight border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b-[1.5px] border-slate-800 text-[8px] uppercase tracking-wider text-slate-600">
                  <th className="py-1.5 px-2 font-bold">Composição do Rateio</th>
                  <th className="py-1.5 px-2 font-bold text-right w-24">Percentual</th>
                  <th className="py-1.5 px-2 font-bold text-right w-28">Valor</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-200">
                  <td className="py-2 px-2 text-slate-800">
                    Fundo destinado aos dentistas ({periodLabel})
                  </td>
                  <td className="py-2 px-2 text-right font-mono text-slate-600">
                    {formatPercentLabel(poolCategoryPercent)}
                  </td>
                  <td className="py-2 px-2 text-right font-mono font-semibold text-slate-900">
                    {formatCurrencyBRL(poolTotalAmount)}
                  </td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="py-2 px-2 font-semibold text-slate-900">
                    Participação de {dentistName} (
                    {mode === 'global_split' ? 'Divisão igualitária' : 'Percentual definido'})
                  </td>
                  <td className="py-2 px-2 text-right font-mono font-semibold text-indigo-700">
                    {formatPercentLabel(sharePercent)}
                  </td>
                  <td className="py-2 px-2 text-right font-mono font-bold text-slate-900">
                    {formatCurrencyBRL(shareAmount)}
                  </td>
                </tr>
                <tr className="border-b border-slate-200">
                  <td className="py-2 px-2 text-slate-700">Pagamentos já realizados na competência</td>
                  <td className="py-2 px-2 text-right font-mono text-slate-500">-</td>
                  <td className="py-2 px-2 text-right font-mono text-rose-700">
                    - {formatCurrencyBRL(alreadyPaidAmount)}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="border-t-[1.5px] border-slate-800 bg-slate-50">
                  <td
                    colSpan={2}
                    className="py-1.5 px-2 text-right text-[9px] font-bold uppercase tracking-wider text-slate-700"
                  >
                    Saldo em Aberto a Repassar
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono font-black text-emerald-900 whitespace-nowrap">
                    {formatCurrencyBRL(openBalance)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </>
        )}
      </div>

      <PrintFooter clinic={clinicOverride} signatureMode="dentist" />
    </PrintSheet>
  );
};
