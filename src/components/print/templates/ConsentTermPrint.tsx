import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import { stripDuplicateLeadingHeader } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface ConsentTermPrintProps extends CommonPrintOptions {
  title: string;
  content: string;
  subtitle?: string;
}

export const ConsentTermPrint: React.FC<ConsentTermPrintProps> = ({
  patient,
  title,
  content,
  subtitle = 'Termo de Consentimento Livre e Esclarecido (TCLE — CFO / CDC)',
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  showPatientSignature,
  clinicOverride,
}) => {
  const cleanedContent = stripDuplicateLeadingHeader(content, title) || content;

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

      <div className="flex-1 py-2 px-1">
        <div className="font-serif text-[13.5px] text-slate-900 leading-[1.75] text-justify whitespace-pre-wrap">
          {cleanedContent}
        </div>
      </div>

      <PrintFooter
        clinic={clinicOverride}
        signatureMode="both"
        showDentistSignature={showDentistSignature}
        showPatientSignature={showPatientSignature}
        patient={{ name: patient.name, cpf: patient.cpf }}
        digitalSignatureUrl={patient.tcleSignatureUrl}
        digitalSignatureAt={patient.tcleSignedAt}
      />
    </PrintSheet>
  );
};
