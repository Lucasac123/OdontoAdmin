import React from 'react';
import { ClinicProfile, useClinicProfile } from '../../hooks/useClinicProfile';
import { formatCroDisplay, formatDateLongBR, formatDateTimeBR } from '../../utils/printUtils';

export interface PrintFooterProps {
  clinic?: Partial<ClinicProfile>;
  patient?: {
    name: string;
    cpf?: string;
    rg?: string;
  };
  dentist?: {
    name: string;
    cro?: string;
    specialty?: string;
    cpfCnpj?: string;
  };
  date?: string;
  /** Document's intrinsic signature rule (never accidentally overridden by global defaults) */
  signatureMode?: 'dentist' | 'patient' | 'both' | 'none';
  showDentistSignature?: boolean;
  showPatientSignature?: boolean;
  showCpfCnpj?: boolean;
  dentistLabelOverride?: string;
  patientLabelOverride?: string;
  digitalSignatureUrl?: string;
  digitalSignatureAt?: string;
  compact?: boolean;
  footnote?: string;
  // Legacy props preserved for compatibility
  dentistName?: string;
  cro?: string;
  signatureType?: 'dentist' | 'patient' | 'both';
  patientName?: string;
}

export const PrintFooter: React.FC<PrintFooterProps> = ({
  clinic: clinicOverride,
  patient,
  dentist,
  date,
  signatureMode,
  showDentistSignature,
  showPatientSignature,
  showCpfCnpj = false,
  dentistLabelOverride,
  patientLabelOverride,
  digitalSignatureUrl,
  digitalSignatureAt,
  compact = false,
  footnote,
  dentistName,
  cro,
  signatureType,
  patientName,
}) => {
  const profile = useClinicProfile(clinicOverride);

  const effectiveMode = signatureMode ?? signatureType ?? 'dentist';
  const defaultShowDentist = effectiveMode === 'dentist' || effectiveMode === 'both';
  const defaultShowPatient = effectiveMode === 'patient' || effectiveMode === 'both';

  const shouldShowDentist =
    effectiveMode === 'none'
      ? false
      : showDentistSignature !== undefined
      ? showDentistSignature
      : defaultShowDentist;

  const shouldShowPatient =
    effectiveMode === 'none'
      ? false
      : showPatientSignature !== undefined
      ? showPatientSignature
      : defaultShowPatient;

  const pName = patient?.name || patientName || 'Paciente';
  const pCpf = patient?.cpf;

  const dName = dentist?.name || dentistName || profile.dentistName;
  const dCro = formatCroDisplay(dentist?.cro || cro || profile.cro);
  const dCpfCnpj = dentist?.cpfCnpj || profile.cpfCnpj;
  const dRole = dentistLabelOverride || dentist?.specialty || profile.specialty || 'Cirurgião-Dentista';

  const formattedDate = date || formatDateLongBR();
  const cityPrefix = profile.city ? `${profile.city}, ` : '';

  if (compact) {
    return (
      <footer className="mt-auto pt-3 border-t border-slate-300 avoid-break print-signature-block w-full shrink-0">
        <p className="text-right text-[8px] uppercase tracking-wider text-slate-500 mb-5">
          {cityPrefix}
          {formattedDate}
        </p>

        {(shouldShowPatient || shouldShowDentist) && (
          <div
            className={`flex items-end gap-5 ${
              shouldShowPatient && shouldShowDentist ? 'justify-between' : 'justify-center'
            }`}
          >
            {shouldShowPatient && (
              <div className="text-center flex flex-col items-center flex-1 max-w-[200px]">
                <div className="border-t border-slate-500 w-full mb-1" />
                <p className="font-bold text-[8.5px] text-slate-900 uppercase truncate max-w-full">
                  {pName}
                </p>
                <p className="text-[7px] uppercase tracking-wider text-slate-500">
                  {patientLabelOverride || 'Paciente / Responsável'}
                </p>
              </div>
            )}

            {shouldShowDentist && (
              <div className="text-center flex flex-col items-center flex-1 max-w-[220px]">
                <div className="border-t border-slate-500 w-full mb-1" />
                <p className="font-bold text-[8.5px] text-slate-900 uppercase truncate max-w-full">
                  {dName}
                </p>
                <p className="text-[7px] uppercase tracking-wider text-slate-600">{dRole}</p>
                <p className="text-[7.5px] font-mono font-semibold text-slate-700 mt-0.5">
                  {dCro || 'CRO: ______________'}
                </p>
              </div>
            )}
          </div>
        )}

        <p className="mt-2.5 text-center text-[7px] text-slate-400 font-mono uppercase tracking-widest">
          OdontoAdmin · Emitido em {formatDateTimeBR(new Date())}
        </p>
      </footer>
    );
  }

  return (
    <footer className="mt-auto pt-3.5 border-t-[1.5px] border-slate-800 avoid-break print-signature-block w-full shrink-0">
      <p className="text-right text-[9.5px] uppercase tracking-widest text-slate-500 mb-5">
        {cityPrefix}
        {formattedDate}
      </p>

      {(shouldShowPatient || shouldShowDentist) && (
        <div
          className={`flex items-end gap-10 ${
            shouldShowPatient && shouldShowDentist ? 'justify-between' : 'justify-center'
          }`}
        >
          {shouldShowPatient && (
            <div
              className={`text-center flex flex-col items-center ${
                shouldShowDentist ? 'flex-1 max-w-[250px]' : 'w-72'
              }`}
            >
              {digitalSignatureUrl && (
                <div className="mb-1.5 flex flex-col items-center">
                  <img
                    src={digitalSignatureUrl}
                    alt="Assinatura Digital do Paciente"
                    className="max-h-12 object-contain"
                  />
                  {digitalSignatureAt && (
                    <span className="text-[7.5px] text-slate-400 font-mono">
                      Assinado digitalmente em {formatDateTimeBR(digitalSignatureAt)}
                    </span>
                  )}
                </div>
              )}
              <div className="border-t border-slate-500 w-full mb-1.5" />
              <p className="font-bold text-[11px] text-slate-900 uppercase tracking-wide">
                {pName}
              </p>
              <p className="text-[8.5px] uppercase tracking-widest text-slate-500 mt-0.5">
                {patientLabelOverride || 'Paciente ou Responsável Legal'}
              </p>
              {pCpf && <p className="text-[8.5px] text-slate-500 mt-0.5 font-mono">CPF {pCpf}</p>}
            </div>
          )}

          {shouldShowDentist && (
            <div
              className={`text-center flex flex-col items-center ${
                shouldShowPatient ? 'flex-1 max-w-[250px]' : 'w-72'
              }`}
            >
              <div className="border-t border-slate-500 w-full mb-1.5" />
              <p className="font-bold text-[11px] text-slate-900 uppercase tracking-wide">
                {dName}
              </p>
              <p className="text-[8.5px] uppercase tracking-widest text-slate-500 mt-0.5">
                {dRole}
              </p>
              <p className="text-[9px] font-mono font-semibold text-slate-700 mt-0.5">
                {dCro || 'CRO-UF: ______________'}
              </p>
              {showCpfCnpj && (
                <p className="text-[8.5px] font-mono text-slate-500 mt-0.5">
                  {dCpfCnpj ? `CPF/CNPJ: ${dCpfCnpj}` : 'CPF/CNPJ: ______________'}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {footnote && (
        <p className="mt-4 text-[8.5px] text-slate-500 text-center leading-relaxed">{footnote}</p>
      )}

      <div className="mt-5 pt-2 border-t border-slate-200 flex justify-between items-center text-[7.5px] text-slate-400 font-mono tracking-[0.14em] uppercase">
        <span>OdontoAdmin · Documentação Clínica</span>
        <span>Emitido em {formatDateTimeBR(new Date())}</span>
      </div>
    </footer>
  );
};
