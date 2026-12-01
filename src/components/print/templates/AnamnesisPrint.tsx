import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

const SYSTEMIC_CONDITIONS: Array<[string, string]> = [
  ['hypertension', 'Hipertensão Arterial'],
  ['diabetes', 'Diabetes Mellitus'],
  ['cardiacIssues', 'Cardiopatias / Risco Endocardite'],
  ['bleedingDisorders', 'Distúrbios Hemorrágicos'],
  ['anticoagulantUse', 'Uso de Anticoagulantes / Antiagregantes'],
  ['anesthesiaReaction', 'Reação Adversa a Anestésico Local'],
  ['pregnancy', 'Gravidez / Gestante / Lactante'],
  ['asthma', 'Asma / Bronquite / Doença Respiratória'],
  ['hepatitis', 'Hepatite / Doença Hepática'],
  ['hiv', 'HIV / Imunossupressão'],
  ['rheumaticFever', 'Febre Reumática'],
  ['smoker', 'Tabagismo'],
  ['alcohol', 'Etilismo'],
];

export const AnamnesisPrint: React.FC<CommonPrintOptions> = ({
  patient,
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  showPatientSignature,
  clinicOverride,
}) => {
  let fd: Record<string, any> = {};
  let hasSavedAnamnesis = false;
  if (patient.anamnesis) {
    try {
      fd = JSON.parse(patient.anamnesis);
      hasSavedAnamnesis = Object.keys(fd).length > 0;
    } catch {
      fd = {};
    }
  }

  const allergiesText = fd.allergies || patient.allergies || '';
  const asaScore = patient.asaScore || fd.asaScore || 'ASA I';
  const bloodPressure = fd.bloodPressure || '';

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        showClinicHeader={showClinicHeader}
        showLogo={showLogo}
        title="Ficha de Anamnese Odontológica"
        subtitle="Histórico de Saúde e Avaliação Sistêmica — Padrão CFO"
        patient={{
          name: patient.name,
          cpf: patient.cpf,
          dob: patient.dob,
          phone: patient.phone,
        }}
      />

      <div className="flex-1 space-y-4">
        {/* Alerta Clínico: ASA + PA + Alergias */}
        <div className="grid grid-cols-3 gap-2.5 avoid-break">
          <div className="border border-slate-300 rounded-md px-3 py-2 bg-slate-50">
            <span className="text-[7.5px] font-bold uppercase tracking-widest text-slate-500 block">
              Classificação de Risco
            </span>
            <span className="text-xs font-black text-slate-900">{asaScore}</span>
          </div>
          <div className="border border-slate-300 rounded-md px-3 py-2 bg-slate-50">
            <span className="text-[7.5px] font-bold uppercase tracking-widest text-slate-500 block">
              Pressão Arterial (PA)
            </span>
            <span className="text-xs font-bold text-slate-900">
              {bloodPressure || '___ / ___ mmHg'}
            </span>
          </div>
          <div
            className={`border rounded-md px-3 py-2 ${
              allergiesText
                ? 'border-rose-400 bg-rose-50/70'
                : 'border-slate-300 bg-slate-50'
            }`}
          >
            <span
              className={`text-[7.5px] font-bold uppercase tracking-widest block ${
                allergiesText ? 'text-rose-700' : 'text-slate-500'
              }`}
            >
              Alerta de Alergias
            </span>
            <span
              className={`text-xs font-bold ${
                allergiesText ? 'text-rose-900' : 'text-slate-600'
              }`}
            >
              {allergiesText || 'Nenhuma referida'}
            </span>
          </div>
        </div>

        {/* I. Queixas e Histórico */}
        <section className="avoid-break">
          <h3 className="text-[10.5px] font-black tracking-widest text-slate-900 uppercase border-b-[1.5px] border-slate-800 pb-1 mb-2.5 flex items-center gap-2">
            <span className="w-4 h-4 bg-slate-800 text-white rounded-full inline-flex items-center justify-center text-[9px]">
              1
            </span>
            Queixas e Histórico Clínico
          </h3>
          <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 px-1 text-[10.5px]">
            <div className="border-b border-slate-200 pb-1.5">
              <span className="text-[8px] font-bold uppercase tracking-widest text-slate-400 block mb-0.5">
                Queixa Principal / Motivo da Consulta
              </span>
              <p className="text-slate-800 leading-snug">
                {fd.mainComplaint || '________________________________________'}
              </p>
            </div>
            <div className="border-b border-slate-200 pb-1.5">
              <span className="text-[8px] font-bold uppercase tracking-widest text-slate-400 block mb-0.5">
                Histórico Médico Pregresso / Cirurgias
              </span>
              <p className="text-slate-800 leading-snug">
                {fd.medicalHistory || '________________________________________'}
              </p>
            </div>
            <div className="border-b border-slate-200 pb-1.5">
              <span className="text-[8px] font-bold uppercase tracking-widest text-slate-400 block mb-0.5">
                Alergias a Medicamentos ou Materiais
              </span>
              <p className="text-slate-800 leading-snug">
                {allergiesText || '________________________________________'}
              </p>
            </div>
            <div className="border-b border-slate-200 pb-1.5">
              <span className="text-[8px] font-bold uppercase tracking-widest text-slate-400 block mb-0.5">
                Medicamentos em Uso Contínuo
              </span>
              <p className="text-slate-800 leading-snug">
                {fd.medications || '________________________________________'}
              </p>
            </div>
          </div>
        </section>

        {/* II. Questionário de Saúde Sistêmica */}
        <section className="avoid-break">
          <h3 className="text-[10.5px] font-black tracking-widest text-slate-900 uppercase border-b-[1.5px] border-slate-800 pb-1 mb-2.5 flex items-center gap-2">
            <span className="w-4 h-4 bg-slate-800 text-white rounded-full inline-flex items-center justify-center text-[9px]">
              2
            </span>
            Questionário de Saúde Sistêmica
          </h3>
          <div className="grid grid-cols-2 gap-x-7 gap-y-1 px-1 text-[10px]">
            {SYSTEMIC_CONDITIONS.map(([key, label]) => {
              const isYes = Boolean(fd[key]);
              const isBlankForm = !hasSavedAnamnesis;
              return (
                <div
                  key={key}
                  className="flex justify-between items-center border-b border-dashed border-slate-200 py-1"
                >
                  <span className="font-medium text-slate-700 pr-2">{label}</span>
                  <span className="font-mono text-[9.5px] shrink-0 whitespace-nowrap">
                    {isBlankForm ? (
                      <span className="text-slate-600">[ &nbsp; ] SIM &nbsp; [ &nbsp; ] NÃO</span>
                    ) : isYes ? (
                      <span>
                        <strong className="text-rose-700 font-black">[ X ] SIM</strong>
                        <span className="text-slate-400 ml-2">[ &nbsp; ] NÃO</span>
                      </span>
                    ) : (
                      <span>
                        <span className="text-slate-400 mr-2">[ &nbsp; ] SIM</span>
                        <strong className="text-slate-800 font-bold">[ X ] NÃO</strong>
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* III. Observações Clínicas */}
        <section className="avoid-break">
          <h3 className="text-[10.5px] font-black tracking-widest text-slate-900 uppercase border-b-[1.5px] border-slate-800 pb-1 mb-2 flex items-center gap-2">
            <span className="w-4 h-4 bg-slate-800 text-white rounded-full inline-flex items-center justify-center text-[9px]">
              3
            </span>
            Observações Clínicas Gerais
          </h3>
          <div className="border border-slate-200 rounded-md px-3 py-2 min-h-[38px] text-[10.5px] text-slate-800 leading-snug">
            {fd.notes || (
              <span className="italic text-slate-400">Sem observações adicionais registradas.</span>
            )}
          </div>
        </section>

        {/* IV. Declaração de Veracidade */}
        <section className="bg-slate-50 p-3 border-l-[3px] border-slate-800 border-y border-r border-slate-200 rounded-r-md avoid-break">
          <p className="text-[8.5px] font-black uppercase text-slate-900 tracking-widest mb-1">
            Declaração de Veracidade
          </p>
          <p className="text-[9.5px] text-slate-700 leading-relaxed text-justify">
            Declaro, sob as penas da lei, que as informações prestadas nesta ficha de anamnese são
            a mais estrita expressão da verdade, não tendo omitido qualquer dado relativo ao meu
            estado de saúde, alergias ou medicações em uso. Comprometo-me a comunicar ao
            cirurgião-dentista qualquer alteração relevante durante todo o tratamento.
          </p>
        </section>
      </div>

      <PrintFooter
        clinic={clinicOverride}
        signatureMode="both"
        showDentistSignature={showDentistSignature}
        showPatientSignature={showPatientSignature}
        patient={{ name: patient.name, cpf: patient.cpf }}
      />
    </PrintSheet>
  );
};
