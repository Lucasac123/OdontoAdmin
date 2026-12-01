import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import { stripDuplicateLeadingHeader } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export type CopiesMode =
  | '1via_paciente'
  | '1via_farmacia'
  | '2vias_separadas'
  | '2vias_mesma_folha';

export type PrescriptionCategory =
  | 'auto'
  | 'simples'
  | 'antimicrobiano'
  | 'controle_especial';

export interface PrescriptionPrintProps extends CommonPrintOptions {
  title?: string;
  content: string;
  copiesMode?: CopiesMode;
  prescriptionCategory?: PrescriptionCategory;
}

const CONTROLLED_KEYWORDS = [
  'diazepam',
  'midazolam',
  'tramadol',
  'codeina',
  'codeína',
  'tylex',
  'paco',
  'alprazolam',
  'clonazepam',
  'lorazepam',
  'bromazepam',
  'amitriptilina',
  'carbamazepina',
  'pregabalina',
  'gabapentina',
];

const ANTIMICROBIAL_KEYWORDS = [
  'amoxicilina',
  'clavulanato',
  'azitromicina',
  'clindamicina',
  'metronidazol',
  'cefalexina',
  'ceftriaxona',
  'ciprofloxacino',
  'levofloxacino',
  'claritromicina',
  'doxiciclina',
  'eritromicina',
  'penicilina',
];

export function detectPrescriptionCategory(
  text: string
): 'simples' | 'antimicrobiano' | 'controle_especial' {
  const lower = (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (CONTROLLED_KEYWORDS.some((kw) => lower.includes(kw.normalize('NFD').replace(/[\u0300-\u036f]/g, '')))) {
    return 'controle_especial';
  }
  if (ANTIMICROBIAL_KEYWORDS.some((kw) => lower.includes(kw))) {
    return 'antimicrobiano';
  }
  return 'simples';
}

const BuyerSupplierBoxes: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const textCls = compact ? 'text-[7.5px] leading-[1.35]' : 'text-[8.5px] leading-[1.45]';
  const titleCls = compact
    ? 'text-[7.5px] font-black uppercase tracking-wider bg-slate-100 border-b border-slate-400 px-2 py-0.5 text-slate-900'
    : 'text-[8px] font-black uppercase tracking-wider bg-slate-100 border-b border-slate-400 px-2.5 py-1 text-slate-900';

  return (
    <div className="grid grid-cols-2 gap-2.5 mt-3 avoid-break">
      {/* Identificação do Comprador */}
      <div className="border border-slate-400 rounded-sm overflow-hidden">
        <div className={titleCls}>Identificação do Comprador</div>
        <div className={`p-2 space-y-1 text-slate-700 ${textCls}`}>
          <p>Nome: ________________________________________</p>
          <p>RG: _____________________ Órg. Emissor / UF: ________</p>
          <p>Endereço: ____________________________________</p>
          <p>Cidade / UF: ___________________ Tel.: ____________</p>
          <p>CPF: _________________________________________</p>
        </div>
      </div>

      {/* Identificação do Fornecedor */}
      <div className="border border-slate-400 rounded-sm overflow-hidden flex flex-col justify-between">
        <div>
          <div className={titleCls}>Identificação do Fornecedor</div>
          <div className={`p-2 space-y-1 text-slate-700 ${textCls}`}>
            <p>Farmácia / CNPJ: ______________________________</p>
            <p>Data da Dispensação: ____/____/________</p>
            <p>Qtd. Aviada / Lote: ____________________________</p>
          </div>
        </div>
        <div className={`px-2 pb-2 pt-3 text-center text-slate-600 ${textCls}`}>
          <div className="border-t border-slate-400 pt-0.5">
            Assinatura e Carimbo do Farmacêutico
          </div>
        </div>
      </div>
    </div>
  );
};

const AntimicrobialNotice: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <div
    className={`mt-3 border border-slate-300 rounded bg-slate-50 px-2.5 py-1.5 avoid-break ${
      compact ? 'text-[7.5px]' : 'text-[8.5px]'
    } text-slate-700 space-y-1`}
  >
    <p className="font-bold text-slate-900">
      Receituário de Antimicrobiano (RDC ANVISA nº 471/2021) — Válida por 10 dias a contar da emissão.
    </p>
    <p className="text-slate-600">
      Registro de Dispensação (Farmácia): Data ____/____/______ · Lote: ____________ · Qtd: ______ · Rubrica: ____________
    </p>
  </div>
);

export const PrescriptionPrint: React.FC<PrescriptionPrintProps> = ({
  patient,
  title,
  content,
  copiesMode = '1via_paciente',
  prescriptionCategory = 'auto',
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  clinicOverride,
}) => {
  const resolvedCategory =
    prescriptionCategory === 'auto'
      ? detectPrescriptionCategory(content)
      : prescriptionCategory;

  const defaultTitle =
    resolvedCategory === 'controle_especial'
      ? 'Receituário de Controle Especial'
      : resolvedCategory === 'antimicrobiano'
      ? 'Receituário Odontológico (Antimicrobiano)'
      : 'Receituário Odontológico';

  const finalTitle =
    title && title !== 'Receituário Médico-Odontológico'
      ? title
      : defaultTitle;

  const subtitle =
    resolvedCategory === 'controle_especial'
      ? 'Portaria SVS/MS nº 344/1998 — Prescrição em 2 Vias'
      : resolvedCategory === 'antimicrobiano'
      ? 'RDC ANVISA nº 471/2021 — Emissão Obrigatória em 2 Vias'
      : 'Prescrição Cirúrgica / Terapêutica';

  const cleanBody = stripDuplicateLeadingHeader(content, finalTitle) || content;

  const fullAddress = [
    patient.address,
    patient.neighborhood,
    patient.city && patient.state ? `${patient.city}/${patient.state}` : patient.city,
  ]
    .filter(Boolean)
    .join(', ');

  const patientHeaderInfo = {
    name: patient.name,
    cpf: patient.cpf,
    dob: patient.dob,
    sex: patient.sex,
    phone: patient.phone,
    address:
      resolvedCategory === 'controle_especial' || resolvedCategory === 'antimicrobiano'
        ? fullAddress || undefined
        : undefined,
  };

  const via1Label =
    resolvedCategory === 'controle_especial'
      ? '1ª VIA — RETENÇÃO DA FARMÁCIA'
      : '1ª VIA — PACIENTE';
  const via2Label =
    resolvedCategory === 'controle_especial'
      ? '2ª VIA — ORIENTAÇÃO DO PACIENTE'
      : '2ª VIA — RETENÇÃO DA FARMÁCIA';

  const renderSingleSheet = (viaLabel: string, keySuffix: string) => (
    <PrintSheet key={`rx-single-${keySuffix}`}>
      <PrintHeader
        clinic={clinicOverride}
        showClinicHeader={showClinicHeader}
        showLogo={showLogo}
        title={finalTitle}
        subtitle={subtitle}
        via={viaLabel}
        patient={patientHeaderInfo}
      />

      <div className="flex-1 flex flex-col justify-between py-2">
        <div className="font-serif text-[14.5px] text-slate-900 leading-[1.75] whitespace-pre-wrap px-1">
          {cleanBody}
        </div>

        {resolvedCategory === 'controle_especial' && <BuyerSupplierBoxes />}
        {resolvedCategory === 'antimicrobiano' && <AntimicrobialNotice />}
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

  if (copiesMode === '2vias_mesma_folha') {
    const renderColumn = (viaLabel: string, isLast: boolean) => (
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
            title={finalTitle}
            via={viaLabel}
            patient={patientHeaderInfo}
          />
          <div className="font-serif text-[10.5px] text-slate-900 leading-[1.5] whitespace-pre-wrap px-0.5 mt-1">
            {cleanBody}
          </div>
        </div>

        <div>
          {resolvedCategory === 'controle_especial' && <BuyerSupplierBoxes compact />}
          {resolvedCategory === 'antimicrobiano' && <AntimicrobialNotice compact />}
          <PrintFooter
            clinic={clinicOverride}
            compact
            signatureMode="dentist"
            showDentistSignature={showDentistSignature}
            showPatientSignature={false}
            patient={{ name: patient.name, cpf: patient.cpf }}
          />
        </div>
      </div>
    );

    return (
      <PrintSheet twoUp>
        {renderColumn(via1Label, false)}
        {renderColumn(via2Label, true)}
      </PrintSheet>
    );
  }

  if (copiesMode === '2vias_separadas') {
    return (
      <>
        {renderSingleSheet(via1Label, 'v1')}
        {renderSingleSheet(via2Label, 'v2')}
      </>
    );
  }

  if (copiesMode === '1via_farmacia') {
    return renderSingleSheet(via2Label, 'farmacia');
  }

  return renderSingleSheet(via1Label, 'paciente');
};
