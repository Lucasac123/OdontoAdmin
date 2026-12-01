import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import {
  formatDateBR,
  stripDuplicateLeadingHeader,
} from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface StructuredAtestadoFields {
  date?: string;
  startTime?: string;
  endTime?: string;
  restDays?: string;
  purpose?: 'trabalho' | 'escola' | 'geral';
  cid?: string;
  authorizeCid?: boolean;
  companionName?: string;
  companionCpf?: string;
}

export interface CertificatePrintProps extends CommonPrintOptions {
  kind: 'certificate' | 'attendance';
  content?: string;
  structured?: StructuredAtestadoFields;
}

export const CertificatePrint: React.FC<CertificatePrintProps> = ({
  patient,
  kind,
  content,
  structured,
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  clinicOverride,
}) => {
  const isAttendance = kind === 'attendance';
  const title = isAttendance ? 'Declaração de Comparecimento' : 'Atestado Odontológico';
  const subtitle = isAttendance
    ? 'Comprovante de Presença em Atendimento Clínico'
    : 'Documento Odontológico Oficial — Lei Federal nº 5.081/1966 (CFO)';

  const rawCleaned = content ? stripDuplicateLeadingHeader(content, title) : '';

  const dateStr = structured?.date ? formatDateBR(structured.date) : formatDateBR(new Date());
  const startTime = structured?.startTime?.trim() || '___:___';
  const endTime = structured?.endTime?.trim() || '___:___';
  const restDays = structured?.restDays?.trim() || '_______';
  const cidValue = structured?.cid?.trim();
  const showCidBlock =
    !isAttendance &&
    (structured?.authorizeCid !== false || Boolean(cidValue) || Boolean(content));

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
        }}
      />

      <div className="flex-1 flex flex-col justify-between py-6 px-2">
        <div className="space-y-6">
          {!isAttendance && !rawCleaned && (
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2">
              <span className="font-bold uppercase tracking-wider text-[9px] text-slate-500">
                Finalidade:
              </span>
              <span>
                {structured?.purpose === 'trabalho' ? '[ X ]' : '[   ]'} Justificativa Trabalhista
              </span>
              <span>
                {structured?.purpose === 'escola' ? '[ X ]' : '[   ]'} Atividades Escolares / Acadêmicas
              </span>
            </div>
          )}

          {rawCleaned ? (
            <div className="font-serif text-[15.5px] leading-[1.9] text-slate-900 text-justify whitespace-pre-wrap">
              {rawCleaned}
            </div>
          ) : isAttendance ? (
            <div className="font-serif text-[15.5px] leading-[1.95] text-slate-900 text-justify space-y-5">
              <p className="indent-8">
                Declaro para os devidos fins que o(a) paciente{' '}
                <strong className="font-semibold">{patient.name}</strong>, portador(a) do CPF nº{' '}
                <strong className="font-semibold">{patient.cpf || '_________________'}</strong>
                {patient.rg ? `, RG nº ${patient.rg}` : ''}, compareceu a este consultório /
                clínica odontológica no dia <strong>{dateStr}</strong>, no período das{' '}
                <strong>{startTime}</strong> às <strong>{endTime}</strong> horas, para realização de
                atendimento odontológico.
              </p>

              {structured?.companionName && (
                <p className="indent-8">
                  Declaro ainda que o(a) paciente esteve acompanhado(a) pelo(a) Sr.(a){' '}
                  <strong>{structured.companionName}</strong>
                  {structured.companionCpf ? `, CPF nº ${structured.companionCpf}` : ''}, durante o
                  mesmo período.
                </p>
              )}

              <p className="text-xs font-sans text-slate-600 bg-slate-50 border border-slate-200 rounded-md p-3">
                Esta declaração atesta exclusivamente o comparecimento ao atendimento no horário
                mencionado, não implicando necessidade de afastamento de atividades habituais.
              </p>
            </div>
          ) : (
            <div className="font-serif text-[15.5px] leading-[1.95] text-slate-900 text-justify space-y-5">
              <p className="indent-8">
                Atesto para os devidos fins que o(a) paciente{' '}
                <strong className="font-semibold">{patient.name}</strong>, portador(a) do CPF nº{' '}
                <strong className="font-semibold">{patient.cpf || '_________________'}</strong>
                {patient.rg ? `, RG nº ${patient.rg}` : ''}, esteve sob meus cuidados
                profissionais no dia <strong>{dateStr}</strong>, no período das{' '}
                <strong>{startTime}</strong> às <strong>{endTime}</strong> horas, necessitando de{' '}
                <strong>{restDays}</strong> dia(s) de afastamento / repouso de suas atividades
                habituais para recuperação de sua saúde bucal.
              </p>
            </div>
          )}

          {/* Bloco ético de autorização expressa de CID-10 (Código de Ética Odontológica - CFO) */}
          {showCidBlock && (
            <div className="mt-8 border border-slate-300 rounded-md p-4 bg-slate-50/70 avoid-break space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-[8.5px] font-bold uppercase tracking-widest text-slate-500 block">
                    Diagnóstico / Classificação Internacional de Doenças (Opcional)
                  </span>
                  <p className="text-sm font-mono font-bold text-slate-900 mt-0.5">
                    CID-10: {cidValue || '___________'}
                  </p>
                </div>
                <span className="text-[8px] font-semibold uppercase tracking-wider text-slate-500 border border-slate-300 rounded px-2 py-0.5 bg-white">
                  Sigilo Profissional (CFO)
                </span>
              </div>

              <p className="text-[9.5px] text-slate-600 leading-relaxed">
                Em respeito ao sigilo profissional (Código de Ética Odontológica), a indicação do
                CID-10 acima somente tem validade mediante autorização expressa do(a) paciente:
              </p>

              <div className="pt-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-[9.5px] text-slate-700">
                <span>
                  [ {cidValue && structured?.authorizeCid ? 'X' : ' '} ] Autorizo a inclusão do
                  CID-10 neste atestado.
                </span>
                <div className="w-64 text-center">
                  <div className="border-t border-slate-400 pt-1 text-[8.5px] uppercase tracking-wider text-slate-500">
                    Assinatura / Rubrica do Paciente (Autorização CID)
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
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
