import React from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import { formatCroDisplay, formatDateLongBR } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface ClinicalReportPrintProps {
  clinicName?: string;
  patientName: string;
  dentistName?: string;
  cro?: string;
  modality?: string;
  reportContent: string;
  imageUrl?: string;
  date?: string;
  clinicOverride?: Partial<ClinicProfile>;
}

export const ClinicalReportPrint: React.FC<ClinicalReportPrintProps> = ({
  clinicName,
  patientName,
  dentistName,
  cro,
  modality = 'Clínica Geral',
  reportContent,
  imageUrl,
  date,
  clinicOverride,
}) => {
  const mergedClinic: Partial<ClinicProfile> = {
    ...clinicOverride,
    ...(clinicName ? { clinicName } : {}),
    ...(dentistName ? { dentistName } : {}),
    ...(cro ? { cro } : {}),
  };

  const formattedDate = date || formatDateLongBR();
  const croFormatted = formatCroDisplay(cro);

  return (
    <PrintSheet>
      <PrintHeader
        clinic={mergedClinic}
        title="Laudo e Parecer Clínico Odontológico"
        subtitle="Documentação Diagnóstica & Conduta Clínica"
        patient={{ name: patientName || 'Paciente em Avaliação' }}
        meta={[
          { label: 'Modalidade / Exame', value: modality },
          { label: 'Data do Parecer', value: formattedDate },
          ...(dentistName
            ? [
                {
                  label: 'Responsável Técnico',
                  value: croFormatted ? `${dentistName} (${croFormatted})` : dentistName,
                },
              ]
            : []),
        ]}
      />

      <div className="flex-1 space-y-5 py-2">
        {imageUrl && (
          <div className="border border-slate-200 rounded-md p-3 bg-slate-50 text-center avoid-break">
            <img
              src={imageUrl}
              alt="Imagem Diagnóstica"
              className="max-h-[75mm] max-w-full mx-auto object-contain rounded"
            />
          </div>
        )}

        <section>
          <h4 className="text-[10px] font-black uppercase tracking-widest text-slate-800 border-b-[1.5px] border-slate-800 pb-1.5 mb-3">
            Achados Clínicos, Diagnóstico &amp; Conduta Recomendada
          </h4>
          <div className="markdown-body text-slate-900 text-[12.5px] leading-relaxed">
            <Markdown remarkPlugins={[remarkGfm]}>{reportContent}</Markdown>
          </div>
        </section>
      </div>

      <PrintFooter
        clinic={mergedClinic}
        dentist={{
          name: dentistName || mergedClinic.dentistName || 'Cirurgião-Dentista',
          cro: cro || mergedClinic.cro,
        }}
        date={formattedDate}
        signatureMode="dentist"
        footnote="Documento técnico emitido para apoio diagnóstico e arquivo no prontuário odontológico do paciente."
      />
    </PrintSheet>
  );
};
