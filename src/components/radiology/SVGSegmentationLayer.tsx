import React, { useRef, useState } from 'react';
import { DetectedTooth, RadiographicFinding } from '../../data/radiologyMockData';
import { getFindingVisualStyle } from '../../services/visualDiagnosticService';

interface SVGSegmentationLayerProps {
  findings: RadiographicFinding[];
  selectedFindingId: string | null;
  hoveredFindingId: string | null;
  onSelectFinding: (finding: RadiographicFinding) => void;
  onHoverFinding: (findingId: string | null) => void;
  visibleLayers: {
    caries: boolean;
    nerve: boolean;
    bone: boolean;
    teeth: boolean;
  };
  overlayOpacity: number;
  imageSize?: { width: number; height: number };
  detectedTeeth?: DetectedTooth[];
  showToothMap?: boolean;
  selectedTooth?: number | null;
  onSelectTooth?: (toothNumber: number) => void;
  isEditMode?: boolean;
  onUpdateFindingBox?: (findingId: string, newBox2d: [number, number, number, number]) => void;
}

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

interface DragState {
  findingId: string;
  handle: DragHandle;
  startNormX: number;
  startNormY: number;
  origBox: [number, number, number, number];
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function isSimpleRect(points: { x: number; y: number }[]): boolean {
  if (points.length !== 4) return false;
  const xs = new Set(points.map((p) => Math.round(p.x)));
  const ys = new Set(points.map((p) => Math.round(p.y)));
  return xs.size <= 2 && ys.size <= 2;
}

export const SVGSegmentationLayer: React.FC<SVGSegmentationLayerProps> = ({
  findings = [],
  selectedFindingId,
  hoveredFindingId,
  onSelectFinding,
  onHoverFinding,
  visibleLayers,
  overlayOpacity,
  imageSize = { width: 1000, height: 500 },
  detectedTeeth = [],
  showToothMap = false,
  selectedTooth = null,
  onSelectTooth,
  isEditMode = false,
  onUpdateFindingBox,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);

  const vw = 1000;
  const vh = Math.max(
    200,
    Math.round(1000 * ((imageSize.height || 500) / (imageSize.width || 1000)))
  );

  const toSvgX = (nx: number) => nx;
  const toSvgY = (ny: number) => (ny / 1000) * vh;

  const clientToNorm = (clientX: number, clientY: number): { nx: number; ny: number } | null => {
    const svgEl = svgRef.current;
    if (!svgEl) return null;
    const rect = svgEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const nx = clamp(((clientX - rect.left) / rect.width) * 1000, 0, 1000);
    const ny = clamp(((clientY - rect.top) / rect.height) * 1000, 0, 1000);
    return { nx, ny };
  };

  const handlePointerDown = (
    e: React.PointerEvent<SVGElement>,
    finding: RadiographicFinding,
    handle: DragHandle
  ) => {
    if (!isEditMode || !onUpdateFindingBox || !finding.box2d) return;
    e.stopPropagation();
    e.preventDefault();
    const pt = clientToNorm(e.clientX, e.clientY);
    if (!pt) return;
    try {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {
      // Ignore if capture is unsupported
    }
    setDragState({
      findingId: finding.id,
      handle,
      startNormX: pt.nx,
      startNormY: pt.ny,
      origBox: [...finding.box2d] as [number, number, number, number],
    });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState || !onUpdateFindingBox) return;
    e.stopPropagation();
    const pt = clientToNorm(e.clientX, e.clientY);
    if (!pt) return;

    const dx = pt.nx - dragState.startNormX;
    const dy = pt.ny - dragState.startNormY;
    const [oy1, ox1, oy2, ox2] = dragState.origBox;
    const minSize = 14;

    let ny1 = oy1;
    let nx1 = ox1;
    let ny2 = oy2;
    let nx2 = ox2;

    if (dragState.handle === 'move') {
      const w = ox2 - ox1;
      const h = oy2 - oy1;
      nx1 = clamp(ox1 + dx, 0, 1000 - w);
      ny1 = clamp(oy1 + dy, 0, 1000 - h);
      nx2 = nx1 + w;
      ny2 = ny1 + h;
    } else {
      if (dragState.handle === 'nw' || dragState.handle === 'sw') {
        nx1 = clamp(ox1 + dx, 0, ox2 - minSize);
      }
      if (dragState.handle === 'ne' || dragState.handle === 'se') {
        nx2 = clamp(ox2 + dx, ox1 + minSize, 1000);
      }
      if (dragState.handle === 'nw' || dragState.handle === 'ne') {
        ny1 = clamp(oy1 + dy, 0, oy2 - minSize);
      }
      if (dragState.handle === 'sw' || dragState.handle === 'se') {
        ny2 = clamp(oy2 + dy, oy1 + minSize, 1000);
      }
    }

    onUpdateFindingBox(dragState.findingId, [
      Math.round(ny1),
      Math.round(nx1),
      Math.round(ny2),
      Math.round(nx2),
    ]);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragState) {
      e.stopPropagation();
      setDragState(null);
    }
  };

  const isLayerVisible = (f: RadiographicFinding): boolean => {
    if (f.type === 'caries' || f.type === 'periapical') return visibleLayers.caries;
    if (f.type === 'anatomical') return visibleLayers.nerve;
    if (f.type === 'bone_loss') return visibleLayers.bone;
    return visibleLayers.teeth;
  };

  const findingTeethSet = new Set(
    (findings || [])
      .filter((f) => isLayerVisible(f) && typeof f.toothNumber === 'number')
      .map((f) => f.toothNumber as number)
  );

  return (
    <svg
      ref={svgRef}
      className="absolute inset-0 w-full h-full pointer-events-auto select-none"
      viewBox={`0 0 ${vw} ${vh}`}
      preserveAspectRatio="xMidYMid meet"
      style={{ opacity: overlayOpacity }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <defs>
        <filter id="glow-finding" x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
        <linearGradient id="nerveGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#22c55e" />
          <stop offset="50%" stopColor="#84cc16" />
          <stop offset="100%" stopColor="#eab308" />
        </linearGradient>
      </defs>

      {/* Layer 1: Optional FDI Tooth Map */}
      {showToothMap &&
        visibleLayers.teeth &&
        detectedTeeth.map((tooth) => {
          const [ty1, tx1, ty2, tx2] = tooth.box2d;
          const sx1 = toSvgX(tx1);
          const sy1 = toSvgY(ty1);
          const sw = Math.max(4, toSvgX(tx2) - sx1);
          const sh = Math.max(4, toSvgY(ty2) - sy1);
          const isToothSelected = selectedTooth === tooth.toothNumber;
          const isUpper = tooth.toothNumber < 30;
          const hasActiveFinding = findingTeethSet.has(tooth.toothNumber);
          const style = getFindingVisualStyle(tooth.status || 'healthy');
          const stroke = tooth.status && tooth.status !== 'healthy' ? style.strokeColor : '#a1a1aa';

          const badgeW = 24;
          const badgeH = 14;
          const badgeX = clamp(sx1 + sw / 2 - badgeW / 2, 2, vw - badgeW - 2);
          const badgeY = isUpper
            ? clamp(sy1 - badgeH - 2, 2, vh - badgeH - 2)
            : clamp(sy1 + sh + 2, 2, vh - badgeH - 2);

          return (
            <g
              key={`tooth-map-${tooth.toothNumber}`}
              className="cursor-pointer"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onSelectTooth?.(tooth.toothNumber);
              }}
            >
              <rect
                x={sx1}
                y={sy1}
                width={sw}
                height={sh}
                rx={4}
                fill={isToothSelected ? 'rgba(99, 102, 241, 0.14)' : 'transparent'}
                stroke={isToothSelected ? '#818cf8' : stroke}
                strokeWidth={isToothSelected ? 2 : 1}
                strokeDasharray={isToothSelected ? undefined : '3 3'}
                opacity={hasActiveFinding && !isToothSelected ? 0.35 : 0.78}
              />
              {(!hasActiveFinding || isToothSelected) && (
                <g className="pointer-events-none">
                  <rect
                    x={badgeX}
                    y={badgeY}
                    width={badgeW}
                    height={badgeH}
                    rx={4}
                    fill="rgba(9, 9, 11, 0.85)"
                    stroke={isToothSelected ? '#818cf8' : stroke}
                    strokeWidth={0.9}
                  />
                  <text
                    x={badgeX + badgeW / 2}
                    y={badgeY + 10}
                    fill={isToothSelected ? '#c7d2fe' : '#e4e4e7'}
                    fontSize="9"
                    fontWeight="bold"
                    fontFamily="monospace"
                    textAnchor="middle"
                  >
                    {tooth.toothNumber}
                  </text>
                </g>
              )}
            </g>
          );
        })}

      {/* Layer 2: Clinical Findings Overlays */}
      {(findings || []).map((f) => {
        if (!isLayerVisible(f)) return null;

        const isSelected = selectedFindingId === f.id;
        const isHovered = hoveredFindingId === f.id;
        const style = getFindingVisualStyle(f.type, f.severity);
        const strokeColor = f.overlay?.strokeColor || style.strokeColor;
        const fillColor = f.overlay?.fillColor || style.fillColor;
        const { overlay } = f;

        // Path rendering (e.g. mandibular canal / bone contour)
        if (overlay.type === 'path' && overlay.pathD) {
          const isNerve = f.id.includes('nerve');
          return (
            <g
              key={f.id}
              className="cursor-pointer transition-all duration-150"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onSelectFinding(f);
              }}
              onMouseEnter={() => onHoverFinding(f.id)}
              onMouseLeave={() => onHoverFinding(null)}
            >
              <path d={overlay.pathD} fill="none" stroke="transparent" strokeWidth={22} />
              <path
                d={overlay.pathD}
                fill="none"
                stroke={isNerve ? 'url(#nerveGrad)' : strokeColor}
                strokeWidth={
                  isSelected || isHovered
                    ? (overlay.strokeWidth || 2.5) + 2
                    : overlay.strokeWidth || 2.5
                }
                strokeDasharray={overlay.strokeDasharray}
                strokeLinecap="round"
                strokeLinejoin="round"
                filter={isSelected || isHovered ? 'url(#glow-finding)' : undefined}
              />
            </g>
          );
        }

        // Polygon / Box rendering
        if (overlay.type === 'polygon' && overlay.points && overlay.points.length > 2) {
          const svgPoints = overlay.points.map((p) => ({
            x: toSvgX(p.x),
            y: toSvgY(p.y),
          }));

          const xs = svgPoints.map((p) => p.x);
          const ys = svgPoints.map((p) => p.y);
          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const minY = Math.min(...ys);
          const maxY = Math.max(...ys);
          const boxW = Math.max(6, maxX - minX);
          const boxH = Math.max(6, maxY - minY);
          const centerX = minX + boxW / 2;
          const centerY = minY + boxH / 2;

          const simpleRect = isSimpleRect(overlay.points);
          const pointsStr = svgPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

          const activeFill =
            isSelected || isHovered
              ? fillColor.replace(/[\d.]+\)$/, '0.38)')
              : fillColor;

          // Build clean badge label: "36 · ENDO" or "CÁRIE · 92%"
          const tagText = f.toothNumber
            ? `${f.toothNumber} · ${style.shortTag}`
            : `${style.shortTag} ${Math.round(f.probability)}%`;
          const badgeWidth = Math.max(48, tagText.length * 6.4 + 12);
          const badgeHeight = 17;
          const placeAbove = f.toothNumber ? f.toothNumber < 30 : centerY < vh * 0.5;
          const badgeX = clamp(centerX - badgeWidth / 2, 2, vw - badgeWidth - 2);
          const badgeY = placeAbove
            ? clamp(minY - badgeHeight - 4, 2, vh - badgeHeight - 2)
            : clamp(maxY + 4, 2, vh - badgeHeight - 2);

          const isEditableSelected = isEditMode && isSelected && Boolean(f.box2d);

          return (
            <g
              key={f.id}
              className={isEditableSelected ? 'cursor-move' : 'cursor-pointer'}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => {
                if (isEditableSelected) {
                  handlePointerDown(e, f, 'move');
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectFinding(f);
              }}
              onMouseEnter={() => onHoverFinding(f.id)}
              onMouseLeave={() => onHoverFinding(null)}
            >
              {simpleRect ? (
                <rect
                  x={minX}
                  y={minY}
                  width={boxW}
                  height={boxH}
                  rx={5}
                  fill={activeFill}
                  stroke={isSelected ? '#ffffff' : strokeColor}
                  strokeWidth={isSelected || isHovered ? 2.5 : overlay.strokeWidth || 2}
                  strokeDasharray={isEditableSelected ? '5 3' : undefined}
                  filter={isSelected || isHovered ? 'url(#glow-finding)' : undefined}
                />
              ) : (
                <polygon
                  points={pointsStr}
                  fill={activeFill}
                  stroke={isSelected ? '#ffffff' : strokeColor}
                  strokeWidth={isSelected || isHovered ? 2.5 : overlay.strokeWidth || 2}
                  strokeLinejoin="round"
                  strokeDasharray={isEditableSelected ? '5 3' : undefined}
                  filter={isSelected || isHovered ? 'url(#glow-finding)' : undefined}
                />
              )}

              {/* Inner color outline when selected so category color stays obvious */}
              {isSelected && simpleRect && (
                <rect
                  x={minX + 1.5}
                  y={minY + 1.5}
                  width={Math.max(2, boxW - 3)}
                  height={Math.max(2, boxH - 3)}
                  rx={4}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={1.6}
                  className="pointer-events-none"
                />
              )}

              {/* Optional focal lesion highlight inside tooth */}
              {f.lesionOverlay?.points && f.lesionOverlay.points.length > 2 && (
                <polygon
                  points={f.lesionOverlay.points
                    .map((p) => `${toSvgX(p.x).toFixed(1)},${toSvgY(p.y).toFixed(1)}`)
                    .join(' ')}
                  fill={style.fillColor}
                  stroke={strokeColor}
                  strokeWidth={1.8}
                  strokeDasharray="3 2"
                  className="pointer-events-none"
                />
              )}

              {/* Clean FDI + Category pill badge */}
              <g className="pointer-events-none">
                <rect
                  x={badgeX}
                  y={badgeY}
                  width={badgeWidth}
                  height={badgeHeight}
                  rx={5}
                  fill="rgba(9, 9, 11, 0.90)"
                  stroke={isSelected ? '#ffffff' : strokeColor}
                  strokeWidth={isSelected ? 1.4 : 1.1}
                />
                <text
                  x={badgeX + badgeWidth / 2}
                  y={badgeY + 11.5}
                  fill="#f4f4f5"
                  fontSize="9.5"
                  fontWeight="bold"
                  fontFamily="monospace"
                  textAnchor="middle"
                >
                  {tagText}
                </text>
              </g>

              {/* Manual resize handles in edit mode */}
              {isEditableSelected && (
                <g>
                  {(
                    [
                      { key: 'nw' as const, cx: minX, cy: minY, cursor: 'nwse-resize' },
                      { key: 'ne' as const, cx: maxX, cy: minY, cursor: 'nesw-resize' },
                      { key: 'sw' as const, cx: minX, cy: maxY, cursor: 'nesw-resize' },
                      { key: 'se' as const, cx: maxX, cy: maxY, cursor: 'nwse-resize' },
                    ] as const
                  ).map((h) => (
                    <circle
                      key={h.key}
                      cx={h.cx}
                      cy={h.cy}
                      r={5.5}
                      fill="#ffffff"
                      stroke={strokeColor}
                      strokeWidth={2}
                      style={{ cursor: h.cursor }}
                      onMouseDown={(e) => e.stopPropagation()}
                      onPointerDown={(e) => handlePointerDown(e, f, h.key)}
                    />
                  ))}
                </g>
              )}
            </g>
          );
        }

        return null;
      })}
    </svg>
  );
};
