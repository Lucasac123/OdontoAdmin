import React from 'react';
import { DetectedTooth, RadiographicFinding } from '../../data/radiologyMockData';
import { XCircle } from 'lucide-react';

interface DentalArchBottomBarProps {
  findings: RadiographicFinding[];
  detectedTeeth?: DetectedTooth[];
  dentitionType?: 'permanent' | 'mixed' | 'deciduous';
  selectedTooth: number | null;
  onSelectTooth: (toothNumber: number) => void;
}

const STATUS_PRIORITY: Record<RadiographicFinding['type'], number> = {
  periapical: 1,
  caries: 2,
  bone_loss: 3,
  impacted: 4,
  endodontic: 5,
  implant: 6,
  pontic: 7,
  restoration: 8,
  missing: 9,
  tooth_germ: 10,
  anatomical: 11,
  healthy: 12,
};

export const DentalArchBottomBar: React.FC<DentalArchBottomBarProps> = ({
  findings = [],
  detectedTeeth = [],
  dentitionType,
  selectedTooth,
  onSelectTooth,
}) => {
  const upperRightTeeth = [18, 17, 16, 15, 14, 13, 12, 11];
  const upperLeftTeeth = [21, 22, 23, 24, 25, 26, 27, 28];
  const lowerRightTeeth = [48, 47, 46, 45, 44, 43, 42, 41];
  const lowerLeftTeeth = [31, 32, 33, 34, 35, 36, 37, 38];

  const upperRightDeciduous = [55, 54, 53, 52, 51];
  const upperLeftDeciduous = [61, 62, 63, 64, 65];
  const lowerRightDeciduous = [85, 84, 83, 82, 81];
  const lowerLeftDeciduous = [71, 72, 73, 74, 75];

  const activeFindings = (findings || []).filter((f) => f.verificationStatus !== 'rejected');

  const hasDeciduous =
    dentitionType === 'mixed' ||
    dentitionType === 'deciduous' ||
    activeFindings.some((f) => typeof f.toothNumber === 'number' && f.toothNumber >= 51) ||
    detectedTeeth.some((t) => t.toothNumber >= 51);

  const detectedSet = new Set(detectedTeeth.map((t) => t.toothNumber));

  const getToothStatus = (toothNumber: number) => {
    const toothFindings = activeFindings
      .filter((f) => f.toothNumber === toothNumber)
      .sort((a, b) => (STATUS_PRIORITY[a.type] ?? 99) - (STATUS_PRIORITY[b.type] ?? 99));

    const primary = toothFindings[0];
    const extraCount = Math.max(0, toothFindings.length - 1);
    const fullTooltip =
      toothFindings.length > 0
        ? toothFindings.map((f) => `${f.label} (${Math.round(f.probability)}%)`).join(' · ')
        : detectedSet.has(toothNumber)
          ? 'Dente mapeado sem alterações relevantes'
          : 'Sem achado registrado';

    if (!primary) {
      if (detectedSet.has(toothNumber)) {
        return {
          status: 'healthy' as const,
          shortTag: '',
          tooltip: fullTooltip,
          extraCount: 0,
          color:
            'text-zinc-700 dark:text-zinc-300 bg-emerald-50/60 dark:bg-zinc-900/70 border-emerald-300 dark:border-emerald-500/35',
          iconColor: 'text-emerald-600/80 dark:text-emerald-400/80',
          tagColor: 'text-emerald-600 dark:text-emerald-400',
        };
      }
      return {
        status: 'neutral' as const,
        shortTag: '',
        tooltip: fullTooltip,
        extraCount: 0,
        color:
          'text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-700/60',
        iconColor: 'text-zinc-400 opacity-75',
        tagColor: 'text-zinc-400 dark:text-zinc-500',
      };
    }

    switch (primary.type) {
      case 'periapical':
        return {
          status: 'periapical' as const,
          shortTag: 'PERI',
          tooltip: fullTooltip,
          extraCount,
          color:
            'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/80 border-red-300 dark:border-red-500 shadow-xs dark:shadow-sm dark:shadow-red-500/20',
          iconColor: 'text-red-500 dark:text-red-400',
          tagColor: 'text-red-600 dark:text-red-400',
        };
      case 'caries':
        return {
          status: 'caries' as const,
          shortTag: 'CÁRIE',
          tooltip: fullTooltip,
          extraCount,
          color:
            'text-pink-700 dark:text-pink-300 bg-pink-50 dark:bg-pink-950/80 border-pink-300 dark:border-pink-500 shadow-xs dark:shadow-sm dark:shadow-pink-500/20',
          iconColor: 'text-pink-500 dark:text-pink-400',
          tagColor: 'text-pink-600 dark:text-pink-400',
        };
      case 'bone_loss':
        return {
          status: 'bone_loss' as const,
          shortTag: 'ÓSSEA',
          tooltip: fullTooltip,
          extraCount,
          color:
            'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/80 border-amber-300 dark:border-amber-500',
          iconColor: 'text-amber-500 dark:text-amber-400',
          tagColor: 'text-amber-600 dark:text-amber-300',
        };
      case 'impacted':
        return {
          status: 'impacted' as const,
          shortTag: 'INCL',
          tooltip: fullTooltip,
          extraCount,
          color:
            'text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/80 border-purple-300 dark:border-purple-500',
          iconColor: 'text-purple-500 dark:text-purple-400',
          tagColor: 'text-purple-600 dark:text-purple-300',
        };
      case 'endodontic':
        return {
          status: 'endodontic' as const,
          shortTag: 'ENDO',
          tooltip: fullTooltip,
          extraCount,
          color:
            'text-cyan-700 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950/80 border-cyan-300 dark:border-cyan-500',
          iconColor: 'text-cyan-600 dark:text-cyan-400',
          tagColor: 'text-cyan-700 dark:text-cyan-300',
        };
      case 'implant':
        return {
          status: 'implant' as const,
          shortTag: 'IMPL',
          tooltip: fullTooltip,
          extraCount,
          color:
            'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/80 border-indigo-300 dark:border-indigo-500',
          iconColor: 'text-indigo-500 dark:text-indigo-400',
          tagColor: 'text-indigo-600 dark:text-indigo-300',
        };
      case 'pontic':
        return {
          status: 'pontic' as const,
          shortTag: 'PONT',
          tooltip: fullTooltip,
          extraCount,
          color:
            'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/80 border-sky-300 dark:border-sky-500',
          iconColor: 'text-sky-500 dark:text-sky-400',
          tagColor: 'text-sky-600 dark:text-sky-300',
        };
      case 'restoration':
        return {
          status: 'restoration' as const,
          shortTag: 'REST',
          tooltip: fullTooltip,
          extraCount,
          color:
            'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/80 border-blue-300 dark:border-blue-500',
          iconColor: 'text-blue-500 dark:text-blue-400',
          tagColor: 'text-blue-600 dark:text-blue-300',
        };
      case 'tooth_germ':
        return {
          status: 'tooth_germ' as const,
          shortTag: 'GERM',
          tooltip: fullTooltip,
          extraCount,
          color:
            'text-teal-700 dark:text-teal-300 bg-teal-50/70 dark:bg-teal-950/45 border-teal-400/80 dark:border-teal-500/60 border-dashed',
          iconColor: 'text-teal-500 dark:text-teal-400',
          tagColor: 'text-teal-600 dark:text-teal-300',
        };
      case 'missing':
        return {
          status: 'missing' as const,
          shortTag: 'AUS',
          tooltip: fullTooltip,
          extraCount,
          color:
            'text-rose-600 dark:text-slate-300 bg-rose-50/80 dark:bg-slate-900/70 border-rose-200 dark:border-rose-500/50',
          iconColor: 'text-rose-500 dark:text-rose-400',
          tagColor: 'text-rose-600 dark:text-rose-400',
        };
      default:
        return {
          status: 'healthy' as const,
          shortTag: '',
          tooltip: fullTooltip,
          extraCount,
          color:
            'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-500/40',
          iconColor: 'text-emerald-600 dark:text-emerald-400',
          tagColor: 'text-emerald-600 dark:text-emerald-400',
        };
    }
  };

  const cardHeightClass = hasDeciduous ? 'h-[45px] sm:h-[49px]' : 'h-[52px] sm:h-[58px]';
  const cardWidthClass = 'flex-1 min-w-[16px] sm:min-w-[29px] max-w-[44px]';

  const renderToothCard = (toothNumber: number) => {
    const { status, shortTag, tooltip, extraCount, color, iconColor, tagColor } =
      getToothStatus(toothNumber);
    const isSelected = selectedTooth === toothNumber;

    return (
      <button
        key={toothNumber}
        type="button"
        onClick={() => onSelectTooth(toothNumber)}
        className={`group relative flex flex-col items-center justify-between p-1 ${cardWidthClass} ${cardHeightClass} rounded-lg border transition-colors duration-150 select-none cursor-pointer ${
          isSelected
            ? 'ring-2 ring-indigo-500 dark:ring-indigo-400 ring-offset-1 ring-offset-white dark:ring-offset-zinc-950 scale-105 z-10 bg-indigo-50 dark:bg-zinc-800 border-indigo-500 dark:border-indigo-400 text-indigo-900 dark:text-zinc-100 shadow-lg'
            : `${color} hover:brightness-95 dark:hover:brightness-125 hover:border-zinc-400 dark:hover:border-zinc-500`
        }`}
        title={`Dente ${toothNumber}: ${tooltip}`}
      >
        {extraCount > 0 && (
          <span className="absolute -top-1.5 -right-1 px-1 min-w-[15px] h-3.5 rounded-full bg-indigo-600 dark:bg-indigo-500 text-white text-[8px] font-mono tabular-nums font-bold flex items-center justify-center shadow z-10">
            +{extraCount}
          </span>
        )}

        <span className="text-[10px] font-mono tabular-nums font-bold leading-none tracking-tight">
          {toothNumber}
        </span>

        <div className="w-4 h-4 sm:h-5 flex items-center justify-center">
          {status === 'missing' ? (
            <XCircle className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
          ) : status === 'implant' ? (
            <svg className={`w-3.5 h-4 fill-current ${iconColor}`} viewBox="0 0 24 24">
              <path d="M8 3h8v4H8V3zm1 5h6l-1 3H10L9 8zm1.2 4h3.6l-.8 3h-2l-.8-3zm1 4h1.6l-.8 5-.8-5z" />
            </svg>
          ) : (
            <div className="relative">
              <svg
                className={`w-3.5 h-4 fill-current ${iconColor} ${
                  status === 'impacted' ? 'transform rotate-45' : ''
                } ${status === 'tooth_germ' ? 'opacity-80' : ''} ${
                  status === 'neutral' ? 'group-hover:text-zinc-600 dark:group-hover:text-zinc-200' : ''
                }`}
                viewBox="0 0 24 24"
              >
                <path d="M12 2C8 2 6 5 6 9c0 5 2 13 6 13s6-8 6-13c0-4-2-7-6-7z" />
              </svg>
              {(status === 'caries' || status === 'periapical') && (
                <span
                  className={`absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full ring-1 ring-white ${
                    status === 'periapical' ? 'bg-red-500' : 'bg-pink-500'
                  }`}
                />
              )}
              {status === 'endodontic' && (
                <span className="absolute inset-y-0.5 left-1/2 -translate-x-1/2 w-[2px] bg-white/95 rounded-full" />
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-0.5 h-2.5">
          {shortTag ? (
            <span className={`text-[8px] font-semibold font-mono tabular-nums leading-none ${tagColor}`}>
              {shortTag}
            </span>
          ) : (
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                status === 'healthy'
                  ? 'bg-emerald-500/80'
                  : 'bg-zinc-300 dark:bg-zinc-600 group-hover:bg-zinc-400'
              }`}
            />
          )}
        </div>
      </button>
    );
  };

  const renderSpacer = (key: string) => (
    <div key={key} className={`${cardWidthClass} ${cardHeightClass} pointer-events-none opacity-0`} aria-hidden="true" />
  );

  return (
    <div className="bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md border-t border-zinc-200 dark:border-zinc-800/80 px-2.5 py-1.5 flex flex-col gap-1.5 w-full shrink-0 select-none">
      <div className="flex items-center justify-between px-1 text-[10px] font-medium text-zinc-500 dark:text-zinc-400 gap-2 flex-wrap">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-zinc-800 dark:text-zinc-200 uppercase tracking-wider text-[10px]">
            Régua Odontograma
          </span>
          <span className="text-zinc-300 dark:text-zinc-600">|</span>
          <span className="text-[10px] hidden sm:inline">Clique em um dente para focalizar na radiografia</span>
        </div>

        <div className="hidden md:flex items-center gap-2 text-[9.5px] font-mono tabular-nums flex-wrap">
          <span className="flex items-center gap-1 text-pink-600 dark:text-pink-400">
            <span className="w-1.5 h-1.5 rounded-full bg-pink-500" /> Cárie
          </span>
          <span className="flex items-center gap-1 text-cyan-600 dark:text-cyan-400">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" /> Endo
          </span>
          <span className="flex items-center gap-1 text-red-600 dark:text-red-400">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500" /> Periapical
          </span>
          <span className="flex items-center gap-1 text-purple-600 dark:text-purple-400">
            <span className="w-1.5 h-1.5 rounded-full bg-purple-500" /> Incluso
          </span>
          <span className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" /> Implante
          </span>
          <span className="flex items-center gap-1 text-blue-600 dark:text-blue-400">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500" /> Rest.
          </span>
          <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> Óssea
          </span>
          {hasDeciduous && (
            <span className="flex items-center gap-1 text-teal-600 dark:text-teal-400">
              <span className="w-1.5 h-1.5 rounded-full bg-teal-500" /> Germe
            </span>
          )}
          <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Hígido
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-1 overflow-x-auto pb-0.5 scrollbar-thin scrollbar-thumb-zinc-300 dark:scrollbar-thumb-zinc-700 scrollbar-track-transparent">
        {/* Permanent Upper: 18..11 | 21..28 */}
        <div className="flex items-center gap-1 w-full min-w-0 sm:min-w-[560px]">
          <span className="text-[9px] font-mono tabular-nums uppercase text-zinc-400 dark:text-zinc-500 w-7 sm:w-12 shrink-0 text-right pr-1">
            Sup:
          </span>
          {upperRightTeeth.map(renderToothCard)}
          <div className="w-px h-7 bg-zinc-300 dark:bg-zinc-700/80 mx-0.5 shrink-0" />
          {upperLeftTeeth.map(renderToothCard)}
        </div>

        {/* Deciduous Upper (aligned under 15..11 | 21..25): 55..51 | 61..65 */}
        {hasDeciduous && (
          <div className="flex items-center gap-1 w-full min-w-0 sm:min-w-[560px]">
            <span className="text-[8.5px] font-mono tabular-nums uppercase text-teal-600 dark:text-teal-400/90 w-7 sm:w-12 shrink-0 text-right pr-1">
              Dec Sup:
            </span>
            {renderSpacer('ds-l1')}
            {renderSpacer('ds-l2')}
            {renderSpacer('ds-l3')}
            {upperRightDeciduous.map(renderToothCard)}
            <div className="w-px h-6 bg-teal-300/60 dark:bg-teal-700/60 mx-0.5 shrink-0" />
            {upperLeftDeciduous.map(renderToothCard)}
            {renderSpacer('ds-r1')}
            {renderSpacer('ds-r2')}
            {renderSpacer('ds-r3')}
          </div>
        )}

        {/* Deciduous Lower (aligned under 45..41 | 31..35): 85..81 | 71..75 */}
        {hasDeciduous && (
          <div className="flex items-center gap-1 w-full min-w-0 sm:min-w-[560px]">
            <span className="text-[8.5px] font-mono tabular-nums uppercase text-teal-600 dark:text-teal-400/90 w-7 sm:w-12 shrink-0 text-right pr-1">
              Dec Inf:
            </span>
            {renderSpacer('di-l1')}
            {renderSpacer('di-l2')}
            {renderSpacer('di-l3')}
            {lowerRightDeciduous.map(renderToothCard)}
            <div className="w-px h-6 bg-teal-300/60 dark:bg-teal-700/60 mx-0.5 shrink-0" />
            {lowerLeftDeciduous.map(renderToothCard)}
            {renderSpacer('di-r1')}
            {renderSpacer('di-r2')}
            {renderSpacer('di-r3')}
          </div>
        )}

        {/* Permanent Lower: 48..41 | 31..38 */}
        <div className="flex items-center gap-1 w-full min-w-0 sm:min-w-[560px]">
          <span className="text-[9px] font-mono tabular-nums uppercase text-zinc-400 dark:text-zinc-500 w-7 sm:w-12 shrink-0 text-right pr-1">
            Inf:
          </span>
          {lowerRightTeeth.map(renderToothCard)}
          <div className="w-px h-7 bg-zinc-300 dark:bg-zinc-700/80 mx-0.5 shrink-0" />
          {lowerLeftTeeth.map(renderToothCard)}
        </div>
      </div>
    </div>
  );
};
