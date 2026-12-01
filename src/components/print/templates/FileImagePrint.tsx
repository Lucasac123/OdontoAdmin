import React from 'react';
import { Patient } from '../../../types';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import { formatDateTimeBR } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface FileImagePrintProps {
  patient: Patient;
  fileName: string;
  fileType: string;
  imageUrl: string;
  uploadedAt?: string;
  clinicOverride?: Partial<ClinicProfile>;
}

const FILE_TYPE_LABELS: Record<string, string> = {
  xray: 'Radiografia Odontológica',
  tomography: 'Tomografia Computadorizada',
  extraoral: 'Fotografia Extraoral',
  intraoral: 'Fotografia Intraoral',
  consent: 'Documento / Termo Digitalizado',
  other: 'Registro de Imagem Clínica',
};

export const FileImagePrint: React.FC<FileImagePrintProps> = ({
  patient,
  fileName,
  fileType,
  imageUrl,
  uploadedAt,
  clinicOverride,
}) => {
  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        title={FILE_TYPE_LABELS[fileType] || 'Registro de Imagem do Paciente'}
        subtitle={fileName}
        patient={{ name: patient.name, cpf: patient.cpf, dob: patient.dob }}
        meta={
          uploadedAt
            ? [{ label: 'Data do Registro', value: formatDateTimeBR(uploadedAt) }]
            : undefined
        }
      />

      <div className="flex-1 flex items-center justify-center py-3 avoid-break">
        <div className="border border-slate-200 rounded-md p-2 bg-white w-full text-center">
          <img
            src={imageUrl}
            alt={fileName}
            referrerPolicy="no-referrer"
            className="max-h-[190mm] max-w-full mx-auto object-contain"
          />
        </div>
      </div>

      <PrintFooter
        clinic={clinicOverride}
        signatureMode="dentist"
        patient={{ name: patient.name, cpf: patient.cpf }}
      />
    </PrintSheet>
  );
};
