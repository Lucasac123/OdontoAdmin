import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import { formatDateBR } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';

export interface PeriogramPrintProps extends CommonPrintOptions {
  selectedPeriogramId?: string;
}

const UPPER_TEETH = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER_TEETH = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

export const PeriogramPrint: React.FC<PeriogramPrintProps> = ({
  patient,
  selectedPeriogramId,
  showClinicHeader = true,
  showLogo = true,
  showDentistSignature,
  showPatientSignature,
  clinicOverride,
}) => {
  let periograms: any[] = [];
  if (patient.periograms) {
    try {
      periograms = JSON.parse(patient.periograms);
    } catch {
      periograms = [];
    }
  } else if (patient.periogram) {
    try {
      periograms = [
        {
          id: 'legacy',
          date: patient.updatedAt || patient.createdAt,
          data: JSON.parse(patient.periogram),
        },
      ];
    } catch {
      periograms = [];
    }
  }

  const missingTeeth = new Set<number>();
  if (patient.odontogram) {
    try {
      const parsed = JSON.parse(patient.odontogram);
      Object.entries(parsed).forEach(([key, tooth]: [string, any]) => {
        const toothId = tooth?.id !== undefined ? Number(tooth.id) : Number(key);
        if (Number.isNaN(toothId)) return;
        const st = typeof tooth === 'string' ? tooth : tooth?.status || 'healthy';
        const sts = Array.isArray(tooth?.statuses) ? tooth.statuses : [];
        if (
          st === 'missing' ||
          st === 'extracted' ||
          sts.includes('missing') ||
          sts.includes('extracted')
        ) {
          missingTeeth.add(toothId);
        }
      });
    } catch {
      // ignore
    }
  }

  const selectedRecord =
    (selectedPeriogramId && periograms.find((p) => p.id === selectedPeriogramId)) ||
    periograms[0] ||
    null;

  if (!selectedRecord || !selectedRecord.data) {
    return (
      <PrintSheet landscape>
        <PrintHeader
          clinic={clinicOverride}
          showClinicHeader={showClinicHeader}
          showLogo={showLogo}
          title="Periograma Clínico (Exame Periodontal)"
          patient={{ name: patient.name, cpf: patient.cpf, dob: patient.dob }}
        />
        <div className="flex-1 flex items-center justify-center py-16">
          <p className="text-sm italic text-slate-400">
            Nenhum exame periodontal registrado para este paciente.
          </p>
        </div>
        <PrintFooter
          clinic={clinicOverride}
          signatureMode="dentist"
          showDentistSignature={showDentistSignature}
          showPatientSignature={showPatientSignature}
        />
      </PrintSheet>
    );
  }

  const data = selectedRecord.data;
  const examDate = selectedRecord.date ? formatDateBR(selectedRecord.date) : 'Não informada';

  // Compute Berna-style Periodontal Summary Indexes
  let evaluatedTeeth = 0;
  let totalSites = 0;
  let ssCount = 0;
  let plCount = 0;
  let psSum = 0;
  let psCount = 0;
  let ps4Plus = 0;
  let ps6Plus = 0;

  [...UPPER_TEETH, ...LOWER_TEETH].forEach((id) => {
    if (missingTeeth.has(id)) return;
    const t = data[id];
    if (!t) return;
    evaluatedTeeth++;
    (['v', 'p'] as const).forEach((surface) => {
      [0, 1, 2].forEach((idx) => {
        const site = t[surface]?.[idx];
        if (!site) return;
        totalSites++;
        if (site.ss) ssCount++;
        if (site.pl) plCount++;
        const psVal = parseFloat(String(site.ps ?? '').replace(',', '.'));
        if (!Number.isNaN(psVal)) {
          psSum += psVal;
          psCount++;
          if (psVal >= 4) ps4Plus++;
          if (psVal >= 6) ps6Plus++;
        }
      });
    });
  });

  const bopPct = totalSites > 0 ? ((ssCount / totalSites) * 100).toFixed(1) : '0.0';
  const plPct = totalSites > 0 ? ((plCount / totalSites) * 100).toFixed(1) : '0.0';
  const meanPs = psCount > 0 ? (psSum / psCount).toFixed(2) : '—';

  const calcNic = (psRaw: unknown, mgRaw: unknown): string => {
    const ps = parseFloat(String(psRaw ?? '').replace(',', '.'));
    if (Number.isNaN(ps)) return '—';
    const mg = parseFloat(String(mgRaw ?? '0').replace(',', '.'));
    const validMg = Number.isNaN(mg) ? 0 : mg;
    const nic = ps + validMg;
    return Number.isInteger(nic) ? String(nic) : nic.toFixed(1);
  };

  const renderPrintTable = (teeth: number[], surface: 'v' | 'p', title: string) => (
    <div className="avoid-break">
      <div className="flex items-center justify-between bg-slate-100 border-l-[3px] border-slate-800 px-2 py-0.5 mb-0.5">
        <span className="text-[8px] font-black uppercase tracking-wider text-slate-800">
          {title}
        </span>
        <span className="text-[7px] font-mono text-slate-500">Sítios: M · C · D</span>
      </div>
      <table className="w-full text-center border-collapse text-[7px] leading-tight table-fixed">
        <thead>
          <tr className="bg-slate-50 font-bold border border-slate-300">
            <th className="border border-slate-300 px-1 py-px text-left w-[62px] text-[7px]">
              Dente
            </th>
            {teeth.map((id) => {
              const isMissing = missingTeeth.has(id);
              const isImplant = Boolean(data[id]?.imp);
              return (
                <th
                  key={id}
                  colSpan={3}
                  className={`border border-slate-300 py-px ${
                    isMissing ? 'bg-slate-200 text-slate-400 line-through' : 'bg-white text-slate-900'
                  }`}
                >
                  {id}
                  {isImplant && !isMissing ? ' (I)' : ''}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {/* Placa (IP) */}
          <tr>
            <th className="border border-slate-300 px-1 py-px text-left bg-slate-50 font-semibold">
              Placa (IP)
            </th>
            {teeth.map((id) => {
              const isMissing = missingTeeth.has(id);
              return [0, 1, 2].map((idx) => {
                const active = !isMissing && Boolean(data[id]?.[surface]?.[idx]?.pl);
                return (
                  <td
                    key={`pl-${id}-${idx}`}
                    className={`border border-slate-300 p-0 h-2.5 ${
                      isMissing ? 'bg-slate-100' : active ? 'bg-sky-100 text-sky-800 font-bold' : ''
                    }`}
                  >
                    {active ? '■' : ''}
                  </td>
                );
              });
            })}
          </tr>
          {/* Sangramento (SS) */}
          <tr>
            <th className="border border-slate-300 px-1 py-px text-left bg-slate-50 font-semibold">
              Sangr. (SS)
            </th>
            {teeth.map((id) => {
              const isMissing = missingTeeth.has(id);
              return [0, 1, 2].map((idx) => {
                const active = !isMissing && Boolean(data[id]?.[surface]?.[idx]?.ss);
                return (
                  <td
                    key={`ss-${id}-${idx}`}
                    className={`border border-slate-300 p-0 h-2.5 ${
                      isMissing ? 'bg-slate-100' : active ? 'bg-rose-100 text-rose-700 font-bold' : ''
                    }`}
                  >
                    {active ? '●' : ''}
                  </td>
                );
              });
            })}
          </tr>
          {/* Margem Gengival (MG) */}
          <tr>
            <th className="border border-slate-300 px-1 py-px text-left bg-slate-50 font-semibold">
              MG (mm)
            </th>
            {teeth.map((id) => {
              const isMissing = missingTeeth.has(id);
              return [0, 1, 2].map((idx) => (
                <td
                  key={`mg-${id}-${idx}`}
                  className={`border border-slate-300 p-0 ${isMissing ? 'bg-slate-100 text-slate-300' : ''}`}
                >
                  {isMissing ? '—' : data[id]?.[surface]?.[idx]?.mg ?? '—'}
                </td>
              ));
            })}
          </tr>
          {/* Profundidade de Sondagem (PS) */}
          <tr>
            <th className="border border-slate-300 px-1 py-px text-left bg-slate-50 font-semibold">
              PS (mm)
            </th>
            {teeth.map((id) => {
              const isMissing = missingTeeth.has(id);
              return [0, 1, 2].map((idx) => {
                const rawPs = data[id]?.[surface]?.[idx]?.ps;
                const val = Number(rawPs);
                const cellClass = isMissing
                  ? 'bg-slate-100 text-slate-300'
                  : val >= 6
                  ? 'bg-rose-100 text-rose-800 font-black'
                  : val >= 4
                  ? 'bg-amber-100 text-amber-900 font-bold'
                  : '';
                return (
                  <td key={`ps-${id}-${idx}`} className={`border border-slate-300 p-0 ${cellClass}`}>
                    {isMissing ? '—' : rawPs ?? '—'}
                  </td>
                );
              });
            })}
          </tr>
          {/* Nível de Inserção Clínica (NIC) */}
          <tr>
            <th className="border border-slate-300 px-1 py-px text-left bg-slate-50 font-semibold">
              NIC (mm)
            </th>
            {teeth.map((id) => {
              const isMissing = missingTeeth.has(id);
              return [0, 1, 2].map((idx) => (
                <td
                  key={`nic-${id}-${idx}`}
                  className={`border border-slate-300 p-0 ${
                    isMissing ? 'bg-slate-100 text-slate-300' : 'text-slate-600'
                  }`}
                >
                  {isMissing
                    ? '—'
                    : calcNic(data[id]?.[surface]?.[idx]?.ps, data[id]?.[surface]?.[idx]?.mg)}
                </td>
              ));
            })}
          </tr>
          {/* Mobilidade e Furca na Vestibular */}
          {surface === 'v' && (
            <tr>
              <th className="border border-slate-300 px-1 py-px text-left bg-slate-50 font-semibold">
                Mob / Furca
              </th>
              {teeth.map((id) => {
                const isMissing = missingTeeth.has(id);
                const mob = data[id]?.mob || '0';
                const furc = data[id]?.furc || '';
                return (
                  <td
                    key={`mob-${id}`}
                    colSpan={3}
                    className={`border border-slate-300 p-0 ${
                      isMissing ? 'bg-slate-100 text-slate-300' : 'text-slate-700'
                    }`}
                  >
                    {isMissing ? '—' : furc ? `M${mob} · F${furc}` : mob}
                  </td>
                );
              })}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <PrintSheet landscape>
      <PrintHeader
        clinic={clinicOverride}
        compact
        showClinicHeader={showClinicHeader}
        showLogo={showLogo}
        title="Periograma Clínico (Exame Periodontal)"
        subtitle={`Data do Exame: ${examDate} · Padrão 6 Sítios por Elemento`}
        patient={{ name: patient.name, cpf: patient.cpf, dob: patient.dob }}
      />

      <div className="flex-1 space-y-1.5">
        {/* Resumo Periodontal */}
        <div className="grid grid-cols-6 gap-2 text-center avoid-break">
          <div className="bg-slate-50 border border-slate-200 rounded px-2 py-1">
            <span className="text-[7px] uppercase tracking-wider text-slate-500 block font-bold">
              Dentes Avaliados
            </span>
            <span className="text-xs font-black text-slate-900">{evaluatedTeeth}</span>
          </div>
          <div className="bg-rose-50/70 border border-rose-200 rounded px-2 py-1">
            <span className="text-[7px] uppercase tracking-wider text-rose-700 block font-bold">
              Sangramento (BOP)
            </span>
            <span className="text-xs font-black text-rose-800">{bopPct}%</span>
          </div>
          <div className="bg-sky-50/70 border border-sky-200 rounded px-2 py-1">
            <span className="text-[7px] uppercase tracking-wider text-sky-700 block font-bold">
              Índice de Placa
            </span>
            <span className="text-xs font-black text-sky-800">{plPct}%</span>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded px-2 py-1">
            <span className="text-[7px] uppercase tracking-wider text-slate-500 block font-bold">
              Média de PS
            </span>
            <span className="text-xs font-black text-slate-900">{meanPs} mm</span>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded px-2 py-1">
            <span className="text-[7px] uppercase tracking-wider text-amber-800 block font-bold">
              Sítios PS ≥ 4 mm
            </span>
            <span className="text-xs font-black text-amber-900">{ps4Plus}</span>
          </div>
          <div className="bg-rose-50 border border-rose-300 rounded px-2 py-1">
            <span className="text-[7px] uppercase tracking-wider text-rose-800 block font-bold">
              Sítios PS ≥ 6 mm
            </span>
            <span className="text-xs font-black text-rose-900">{ps6Plus}</span>
          </div>
        </div>

        <div className="space-y-1">
          {renderPrintTable(UPPER_TEETH, 'v', 'Arcada Superior — Vestibular')}
          {renderPrintTable(UPPER_TEETH, 'p', 'Arcada Superior — Palatina')}
          {renderPrintTable(LOWER_TEETH, 'p', 'Arcada Inferior — Lingual')}
          {renderPrintTable(LOWER_TEETH, 'v', 'Arcada Inferior — Vestibular')}
        </div>

        <div className="px-3 py-1 border border-slate-200 rounded bg-slate-50 text-[7.5px] text-slate-600 flex flex-wrap gap-x-5 gap-y-0.5 avoid-break">
          <span>
            <strong>IP (■):</strong> Placa Visível
          </span>
          <span>
            <strong>SS (●):</strong> Sangramento à Sondagem
          </span>
          <span>
            <strong>MG:</strong> Margem Gengival (mm)
          </span>
          <span>
            <strong>PS:</strong> Profundidade de Sondagem (mm)
          </span>
          <span>
            <strong>NIC:</strong> Nível de Inserção Clínica (PS + MG)
          </span>
          <span>
            <strong>(I):</strong> Implante
          </span>
          <span>
            <strong>Riscado:</strong> Dente Ausente
          </span>
        </div>
      </div>

      <PrintFooter
        clinic={clinicOverride}
        compact
        signatureMode="dentist"
        showDentistSignature={showDentistSignature}
        showPatientSignature={showPatientSignature}
        patient={{ name: patient.name, cpf: patient.cpf }}
      />
    </PrintSheet>
  );
};
