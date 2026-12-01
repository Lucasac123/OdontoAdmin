import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

const STATUS_META: Record<
  string,
  { label: string; fill: string; textColor: string; badgeClass: string }
> = {
  healthy: {
    label: 'Saudável',
    fill: '#ffffff',
    textColor: '#0f172a',
    badgeClass: 'bg-slate-50 text-slate-700 border-slate-300',
  },
  caries: {
    label: 'Cárie',
    fill: '#e11d48',
    textColor: '#ffffff',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-300',
  },
  restored: {
    label: 'Restaurado',
    fill: '#0891b2',
    textColor: '#ffffff',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-300',
  },
  extracted: {
    label: 'Extraído',
    fill: '#18181b',
    textColor: '#ffffff',
    badgeClass: 'bg-zinc-900 text-white border-zinc-900',
  },
  missing: {
    label: 'Ausente',
    fill: '#d4d4d8',
    textColor: '#3f3f46',
    badgeClass: 'bg-zinc-100 text-zinc-700 border-zinc-300',
  },
  implant: {
    label: 'Implante',
    fill: '#0d9488',
    textColor: '#ffffff',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-300',
  },
  endo: {
    label: 'Endodontia',
    fill: '#7c3aed',
    textColor: '#ffffff',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-300',
  },
  periodontia: {
    label: 'Periodontia',
    fill: '#f43f5e',
    textColor: '#ffffff',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-300',
  },
  protese: {
    label: 'Prótese',
    fill: '#d97706',
    textColor: '#ffffff',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
  },
  faceta: {
    label: 'Faceta',
    fill: '#3b82f6',
    textColor: '#ffffff',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-300',
  },
  onlay: {
    label: 'Onlay',
    fill: '#4f46e5',
    textColor: '#ffffff',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-300',
  },
  inlay: {
    label: 'Inlay',
    fill: '#9333ea',
    textColor: '#ffffff',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-300',
  },
  pino: {
    label: 'Pino Intraradicular',
    fill: '#eab308',
    textColor: '#18181b',
    badgeClass: 'bg-yellow-50 text-yellow-800 border-yellow-300',
  },
};

const LEGEND_STATUSES = [
  'caries',
  'restored',
  'endo',
  'implant',
  'protese',
  'faceta',
  'onlay',
  'inlay',
  'pino',
  'periodontia',
  'extracted',
  'missing',
];

const PROSTHESIS_LABELS: Record<string, string> = {
  provisorio: 'Provisório',
  coroa_unitaria: 'Coroa Unitária',
  ponte: 'Ponte Fixa',
  ppr: 'PPR',
  total: 'Prótese Total',
  sobre_implante: 'Sobre Implante',
};

const getActiveStatuses = (tooth: any): string[] => {
  if (!tooth) return ['healthy'];
  if (typeof tooth === 'string') return [tooth];
  if (Array.isArray(tooth.statuses) && tooth.statuses.length > 0) {
    return tooth.statuses;
  }
  return [tooth.status || 'healthy'];
};

export const OdontogramPrint: React.FC<CommonPrintOptions> = ({
  patient,
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  showPatientSignature,
  clinicOverride,
}) => {
  let teethState: Record<string, any> = {};
  if (patient.odontogram) {
    try {
      teethState = JSON.parse(patient.odontogram);
    } catch {
      teethState = {};
    }
  }

  const adultTeeth = [
    [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
    [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38],
  ];

  const ToothIcon = ({ id, tooth }: { id: number; tooth: any }) => {
    const statuses = getActiveStatuses(tooth);
    const primary = statuses.find((s) => s !== 'healthy') || 'healthy';
    const meta = STATUS_META[primary] || STATUS_META.healthy;
    const isMulti = statuses.filter((s) => s !== 'healthy').length > 1;

    return (
      <g>
        <path
          d="M5,10 C5,5 10,2 20,2 C30,2 35,5 35,10 L35,35 C35,42 30,48 20,48 C10,48 5,42 5,35 Z"
          fill={meta.fill}
          stroke="#18181b"
          strokeWidth="1.2"
          fillOpacity={primary === 'healthy' ? 0.15 : 0.9}
        />
        {isMulti && (
          <circle cx="32" cy="8" r="4" fill="#f59e0b" stroke="#ffffff" strokeWidth="1" />
        )}
        <text
          x="20"
          y="29"
          textAnchor="middle"
          fontSize="10.5"
          fontFamily="sans-serif"
          fontWeight="bold"
          fill={meta.textColor}
        >
          {id}
        </text>
      </g>
    );
  };

  const alteredTeeth = Object.entries(teethState)
    .filter(([_, t]: [string, any]) => {
      const statuses = getActiveStatuses(t);
      return Boolean(t?.notes) || statuses.some((s) => s !== 'healthy');
    })
    .sort(([a], [b]) => Number(a) - Number(b));

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        showClinicHeader={showClinicHeader}
        showLogo={showLogo}
        title="Odontograma Clínico"
        subtitle="Mapeamento Dentário FDI e Achados Clínicos"
        patient={{
          name: patient.name,
          cpf: patient.cpf,
          dob: patient.dob,
        }}
      />

      <div className="flex-1 space-y-5">
        <section className="avoid-break">
          <h3 className="text-[10.5px] font-black tracking-widest text-slate-900 uppercase border-b-[1.5px] border-slate-800 pb-1 mb-2.5 flex items-center gap-2">
            <span className="w-4 h-4 bg-slate-800 text-white rounded-full inline-flex items-center justify-center text-[9px]">
              1
            </span>
            Representação Gráfica (Notação FDI)
          </h3>

          <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200 text-center">
            <svg viewBox="0 0 780 215" className="w-full h-auto max-w-2xl mx-auto">
              <g transform="translate(36, 12)">
                {adultTeeth[0].map((id, index) => (
                  <g key={id} transform={`translate(${index * 44}, 0)`}>
                    <ToothIcon id={id} tooth={teethState[id]} />
                  </g>
                ))}
                <text
                  x="352"
                  y="70"
                  textAnchor="middle"
                  fontSize="9"
                  fill="#334155"
                  fontFamily="sans-serif"
                  fontWeight="800"
                  letterSpacing="0.2em"
                >
                  ARCADA SUPERIOR
                </text>
              </g>
              <g transform="translate(36, 118)">
                {adultTeeth[1].map((id, index) => (
                  <g key={id} transform={`translate(${index * 44}, 0)`}>
                    <ToothIcon id={id} tooth={teethState[id]} />
                  </g>
                ))}
                <text
                  x="352"
                  y="70"
                  textAnchor="middle"
                  fontSize="9"
                  fill="#334155"
                  fontFamily="sans-serif"
                  fontWeight="800"
                  letterSpacing="0.2em"
                >
                  ARCADA INFERIOR
                </text>
              </g>
            </svg>

            {/* Legenda de Cores */}
            <div className="mt-3 pt-2.5 border-t border-slate-200 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[8.5px] text-slate-700">
              {LEGEND_STATUSES.map((key) => {
                const meta = STATUS_META[key];
                return (
                  <div key={key} className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-xs border border-slate-700 inline-block shrink-0"
                      style={{ backgroundColor: meta.fill }}
                    />
                    <span className="font-medium">{meta.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section>
          <h3 className="text-[10.5px] font-black tracking-widest text-slate-900 uppercase border-b-[1.5px] border-slate-800 pb-1 mb-2.5 flex items-center gap-2">
            <span className="w-4 h-4 bg-slate-800 text-white rounded-full inline-flex items-center justify-center text-[9px]">
              2
            </span>
            Detalhamento Clínico por Elemento ({alteredTeeth.length})
          </h3>

          {alteredTeeth.length === 0 ? (
            <p className="text-center italic text-slate-400 text-xs py-4">
              Nenhuma alteração registrada em elementos dentários isolados.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-xs px-1">
              {alteredTeeth.map(([toothId, t]) => {
                const statuses = getActiveStatuses(t).filter((s) => s !== 'healthy');
                const activeFaces = t?.faces
                  ? Object.entries(t.faces)
                      .filter(([_, v]) => Boolean(v))
                      .map(([k]) => k)
                  : [];

                return (
                  <div
                    key={toothId}
                    className="border-b border-slate-200 pb-2 avoid-break space-y-1"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900 mr-1">Dente {toothId}</span>
                      {(statuses.length > 0 ? statuses : ['healthy']).map((st) => {
                        const meta = STATUS_META[st] || STATUS_META.healthy;
                        return (
                          <span
                            key={st}
                            className={`text-[8px] px-1.5 py-0.5 border rounded font-bold uppercase tracking-wider ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        );
                      })}
                      {t?.proteseType && (
                        <span className="text-[8px] px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                          {PROSTHESIS_LABELS[t.proteseType] || t.proteseType}
                        </span>
                      )}
                      {activeFaces.length > 0 && (
                        <span className="text-[8px] font-mono text-slate-500 ml-auto">
                          Faces: {activeFaces.join(', ')}
                        </span>
                      )}
                    </div>
                    {t?.notes && (
                      <p className="text-[10px] text-slate-600 leading-snug">{t.notes}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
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
