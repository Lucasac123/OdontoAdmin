import React from 'react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/printUtils';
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
}

export const CommissionReportPrint: React.FC<CommissionReportPrintProps> = ({
  periodLabel,
  dentistName,
  dentistCro,
  commissionPercent,
  items,
  clinicOverride,
}) => {
  const totalGross = items.reduce((s, i) => s + i.grossAmount, 0);
  const totalFees = items.reduce((s, i) => s + i.feeAmount, 0);
  const totalLab = items.reduce((s, i) => s + i.labCost, 0);
  const totalBase = items.reduce((s, i) => s + i.netBase, 0);
  const totalCommission = items.reduce((s, i) => s + i.commissionAmount, 0);
  const pendingCommission = items
    .filter(i => !i.settled)
    .reduce((s, i) => s + i.commissionAmount, 0);

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        title="Extrato de Repasse Profissional"
        subtitle={`Produção Recebida · Competência: ${periodLabel}`}
        meta={[
          { label: 'Profissional', value: dentistName },
          ...(dentistCro ? [{ label: 'CRO', value: dentistCro }] : []),
          { label: 'Percentual', value: `${commissionPercent}%` },
          { label: 'Competência', value: periodLabel },
        ]}
      />

      <div className="flex-1 space-y-4">
        <div className="grid grid-cols-4 gap-2.5 avoid-break">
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
              Comissão ({commissionPercent}%)
            </span>
            <span className="text-xs font-black font-mono text-emerald-900">
              {formatCurrencyBRL(totalCommission)}
            </span>
          </div>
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
            <tr className="border-t-[1.5px] border-slate-800 bg-slate-50">
              <td
                colSpan={5}
                className="py-1.5 px-2 text-right text-[9px] font-bold uppercase tracking-wider text-slate-700"
              >
                Saldo em Aberto a Repassar
              </td>
              <td className="py-1.5 px-2 text-right font-mono font-black text-emerald-900 whitespace-nowrap">
                {formatCurrencyBRL(pendingCommission)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <PrintFooter clinic={clinicOverride} signatureMode="dentist" />
    </PrintSheet>
  );
};
