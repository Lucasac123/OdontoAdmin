import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckSquare, Ruler, Square, Trash2, X } from 'lucide-react';

export type MeasurementToolType = 'none' | 'ruler' | 'perio_ratio' | 'winter_angle';

export interface MeasurementPoint {
  x: number;
  y: number;
}

export interface ClinicalMeasurement {
  id: string;
  kind: 'ruler' | 'perio_ratio' | 'winter_angle';
  points: MeasurementPoint[];
  valueLabel: string;
  stageLabel?: string;
}

export interface ClinicalMeasurementLayerProps {
  activeTool: MeasurementToolType;
  measurements: Array<ClinicalMeasurement>;
  imageWidth: number;
  imageHeight: number;
  calibrationPxPerMm?: number;
  roodShehabChecks?: string[];
  onAddMeasurement: (m: any) => void;
  onRemoveMeasurement: (id: string) => void;
  onToggleRoodSign?: (signId: string) => void;
  onCalibrateMm?: (pxPerMm: number) => void;
}

export const ROOD_SHEHAB_SIGNS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'escurecimento_apical', label: 'Escurecimento apical' },
  { id: 'interrupcao_linha_branca', label: 'Interrupção linha branca' },
  { id: 'desvio_canal', label: 'Desvio do canal' },
  { id: 'deflexao_radicular', label: 'Deflexão radicular' },
  { id: 'estreitamento_radicular', label: 'Estreitamento radicular' },
  { id: 'apice_bifido', label: 'Ápice bífido' },
  { id: 'estreitamento_canal', label: 'Estreitamento do canal' },
];

const IMPLANT_PRESETS_MM = [10, 11.5, 13] as const;
const PANORAMIC_MF_DEFAULT = 1.27;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function toPixelCoords(
  pt: MeasurementPoint,
  imageWidth: number,
  imageHeight: number
): { px: number; py: number } {
  const w = imageWidth > 0 ? imageWidth : 1000;
  const h = imageHeight > 0 ? imageHeight : 500;
  return {
    px: (pt.x / 1000) * w,
    py: (pt.y / 1000) * h,
  };
}

function pixelDistance(
  a: MeasurementPoint,
  b: MeasurementPoint,
  imageWidth: number,
  imageHeight: number
): number {
  const pa = toPixelCoords(a, imageWidth, imageHeight);
  const pb = toPixelCoords(b, imageWidth, imageHeight);
  return Math.hypot(pb.px - pa.px, pb.py - pa.py);
}

function computeRulerLabel(
  p1: MeasurementPoint,
  p2: MeasurementPoint,
  imageWidth: number,
  imageHeight: number,
  calibrationPxPerMm?: number
): { valueLabel: string; distPx: number } {
  const distPx = pixelDistance(p1, p2, imageWidth, imageHeight);
  const safeW = imageWidth > 0 ? imageWidth : 1000;
  const isCalibrated = typeof calibrationPxPerMm === 'number' && calibrationPxPerMm > 0;
  // Default heuristic assumes a panoramic width ~260 mm corrected by 1.27x vertical MF
  const defaultPxPerMm = Math.max(3.5, safeW / 260) * PANORAMIC_MF_DEFAULT;
  const pxPerMm = isCalibrated ? calibrationPxPerMm : defaultPxPerMm;
  const mm = distPx / pxPerMm;
  const suffix = isCalibrated ? 'Calibrado' : `MF ${PANORAMIC_MF_DEFAULT.toFixed(2)}×`;
  return {
    valueLabel: `${mm.toFixed(1)} mm (${suffix})`,
    distPx,
  };
}

function computePerioRatio(
  cej: MeasurementPoint,
  crest: MeasurementPoint,
  apex: MeasurementPoint,
  imageWidth: number,
  imageHeight: number
): { pct: number; valueLabel: string; stageLabel: string } {
  const cejToCrest = pixelDistance(cej, crest, imageWidth, imageHeight);
  const cejToApex = Math.max(1e-3, pixelDistance(cej, apex, imageWidth, imageHeight));
  const pct = clamp((cejToCrest / cejToApex) * 100, 0, 100);

  let stageLabel = 'Estágio I (<15%)';
  if (pct > 33) {
    stageLabel = 'Estágio III/IV (>33%)';
  } else if (pct >= 15) {
    stageLabel = 'Estágio II (15–33%)';
  }

  return {
    pct,
    valueLabel: `${pct.toFixed(1)}% perda óssea`,
    stageLabel,
  };
}

function computeWinterAngle(
  m2Apex: MeasurementPoint,
  m2Occ: MeasurementPoint,
  m3Apex: MeasurementPoint,
  m3Occ: MeasurementPoint,
  imageWidth: number,
  imageHeight: number
): { deg: number; classification: string; valueLabel: string; stageLabel: string } {
  const a2 = toPixelCoords(m2Apex, imageWidth, imageHeight);
  const o2 = toPixelCoords(m2Occ, imageWidth, imageHeight);
  const a3 = toPixelCoords(m3Apex, imageWidth, imageHeight);
  const o3 = toPixelCoords(m3Occ, imageWidth, imageHeight);

  const v2x = o2.px - a2.px;
  const v2y = o2.py - a2.py;
  const v3x = o3.px - a3.px;
  const v3y = o3.py - a3.py;

  const len2 = Math.max(1e-3, Math.hypot(v2x, v2y));
  const len3 = Math.max(1e-3, Math.hypot(v3x, v3y));

  const u2x = v2x / len2;
  const u2y = v2y / len2;
  const u3x = v3x / len3;
  const u3y = v3y / len3;

  const dot = clamp(u2x * u3x + u2y * u3y, -1, 1);
  const deg = (Math.acos(dot) * 180) / Math.PI;

  // Side-agnostic mesio/disto classification using vector from 2nd molar center -> 3rd molar center (distal direction)
  const c2x = (a2.px + o2.px) / 2;
  const c2y = (a2.py + o2.py) / 2;
  const c3x = (a3.px + o3.px) / 2;
  const c3y = (a3.py + o3.py) / 2;
  const dX = c3x - c2x;
  const dY = c3y - c2y;

  // Component of distal vector orthogonal to 2nd molar axis
  const proj = dX * u2x + dY * u2y;
  const perpX = dX - proj * u2x;
  const perpY = dY - proj * u2y;
  const perpLen = Math.hypot(perpX, perpY);
  const distalDirX = perpLen > 1e-3 ? perpX / perpLen : 1;
  const distalDirY = perpLen > 1e-3 ? perpY / perpLen : 0;

  const tiltAlongDistal = u3x * distalDirX + u3y * distalDirY;

  let classification: string;
  if (deg <= 10) {
    classification = 'Vertical';
  } else if (deg >= 75 && deg <= 110) {
    classification = 'Horizontal';
  } else if (deg > 110) {
    classification = 'Invertido';
  } else if (tiltAlongDistal < 0) {
    classification = 'Mesioangular';
  } else {
    classification = 'Distoangular';
  }

  return {
    deg,
    classification,
    valueLabel: `${deg.toFixed(1)}° · ${classification}`,
    stageLabel: `Winter: ${classification}`,
  };
}

function getToolPrompt(tool: MeasurementToolType, stepIndex: number): string {
  if (tool === 'ruler') {
    return stepIndex === 0
      ? 'Régua: clique no 1º ponto'
      : 'Régua: clique no 2º ponto para medir';
  }
  if (tool === 'perio_ratio') {
    if (stepIndex === 0) return 'Perio (1/3): clique na JCE (junção cemento-esmalte)';
    if (stepIndex === 1) return 'Perio (2/3): clique na crista óssea alveolar';
    return 'Perio (3/3): clique no ápice radicular';
  }
  if (tool === 'winter_angle') {
    if (stepIndex === 0) return 'Winter (1/4): clique no ápice do 2º molar';
    if (stepIndex === 1) return 'Winter (2/4): clique na oclusal do 2º molar';
    if (stepIndex === 2) return 'Winter (3/4): clique no ápice do siso (3º molar)';
    return 'Winter (4/4): clique na oclusal do siso (3º molar)';
  }
  return '';
}

function getStageBadgeColors(stageLabel?: string): string {
  if (!stageLabel) return 'bg-zinc-900/90 border-cyan-400/60 text-cyan-200';
  if (stageLabel.includes('III/IV')) return 'bg-rose-950/95 border-rose-500 text-rose-200';
  if (stageLabel.includes('II')) return 'bg-amber-950/95 border-amber-400 text-amber-200';
  if (stageLabel.includes('I (')) return 'bg-emerald-950/95 border-emerald-400 text-emerald-200';
  return 'bg-purple-950/95 border-purple-400 text-purple-200';
}

export const ClinicalMeasurementLayer: React.FC<ClinicalMeasurementLayerProps> = ({
  activeTool,
  measurements,
  imageWidth,
  imageHeight,
  calibrationPxPerMm,
  roodShehabChecks = [],
  onAddMeasurement,
  onRemoveMeasurement,
  onToggleRoodSign,
  onCalibrateMm,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [draftPoints, setDraftPoints] = useState<MeasurementPoint[]>([]);
  const [hoverPoint, setHoverPoint] = useState<MeasurementPoint | null>(null);
  const [showRoodCard, setShowRoodCard] = useState<boolean>(true);

  // Clear pending clicks when tool switches
  useEffect(() => {
    setDraftPoints([]);
    setHoverPoint(null);
    if (activeTool === 'winter_angle') {
      setShowRoodCard(true);
    }
  }, [activeTool]);

  // Esc key cancels current draft measurement
  useEffect(() => {
    if (activeTool === 'none' || draftPoints.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraftPoints([]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTool, draftPoints.length]);

  const toNormalizedPoint = (clientX: number, clientY: number): MeasurementPoint | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: clamp(((clientX - rect.left) / rect.width) * 1000, 0, 1000),
      y: clamp(((clientY - rect.top) / rect.height) * 1000, 0, 1000),
    };
  };

  const requiredClicks =
    activeTool === 'ruler'
      ? 2
      : activeTool === 'perio_ratio'
        ? 3
        : activeTool === 'winter_angle'
          ? 4
          : 0;

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activeTool === 'none' || e.button !== 0) return;
    e.stopPropagation();

    const pt = toNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;

    const nextPoints = [...draftPoints, pt];
    if (nextPoints.length < requiredClicks) {
      setDraftPoints(nextPoints);
      return;
    }

    const id = `meas-${activeTool}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (activeTool === 'ruler') {
      const { valueLabel } = computeRulerLabel(
        nextPoints[0],
        nextPoints[1],
        imageWidth,
        imageHeight,
        calibrationPxPerMm
      );
      onAddMeasurement({
        id,
        kind: 'ruler',
        points: nextPoints,
        valueLabel,
      });
    } else if (activeTool === 'perio_ratio') {
      const { valueLabel, stageLabel } = computePerioRatio(
        nextPoints[0],
        nextPoints[1],
        nextPoints[2],
        imageWidth,
        imageHeight
      );
      onAddMeasurement({
        id,
        kind: 'perio_ratio',
        points: nextPoints,
        valueLabel,
        stageLabel,
      });
    } else if (activeTool === 'winter_angle') {
      const { valueLabel, stageLabel } = computeWinterAngle(
        nextPoints[0],
        nextPoints[1],
        nextPoints[2],
        nextPoints[3],
        imageWidth,
        imageHeight
      );
      onAddMeasurement({
        id,
        kind: 'winter_angle',
        points: nextPoints,
        valueLabel,
        stageLabel,
      });
    }

    setDraftPoints([]);
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activeTool === 'none') return;
    const pt = toNormalizedPoint(e.clientX, e.clientY);
    if (pt) setHoverPoint(pt);
  };

  const lastRuler = [...measurements].reverse().find((m) => m.kind === 'ruler' && m.points.length >= 2);
  const hasWinter = measurements.some((m) => m.kind === 'winter_angle');
  const shouldShowRoodPanel =
    showRoodCard && (activeTool === 'winter_angle' || hasWinter || roodShehabChecks.length > 0);
  const roodCheckedCount = roodShehabChecks.length;

  const previewPoints =
    hoverPoint && draftPoints.length > 0 ? [...draftPoints, hoverPoint] : draftPoints;

  const handleCalibrateWithImplant = (knownMm: number) => {
    if (!onCalibrateMm || !lastRuler) return;
    const distPx = pixelDistance(lastRuler.points[0], lastRuler.points[1], imageWidth, imageHeight);
    if (distPx > 2) {
      onCalibrateMm(distPx / knownMm);
    }
  };

  return (
    <div className="absolute inset-0 pointer-events-none select-none z-20">
      <svg
        ref={svgRef}
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerLeave={() => setHoverPoint(null)}
        onMouseDown={(e) => {
          if (activeTool !== 'none') e.stopPropagation();
        }}
        className={`w-full h-full ${
          activeTool !== 'none' ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
        }`}
      >
        {/* Completed Measurements */}
        {measurements.map((m) => {
          if (m.kind === 'ruler' && m.points.length >= 2) {
            const [p1, p2] = m.points;
            return (
              <g key={m.id}>
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="#38bdf8"
                  strokeWidth={2.2}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                />
                <circle
                  cx={p1.x}
                  cy={p1.y}
                  r={4.5}
                  fill="#0284c7"
                  stroke="#e0f2fe"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  cx={p2.x}
                  cy={p2.y}
                  r={4.5}
                  fill="#0284c7"
                  stroke="#e0f2fe"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          }

          if (m.kind === 'perio_ratio' && m.points.length >= 3) {
            const [cej, crest, apex] = m.points;
            return (
              <g key={m.id}>
                {/* Total root reference: JCE -> Ápice */}
                <line
                  x1={cej.x}
                  y1={cej.y}
                  x2={apex.x}
                  y2={apex.y}
                  stroke="#f59e0b"
                  strokeWidth={1.6}
                  strokeDasharray="5 4"
                  vectorEffect="non-scaling-stroke"
                />
                {/* Bone loss segment: JCE -> Crista */}
                <line
                  x1={cej.x}
                  y1={cej.y}
                  x2={crest.x}
                  y2={crest.y}
                  stroke="#ef4444"
                  strokeWidth={2.6}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                />
                <circle cx={cej.x} cy={cej.y} r={4.5} fill="#06b6d4" stroke="#ffffff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                <circle cx={crest.x} cy={crest.y} r={4.5} fill="#f59e0b" stroke="#ffffff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                <circle cx={apex.x} cy={apex.y} r={4.5} fill="#ef4444" stroke="#ffffff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
              </g>
            );
          }

          if (m.kind === 'winter_angle' && m.points.length >= 4) {
            const [a2, o2, a3, o3] = m.points;
            return (
              <g key={m.id}>
                {/* 2nd Molar Long Axis */}
                <line
                  x1={a2.x}
                  y1={a2.y}
                  x2={o2.x}
                  y2={o2.y}
                  stroke="#34d399"
                  strokeWidth={2.2}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                />
                {/* 3rd Molar Long Axis */}
                <line
                  x1={a3.x}
                  y1={a3.y}
                  x2={o3.x}
                  y2={o3.y}
                  stroke="#c084fc"
                  strokeWidth={2.2}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                />
                {/* Dashed connector between axes */}
                <line
                  x1={(a2.x + o2.x) / 2}
                  y1={(a2.y + o2.y) / 2}
                  x2={(a3.x + o3.x) / 2}
                  y2={(a3.y + o3.y) / 2}
                  stroke="#e879f9"
                  strokeWidth={1.2}
                  strokeDasharray="4 4"
                  vectorEffect="non-scaling-stroke"
                />
                {[a2, o2].map((pt, idx) => (
                  <circle
                    key={`m2-${idx}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={4}
                    fill="#10b981"
                    stroke="#ffffff"
                    strokeWidth={1.4}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {[a3, o3].map((pt, idx) => (
                  <circle
                    key={`m3-${idx}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={4}
                    fill="#a855f7"
                    stroke="#ffffff"
                    strokeWidth={1.4}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </g>
            );
          }

          return null;
        })}

        {/* In-progress Draft Preview */}
        {activeTool !== 'none' && previewPoints.length > 0 && (
          <g>
            {previewPoints.length >= 2 && (
              <polyline
                fill="none"
                points={
                  activeTool === 'winter_angle' && previewPoints.length >= 3
                    ? `${previewPoints[0].x},${previewPoints[0].y} ${previewPoints[1].x},${previewPoints[1].y}`
                    : previewPoints.map((p) => `${p.x},${p.y}`).join(' ')
                }
                stroke="#facc15"
                strokeWidth={2}
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {activeTool === 'winter_angle' && previewPoints.length >= 4 && (
              <line
                x1={previewPoints[2].x}
                y1={previewPoints[2].y}
                x2={previewPoints[3].x}
                y2={previewPoints[3].y}
                stroke="#e879f9"
                strokeWidth={2}
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {draftPoints.map((pt, idx) => (
              <circle
                key={`draft-${idx}`}
                cx={pt.x}
                cy={pt.y}
                r={5}
                fill="#facc15"
                stroke="#09090b"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        )}
      </svg>

      {/* Non-stretched HTML Labels & Delete Controls for Each Measurement */}
      {measurements.map((m) => {
        if (!m.points || m.points.length === 0) return null;
        const anchor =
          m.kind === 'ruler' && m.points.length >= 2
            ? {
                x: (m.points[0].x + m.points[1].x) / 2,
                y: (m.points[0].y + m.points[1].y) / 2,
              }
            : m.kind === 'perio_ratio' && m.points.length >= 2
              ? m.points[1]
              : m.points[m.points.length - 1];

        const badgeStyle = getStageBadgeColors(m.stageLabel);

        return (
          <div
            key={`pill-${m.id}`}
            style={{
              left: `${clamp(anchor.x / 10, 4, 96)}%`,
              top: `${clamp(anchor.y / 10, 4, 94)}%`,
              transform: 'translate(-50%, -125%)',
            }}
            className={`pointer-events-auto absolute flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-semibold shadow-lg backdrop-blur-md whitespace-nowrap ${badgeStyle}`}
          >
            <span className="font-mono tabular-nums">{m.valueLabel}</span>
            {m.stageLabel && m.kind === 'perio_ratio' && (
              <span className="px-1.5 py-0.2 rounded-full bg-black/35 text-[9px] font-bold">
                {m.stageLabel}
              </span>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveMeasurement(m.id);
              }}
              title="Remover medição"
              className="p-0.5 rounded-full hover:bg-white/20 transition-colors cursor-pointer"
            >
              <Trash2 className="w-2.5 h-2.5" />
            </button>
          </div>
        );
      })}

      {/* Active Tool Guidance & Known-Implant Calibration HUD */}
      {activeTool !== 'none' && (
        <div className="pointer-events-auto absolute top-3 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-2 bg-zinc-950/90 border border-zinc-700/80 text-zinc-100 px-3 py-1.5 rounded-full shadow-xl backdrop-blur-md text-[11px]">
          <span className="flex items-center gap-1.5 font-medium text-cyan-300">
            <Ruler className="w-3.5 h-3.5" />
            {getToolPrompt(activeTool, draftPoints.length)}
          </span>

          {draftPoints.length > 0 && (
            <button
              type="button"
              onClick={() => setDraftPoints([])}
              className="px-2 py-0.5 rounded-full bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200 cursor-pointer"
            >
              Limpar ({draftPoints.length}/{requiredClicks})
            </button>
          )}

          {activeTool === 'ruler' && lastRuler && onCalibrateMm && (
            <div className="flex items-center gap-1 pl-2 border-l border-zinc-700">
              <span className="text-[10px] text-zinc-400">Calibrar implante:</span>
              {IMPLANT_PRESETS_MM.map((mm) => (
                <button
                  key={mm}
                  type="button"
                  onClick={() => handleCalibrateWithImplant(mm)}
                  className="px-1.5 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/40 border border-cyan-500/40 text-cyan-200 text-[10px] font-mono font-bold cursor-pointer transition-colors"
                >
                  {mm} mm
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Floating Rood & Shehab (1990) 7 Sinais Checklist Card */}
      {shouldShowRoodPanel && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute bottom-3 right-3 w-64 bg-zinc-950/92 border border-purple-500/40 text-zinc-100 rounded-2xl p-3 shadow-2xl backdrop-blur-md space-y-2 text-[11px]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-1.5">
            <div>
              <p className="font-bold text-purple-200 leading-tight">Rood &amp; Shehab (1990)</p>
              <p className="text-[10px] text-zinc-400">7 sinais de relação com o canal mandibular</p>
            </div>
            <button
              type="button"
              onClick={() => setShowRoodCard(false)}
              title="Ocultar painel"
              className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
            {ROOD_SHEHAB_SIGNS.map((sign) => {
              const checked = roodShehabChecks.includes(sign.id);
              return (
                <button
                  key={sign.id}
                  type="button"
                  onClick={() => onToggleRoodSign?.(sign.id)}
                  className={`w-full flex items-center gap-2 px-2 py-1 rounded-lg text-left transition-colors cursor-pointer ${
                    checked
                      ? 'bg-amber-500/20 border border-amber-400/50 text-amber-100'
                      : 'hover:bg-zinc-800/80 border border-transparent text-zinc-300'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  )}
                  <span className="truncate">{sign.label}</span>
                </button>
              );
            })}
          </div>

          {roodCheckedCount >= 1 && (
            <div className="p-2 rounded-xl bg-rose-950/90 border border-rose-500/60 text-rose-100 flex items-start gap-2 text-[10px] leading-snug">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
              <span>
                <strong>Alerta TCFC ({roodCheckedCount}/7):</strong> Presença de sinal radiográfico sugere íntima relação com o nervo alveolar inferior. Considerar Tomografia Cone Beam.
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
