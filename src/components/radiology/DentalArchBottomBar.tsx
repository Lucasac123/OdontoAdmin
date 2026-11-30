import React from 'react';
import { DetectedTooth, RadiographicFinding } from '../../data/radiologyMockData';
import { XCircle } from 'lucide-react';

interface DentalArchBottomBarProps {
  findings: RadiographicFinding[];
  detectedTeeth?: DetectedTooth[];
  selectedTooth: number | null;
  onSelectTooth: (toothNumber: number) => void;
}

const STATUS_PRIORITY: Record<RadiographicFinding['type'], number> = {
  periapical: 1,
  caries: 2,
  bone_loss: 3,
  impacted: 4,
  endodontic: 5,
  restoration: 6,
  missing: 7,
  anatomical: 8,
  healthy: 9,
};

export const DentalArchBottomBar: React.FC<DentalArchBottomBarProps> = ({
  findings = [],
  detectedTeeth = [],
  selectedTooth,
  onSelectTooth,
}) => {
  const upperTeeth = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
  const lowerTeeth = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

  const detectedSet = new Set(detectedTeeth.map((t) => t.toothNumber));

  const getToothStatus = (toothNumber: number) => {
    const toothFindings = (findings || [])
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
          color: 'text-zinc-300 bg-zinc-900/70 border-emerald-500/35',
          iconColor: 'text-emerald-400/80',
          tagColor: 'text-emerald-400',
        };
      }
      return {
        status: 'neutral' as const,
        shortTag: '',
        tooltip: fullTooltip,
        extraCount: 0,
        color: 'text-zinc-400 bg-zinc-800/40 border-zinc-700/60',
        iconColor: 'text-zinc-400 opacity-70',
        tagColor: 'text-zinc-500',
      };
    }

    switch (primary.type) {
      case 'periapical':
        return {
          status: 'periapical' as const,
          shortTag: 'PERI',
          tooltip: fullTooltip,
          extraCount,
          color: 'text-red-300 bg-red-950/80 border-red-500 shadow-sm shadow-red-500/20',
          iconColor: 'text-red-400',
          tagColor: 'text-red-400',
        };
      case 'caries':
        return {
          status: 'caries' as const,
          shortTag: 'CÁRIE',
          tooltip: fullTooltip,
          extraCount,
          color: 'text-pink-300 bg-pink-950/80 border-pink-500 shadow-sm shadow-pink-500/20',
          iconColor: 'text-pink-400',
          tagColor: 'text-pink-400',
        };
      case 'bone_loss':
        return {
          status: 'bone_loss' as const,
          shortTag: 'ÓSSEA',
          tooltip: fullTooltip,
          extraCount,
          color: 'text-amber-300 bg-amber-950/80 border-amber-500',
          iconColor: 'text-amber-400',
          tagColor: 'text-amber-300',
        };
      case 'impacted':
        return {
          status: 'impacted' as const,
          shortTag: 'INCL',
          tooltip: fullTooltip,
          extraCount,
          color: 'text-purple-300 bg-purple-950/80 border-purple-500',
          iconColor: 'text-purple-400',
          tagColor: 'text-purple-300',
        };
      case 'endodontic':
        return {
          status: 'endodontic' as const,
          shortTag: 'ENDO',
          tooltip: fullTooltip,
          extraCount,
          color: 'text-cyan-300 bg-cyan-950/80 border-cyan-500',
          iconColor: 'text-cyan-400',
          tagColor: 'text-cyan-300',
        };
      case 'restoration':
        return {
          status: 'restoration' as const,
          shortTag: 'REST',
          tooltip: fullTooltip,
          extraCount,
          color: 'text-blue-300 bg-blue-950/80 border-blue-500',
          iconColor: 'text-blue-400',
          tagColor: 'text-blue-300',
        };
      case 'missing':
        return {
          status: 'missing' as const,
          shortTag: 'AUS',
          tooltip: fullTooltip,
          extraCount,
          color: 'text-rose-400 bg-rose-950/50 border-rose-500/50',
          iconColor: 'text-rose-400',
          tagColor: 'text-rose-400',
        };
      default:
        return {
          status: 'healthy' as const,
          shortTag: '',
          tooltip: fullTooltip,
          extraCount,
          color: 'text-emerald-300 bg-emerald-950/60 border-emerald-500/40',
          iconColor: 'text-emerald-400',
          tagColor: 'text-emerald-400',
        };
    }
  };

  const renderToothCard = (toothNumber: number) => {
    const { status, shortTag, tooltip, extraCount, color, iconColor, tagColor } =
      getToothStatus(toothNumber);
    const isSelected = selectedTooth === toothNumber;

    return (
      <button
        key={toothNumber}
        type="button"
        onClick={() => onSelectTooth(toothNumber)}
        className={`group relative flex flex-col items-center justify-between p-1.5 min-w-[38px] sm:min-w-[44px] h-[58px] sm:h-[64px] rounded-lg border transition-all duration-150 shrink-0 select-none cursor-pointer ${
          isSelected
            ? 'ring-2 ring-indigo-400 ring-offset-2 ring-offset-zinc-950 scale-105 z-10 bg-zinc-800 border-indigo-400 shadow-lg'
            : `${color} hover:brightness-125 hover:border-zinc-500`
        }`}
        title={`Dente ${toothNumber}: ${tooltip}`}
      >
        {extraCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 px-1 min-w-[16px] h-4 rounded-full bg-indigo-500 text-white text-[9px] font-mono font-bold flex items-center justify-center shadow">
            +{extraCount}
          </span>
        )}

        <span className="text-[11px] font-mono font-bold leading-none tracking-tight">
          {toothNumber}
        </span>

        <div className="w-5 h-6 flex items-center justify-center my-0.5">
          {status === 'missing' ? (
            <XCircle className="w-4 h-4 text-rose-400" />
          ) : (
            <div className="relative">
              <svg
                className={`w-4 h-5 fill-current ${iconColor} ${
                  status === 'impacted' ? 'transform rotate-45' : ''
                } ${status === 'neutral' ? 'group-hover:text-zinc-200' : ''}`}
                viewBox="0 0 24 24"
              >
                <path d="M12 2C8 2 6 5 6 9c0 5 2 13 6 13s6-8 6-13c0-4-2-7-6-7z" />
              </svg>
              {(status === 'caries' || status === 'periapical') && (
                <span
                  className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-1 ring-white animate-pulse ${
                    status === 'periapical' ? 'bg-red-500' : 'bg-pink-500'
                  }`}
                />
              )}
              {status === 'endodontic' && (
                <span className="absolute inset-y-1 left-1/2 -translate-x-1/2 w-[2px] bg-white/90 rounded-full" />
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-0.5 h-3">
          {shortTag ? (
            <span className={`text-[9px] font-extrabold font-mono leading-none ${tagColor}`}>
              {shortTag}
            </span>
          ) : (
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                status === 'healthy'
                  ? 'bg-emerald-500/80'
                  : 'bg-zinc-600 group-hover:bg-zinc-400'
              }`}
            />
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="bg-zinc-950/95 backdrop-blur-md border-t border-zinc-800/80 px-3 py-2 flex flex-col gap-2 w-full shrink-0 select-none">
      <div className="flex items-center justify-between px-1 text-[11px] font-medium text-zinc-400 gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-zinc-200 uppercase tracking-wider text-[10px]">
            Régua Odontograma
          </span>
          <span className="text-zinc-600">|</span>
          <span className="text-[11px]">Clique em um dente para focalizar na radiografia</span>
        </div>

        <div className="hidden md:flex items-center gap-2.5 text-[10px] font-mono">
          <span className="flex items-center gap-1 text-pink-400">
            <span className="w-2 h-2 rounded-full bg-pink-500" /> Cárie
          </span>
          <span className="flex items-center gap-1 text-cyan-400">
            <span className="w-2 h-2 rounded-full bg-cyan-500" /> Endo
          </span>
          <span className="flex items-center gap-1 text-red-400">
            <span className="w-2 h-2 rounded-full bg-red-500" /> Periapical
          </span>
          <span className="flex items-center gap-1 text-purple-400">
            <span className="w-2 h-2 rounded-full bg-purple-500" /> Incluso
          </span>
          <span className="flex items-center gap-1 text-blue-400">
            <span className="w-2 h-2 rounded-full bg-blue-500" /> Restaurado
          </span>
          <span className="flex items-center gap-1 text-amber-400">
            <span className="w-2 h-2 rounded-full bg-amber-500" /> Óssea
          </span>
          <span className="flex items-center gap-1 text-emerald-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Hígido
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
        <div className="flex items-center gap-1 min-w-max">
          <span className="text-[9px] font-mono uppercase text-zinc-500 w-7 shrink-0 text-right pr-1">
            Sup:
          </span>
          {upperTeeth.map(renderToothCard)}
        </div>

        <div className="flex items-center gap-1 min-w-max">
          <span className="text-[9px] font-mono uppercase text-zinc-500 w-7 shrink-0 text-right pr-1">
            Inf:
          </span>
          {lowerTeeth.map(renderToothCard)}
        </div>
      </div>
    </div>
  );
};
