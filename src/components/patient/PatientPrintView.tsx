import React from 'react';
import { Patient, DocumentTemplate } from '../../types';
import { ClinicProfile } from '../../hooks/useClinicProfile';
import { PersonalInfoPrint } from '../print/templates/PersonalInfoPrint';
import { AnamnesisPrint } from '../print/templates/AnamnesisPrint';
import { OdontogramPrint } from '../print/templates/OdontogramPrint';
import { PeriogramPrint } from '../print/templates/PeriogramPrint';
import { ClinicalEvolutionPrint } from '../print/templates/ClinicalEvolutionPrint';
import { TreatmentPlanPrint } from '../print/templates/TreatmentPlanPrint';
import { FinancialExtractPrint } from '../print/templates/FinancialExtractPrint';
import {
  CopiesMode,
  PrescriptionCategory,
  PrescriptionPrint,
} from '../print/templates/PrescriptionPrint';
import {
  CertificatePrint,
  StructuredAtestadoFields,
} from '../print/templates/CertificatePrint';
import { PostOpPrint } from '../print/templates/PostOpPrint';
import { ConsentTermPrint } from '../print/templates/ConsentTermPrint';
import { ReferralAndExamPrint } from '../print/templates/ReferralAndExamPrint';

export type { CopiesMode, PrescriptionCategory };

export interface PatientPrintViewProps {
  patient: Patient;
  selectedSections: string[];
  selectedTemplates: DocumentTemplate[];
  evolutions: any[];
  payments: any[];
  customDocument?: {
    title: string;
    content: string;
    type: string;
    numCopies?: number;
  };
  showDentistSignature?: boolean;
  showPatientSignature?: boolean;
  showClinicHeader?: boolean;
  showLogo?: boolean;
  copiesMode?: CopiesMode;
  prescriptionCategory?: PrescriptionCategory;
  selectedProposalId?: string;
  selectedPeriogramId?: string;
  atestadoFields?: StructuredAtestadoFields;
  clinicOverride?: Partial<ClinicProfile>;
}

export const PatientPrintView: React.FC<PatientPrintViewProps> = ({
  patient,
  selectedSections,
  selectedTemplates,
  evolutions,
  payments,
  customDocument,
  showDentistSignature,
  showPatientSignature,
  showClinicHeader = true,
  showLogo = true,
  copiesMode = '1via_paciente',
  prescriptionCategory = 'auto',
  selectedProposalId,
  selectedPeriogramId,
  atestadoFields,
  clinicOverride,
}) => {
  if (selectedSections.length === 0 && selectedTemplates.length === 0 && !customDocument) {
    return null;
  }

  const commonProps = {
    patient,
    showClinicHeader,
    showLogo,
    showDentistSignature,
    showPatientSignature,
    clinicOverride,
  };

  const renderSavedTemplate = (template: DocumentTemplate, idx: number) => {
    const todayStr = new Date().toLocaleDateString('pt-BR');
    const content = template.content
      .replace(/\[Nome do Paciente\]/g, patient.name)
      .replace(/\[CPF\]/g, patient.cpf || '_______')
      .replace(/\[Data\]/g, todayStr);

    const key = `tpl-${template.id || idx}-${idx}`;
    const type = template.type;

    if (type === 'prescription') {
      return (
        <PrescriptionPrint
          key={key}
          {...commonProps}
          title={template.title}
          content={content}
          copiesMode={copiesMode}
          prescriptionCategory={prescriptionCategory}
        />
      );
    }
    if (type === 'certificate' || type === 'attendance') {
      return (
        <CertificatePrint
          key={key}
          {...commonProps}
          kind={type}
          content={content}
          structured={atestadoFields}
        />
      );
    }
    if (type === 'postop') {
      return (
        <PostOpPrint key={key} {...commonProps} content={content} copiesMode={copiesMode} />
      );
    }
    if (type === 'tcle' || type === 'image-release') {
      return (
        <ConsentTermPrint
          key={key}
          {...commonProps}
          title={template.title || 'Termo de Consentimento'}
          content={content}
        />
      );
    }
    if (type === 'referral' || type === 'exame' || type === 'laudo') {
      return (
        <ReferralAndExamPrint
          key={key}
          {...commonProps}
          kind={type}
          title={template.title || 'Documento Odontológico'}
          content={content}
        />
      );
    }

    return (
      <ConsentTermPrint
        key={key}
        {...commonProps}
        title={template.title || 'Documento'}
        subtitle="Documento Clínico"
        content={content}
      />
    );
  };

  const renderCustomDocument = () => {
    if (!customDocument) return null;
    const { title, content, type } = customDocument;

    if (type === 'prescription') {
      return (
        <PrescriptionPrint
          key="custom-rx"
          {...commonProps}
          title={title}
          content={content}
          copiesMode={copiesMode}
          prescriptionCategory={prescriptionCategory}
        />
      );
    }
    if (type === 'certificate' || type === 'attendance') {
      return (
        <CertificatePrint
          key="custom-cert"
          {...commonProps}
          kind={type}
          content={content}
          structured={atestadoFields}
        />
      );
    }
    if (type === 'postop') {
      return (
        <PostOpPrint
          key="custom-postop"
          {...commonProps}
          content={content}
          copiesMode={copiesMode}
        />
      );
    }
    if (type === 'tcle' || type === 'image-release') {
      return (
        <ConsentTermPrint
          key="custom-tcle"
          {...commonProps}
          title={title}
          content={content}
        />
      );
    }
    if (type === 'referral' || type === 'exame' || type === 'laudo') {
      return (
        <ReferralAndExamPrint
          key="custom-ref"
          {...commonProps}
          kind={type}
          title={title}
          content={content}
        />
      );
    }

    return (
      <ReferralAndExamPrint
        key="custom-fallback"
        {...commonProps}
        kind="laudo"
        title={title || 'Documento Odontológico'}
        content={content}
      />
    );
  };

  return (
    <div className="unified-print-only w-full">
      {selectedSections.includes('personal') && <PersonalInfoPrint {...commonProps} />}
      {selectedSections.includes('anamnesis') && <AnamnesisPrint {...commonProps} />}
      {selectedSections.includes('odontogram') && <OdontogramPrint {...commonProps} />}
      {selectedSections.includes('periogram') && (
        <PeriogramPrint {...commonProps} selectedPeriogramId={selectedPeriogramId} />
      )}
      {selectedSections.includes('evolution') && (
        <ClinicalEvolutionPrint {...commonProps} evolutions={evolutions} />
      )}
      {selectedSections.includes('treatment') && (
        <TreatmentPlanPrint {...commonProps} selectedProposalId={selectedProposalId} />
      )}
      {selectedSections.includes('payments') && (
        <FinancialExtractPrint {...commonProps} payments={payments} />
      )}
      {selectedSections.includes('atestado') && (
        <CertificatePrint {...commonProps} kind="certificate" structured={atestadoFields} />
      )}
      {selectedSections.includes('comparecimento') && (
        <CertificatePrint {...commonProps} kind="attendance" structured={atestadoFields} />
      )}
      {selectedSections.includes('recomendacoes') && (
        <PostOpPrint {...commonProps} copiesMode={copiesMode} />
      )}
      {selectedTemplates.map((template, idx) => renderSavedTemplate(template, idx))}
      {customDocument && renderCustomDocument()}
    </div>
  );
};
