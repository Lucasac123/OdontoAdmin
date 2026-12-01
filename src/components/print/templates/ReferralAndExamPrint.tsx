import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import { stripDuplicateLeadingHeader } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface ReferralAndExamPrintProps extends CommonPrintOptions {
  kind: 'referral' | 'exame' | 'laudo';
  title: string;
  content: string;
}

export const ReferralAndExamPrint: React.FC<ReferralAndExamPrintProps> = ({
  patient,
  kind,
  title,
  content,
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  clinicOverride,
}) => {
  const cleaned = stripDuplicateLeadingHeader(content, title) || content;

  const subtitle =
    kind === 'referral'
      ? 'Encaminhamento e Solicitação de Parecer Técnico (Padrão CFO — Anexo 8)'
      : kind === 'exame'
      ? 'Requisição de Exames Complementares / Imaginologia'
      : 'Laudo e Parecer Técnico Odontológico';

  let parsedAnamnesis: any = {};
  if (patient.anamnesis) {
    try {
      parsedAnamnesis = JSON.parse(patient.anamnesis);
    } catch {
      parsedAnamnesis = {};
    }
  }
  const allergies = parsedAnamnesis.allergies || patient.allergies;
  const asa = patient.asaScore || parsedAnamnesis.asaScore;

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        showClinicHeader={showClinicHeader}
        showLogo={showLogo}
        title={title}
        subtitle={subtitle}
        patient={{
          name: patient.name,
          cpf: patient.cpf,
          dob: patient.dob,
          phone: patient.phone,
        }}
      />

      <div className="flex-1 space-y-5 py-2 px-1">
        {kind === 'referral' && (asa || allergies) && (
          <div className="bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2 text-[10px] text-slate-700 flex flex-wrap gap-x-6 gap-y-1 avoid-break">
            {asa && (
              <span>
                <strong>Risco Sistêmico (ASA):</strong> {asa}
              </span>
            )}
            {allergies && (
              <span className="text-rose-800">
                <strong>Alergias referidas:</strong> {allergies}
              </span>
            )}
          </div>
        )}

        <div className="font-serif text-[14.5px] text-slate-900 leading-[1.8] text-justify whitespace-pre-wrap">
          {cleaned}
        </div>

        {kind === 'referral' && (
          <div className="mt-6 border border-slate-300 rounded-md p-3.5 bg-slate-50/50 avoid-break space-y-2">
            <p className="text-[8.5px] font-black uppercase tracking-widest text-slate-600">
              Espaço Reservado à Contra-Referência / Parecer do Profissional Destinatário
            </p>
            <div className="space-y-4 pt-2">
              <div className="border-b border-dashed border-slate-300 h-4" />
              <div className="border-b border-dashed border-slate-300 h-4" />
              <div className="border-b border-dashed border-slate-300 h-4" />
            </div>
            <div className="pt-3 flex justify-between text-[8.5px] text-slate-500">
              <span>Data: ____/____/________</span>
              <span>Assinatura e Carimbo (CRM / CRO): ___________________________</span>
            </div>
          </div>
        )}
      </div>

      <PrintFooter
        clinic={clinicOverride}
        signatureMode="dentist"
        showDentistSignature={showDentistSignature}
        showPatientSignature={false}
        patient={{ name: patient.name, cpf: patient.cpf }}
      />
    </PrintSheet>
  );
};
