import React from 'react';
import { Patient } from '../../../types';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import { calculateAge, formatDateBR } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface CommonPrintOptions {
  patient: Patient;
  showClinicHeader?: boolean;
  showLogo?: boolean;
  showDentistSignature?: boolean;
  showPatientSignature?: boolean;
  clinicOverride?: Partial<ClinicProfile>;
}

const Field: React.FC<{ label: string; value?: string | null; className?: string }> = ({
  label,
  value,
  className = '',
}) => (
  <div className={className}>
    <span className="text-[8px] font-bold uppercase tracking-widest text-slate-400 block mb-0.5">
      {label}
    </span>
    <span className="text-xs text-slate-800 font-medium break-words">
      {value && value.trim() ? value : 'Não informado'}
    </span>
  </div>
);

const SectionTitle: React.FC<{ index: number; title: string }> = ({ index, title }) => (
  <h3 className="text-[10.5px] font-black tracking-widest text-slate-900 uppercase border-b-[1.5px] border-slate-800 pb-1 mb-3 flex items-center gap-2">
    <span className="w-4 h-4 bg-slate-800 text-white rounded-full inline-flex items-center justify-center text-[9px] shrink-0">
      {index}
    </span>
    {title}
  </h3>
);

export const PersonalInfoPrint: React.FC<CommonPrintOptions> = ({
  patient,
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  showPatientSignature,
  clinicOverride,
}) => {
  const dobFormatted = patient.dob ? formatDateBR(patient.dob, '') : '';
  const age = patient.dob ? calculateAge(patient.dob) : null;
  const dobWithAge = dobFormatted
    ? `${dobFormatted}${age !== null ? ` (${age} anos)` : ''}`
    : undefined;

  let legalRep: any = null;
  if (patient.legalRepDetails) {
    try {
      const parsed = JSON.parse(patient.legalRepDetails);
      if (parsed && (parsed.name || parsed.cpf || parsed.rg)) {
        legalRep = parsed;
      }
    } catch {
      // ignore invalid JSON
    }
  }

  const hasInsuranceOrEmergency = Boolean(
    patient.healthInsurance ||
      patient.healthInsuranceNumber ||
      patient.emergencyContactName ||
      patient.emergencyContactPhone
  );

  const hasLegalRep = Boolean(patient.legalRepresentative || legalRep?.name);

  let sectionCounter = 1;

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        showClinicHeader={showClinicHeader}
        showLogo={showLogo}
        title="Ficha de Identificação do Paciente"
        subtitle="Prontuário Odontológico — Dados Cadastrais (Padrão CFO)"
        patient={{
          name: patient.name,
          cpf: patient.cpf,
          dob: patient.dob,
        }}
      />

      <div className="flex-1 space-y-5">
        <section className="avoid-break">
          <SectionTitle index={sectionCounter++} title="Dados Pessoais" />
          <div className="grid grid-cols-3 gap-y-3 gap-x-5 px-1">
            <Field label="Nome Completo" value={patient.name} className="col-span-2" />
            <Field label="Nome Social" value={patient.socialName} />
            <Field label="Data de Nascimento / Idade" value={dobWithAge} />
            <Field label="Sexo" value={patient.sex} />
            <Field label="Estado Civil" value={patient.maritalStatus} />
            <Field label="CPF" value={patient.cpf} />
            <Field
              label="RG / Órgão Emissor"
              value={
                patient.rg
                  ? `${patient.rg}${patient.issuingBody ? ` / ${patient.issuingBody}` : ''}`
                  : undefined
              }
            />
            <Field label="Profissão" value={patient.profession} />
            <Field label="Nacionalidade" value={patient.nationality} />
            <Field label="Naturalidade" value={patient.placeOfBirth} />
            <Field label="Como conheceu a clínica" value={patient.source} />
          </div>
        </section>

        <section className="avoid-break">
          <SectionTitle index={sectionCounter++} title="Contato e Endereço Residencial" />
          <div className="grid grid-cols-3 gap-y-3 gap-x-5 px-1">
            <Field label="Logradouro / Número" value={patient.address} className="col-span-2" />
            <Field label="Bairro" value={patient.neighborhood} />
            <Field
              label="Cidade / UF"
              value={
                patient.city || patient.state
                  ? `${patient.city || '—'} / ${patient.state || '—'}`
                  : undefined
              }
            />
            <Field label="CEP" value={patient.zipCode} />
            <Field label="Telefone / WhatsApp" value={patient.phone} />
            <Field label="E-mail" value={patient.email} className="col-span-2" />
          </div>
        </section>

        {hasInsuranceOrEmergency && (
          <section className="avoid-break">
            <SectionTitle index={sectionCounter++} title="Convênio e Contato de Emergência" />
            <div className="grid grid-cols-3 gap-y-3 gap-x-5 px-1">
              <Field label="Convênio / Plano Odontológico" value={patient.healthInsurance} />
              <Field label="Nº da Carteirinha" value={patient.healthInsuranceNumber} />
              <Field label="Status Clínico" value={patient.status} />
              <Field label="Contato de Emergência" value={patient.emergencyContactName} />
              <Field label="Parentesco" value={patient.emergencyContactRelation} />
              <Field label="Telefone de Emergência" value={patient.emergencyContactPhone} />
            </div>
          </section>
        )}

        {hasLegalRep && (
          <section className="avoid-break">
            <SectionTitle index={sectionCounter++} title="Responsável Legal" />
            <div className="grid grid-cols-3 gap-y-3 gap-x-5 px-1">
              <Field
                label="Nome do Responsável"
                value={legalRep?.name || patient.legalRepresentative}
                className="col-span-2"
              />
              <Field label="Parentesco / Vínculo" value={legalRep?.relation} />
              <Field label="CPF" value={legalRep?.cpf} />
              <Field
                label="RG / Órgão"
                value={
                  legalRep?.rg
                    ? `${legalRep.rg}${legalRep.issuingBody ? ` / ${legalRep.issuingBody}` : ''}`
                    : undefined
                }
              />
              <Field label="Estado Civil" value={legalRep?.maritalStatus} />
            </div>
          </section>
        )}

        <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-[9px] text-slate-600 leading-relaxed text-justify avoid-break">
          <strong className="uppercase tracking-wider text-slate-800 mr-1.5">
            Declaração de Cadastro (LGPD / CFO):
          </strong>
          Confirmo a veracidade dos dados cadastrais acima e autorizo seu uso exclusivamente para
          prontuário odontológico, comunicação de agendamentos e emissão de documentação clínica e
          fiscal, em conformidade com a Lei nº 13.709/2018 (LGPD).
        </div>
      </div>

      <PrintFooter
        clinic={clinicOverride}
        signatureMode="patient"
        showDentistSignature={showDentistSignature}
        showPatientSignature={showPatientSignature}
        patient={{ name: patient.name, cpf: patient.cpf }}
      />
    </PrintSheet>
  );
};
