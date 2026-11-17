import React from 'react';
import { RadiographicFinding } from '../../data/radiologyMockData';
import { AlertCircle, CheckCircle2, XCircle, Sparkles } from 'lucide-react';

interface DentalArchBottomBarProps {
  findings: RadiographicFinding[];
  selectedTooth: number | null;
  onSelectTooth: (toothNumber: number) => void;
}

export const DentalArchBottomBar: React.FC<DentalArchBottomBarProps> = ({
  findings = [],
  selectedTooth,
  onSelectTooth
}) => {
  // Split into Upper and Lower arches
  const upperTeeth = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
  const lowerTeeth = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

  const getToothStatus = (toothNumber: number) => {
    const finding = (findings || []).find(f => f.toothNumber === toothNumber);
    if (!finding) return { status: 'healthy', label: 'Hígido', color: 'text-zinc-400 bg-zinc-800/40 border-zinc-700/60' };
    
    switch (finding.type) {
      case 'caries':
        return { 
          status: 'caries', 
          label: `Cárie (${finding.probability}%)`, 
          color: 'text-pink-300 bg-pink-950/80 border-pink-500 shadow-sm shadow-pink-500/20' 
        };
      case 'impacted':
        return { 
          status: 'impacted', 
          label: 'Incluso', 
          color: 'text-purple-300 bg-purple-950/80 border-purple-500' 
        };
      case 'restoration':
        return { 
          status: 'restoration', 
          label: 'Restaurado', 
          color: 'text-blue-300 bg-blue-950/80 border-blue-500' 
        };
      case 'missing':
        return { 
          status: 'missing', 
          label: 'Ausente', 
          color: 'text-red-400 bg-red-950/80 border-red-500/60' 
        };
      default:
        return { 
          status: 'healthy', 
          label: 'Hígido', 
          color: 'text-emerald-400 bg-emerald-950/60 border-emerald-500/40' 
        };
    }
  };

  const renderToothCard = (toothNumber: number) => {
    const { status, label, color } = getToothStatus(toothNumber);
    const isSelected = selectedTooth === toothNumber;

    return (
      <button
        key={toothNumber}
        type="button"
        onClick={() => onSelectTooth(toothNumber)}
        className={`group relative flex flex-col items-center justify-between p-1.5 min-w-[38px] sm:min-w-[44px] h-[58px] sm:h-[64px] rounded-lg border transition-all duration-150 shrink-0 select-none ${
          isSelected 
            ? 'ring-2 ring-indigo-400 ring-offset-2 ring-offset-zinc-950 scale-105 z-10 bg-zinc-800 border-indigo-400 shadow-lg' 
            : `${color} hover:brightness-125 hover:border-zinc-500`
        }`}
        title={`Dente ${toothNumber}: ${label}`}
      >
        {/* Tooth Number */}
        <span className="text-[11px] font-mono font-bold leading-none tracking-tight">
          {toothNumber}
        </span>

        {/* Tooth SVG Icon Silhouette */}
        <div className="w-5 h-6 flex items-center justify-center my-0.5">
          {status === 'missing' ? (
            <XCircle className="w-4 h-4 text-red-400" />
          ) : status === 'caries' ? (
            <div className="relative">
              <svg className="w-4 h-5 text-pink-400 fill-current opacity-90" viewBox="0 0 24 24">
                <path d="M12 2C8 2 6 5 6 9c0 5 2 13 6 13s6-8 6-13c0-4-2-7-6-7z" />
              </svg>
              <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-pink-500 ring-1 ring-white animate-pulse" />
            </div>
          ) : status === 'impacted' ? (
            <svg className="w-4 h-5 text-purple-400 fill-current transform rotate-45" viewBox="0 0 24 24">
              <path d="M12 2C8 2 6 5 6 9c0 5 2 13 6 13s6-8 6-13c0-4-2-7-6-7z" />
            </svg>
          ) : status === 'restoration' ? (
            <svg className="w-4 h-5 text-blue-400 fill-current" viewBox="0 0 24 24">
              <path d="M12 2C8 2 6 5 6 9c0 5 2 13 6 13s6-8 6-13c0-4-2-7-6-7z" />
            </svg>
          ) : (
            <svg className="w-4 h-5 text-zinc-400 fill-current opacity-70 group-hover:text-zinc-200" viewBox="0 0 24 24">
              <path d="M12 2C8 2 6 5 6 9c0 5 2 13 6 13s6-8 6-13c0-4-2-7-6-7z" />
            </svg>
          )}
        </div>

        {/* Status dot / indicator */}
        <div className="flex items-center gap-0.5">
          {status === 'caries' && (
            <span className="text-[9px] font-extrabold text-pink-400 font-mono">
              CÁRIE
            </span>
          )}
          {status === 'impacted' && (
            <span className="text-[9px] font-bold text-purple-300 font-mono">
              INCL
            </span>
          )}
          {status === 'restoration' && (
            <span className="text-[9px] font-semibold text-blue-300 font-mono">
              REST
            </span>
          )}
          {status === 'healthy' && (
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-600 group-hover:bg-zinc-400" />
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="bg-zinc-950/95 backdrop-blur-md border-t border-zinc-800/80 px-3 py-2 flex flex-col gap-2 w-full shrink-0 select-none">
      <div className="flex items-center justify-between px-1 text-[11px] font-medium text-zinc-400">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-zinc-200 uppercase tracking-wider text-[10px]">
            Régua Odontograma
          </span>
          <span className="text-zinc-600">|</span>
          <span className="text-[11px]">Clique em um dente para focalizar a lesão e detalhes na radiografia</span>
        </div>

        {/* Quick Legend */}
        <div className="hidden sm:flex items-center gap-3 text-[10px] font-mono">
          <span className="flex items-center gap-1 text-pink-400">
            <span className="w-2 h-2 rounded-full bg-pink-500" /> Cárie
          </span>
          <span className="flex items-center gap-1 text-purple-400">
            <span className="w-2 h-2 rounded-full bg-purple-500" /> Incluso
          </span>
          <span className="flex items-center gap-1 text-blue-400">
            <span className="w-2 h-2 rounded-full bg-blue-500" /> Restaurado
          </span>
          <span className="flex items-center gap-1 text-emerald-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Hígido
          </span>
        </div>
      </div>

      {/* Teeth Scrollable Strip */}
      <div className="flex flex-col gap-1.5 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
        {/* Upper Arch */}
        <div className="flex items-center gap-1 min-w-max">
          <span className="text-[9px] font-mono uppercase text-zinc-500 w-7 shrink-0 text-right pr-1">
            Sup:
          </span>
          {upperTeeth.map(renderToothCard)}
        </div>

        {/* Lower Arch */}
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
