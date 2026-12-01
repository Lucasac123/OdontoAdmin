import React from 'react';
import { LabJob, LabPartner, Patient } from '../../../types';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';
import { formatLabDateBR } from '../../../utils/labUtils';

export interface LabOrderPrintProps {
  job: LabJob;
  patient?: Partial<Patient> | null;
  labPartner?: LabPartner | null;
  clinicOverride?: Partial<ClinicProfile>;
}

export const LabOrderPrint: React.FC<LabOrderPrintProps> = ({
  job,
  patient,
  labPartner,
  clinicOverride,
}) => {
  const deliveryLabel =
    job.deliveryMethod === 'digital'
      ? 'Escaneamento Digital (STL)'
      : 'Moldagem Física';

  const labPhone = job.labPhone || labPartner?.phone || '—';
  const technician = labPartner?.technicianName;

  const metaItems: Array<{ label: string; value: string }> = [
    { label: 'Laboratório', value: job.labName || '—' },
    ...(technician ? [{ label: 'Protético', value: technician }] : []),
    { label: 'Telefone Lab.', value: labPhone },
    { label: 'Data de Envio', value: formatLabDateBR(job.sendDate) },
    { label: 'Previsão de Retorno', value: formatLabDateBR(job.expectedDate) },
    { label: 'Status Atual', value: job.status },
  ];

  const technicalFields: Array<{ label: string; value: string }> = [
    { label: 'Descrição do Trabalho / Prótese', value: job.prosthesisType || '—' },
    { label: 'Categoria', value: job.category || 'Não especificada' },
    { label: 'Dente(s) / Região', value: job.teeth || 'Não especificado' },
    { label: 'Material', value: job.material || 'Não especificado' },
    { label: 'Cor (Escala)', value: job.shade || 'Não especificada' },
    { label: 'Cor do Substrato / Remanescente', value: job.substrateShade || 'Não especificada' },
    { label: 'Modalidade de Envio', value: deliveryLabel },
    { label: 'Etapa / Prova Solicitada', value: job.trialStage || 'Definitivo / Padrão' },
  ];

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        title="Ordem de Serviço — Laboratório de Prótese"
        subtitle={`${deliveryLabel} · Status: ${job.status}`}
        patient={{
          name: patient?.name || job.patientName,
          cpf: patient?.cpf,
          dob: patient?.dob,
          phone: patient?.phone || job.patientPhone,
          sex: patient?.sex,
        }}
        meta={metaItems}
      />

      <div className="flex-1 space-y-5 py-1">
        {/* Ficha Técnica Estruturada */}
        <section className="avoid-break">
          <h3 className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2">
            Especificações Técnicas do Trabalho
          </h3>
          <div className="grid grid-cols-2 border border-slate-300 rounded-md overflow-hidden">
            {technicalFields.map((field, index) => (
              <div
                key={field.label}
                className={`px-3.5 py-2.5 border-slate-200 ${
                  index % 2 === 0 ? 'border-r' : ''
                } ${index < technicalFields.length - 2 ? 'border-b' : ''} ${
                  index === 0 ? 'bg-slate-50/70' : ''
                }`}
              >
                <span className="block text-[8px] font-bold uppercase tracking-widest text-slate-400">
                  {field.label}
                </span>
                <span className="block text-xs font-semibold text-slate-900 mt-0.5">
                  {field.value}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Instruções e Observações Clínicas */}
        <section className="avoid-break">
          <h3 className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2">
            Instruções e Observações Clínicas
          </h3>
          <div className="border border-slate-300 rounded-md p-3.5 bg-slate-50/40 min-h-[110px]">
            {job.notes ? (
              <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                {job.notes}
              </p>
            ) : (
              <div className="space-y-5 pt-2">
                <div className="border-b border-dashed border-slate-300 h-4" />
                <div className="border-b border-dashed border-slate-300 h-4" />
                <div className="border-b border-dashed border-slate-300 h-4" />
              </div>
            )}
          </div>
        </section>

        {/* Checklist de Conferência de Envio e Recebimento */}
        <section className="avoid-break border border-slate-300 rounded-md p-3.5 bg-white">
          <h3 className="text-[9.5px] font-bold uppercase tracking-widest text-slate-600 mb-2.5">
            Conferência de Envio e Recebimento
          </h3>
          <div className="grid grid-cols-2 gap-y-2 gap-x-6 text-[11px] text-slate-700">
            <label className="flex items-center gap-2">
              <span className="inline-block w-3.5 h-3.5 border border-slate-500 rounded-[2px]" />
              <span>Modelo / Escaneamento STL</span>
            </label>
            <label className="flex items-center gap-2">
              <span className="inline-block w-3.5 h-3.5 border border-slate-500 rounded-[2px]" />
              <span>Antagonista</span>
            </label>
            <label className="flex items-center gap-2">
              <span className="inline-block w-3.5 h-3.5 border border-slate-500 rounded-[2px]" />
              <span>Registro oclusal / Mordida</span>
            </label>
            <label className="flex items-center gap-2">
              <span className="inline-block w-3.5 h-3.5 border border-slate-500 rounded-[2px]" />
              <span>Foto de cor / Mapa cromático</span>
            </label>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-200 flex flex-wrap justify-between gap-4 text-[10px] text-slate-600">
            <span>Recebido no laboratório por: ______________________________</span>
            <span>Data: ____/____/________</span>
          </div>
        </section>
      </div>

      <PrintFooter
        clinic={clinicOverride}
        signatureMode="dentist"
        showPatientSignature={false}
        patient={{ name: patient?.name || job.patientName, cpf: patient?.cpf }}
        footnote="Ordem de Serviço emitida para controle técnico e rastreabilidade entre consultório e laboratório."
      />
    </PrintSheet>
  );
};
