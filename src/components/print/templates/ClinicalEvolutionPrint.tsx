import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import { cleanDentistName, formatDateBR } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface ClinicalEvolutionPrintProps extends CommonPrintOptions {
  evolutions: any[];
}

export const ClinicalEvolutionPrint: React.FC<ClinicalEvolutionPrintProps> = ({
  patient,
  evolutions,
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  showPatientSignature,
  clinicOverride,
}) => {
  const formatStatus = (status?: string) => {
    const s = (status || '').toLowerCase();
    if (s === 'realizado' || s === 'completed') {
      return {
        label: 'Realizado',
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    }
    if (s === 'não_realizado' || s === 'nao_realizado' || s === 'pending') {
      return {
        label: 'Planejado',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    }
    return {
      label: status ? status.replace(/_/g, ' ') : 'Registrado',
      cls: 'bg-slate-50 text-slate-700 border-slate-200',
    };
  };

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        showClinicHeader={showClinicHeader}
        showLogo={showLogo}
        title="Evolução Clínica e Procedimentos"
        subtitle="Registro Cronológico de Atendimentos (Prontuário CFO)"
        patient={{
          name: patient.name,
          cpf: patient.cpf,
          dob: patient.dob,
        }}
      />

      <div className="flex-1">
        <table className="w-full text-left text-[11px] border-collapse">
          <thead>
            <tr className="border-b-[1.5px] border-slate-800 bg-slate-50 text-[8.5px] uppercase tracking-widest text-slate-600">
              <th className="py-2 px-2 font-bold w-[74px]">Data</th>
              <th className="py-2 px-2 font-bold w-[62px]">Região</th>
              <th className="py-2 px-2 font-bold w-[125px]">Procedimento</th>
              <th className="py-2 px-2 font-bold">Notas Clínicas / Evolução</th>
              <th className="py-2 px-2 font-bold w-[72px] text-right">Status</th>
            </tr>
          </thead>
          <tbody>
            {evolutions.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center italic text-slate-400 text-xs">
                  Nenhum registro de evolução clínica encontrado.
                </td>
              </tr>
            ) : (
              evolutions.map((evo, idx) => {
                const dateLabel = formatDateBR(evo.executionDate || evo.createdAt);
                const statusInfo = formatStatus(evo.status);
                const author = evo.authorName ? cleanDentistName(evo.authorName) : '';
                return (
                  <tr
                    key={`${evo.id || 'evo'}-${idx}`}
                    className="border-b border-slate-200 avoid-break"
                  >
                    <td className="py-2.5 px-2 align-top font-mono text-[9.5px] text-slate-600 whitespace-nowrap">
                      {dateLabel}
                    </td>
                    <td className="py-2.5 px-2 align-top font-mono text-[10px] text-slate-700">
                      {evo.tooth || '—'}
                    </td>
                    <td className="py-2.5 px-2 align-top font-semibold text-slate-900">
                      {evo.procedure || 'Consulta / Avaliação'}
                      {author && (
                        <span className="block text-[8.5px] font-normal text-slate-500 mt-0.5">
                          {author}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 align-top text-slate-700 text-justify leading-relaxed whitespace-pre-wrap">
                      {evo.content || '—'}
                    </td>
                    <td className="py-2.5 px-2 align-top text-right">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider border whitespace-nowrap ${statusInfo.cls}`}
                      >
                        {statusInfo.label}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <PrintFooter
        clinic={clinicOverride}
        signatureMode="dentist"
        showDentistSignature={showDentistSignature}
        showPatientSignature={showPatientSignature}
        patient={{ name: patient.name, cpf: patient.cpf }}
      />
    </PrintSheet>
  );
};
