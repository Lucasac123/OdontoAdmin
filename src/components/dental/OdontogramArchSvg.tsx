import React from 'react';
import { FaceKey } from './dentalAnatomyData';
import { DentalSvgDefs } from './DentalSvgDefs';
import { RealisticToothSvg, ToothStatus } from './RealisticToothSvg';
import { PeriodontalToothRisk } from '../../services/clinicalSyncService';

export interface OdontogramToothState {
  id?: number;
  status: ToothStatus;
  statuses?: ToothStatus[];
  notes?: string;
  faces?: Record<FaceKey, boolean>;
  proteseType?: 'provisorio' | 'coroa_unitaria' | 'ponte' | 'ppr' | 'total' | 'sobre_implante';
  linkedTeeth?: number[];
}

interface OdontogramArchSvgProps {
  teeth: number[][];
  teethState: Record<number, OdontogramToothState>;
  selectedTooth?: number | null;
  periodontalRiskMap?: Record<number, PeriodontalToothRisk>;
  svgPrefix: string;
  isPrint?: boolean;
  onSelectTooth?: (id: number) => void;
  onToggleFace?: (id: number, face: FaceKey) => void;
}

const getStatusesList = (state?: OdontogramToothState | string): ToothStatus[] => {
  if (!state) return ['healthy'];
  if (typeof state === 'string') return [state as ToothStatus];
  if (state.statuses && state.statuses.length > 0) return state.statuses;
  return [state.status || 'healthy'];
};

export const OdontogramArchSvg: React.FC<OdontogramArchSvgProps> = ({
  teeth,
  teethState,
  selectedTooth = null,
  periodontalRiskMap = {},
  svgPrefix,
  isPrint = false,
  onSelectTooth,
  onToggleFace,
}) => {
  const isAdult = teeth[0].length > 10;
  const toothSlotWidth = 48;
  const step = isAdult ? 49 : 60;
  const midlineGap = isAdult ? 14 : 18;
  const halfCount = Math.floor(teeth[0].length / 2);

  const totalArchWidth =
    (teeth[0].length - 1) * step + midlineGap + toothSlotWidth;
  const viewBoxWidth = 860;
  const viewBoxHeight = 382;
  const offset = (viewBoxWidth - totalArchWidth) / 2;

  const upperY = 20;
  const lowerY = 202;

  const getToothX = (index: number) =>
    index * step + (index >= halfCount ? midlineGap : 0);

  const getToothCoords = (toothId: number) => {
    let row = -1;
    let index = -1;
    if (teeth[0].includes(toothId)) {
      row = 0;
      index = teeth[0].indexOf(toothId);
    } else if (teeth[1].includes(toothId)) {
      row = 1;
      index = teeth[1].indexOf(toothId);
    }
    if (row === -1 || index === -1) return null;

    const x = offset + getToothX(index) + toothSlotWidth / 2;
    const crownY = row === 0 ? upperY + 72 : lowerY + 86;
    const gingivalY = row === 0 ? upperY + 52 : lowerY + 106;
    return { x, y: crownY, gingivalY, isUpper: row === 0 };
  };

  const resolveEffectiveTooth = (id: number) => {
    const raw = teethState[id] as OdontogramToothState | string | undefined;
    const state: OdontogramToothState =
      typeof raw === 'string'
        ? { id, status: raw as ToothStatus, notes: '' }
        : raw || { id, status: 'healthy', notes: '' };

    const effectiveStatuses = [...getStatusesList(state)];
    let effectiveStatus = effectiveStatuses[0] || 'healthy';
    let effectiveProteseType = state.proteseType;
    let isLinkedByProtese = false;

    if (!effectiveStatuses.includes('protese')) {
      const linkingTooth = Object.values(teethState).find((t) => {
        if (!t || typeof t === 'string') return false;
        const tStatuses = getStatusesList(t);
        return tStatuses.includes('protese') && t.linkedTeeth?.includes(id);
      });
      if (linkingTooth && typeof linkingTooth !== 'string') {
        effectiveStatus = 'protese';
        effectiveProteseType = linkingTooth.proteseType;
        isLinkedByProtese = true;
        effectiveStatuses.push('protese');
      }
    }

    return {
      state,
      effectiveStatus,
      effectiveStatuses,
      effectiveProteseType,
      isLinkedByProtese,
    };
  };

  const hasArchTotalDenture = (archList: number[]) =>
    archList.some((id) => {
      const st = teethState[id];
      if (!st || typeof st === 'string') return false;
      return getStatusesList(st).includes('protese') && st.proteseType === 'total';
    });

  const renderTotalDentureFlange = (archList: number[], isUpper: boolean) => {
    if (!hasArchTotalDenture(archList)) return null;
    const startCoords = getToothCoords(archList[0]);
    const endCoords = getToothCoords(archList[archList.length - 1]);
    if (!startCoords || !endCoords) return null;

    const y = isUpper ? upperY + 56 : lowerY + 102;
    const x1 = startCoords.x - 18;
    const x2 = endCoords.x + 18;
    const gumHeight = 16;
    const topY = isUpper ? y - gumHeight : y;

    return (
      <g key={isUpper ? 'upper-total' : 'lower-total'}>
        <rect
          x={x1}
          y={topY}
          width={x2 - x1}
          height={gumHeight}
          rx="8"
          fill={`url(#${svgPrefix}-acrylic-gum)`}
          stroke="#E11D48"
          strokeWidth="0.9"
          strokeOpacity="0.45"
        />
        <line
          x1={x1 + 10}
          y1={topY + (isUpper ? 4 : gumHeight - 4)}
          x2={x2 - 10}
          y2={topY + (isUpper ? 4 : gumHeight - 4)}
          stroke="#FFFFFF"
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity="0.45"
        />
      </g>
    );
  };

  const renderProstheticConnections = () => {
    return Object.entries(teethState).map(([idStr, rawState]) => {
      if (!rawState || typeof rawState === 'string') return null;
      const id = parseInt(idStr, 10);
      const statuses = getStatusesList(rawState);
      if (!statuses.includes('protese') || !rawState.linkedTeeth || rawState.linkedTeeth.length === 0) {
        return null;
      }

      const startCoords = getToothCoords(id);
      if (!startCoords) return null;

      return rawState.linkedTeeth.map((targetId) => {
        const targetRaw = teethState[targetId];
        const hasBidirectional =
          targetRaw && typeof targetRaw !== 'string' && targetRaw.linkedTeeth?.includes(id);
        if (hasBidirectional && id >= targetId) return null;

        const endCoords = getToothCoords(targetId);
        if (!endCoords) return null;

        const { proteseType } = rawState;
        const midX = (startCoords.x + endCoords.x) / 2;

        if (proteseType === 'provisorio') {
          const arcY = startCoords.isUpper ? startCoords.y - 10 : startCoords.y + 10;
          return (
            <path
              key={`${id}-${targetId}`}
              d={`M ${startCoords.x} ${startCoords.y} Q ${midX} ${arcY} ${endCoords.x} ${endCoords.y}`}
              fill="none"
              stroke="#EAB308"
              strokeWidth="4"
              strokeDasharray="5 3"
              strokeLinecap="round"
              opacity="0.88"
            />
          );
        }

        if (proteseType === 'ponte' || proteseType === 'coroa_unitaria') {
          const arcY = startCoords.isUpper ? startCoords.y - 8 : startCoords.y + 8;
          return (
            <g key={`${id}-${targetId}`}>
              <path
                d={`M ${startCoords.x} ${startCoords.y} Q ${midX} ${arcY} ${endCoords.x} ${endCoords.y}`}
                fill="none"
                stroke="#94A3B8"
                strokeWidth="7.5"
                strokeLinecap="round"
              />
              <path
                d={`M ${startCoords.x} ${startCoords.y} Q ${midX} ${arcY} ${endCoords.x} ${endCoords.y}`}
                fill="none"
                stroke={`url(#${svgPrefix}-porcelain)`}
                strokeWidth="4.8"
                strokeLinecap="round"
              />
            </g>
          );
        }

        if (proteseType === 'ppr') {
          const controlY = startCoords.isUpper ? startCoords.y - 18 : startCoords.y + 18;
          return (
            <g key={`${id}-${targetId}`}>
              {/* Barra metálica Co-Cr */}
              <path
                d={`M ${startCoords.x} ${startCoords.y} Q ${midX} ${controlY} ${endCoords.x} ${endCoords.y}`}
                fill="none"
                stroke="#475569"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d={`M ${startCoords.x} ${startCoords.y} Q ${midX} ${controlY} ${endCoords.x} ${endCoords.y}`}
                fill="none"
                stroke="#CBD5E1"
                strokeWidth="1.1"
                strokeLinecap="round"
              />
              {/* Grampos circunferenciais */}
              <path
                d={`M ${startCoords.x - 9} ${startCoords.y - 3} Q ${startCoords.x} ${startCoords.y + 10} ${startCoords.x + 9} ${startCoords.y - 3}`}
                fill="none"
                stroke="#334155"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <path
                d={`M ${endCoords.x - 9} ${endCoords.y - 3} Q ${endCoords.x} ${endCoords.y + 10} ${endCoords.x + 9} ${endCoords.y - 3}`}
                fill="none"
                stroke="#334155"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </g>
          );
        }

        if (proteseType === 'sobre_implante') {
          const barY = startCoords.gingivalY;
          return (
            <g key={`${id}-${targetId}`}>
              <path
                d={`M ${startCoords.x} ${barY} L ${endCoords.x} ${barY}`}
                fill="none"
                stroke="#334155"
                strokeWidth="5"
                strokeLinecap="round"
              />
              <path
                d={`M ${startCoords.x} ${barY} L ${endCoords.x} ${barY}`}
                fill="none"
                stroke="#CBD5E1"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <circle cx={startCoords.x} cy={barY} r="3" fill="#F59E0B" stroke="#92400E" strokeWidth="0.7" />
              <circle cx={endCoords.x} cy={barY} r="3" fill="#F59E0B" stroke="#92400E" strokeWidth="0.7" />
            </g>
          );
        }

        return null;
      });
    });
  };

  return (
    <svg
      viewBox={`0 0 ${viewBoxWidth} ${viewBoxHeight}`}
      className="w-full h-auto max-w-5xl mx-auto drop-shadow-xs overflow-visible"
    >
      <DentalSvgDefs prefix={svgPrefix} />

      {/* Linhas de Referência Anatômica (Linha Média + Plano Oclusal) */}
      <line
        x1={viewBoxWidth / 2}
        y1="14"
        x2={viewBoxWidth / 2}
        y2={viewBoxHeight - 14}
        stroke={isPrint ? '#94A3B8' : 'currentColor'}
        strokeWidth="1.1"
        strokeDasharray="4 4"
        className={isPrint ? '' : 'text-zinc-300 dark:text-zinc-700'}
      />
      <line
        x1="18"
        y1={viewBoxHeight / 2}
        x2={viewBoxWidth - 18}
        y2={viewBoxHeight / 2}
        stroke={isPrint ? '#CBD5E1' : 'currentColor'}
        strokeWidth="1"
        strokeDasharray="3 3"
        className={isPrint ? '' : 'text-zinc-200 dark:text-zinc-800'}
      />

      {/* Camada de Próteses Totais e Conexões Protéticas */}
      <g>
        {renderTotalDentureFlange(teeth[0], true)}
        {renderTotalDentureFlange(teeth[1], false)}
        {renderProstheticConnections()}
      </g>

      {/* Rótulos de Arcada e Quadrantes (Direito / Esquerdo) */}
      <text
        x={viewBoxWidth / 2}
        y="12"
        textAnchor="middle"
        fontSize="9.5"
        fontWeight="800"
        letterSpacing="0.18em"
        fill={isPrint ? '#475569' : '#71717A'}
        className="font-sans uppercase select-none"
      >
        ARCADA SUPERIOR
      </text>
      <text
        x="16"
        y={viewBoxHeight / 2 - 5}
        fontSize="8.5"
        fontWeight="700"
        fill={isPrint ? '#64748B' : '#94A3B8'}
        className="font-sans uppercase select-none"
      >
        DIR
      </text>
      <text
        x={viewBoxWidth - 16}
        y={viewBoxHeight / 2 - 5}
        textAnchor="end"
        fontSize="8.5"
        fontWeight="700"
        fill={isPrint ? '#64748B' : '#94A3B8'}
        className="font-sans uppercase select-none"
      >
        ESQ
      </text>

      {/* Arcada Superior */}
      <g transform={`translate(${offset}, ${upperY})`}>
        {teeth[0].map((id, index) => {
          const resolved = resolveEffectiveTooth(id);
          return (
            <g key={id} transform={`translate(${getToothX(index)}, 0)`}>
              <RealisticToothSvg
                id={id}
                prefix={svgPrefix}
                status={resolved.effectiveStatus}
                statuses={resolved.effectiveStatuses}
                faces={resolved.state.faces}
                isSelected={selectedTooth === id}
                proteseType={resolved.effectiveProteseType}
                isLinkedByProtese={resolved.isLinkedByProtese}
                perioRisk={periodontalRiskMap[id]}
                isPrint={isPrint}
                onClick={() => onSelectTooth?.(id)}
                onToggleFace={onToggleFace ? (face) => onToggleFace(id, face) : undefined}
              />
            </g>
          );
        })}
      </g>

      {/* Arcada Inferior */}
      <g transform={`translate(${offset}, ${lowerY})`}>
        {teeth[1].map((id, index) => {
          const resolved = resolveEffectiveTooth(id);
          return (
            <g key={id} transform={`translate(${getToothX(index)}, 0)`}>
              <RealisticToothSvg
                id={id}
                prefix={svgPrefix}
                status={resolved.effectiveStatus}
                statuses={resolved.effectiveStatuses}
                faces={resolved.state.faces}
                isSelected={selectedTooth === id}
                proteseType={resolved.effectiveProteseType}
                isLinkedByProtese={resolved.isLinkedByProtese}
                perioRisk={periodontalRiskMap[id]}
                isPrint={isPrint}
                onClick={() => onSelectTooth?.(id)}
                onToggleFace={onToggleFace ? (face) => onToggleFace(id, face) : undefined}
              />
            </g>
          );
        })}
      </g>

      <text
        x={viewBoxWidth / 2}
        y={viewBoxHeight - 4}
        textAnchor="middle"
        fontSize="9.5"
        fontWeight="800"
        letterSpacing="0.18em"
        fill={isPrint ? '#475569' : '#71717A'}
        className="font-sans uppercase select-none"
      >
        ARCADA INFERIOR
      </text>
    </svg>
  );
};
