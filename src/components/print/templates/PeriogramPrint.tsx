import React from 'react';
import { CommonPrintOptions } from './PersonalInfoPrint';
import { formatDateBR } from '../../../utils/printUtils';
import { PrintSheet } from '../PrintSheet';
import { PrintHeader } from '../PrintHeader';
import { PrintFooter } from '../PrintFooter';
import { PeriogramChartSvg, PeriogramRulerSvg } from '../../dental/PeriogramChartSvg';
import { hasToothFurcation } from '../../dental/dentalAnatomyData';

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
      <PrintSheet>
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
  let nicSum = 0;
  let nicCount = 0;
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
          const mgVal = parseFloat(String(site.mg ?? '0').replace(',', '.'));
          const validMg = Number.isNaN(mgVal) ? 0 : mgVal;
          nicSum += psVal + validMg;
          nicCount++;
        }
      });
    });
  });

  const bopPct = totalSites > 0 ? ((ssCount / totalSites) * 100).toFixed(1) : '0.0';
  const plPct = totalSites > 0 ? ((plCount / totalSites) * 100).toFixed(1) : '0.0';
  const meanPs = psCount > 0 ? (psSum / psCount).toFixed(1) : '—';
  const meanNic = nicCount > 0 ? (nicSum / nicCount).toFixed(1) : '—';

  const renderPrintArchTable = (
    teeth: number[],
    surface: 'v' | 'p',
    order: 'top' | 'bottom'
  ) => {
    const midlineIdx = 7;
    const midlineCls = (idx: number) =>
      idx === midlineIdx ? 'border-r-[1.5px] border-r-slate-700' : '';

    const toothHeaderRow = (
      <tr key="dente" className="bg-slate-50 font-bold">
        <th className="border border-slate-300 px-1 py-px text-left bg-slate-100">Dente</th>
        {teeth.map((id, tIdx) => {
          const isMissing = missingTeeth.has(id);
          const isImplant = Boolean(data[id]?.imp);
          return (
            <th
              key={id}
              colSpan={3}
              className={`border border-slate-300 py-px ${midlineCls(tIdx)} ${
                isMissing ? 'bg-slate-200 text-slate-400 line-through' : 'bg-white text-slate-900'
              }`}
            >
              {id}
              {isImplant && !isMissing ? ' (I)' : ''}
            </th>
          );
        })}
        <td className="border-0 p-0 bg-transparent" />
      </tr>
    );

    const metaRows =
      surface === 'v'
        ? [
            <tr key="mob-furc">
              <th className="border border-slate-300 px-1 py-px text-left bg-slate-50 font-semibold">
                Mob / Furca
              </th>
              {teeth.map((id, tIdx) => {
                const isMissing = missingTeeth.has(id);
                const mob = data[id]?.mob || '0';
                const furc = hasToothFurcation(id) ? data[id]?.furc || '' : '';
                return (
                  <td
                    key={`mf-${id}`}
                    colSpan={3}
                    className={`border border-slate-300 p-0 ${midlineCls(tIdx)} ${
                      isMissing ? 'bg-slate-100 text-slate-300' : 'text-slate-700'
                    }`}
                  >
                    {isMissing ? '—' : furc ? `M${mob}·F${furc}` : `M${mob}`}
                  </td>
                );
              })}
              <td className="border-0 p-0 bg-transparent" />
            </tr>,
          ]
        : [];

    const plRow = (
      <tr key="pl">
        <th className="border border-slate-300 px-1 py-px text-left bg-slate-50 font-semibold">
          Placa (IP)
        </th>
        {teeth.map((id, tIdx) => {
          const isMissing = missingTeeth.has(id);
          return [0, 1, 2].map((idx) => {
            const active = !isMissing && Boolean(data[id]?.[surface]?.[idx]?.pl);
            return (
              <td
                key={`pl-${id}-${idx}`}
                className={`border border-slate-300 p-0 h-2.5 ${
                  idx === 2 ? midlineCls(tIdx) : ''
                } ${isMissing ? 'bg-slate-100' : active ? 'bg-sky-500 text-white font-bold' : ''}`}
              >
                {active ? '■' : ''}
              </td>
            );
          });
        })}
        <td className="border-0 p-0 bg-transparent" />
      </tr>
    );

    const ssRow = (
      <tr key="ss">
        <th className="border border-slate-300 px-1 py-px text-left bg-slate-50 font-semibold">
          Sangr. (SS)
        </th>
        {teeth.map((id, tIdx) => {
          const isMissing = missingTeeth.has(id);
          return [0, 1, 2].map((idx) => {
            const active = !isMissing && Boolean(data[id]?.[surface]?.[idx]?.ss);
            return (
              <td
                key={`ss-${id}-${idx}`}
                className={`border border-slate-300 p-0 h-2.5 ${
                  idx === 2 ? midlineCls(tIdx) : ''
                } ${isMissing ? 'bg-slate-100' : active ? 'bg-rose-500 text-white font-bold' : ''}`}
              >
                {active ? '●' : ''}
              </td>
            );
          });
        })}
        <td className="border-0 p-0 bg-transparent" />
      </tr>
    );

    const mgRow = (
      <tr key="mg">
        <th className="border border-slate-300 px-1 py-px text-left bg-slate-50 font-semibold">
          MG (mm)
        </th>
        {teeth.map((id, tIdx) => {
          const isMissing = missingTeeth.has(id);
          return [0, 1, 2].map((idx) => (
            <td
              key={`mg-${id}-${idx}`}
              className={`border border-slate-300 p-0 ${
                idx === 2 ? midlineCls(tIdx) : ''
              } ${isMissing ? 'bg-slate-100 text-slate-300' : ''}`}
            >
              {isMissing ? '—' : data[id]?.[surface]?.[idx]?.mg || '0'}
            </td>
          ));
        })}
        <td className="border-0 p-0 bg-transparent" />
      </tr>
    );

    const psRow = (
      <tr key="ps">
        <th className="border border-slate-300 px-1 py-px text-left bg-slate-50 font-semibold">
          PS (mm)
        </th>
        {teeth.map((id, tIdx) => {
          const isMissing = missingTeeth.has(id);
          return [0, 1, 2].map((idx) => {
            const rawPs = data[id]?.[surface]?.[idx]?.ps;
            const val = parseFloat(String(rawPs ?? '').replace(',', '.'));
            const cellClass = isMissing
              ? 'bg-slate-100 text-slate-300'
              : val >= 6
              ? 'bg-rose-100 text-rose-700 font-black'
              : val >= 4
              ? 'bg-amber-50 text-rose-600 font-bold'
              : '';
            return (
              <td
                key={`ps-${id}-${idx}`}
                className={`border border-slate-300 p-0 ${
                  idx === 2 ? midlineCls(tIdx) : ''
                } ${cellClass}`}
              >
                {isMissing ? '—' : rawPs ?? '—'}
              </td>
            );
          });
        })}
        <td className="border-0 p-0 bg-transparent" />
      </tr>
    );

    const rows =
      order === 'top'
        ? [toothHeaderRow, ...metaRows, ssRow, plRow, mgRow, psRow]
        : [mgRow, psRow, plRow, ssRow, ...[...metaRows].reverse(), toothHeaderRow];

    return (
      <table className="w-full text-center border-collapse text-[6.5px] leading-tight table-fixed">
        <colgroup>
          <col className="w-[54px]" />
          {teeth.map((id) => (
            <React.Fragment key={`col-${id}`}>
              <col />
              <col />
              <col />
            </React.Fragment>
          ))}
          <col className="w-[18px]" />
        </colgroup>
        <tbody>{rows}</tbody>
      </table>
    );
  };

  const renderPrintArchBlock = (arch: number[], isUpper: boolean) => {
    const topSurface: 'v' | 'p' = isUpper ? 'v' : 'p';
    const bottomSurface: 'v' | 'p' = isUpper ? 'p' : 'v';
    const topLabel = isUpper ? 'Vestibular' : 'Lingual';
    const bottomLabel = isUpper ? 'Palatina' : 'Vestibular';

    return (
      <div className="avoid-break space-y-0.5">
        {renderPrintArchTable(arch, topSurface, 'top')}

        <div className="flex items-stretch w-full border border-slate-300 bg-white">
          <div className="w-[54px] shrink-0 flex flex-col justify-around px-1 border-r border-slate-300 text-[7px] font-bold text-slate-800 text-left">
            <span>{topLabel}</span>
            <span>{bottomLabel}</span>
          </div>
          <div className="flex-1 min-w-0">
            <PeriogramChartSvg
              arch={arch}
              isUpper={isUpper}
              data={data}
              missingTeeth={missingTeeth}
              svgPrefix={`perio-print-${isUpper ? 'upper' : 'lower'}`}
              compact
            />
          </div>
          <div className="w-[18px] shrink-0 border-l border-slate-200 flex items-center">
            <PeriogramRulerSvg isUpper={isUpper} />
          </div>
        </div>

        {renderPrintArchTable(arch, bottomSurface, 'bottom')}
      </div>
    );
  };

  return (
    <PrintSheet>
      <PrintHeader
        clinic={clinicOverride}
        compact
        showClinicHeader={showClinicHeader}
        showLogo={showLogo}
        title="Periograma Clínico — Padrão Berna"
        subtitle={`Data do Exame: ${examDate} · Sondagem 6 Sítios por Elemento`}
        patient={{ name: patient.name, cpf: patient.cpf, dob: patient.dob }}
      />

      <div className="flex-1 space-y-2">
        {/* Arcada Superior (Vestibular + Palatina) */}
        {renderPrintArchBlock(UPPER_TEETH, true)}

        {/* Barra Central de Resumo Periodontal (Estilo Berna) */}
        <div className="border-y-[1.5px] border-slate-800 bg-slate-50 px-2.5 py-1 flex items-center justify-between text-[7.5px] text-slate-800 avoid-break">
          <span>
            <strong>Dentes avaliados:</strong> {evaluatedTeeth}
          </span>
          <span>
            <strong>Média PS:</strong> {meanPs} mm
          </span>
          <span>
            <strong>Média NIC:</strong> {meanNic} mm
          </span>
          <span>
            <strong>Placa:</strong> {plPct}%
          </span>
          <span>
            <strong>Sangramento (BOP):</strong> {bopPct}%
          </span>
          <span>
            <strong>PS ≥ 4 / ≥ 6 mm:</strong> {ps4Plus} / {ps6Plus}
          </span>
        </div>

        {/* Arcada Inferior (Lingual + Vestibular) */}
        {renderPrintArchBlock(LOWER_TEETH, false)}

        <div className="px-2.5 py-1 border border-slate-200 rounded bg-slate-50 text-[7px] text-slate-600 flex flex-wrap justify-between gap-x-3 gap-y-0.5 avoid-break">
          <span>
            <strong className="text-rose-600">― MG:</strong> Margem Gengival
          </span>
          <span>
            <strong className="text-blue-700">― PS:</strong> Prof. Sondagem
          </span>
          <span>
            <strong>IP (■):</strong> Placa
          </span>
          <span>
            <strong>SS (●):</strong> Sangramento
          </span>
          <span>
            <strong>Furca:</strong> ○ I · ◐ II · ● III
          </span>
          <span>
            <strong>(I):</strong> Implante
          </span>
          <span>
            <strong>/ :</strong> Ausente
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
