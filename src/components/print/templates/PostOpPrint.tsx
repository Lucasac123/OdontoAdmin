import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import { CopiesMode } from './PrescriptionPrint';
import { useClinicProfile } from '../../../hooks/useClinicProfile';
import { stripDuplicateLeadingHeader } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface PostOpPrintProps extends CommonPrintOptions {
  content?: string;
  copiesMode?: CopiesMode;
}

const DEFAULT_POSTOP_ITEMS = [
  {
    title: '1. Alimentação',
    text: 'Líquida e pastosa, fria ou gelada nas primeiras 24 horas (sorvetes, vitaminas, iogurtes, sopas mornas/frias). Evitar alimentos quentes, duros, ácidos ou com sementes.',
  },
  {
    title: '2. Repouso e Postura',
    text: 'Evitar esforço físico, exposição ao sol e fontes de calor por 48 a 72 horas. Nas primeiras noites, dormir com a cabeça discretamente elevada (dois travesseiros).',
  },
  {
    title: '3. Higiene Oral e Cuidados Locais',
    text: 'Não cuspir com força, não usar canudos e não fazer bochechos vigorosos nas primeiras 24 horas para preservar o coágulo. Escovar os demais dentes normalmente e higienizar a área operada com delicadeza conforme orientação.',
  },
  {
    title: '4. Controle de Sangramento',
    text: 'É esperado leve sangramento (saliva rosada) nas primeiras horas. Em caso de sangramento ativo, dobrar uma gaze estéril umedecida em soro fisiológico, posicionar sobre a área e morder firmemente por 30 minutos.',
  },
  {
    title: '5. Compressas para Edema (Inchaço)',
    text: 'Aplicar bolsa de gelo protegida por pano sobre a face (lado operado) nas primeiras 24 horas: ciclos de 20 minutos aplicando e 20 minutos de descanso.',
  },
  {
    title: '6. Medicação e Hábitos',
    text: 'Seguir rigorosamente os horários dos medicamentos prescritos na receita. Não fumar nem ingerir bebidas alcoólicas durante todo o período de cicatrização e uso medicamentoso.',
  },
];

export const PostOpPrint: React.FC<PostOpPrintProps> = ({
  patient,
  content,
  copiesMode = '1via_paciente',
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  showPatientSignature,
  clinicOverride,
}) => {
  const profile = useClinicProfile(clinicOverride);
  const customCleaned = content
    ? stripDuplicateLeadingHeader(content, 'Recomendações Pós-Operatórias')
    : '';

  const emergencyPhone = profile.phone ? ` — Tel.: ${profile.phone}` : '';

  const renderEmergencyBanner = (compact = false) => (
    <div
      className={`border border-rose-300 bg-rose-50/70 rounded-md text-rose-900 leading-relaxed avoid-break ${
        compact ? 'p-2 text-[8px] mt-2' : 'p-3 text-[10px] mt-4'
      }`}
    >
      <strong className="uppercase tracking-wider mr-1">Sinais de Alerta:</strong>
      Em caso de dor intensa que não cede com a medicação, febre persistente, sangramento
      abundante ou dificuldade para abrir a boca/engolir após 72h, entre em contato imediatamente
      com a clínica{emergencyPhone}.
    </div>
  );

  if (copiesMode === '2vias_mesma_folha') {
    const renderColumn = (viaLabel: string, sigMode: 'patient' | 'both', isLast: boolean) => (
      <div
        className={`flex-1 flex flex-col justify-between min-w-0 ${
          isLast ? 'pl-4' : 'pr-4 border-r border-dashed border-slate-400'
        }`}
      >
        <div>
          <PrintHeader
            clinic={clinicOverride}
            compact
            showClinicHeader={showClinicHeader}
            showLogo={showLogo}
            title="Recomendações Pós-Operatórias"
            via={viaLabel}
            patient={{ name: patient.name, dob: patient.dob }}
          />

          {customCleaned ? (
            <div className="text-[9.5px] text-slate-800 leading-[1.45] whitespace-pre-wrap mt-1">
              {customCleaned}
            </div>
          ) : (
            <ul className="space-y-2 text-[9px] text-slate-700 leading-snug mt-1">
              {DEFAULT_POSTOP_ITEMS.map((item) => (
                <li key={item.title}>
                  <strong className="text-slate-900">{item.title}:</strong> {item.text}
                </li>
              ))}
            </ul>
          )}

          {renderEmergencyBanner(true)}
        </div>

        <PrintFooter
          clinic={clinicOverride}
          compact
          signatureMode={sigMode}
          showDentistSignature={showDentistSignature}
          showPatientSignature={showPatientSignature}
          patient={{ name: patient.name, cpf: patient.cpf }}
        />
      </div>
    );

    return (
      <PrintSheet twoUp>
        {renderColumn('VIA DO PACIENTE', 'patient', false)}
        {renderColumn('VIA DA CLÍNICA (CIÊNCIA)', 'both', true)}
      </PrintSheet>
    );
  }

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        showClinicHeader={showClinicHeader}
        showLogo={showLogo}
        title="Recomendações Pós-Operatórias"
        subtitle="Orientações de Cuidado e Recuperação Cirúrgica"
        patient={{ name: patient.name, cpf: patient.cpf, dob: patient.dob }}
      />

      <div className="flex-1 space-y-3 py-1">
        {customCleaned ? (
          <div className="font-serif text-[14px] text-slate-800 leading-[1.75] whitespace-pre-wrap px-1">
            {customCleaned}
          </div>
        ) : (
          <div className="space-y-2.5">
            {DEFAULT_POSTOP_ITEMS.map((item) => (
              <div
                key={item.title}
                className="border border-slate-200 rounded-md px-3.5 py-2.5 bg-slate-50/40 avoid-break"
              >
                <p className="text-xs font-bold text-slate-900 mb-0.5">{item.title}</p>
                <p className="text-[11px] text-slate-700 leading-relaxed text-justify">
                  {item.text}
                </p>
              </div>
            ))}
          </div>
        )}

        {renderEmergencyBanner(false)}
      </div>

      <PrintFooter
        clinic={clinicOverride}
        signatureMode="both"
        showDentistSignature={showDentistSignature}
        showPatientSignature={showPatientSignature}
        patient={{ name: patient.name, cpf: patient.cpf }}
        patientLabelOverride="Ciência do Paciente / Responsável"
      />
    </PrintSheet>
  );
};
