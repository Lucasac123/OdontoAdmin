import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface TreatmentPlanPrintProps extends CommonPrintOptions {
  selectedProposalId?: string;
  paymentConditionsNote?: string;
}

export const TreatmentPlanPrint: React.FC<TreatmentPlanPrintProps> = ({
  patient,
  selectedProposalId,
  paymentConditionsNote,
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  showPatientSignature,
  clinicOverride,
}) => {
  let proposals: any[] = [];
  if (patient.treatmentProposals) {
    try {
      proposals = JSON.parse(patient.treatmentProposals);
    } catch {
      proposals = [];
    }
  }

  const chosen =
    (selectedProposalId && proposals.find((p) => p.id === selectedProposalId)) ||
    proposals.find((p) => p.status === 'selected') ||
    proposals[0] ||
    null;

  const procs: any[] = chosen?.procedures || [];
  const planTitle = chosen?.title || 'Plano de Tratamento e Orçamento';
  const planCategory = chosen?.category || '';
  const planCreatedAt = chosen?.createdAt ? formatDateBR(chosen.createdAt) : formatDateBR(new Date());

  const total = procs.reduce(
    (sum, p) => sum + Number(p.totalPrice ?? (Number(p.unitPrice || 0) * Number(p.quantity || 1)) ?? p.cost ?? 0),
    0
  );

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        showClinicHeader={showClinicHeader}
        showLogo={showLogo}
        title={planTitle}
        subtitle={
          planCategory
            ? `Orçamento Odontológico · Categoria: ${planCategory}`
            : 'Orçamento Odontológico Detalhado (CDC / CFO)'
        }
        patient={{
          name: patient.name,
          cpf: patient.cpf,
          dob: patient.dob,
          phone: patient.phone,
        }}
        meta={[
          { label: 'Data da Proposta', value: planCreatedAt },
          { label: 'Validade do Orçamento', value: '30 dias corridos' },
          { label: 'Itens Planejados', value: String(procs.length) },
        ]}
      />

      <div className="flex-1 space-y-2.5">
        <table className="w-full text-left text-[10px] leading-tight border-collapse">
          <thead>
            <tr className="border-b-[1.5px] border-slate-800 bg-slate-50 text-[8.5px] uppercase tracking-widest text-slate-600">
              <th className="py-1.5 px-2 font-bold w-8 text-center">#</th>
              <th className="py-1.5 px-2 font-bold">Procedimento Clínico</th>
              <th className="py-1.5 px-2 font-bold text-center w-24">Dente/Região</th>
              <th className="py-1.5 px-2 font-bold text-center w-10">Qtd</th>
              <th className="py-1.5 px-2 font-bold text-right w-24">Unitário</th>
              <th className="py-1.5 px-2 font-bold text-right w-24">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {procs.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center italic text-slate-400 text-xs">
                  Nenhum procedimento cadastrado nesta proposta de tratamento.
                </td>
              </tr>
            ) : (
              procs.map((p, idx) => {
                const qty = Number(p.quantity || 1);
                const subtotal = Number(p.totalPrice ?? p.cost ?? 0);
                const unit = Number(p.unitPrice ?? (qty > 0 ? subtotal / qty : subtotal));
                return (
                  <tr
                    key={`${p.id || 'proc'}-${idx}`}
                    className="border-b border-slate-200 avoid-break"
                  >
                    <td className="py-1 px-2 text-center font-mono text-[9.5px] text-slate-500">
                      {String(idx + 1).padStart(2, '0')}
                    </td>
                    <td className="py-1 px-2 font-semibold text-slate-900">{p.name}</td>
                    <td className="py-1 px-2 text-center text-slate-600 font-mono text-[9.5px]">
                      {p.tooth || '—'}
                    </td>
                    <td className="py-1 px-2 text-center text-slate-700">{qty}</td>
                    <td className="py-1 px-2 text-right font-mono text-slate-600 whitespace-nowrap">
                      {formatCurrencyBRL(unit)}
                    </td>
                    <td className="py-1 px-2 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {formatCurrencyBRL(subtotal)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot>
            <tr className="border-t-[1.5px] border-slate-800 bg-slate-50">
              <td
                colSpan={5}
                className="py-2 px-2 text-right uppercase text-[9.5px] tracking-widest text-slate-700 font-bold"
              >
                Investimento Total Estimado
              </td>
              <td className="py-2 px-2 text-right text-sm font-black text-slate-900 whitespace-nowrap font-mono">
                {formatCurrencyBRL(total)}
              </td>
            </tr>
          </tfoot>
        </table>

        {/* Condições de pagamento e observações */}
        <div className="border border-slate-200 rounded-md p-2 bg-white avoid-break space-y-1">
          <p className="text-[8.5px] font-bold uppercase tracking-widest text-slate-700">
            Condições de Pagamento / Observações Combinadas
          </p>
          <p className="text-[10px] text-slate-700 leading-relaxed min-h-[16px]">
            {paymentConditionsNote ||
              '____________________________________________________________________________________________'}
          </p>
        </div>

        <div className="text-[8.5px] leading-snug text-slate-600 border border-slate-200 p-2 rounded-md bg-slate-50 text-justify avoid-break">
          <strong className="text-slate-800 uppercase tracking-wider mr-1.5">
            Termos do Orçamento:
          </strong>
          Os valores acima referem-se a uma estimativa clínica baseada no exame físico inicial e em
          exames complementares disponíveis até a presente data. Eventuais intercorrências ou
          achados adicionais durante a execução serão comunicados previamente ao paciente para
          aprovação. Orçamento válido por 30 (trinta) dias.
        </div>
      </div>

      <PrintFooter
        clinic={clinicOverride}
        signatureMode="both"
        showDentistSignature={showDentistSignature}
        showPatientSignature={showPatientSignature}
        patient={{ name: patient.name, cpf: patient.cpf }}
        patientLabelOverride="Aprovação do Paciente / Responsável"
      />
    </PrintSheet>
  );
};
