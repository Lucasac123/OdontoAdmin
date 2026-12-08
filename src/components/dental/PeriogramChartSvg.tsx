import React from 'react';
import { getToothAnatomy, hasToothFurcation } from './dentalAnatomyData';
import { DentalSvgDefs } from './DentalSvgDefs';
import { RealisticImplantFixture } from './RealisticToothSvg';

export interface PeriogramSiteLike {
  mg?: string | number;
  ps?: string | number;
  pl?: boolean;
  ss?: boolean;
}

export interface PeriogramToothLike {
  id?: number;
  mob?: string;
  imp?: boolean;
  furc?: string;
  v?: PeriogramSiteLike[];
  p?: PeriogramSiteLike[];
}

interface PeriogramChartSvgProps {
  arch: number[];
  isUpper: boolean;
  data: Record<number, PeriogramToothLike>;
  missingTeeth: Set<number>;
  focusedTooth?: number;
  activeSurface?: 'v' | 'p';
  svgPrefix: string;
  compact?: boolean;
  onSelectToothSurface?: (toothId: number, surface: 'v' | 'p') => void;
}

const TOOTH_SLOT_WIDTH = 48;
const TOTAL_WIDTH = 16 * TOOTH_SLOT_WIDTH; // 768
const BAND_HEIGHT = 108;
const BAND_GAP = 8;
const TOTAL_HEIGHT = BAND_HEIGHT * 2 + BAND_GAP; // 224
const MM_TO_PX = 3.2;
const GRID_LEVELS = [0, 2, 4, 6, 8, 10, 12];

const parseNum = (val: unknown): number => {
  if (val === undefined || val === null || val === '') return 0;
  const parsed = parseFloat(String(val).replace(',', '.'));
  return Number.isNaN(parsed) ? 0 : parsed;
};

const parseFurcationGrade = (raw?: string): 1 | 2 | 3 | null => {
  if (!raw) return null;
  const norm = raw.trim().toUpperCase();
  if (!norm || norm === '0' || norm === '-') return null;
  if (norm.includes('III') || norm.includes('3')) return 3;
  if (norm.includes('II') || norm.includes('2')) return 2;
  if (norm.includes('I') || norm.includes('1')) return 1;
  return null;
};

/**
 * Gráfico periodontal pareado no padrão Universidade de Berna (zmk bern):
 * - Arcada Superior: Vestibular (raízes para cima) + Palatina (raízes para baixo)
 * - Arcada Inferior: Lingual (raízes para cima) + Vestibular (raízes para baixo)
 */
export const PeriogramChartSvg: React.FC<PeriogramChartSvgProps> = ({
  arch,
  isUpper,
  data,
  missingTeeth,
  focusedTooth,
  activeSurface,
  svgPrefix,
  compact = false,
  onSelectToothSurface,
}) => {
  // Superior: top='v' (rootsUp=true), bottom='p' (rootsUp=false)
  // Inferior: top='p' (rootsUp=true), bottom='v' (rootsUp=false)
  const topSurface: 'v' | 'p' = isUpper ? 'v' : 'p';
  const bottomSurface: 'v' | 'p' = isUpper ? 'p' : 'v';

  const renderFurcationMarker = (
    x: number,
    y: number,
    grade: 1 | 2 | 3,
    key: string
  ) => {
    const r = 4.2;
    return (
      <g key={key}>
        <circle
          cx={x}
          cy={y}
          r={r}
          fill={grade === 3 ? '#0F172A' : '#FFFFFF'}
          stroke="#0F172A"
          strokeWidth="1.2"
        />
        {grade === 2 && (
          <path
            d={`M ${x} ${y - r} A ${r} ${r} 0 0 0 ${x} ${y + r} Z`}
            fill="#0F172A"
          />
        )}
      </g>
    );
  };

  const renderBand = (surface: 'v' | 'p', rootsUp: boolean, yOffset: number) => {
    const cejY = rootsUp ? 54 : 56;

    // Agrupar dentes presentes em segmentos contínuos (quebra linha nos ausentes)
    const segments: Array<{
      mgPoints: Array<[number, number]>;
      psPoints: Array<[number, number]>;
    }> = [];
    let currentSeg: {
      mgPoints: Array<[number, number]>;
      psPoints: Array<[number, number]>;
    } | null = null;

    arch.forEach((toothId, tIdx) => {
      if (missingTeeth.has(toothId)) {
        if (currentSeg && currentSeg.mgPoints.length > 0) {
          segments.push(currentSeg);
        }
        currentSeg = null;
        return;
      }

      if (!currentSeg) {
        currentSeg = { mgPoints: [], psPoints: [] };
      }

      const sites = data[toothId]?.[surface];
      [0, 1, 2].forEach((idx) => {
        const site = sites?.[idx];
        const x =
          tIdx * TOOTH_SLOT_WIDTH +
          idx * (TOOTH_SLOT_WIDTH / 3) +
          TOOTH_SLOT_WIDTH / 6;
        const mgVal = parseNum(site?.mg);
        const psVal = parseNum(site?.ps);

        const yMg = rootsUp ? cejY - mgVal * MM_TO_PX : cejY + mgVal * MM_TO_PX;
        const yPs = rootsUp ? yMg - psVal * MM_TO_PX : yMg + psVal * MM_TO_PX;

        currentSeg!.mgPoints.push([x, yMg]);
        currentSeg!.psPoints.push([x, yPs]);
      });
    });

    if (currentSeg && currentSeg.mgPoints.length > 0) {
      segments.push(currentSeg);
    }

    return (
      <g transform={`translate(0, ${yOffset})`}>
        {/* Fundo sutil da faixa */}
        <rect
          x="0"
          y="0"
          width={TOTAL_WIDTH}
          height={BAND_HEIGHT}
          fill={compact ? '#FFFFFF' : 'transparent'}
        />

        {/* Dentes anatômicos em estilo Berna neutro/grafite */}
        <g>
          {arch.map((toothId, tIdx) => {
            const x = tIdx * TOOTH_SLOT_WIDTH;
            const isMissing = missingTeeth.has(toothId);
            const isFocused = focusedTooth === toothId && activeSurface === surface;
            const toothRecord = data[toothId];
            const isImplant = !isMissing && Boolean(toothRecord?.imp);
            const furcationGrade =
              !isMissing && hasToothFurcation(toothId)
                ? parseFurcationGrade(toothRecord?.furc)
                : null;

            const { template, mirrorX } = getToothAnatomy(toothId);
            const frontal = surface === 'v' ? template.vestibular : template.palatalLingual;

            // Upper palatal flips crown-up/roots-down; lower lingual flips roots-up/crown-down
            const needsVerticalFlip = surface === 'p';
            const innerTransform = [
              mirrorX ? 'translate(48, 0) scale(-1, 1)' : '',
              needsVerticalFlip ? 'translate(0, 110) scale(1, -1)' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <g
                key={`${surface}-${toothId}`}
                transform={`translate(${x}, 0)`}
                onClick={() => {
                  if (!isMissing && onSelectToothSurface) {
                    onSelectToothSurface(toothId, surface);
                  }
                }}
                className={!isMissing && onSelectToothSurface ? 'cursor-pointer' : ''}
              >
                {/* Realce do dente/face em foco */}
                {isFocused && (
                  <rect
                    x="1"
                    y="1"
                    width={TOOTH_SLOT_WIDTH - 2}
                    height={BAND_HEIGHT - 2}
                    rx="4"
                    fill="#4F46E5"
                    fillOpacity="0.1"
                    stroke="#4F46E5"
                    strokeWidth="1.4"
                    strokeDasharray="3 2"
                  />
                )}

                <g transform="scale(1, 0.98)">
                  <g transform={innerTransform || undefined} opacity={isMissing ? 0.2 : 1}>
                    {/* Raiz ou Implante */}
                    {isImplant ? (
                      <RealisticImplantFixture
                        prefix={svgPrefix}
                        neckY={frontal.implantBounds.neckY}
                        apexY={frontal.implantBounds.apexY}
                        neckWidth={frontal.implantBounds.neckWidth}
                        apexWidth={frontal.implantBounds.apexWidth}
                        showAbutment={false}
                        neutral
                      />
                    ) : (
                      <g>
                        {frontal.backRoots.map((d, i) => (
                          <path
                            key={`br-${i}`}
                            d={d}
                            fill={`url(#${svgPrefix}-berna-root-back)`}
                            stroke="#475569"
                            strokeWidth="0.75"
                            strokeLinejoin="round"
                          />
                        ))}
                        {frontal.frontRoots.map((d, i) => (
                          <path
                            key={`fr-${i}`}
                            d={d}
                            fill={`url(#${svgPrefix}-berna-root-front)`}
                            stroke="#334155"
                            strokeWidth="0.85"
                            strokeLinejoin="round"
                          />
                        ))}
                        {frontal.rootContours.map((d, i) => (
                          <path
                            key={`rc-${i}`}
                            d={d}
                            fill="none"
                            stroke="#64748B"
                            strokeWidth="0.5"
                            opacity="0.5"
                          />
                        ))}
                      </g>
                    )}

                    {/* Coroa */}
                    <path
                      d={frontal.crown}
                      fill={`url(#${svgPrefix}-berna-crown)`}
                      stroke={isFocused ? '#4F46E5' : '#1E293B'}
                      strokeWidth={isFocused ? 1.3 : 0.9}
                      strokeLinejoin="round"
                    />
                    <path
                      d={frontal.enamelHighlight}
                      fill="#FFFFFF"
                      opacity="0.65"
                    />
                    {frontal.crownDetails.map((d, i) => (
                      <path
                        key={`cd-${i}`}
                        d={d}
                        fill="none"
                        stroke="#64748B"
                        strokeWidth="0.6"
                        strokeLinecap="round"
                        opacity="0.55"
                      />
                    ))}
                    <path
                      d={frontal.cejLine}
                      fill="none"
                      stroke="#475569"
                      strokeWidth="0.75"
                      opacity="0.8"
                    />

                    {/* Marcador de Furca (○ Grade I, ◐ Grade II, ● Grade III) */}
                    {furcationGrade &&
                      !isImplant &&
                      frontal.furcationPoints?.map((fp, fIdx) =>
                        renderFurcationMarker(
                          fp.x,
                          fp.y,
                          furcationGrade,
                          `furc-${toothId}-${fIdx}`
                        )
                      )}
                  </g>
                </g>

                {/* Risco diagonal padrão Berna para dente ausente */}
                {isMissing && (
                  <line
                    x1="12"
                    y1={BAND_HEIGHT - 10}
                    x2={TOOTH_SLOT_WIDTH - 12}
                    y2="10"
                    stroke="#0F172A"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    opacity="0.65"
                  />
                )}
              </g>
            );
          })}
        </g>

        {/* Régua Milimetrada Horizontal (0, 2, 4, 6, 8, 10, 12 mm) */}
        <g className="pointer-events-none">
          {GRID_LEVELS.map((mm) => {
            const y = rootsUp ? cejY - mm * MM_TO_PX : cejY + mm * MM_TO_PX;
            const isZero = mm === 0;
            return (
              <line
                key={`grid-${mm}`}
                x1="0"
                y1={y}
                x2={TOTAL_WIDTH}
                y2={y}
                stroke={isZero ? '#475569' : '#64748B'}
                strokeWidth={isZero ? '1.15' : '0.55'}
                strokeOpacity={isZero ? 0.85 : 0.45}
              />
            );
          })}
        </g>

        {/* Curvas de Margem Gengival (Vermelho), Profundidade (Azul) e Bolsa Hachurada */}
        <g className="pointer-events-none">
          {segments.map((seg, segIdx) => {
            const mgStr = seg.mgPoints.map((p) => `${p[0]},${p[1]}`).join(' ');
            const psStr = seg.psPoints.map((p) => `${p[0]},${p[1]}`).join(' ');
            const polyPoints = [
              ...seg.mgPoints,
              ...[...seg.psPoints].reverse(),
            ]
              .map((p) => `${p[0]},${p[1]}`)
              .join(' ');

            return (
              <g key={`seg-${segIdx}`}>
                {/* Preenchimento hachurado azul da bolsa periodontal */}
                <polygon
                  points={polyPoints}
                  fill={`url(#${svgPrefix}-pocket-hatch)`}
                />
                {/* Linha de Profundidade de Sondagem (PS) - Azul */}
                <polyline
                  points={psStr}
                  fill="none"
                  stroke="#1D4ED8"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {/* Linha da Margem Gengival (MG) - Vermelha */}
                <polyline
                  points={mgStr}
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth="1.7"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </g>
            );
          })}
        </g>
      </g>
    );
  };

  return (
    <svg
      viewBox={`0 0 ${TOTAL_WIDTH} ${TOTAL_HEIGHT}`}
      className="w-full h-auto block select-none overflow-visible"
    >
      <DentalSvgDefs prefix={svgPrefix} />

      {/* Faixa Superior (Vestibular na superior / Lingual na inferior) */}
      {renderBand(topSurface, true, 0)}

      {/* Faixa Inferior (Palatina na superior / Vestibular na inferior) */}
      {renderBand(bottomSurface, false, BAND_HEIGHT + BAND_GAP)}

      {/* Divisor vertical da Linha Média (11|21 e 41|31) */}
      <line
        x1={TOTAL_WIDTH / 2}
        y1="2"
        x2={TOTAL_WIDTH / 2}
        y2={TOTAL_HEIGHT - 2}
        stroke="#0F172A"
        strokeWidth="1.4"
        opacity="0.7"
      />
    </svg>
  );
};

/**
 * Régua vertical milimetrada sincronizada para a coluna direita do gráfico de Berna.
 */
export const PeriogramRulerSvg: React.FC<{ isUpper?: boolean }> = () => {
  const topCejY = 54;
  const bottomCejY = BAND_HEIGHT + BAND_GAP + 56;

  return (
    <svg
      viewBox={`0 0 22 ${TOTAL_HEIGHT}`}
      className="w-full h-auto block select-none"
    >
      {[0, 4, 8, 12].map((mm) => (
        <text
          key={`top-${mm}`}
          x="3"
          y={topCejY - mm * MM_TO_PX + 2.5}
          fontSize="6.5"
          fontWeight="600"
          fill="#64748B"
          className="font-mono"
        >
          {mm}
        </text>
      ))}
      {[0, 4, 8, 12].map((mm) => (
        <text
          key={`bot-${mm}`}
          x="3"
          y={bottomCejY + mm * MM_TO_PX + 2.5}
          fontSize="6.5"
          fontWeight="600"
          fill="#64748B"
          className="font-mono"
        >
          {mm}
        </text>
      ))}
    </svg>
  );
};
