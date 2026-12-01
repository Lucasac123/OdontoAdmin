import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import {
  formatCurrencyBRL,
  formatDateBR,
  translatePaymentMethod,
} from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface FinancialExtractPrintProps extends CommonPrintOptions {
  payments: any[];
}

export const FinancialExtractPrint: React.FC<FinancialExtractPrintProps> = ({
  patient,
  payments,
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  showPatientSignature,
  clinicOverride,
}) => {
  const paidTotal = payments
    .filter((p) => p.paymentStatus !== 'pendente')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const pendingTotal = payments
    .filter((p) => p.paymentStatus === 'pendente')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const grandTotal = paidTotal + pendingTotal;

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        showClinicHeader={showClinicHeader}
        showLogo={showLogo}
        title="Extrato Financeiro do Paciente"
        subtitle="Demonstrativo de Lançamentos, Pagamentos e Saldos"
        patient={{
          name: patient.name,
          cpf: patient.cpf,
          dob: patient.dob,
          phone: patient.phone,
        }}
      />

      <div className="flex-1 space-y-4">
        {/* Resumo Financeiro */}
        <div className="grid grid-cols-3 gap-3 avoid-break">
          <div className="border border-emerald-200 bg-emerald-50/70 rounded-md px-3 py-2 text-center">
            <span className="text-[8px] font-bold uppercase tracking-widest text-emerald-700 block">
              Total Quitado
            </span>
            <span className="text-sm font-black font-mono text-emerald-900">
              {formatCurrencyBRL(paidTotal)}
            </span>
          </div>
          <div className="border border-amber-200 bg-amber-50/70 rounded-md px-3 py-2 text-center">
            <span className="text-[8px] font-bold uppercase tracking-widest text-amber-700 block">
              Saldo em Aberto
            </span>
            <span className="text-sm font-black font-mono text-amber-900">
              {formatCurrencyBRL(pendingTotal)}
            </span>
          </div>
          <div className="border border-slate-300 bg-slate-50 rounded-md px-3 py-2 text-center">
            <span className="text-[8px] font-bold uppercase tracking-widest text-slate-500 block">
              Total Movimentado
            </span>
            <span className="text-sm font-black font-mono text-slate-900">
              {formatCurrencyBRL(grandTotal)}
            </span>
          </div>
        </div>

        <table className="w-full text-left text-[11px] border-collapse">
          <thead>
            <tr className="border-b-[1.5px] border-slate-800 bg-slate-50 text-[8.5px] uppercase tracking-widest text-slate-600">
              <th className="py-2 px-2 font-bold w-24">Data</th>
              <th className="py-2 px-2 font-bold">Descrição do Lançamento</th>
              <th className="py-2 px-2 font-bold w-24 text-center">Forma</th>
              <th className="py-2 px-2 font-bold w-20 text-center">Status</th>
              <th className="py-2 px-2 font-bold w-24 text-right">Valor</th>
            </tr>
          </thead>
          <tbody>
            {payments.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center italic text-slate-400 text-xs">
                  Nenhum lançamento financeiro encontrado para este paciente.
                </td>
              </tr>
            ) : (
              payments.map((p, idx) => {
                const isPending = p.paymentStatus === 'pendente';
                return (
                  <tr
                    key={`${p.id || 'pay'}-${idx}`}
                    className="border-b border-slate-200 avoid-break"
                  >
                    <td className="py-2 px-2 font-mono text-[9.5px] text-slate-600 whitespace-nowrap">
                      {formatDateBR(p.date)}
                    </td>
                    <td className="py-2 px-2 font-semibold text-slate-800">
                      {p.description || 'Serviços Odontológicos'}
                    </td>
                    <td className="py-2 px-2 text-center text-[10px] text-slate-600">
                      {translatePaymentMethod(p.paymentMethod)}
                    </td>
                    <td className="py-2 px-2 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 border rounded text-[8px] font-bold uppercase tracking-wider whitespace-nowrap ${
                          isPending
                            ? 'bg-amber-50 text-amber-800 border-amber-300'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        }`}
                      >
                        {isPending ? 'Pendente' : 'Pago'}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {formatCurrencyBRL(Number(p.amount || 0))}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot>
            <tr className="border-t-[1.5px] border-slate-800 bg-slate-50">
              <td
                colSpan={4}
                className="py-2.5 px-2 text-right uppercase text-[9px] tracking-widest text-slate-600 font-bold"
              >
                Total Acumulado Pago
              </td>
              <td className="py-2.5 px-2 text-right text-sm font-black font-mono text-slate-900 whitespace-nowrap">
                {formatCurrencyBRL(paidTotal)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <PrintFooter
        clinic={clinicOverride}
        signatureMode="both"
        showDentistSignature={showDentistSignature}
        showPatientSignature={showPatientSignature}
        patient={{ name: patient.name, cpf: patient.cpf }}
        dentistLabelOverride="Responsável pela Clínica"
      />
    </PrintSheet>
  );
};
