import React from 'react';
import { ClinicProfile, useClinicProfile } from '../../hooks/useClinicProfile';
import { calculateAge, formatCroDisplay, formatDateBR } from '../../utils/printUtils';

export interface PrintPatientHeaderInfo {
  name: string;
  cpf?: string;
  rg?: string;
  dob?: string;
  phone?: string;
  sex?: string;
  address?: string;
}

export interface PrintHeaderProps {
  clinic?: Partial<ClinicProfile>;
  title?: string;
  subtitle?: string;
  via?: string;
  patient?: PrintPatientHeaderInfo;
  // Legacy scalar props kept for backward compatibility
  patientName?: string;
  patientCpf?: string;
  patientDob?: string;
  showClinicHeader?: boolean;
  showLogo?: boolean;
  compact?: boolean;
  meta?: Array<{ label: string; value: string }>;
}

export const PrintHeader: React.FC<PrintHeaderProps> = ({
  clinic: clinicOverride,
  title,
  subtitle,
  via,
  patient,
  patientName,
  patientCpf,
  patientDob,
  showClinicHeader = true,
  showLogo = true,
  compact = false,
  meta,
}) => {
  const profile = useClinicProfile(clinicOverride);

  const pName = patient?.name || patientName;
  const pCpf = patient?.cpf || patientCpf;
  const rawDob = patient?.dob || patientDob;
  const pDobFormatted = rawDob ? formatDateBR(rawDob, '') : '';
  const pAge = rawDob ? calculateAge(rawDob) : null;
  const pPhone = patient?.phone;
  const pSex = patient?.sex;
  const pAddress = patient?.address;

  const croLabel = formatCroDisplay(profile.cro);
  const clinicKindLabel =
    profile.clinicType === 'clinica' ? 'Clínica Odontológica' : 'Consultório Odontológico';

  if (compact) {
    return (
      <header className="w-full mb-3 avoid-break">
        {showClinicHeader && (
          <div className="flex items-start justify-between gap-2 border-b-[1.5px] border-slate-800 pb-2 mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              {showLogo && (profile.horizontalLogoUrl || profile.logoUrl) && (
                <img
                  src={profile.horizontalLogoUrl || profile.logoUrl || ''}
                  alt={profile.clinicName}
                  className={
                    profile.horizontalLogoUrl
                      ? 'h-8 max-w-[115px] object-contain rounded shrink-0'
                      : 'w-8 h-8 object-contain rounded shrink-0'
                  }
                />
              )}
              <div className="min-w-0">
                <h1 className="text-sm font-serif font-bold text-slate-900 leading-tight truncate">
                  {profile.clinicName}
                </h1>
                <p className="text-[8px] uppercase tracking-[0.14em] text-slate-500">
                  {clinicKindLabel}
                  {croLabel ? ` · ${croLabel}` : ''}
                </p>
              </div>
            </div>
            <div className="text-right text-[8px] text-slate-600 leading-tight shrink-0 max-w-[46%]">
              {profile.address && <p className="truncate">{profile.address}</p>}
              {(profile.phone || profile.email) && (
                <p className="truncate">
                  {[profile.phone, profile.email].filter(Boolean).join(' · ')}
                </p>
              )}
              {profile.clinicType === 'clinica' && profile.epao && (
                <p className="font-mono text-[7.5px] text-slate-500">
                  EPAO {profile.epao}
                  {profile.responsibleTechnician ? ` · RT: ${profile.responsibleTechnician}` : ''}
                </p>
              )}
            </div>
          </div>
        )}

        {(title || via) && (
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="min-w-0">
              {title && (
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-900 truncate">
                  {title}
                </h2>
              )}
              {subtitle && <p className="text-[8px] text-slate-500">{subtitle}</p>}
            </div>
            {via && (
              <span className="inline-block px-2 py-0.5 text-[7.5px] font-black uppercase text-slate-900 border-[1.5px] border-slate-900 rounded tracking-wider shrink-0">
                {via}
              </span>
            )}
          </div>
        )}

        {pName && (
          <div className="bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 mb-2.5 text-[9px] text-slate-700 space-y-0.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
              <span>
                <strong className="text-slate-900">Paciente:</strong> {pName}
              </span>
              {pDobFormatted && (
                <span>
                  <strong className="text-slate-900">Nasc.:</strong> {pDobFormatted}
                  {pAge !== null ? ` (${pAge} anos)` : ''}
                </span>
              )}
            </div>
            {(pCpf || pPhone || pSex) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[8.5px] text-slate-600">
                {pCpf && <span>CPF: {pCpf}</span>}
                {pSex && <span>Sexo: {pSex}</span>}
                {pPhone && <span>Tel.: {pPhone}</span>}
              </div>
            )}
            {pAddress && <p className="text-[8px] text-slate-500 truncate">End.: {pAddress}</p>}
          </div>
        )}
      </header>
    );
  }

  return (
    <header className="w-full mb-5 avoid-break">
      {showClinicHeader && (
        <div className="flex justify-between items-end gap-4 border-b-[1.5px] border-slate-800 pb-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            {showLogo && (profile.horizontalLogoUrl || profile.logoUrl) && (
              <img
                src={profile.horizontalLogoUrl || profile.logoUrl || ''}
                alt={profile.clinicName}
                className={
                  profile.horizontalLogoUrl
                    ? 'h-11 max-w-[165px] object-contain rounded-md shrink-0'
                    : 'w-11 h-11 object-contain rounded-md shrink-0'
                }
              />
            )}
            <div className="min-w-0">
              <h1 className="text-xl font-serif font-bold text-slate-900 tracking-tight leading-tight">
                {profile.clinicName}
              </h1>
              <p className="text-[9px] uppercase tracking-[0.18em] text-slate-500 mt-0.5">
                {clinicKindLabel}
                {profile.clinicType === 'consultorio' && croLabel ? ` · ${croLabel}` : ''}
              </p>
            </div>
          </div>

          <div className="text-right text-[9.5px] text-slate-600 leading-snug shrink-0 max-w-[52%]">
            {profile.address && <p>{profile.address}</p>}
            {(profile.phone || profile.email) && (
              <p className="mt-0.5">{[profile.phone, profile.email].filter(Boolean).join(' · ')}</p>
            )}
            {profile.clinicType === 'clinica' && (profile.epao || profile.responsibleTechnician) && (
              <p className="text-[8.5px] font-mono text-slate-500 mt-0.5 uppercase">
                {[
                  profile.epao ? `EPAO nº ${profile.epao}` : '',
                  profile.responsibleTechnician ? `RT: ${profile.responsibleTechnician}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
        </div>
      )}

      {(title || subtitle || via) && (
        <div className="text-center mb-4">
          {title && (
            <h2 className="text-base font-bold uppercase tracking-wider text-slate-900">
              {title}
            </h2>
          )}
          {subtitle && (
            <div className="inline-flex items-center gap-2 mt-1">
              <span className="h-px w-6 bg-slate-300" />
              <p className="text-[9.5px] uppercase tracking-widest text-slate-500">{subtitle}</p>
              <span className="h-px w-6 bg-slate-300" />
            </div>
          )}
          {via && (
            <div className="mt-2">
              <span className="inline-block px-2.5 py-0.5 text-[8.5px] font-black uppercase text-slate-900 border-[1.5px] border-slate-900 rounded tracking-widest">
                {via}
              </span>
            </div>
          )}
        </div>
      )}

      {pName && (
        <div className="bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2">
          <div className="col-span-2">
            <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest block">
              Paciente
            </span>
            <span className="text-xs font-semibold text-slate-900">{pName}</span>
          </div>
          {pCpf && (
            <div>
              <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest block">
                CPF
              </span>
              <span className="text-xs text-slate-700 font-mono">{pCpf}</span>
            </div>
          )}
          {pDobFormatted && (
            <div>
              <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest block">
                Nascimento
              </span>
              <span className="text-xs text-slate-700">
                {pDobFormatted}
                {pAge !== null ? ` (${pAge}a)` : ''}
              </span>
            </div>
          )}
          {pPhone && (
            <div>
              <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest block">
                Telefone
              </span>
              <span className="text-xs text-slate-700">{pPhone}</span>
            </div>
          )}
          {pSex && (
            <div>
              <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest block">
                Sexo
              </span>
              <span className="text-xs text-slate-700">{pSex}</span>
            </div>
          )}
          {pAddress && (
            <div className="col-span-2 sm:col-span-4">
              <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest block">
                Endereço
              </span>
              <span className="text-[11px] text-slate-700">{pAddress}</span>
            </div>
          )}
        </div>
      )}

      {meta && meta.length > 0 && (
        <div className="mt-2.5 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2 flex flex-wrap gap-x-6 gap-y-1.5">
          {meta.map((item, idx) => (
            <div key={idx}>
              <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest block">
                {item.label}
              </span>
              <span className="text-xs font-semibold text-slate-800">{item.value}</span>
            </div>
          ))}
        </div>
      )}
    </header>
  );
};
