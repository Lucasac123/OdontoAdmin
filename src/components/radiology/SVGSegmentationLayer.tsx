import React, { useEffect, useRef, useState } from 'react';
import { DetectedTooth, RadiographicExam, RadiographicFinding } from '../../data/radiologyMockData';
import { getFindingVisualStyle } from '../../services/visualDiagnosticService';
import {
  extractRadiographToothMaskDataUrl,
  renderContourMaskDataUrl,
} from '../../utils/maskRenderer';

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
  imageUrl?: string;
  modality?: RadiographicExam['modality'];
  detectedTeeth?: DetectedTooth[];
  showToothMap?: boolean;
  showRejected?: boolean;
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

const RADIOGRAPH_MODALITIES = new Set<RadiographicExam['modality']>([
  'panoramica',
  'periapical',
  'radiodontica',
  'tomografia',
  'teleradiografia',
]);

interface AnatomicalOverlayImageProps {
  maskDataUrl?: string;
  imageUrl?: string;
  box2d?: [number, number, number, number];
  isRadiograph: boolean;
  allowRadiographFallback?: boolean;
  strokeColor: string;
  fillAlpha: number;
  isHighlighted: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  fallback: React.ReactNode;
}

const AnatomicalOverlayImage: React.FC<AnatomicalOverlayImageProps> = ({
  maskDataUrl,
  imageUrl,
  box2d,
  isRadiograph,
  allowRadiographFallback = true,
  strokeColor,
  fillAlpha,
  isHighlighted,
  x,
  y,
  width,
  height,
  fallback,
}) => {
  const [renderedUrl, setRenderedUrl] = useState<string | null>(null);
  const boxKey = box2d ? box2d.join(',') : '';
  const aspectRatio = width / Math.max(1, height);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (maskDataUrl) {
        const url = await renderContourMaskDataUrl(
          maskDataUrl,
          strokeColor,
          fillAlpha,
          isHighlighted,
          aspectRatio
        );
        if (url) {
          if (active) setRenderedUrl(url);
          return;
        }
      }
      if (isRadiograph && allowRadiographFallback && imageUrl && box2d) {
        const url = await extractRadiographToothMaskDataUrl(
          imageUrl,
          box2d,
          strokeColor,
          fillAlpha,
          isHighlighted
        );
        if (active) setRenderedUrl(url);
        return;
      }
      if (active) setRenderedUrl(null);
    };
    run();
    return () => {
      active = false;
    };
  }, [
    maskDataUrl,
    imageUrl,
    boxKey,
    isRadiograph,
    allowRadiographFallback,
    strokeColor,
    fillAlpha,
    isHighlighted,
    aspectRatio,
  ]);

  if (!renderedUrl) {
    return <>{fallback}</>;
  }

  return (
    <image
      href={renderedUrl}
      x={x}
      y={y}
      width={width}
      height={height}
      preserveAspectRatio="none"
      className="pointer-events-none"
    />
  );
};

interface PlacedPillLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  needsLeader: boolean;
}

interface PillCandidate {
  id: string;
  idealX: number;
  idealY: number;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  isUpper: boolean;
  priority: number;
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  pad = 2.5
): number {
  const ox = Math.max(0, Math.min(ax + aw + pad, bx + bw + pad) - Math.max(ax - pad, bx - pad));
  const oy = Math.max(0, Math.min(ay + ah + pad, by + bh + pad) - Math.max(ay - pad, by - pad));
  return ox * oy;
}

function resolvePillPositions(
  candidates: PillCandidate[],
  vw: number,
  vh: number
): Map<string, PlacedPillLayout> {
  const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
  const result = new Map<string, PlacedPillLayout>();

  const ordered = [...candidates].sort((a, b) => {
    if (a.priority !== b.priority) return b.priority - a.priority;
    return a.idealX - b.idealX;
  });

  for (const c of ordered) {
    const dir = c.isUpper ? -1 : 1;
    const stepY = c.height + 3;
    const yOffsets = [0, dir * stepY, dir * 2 * stepY, dir * 3 * stepY, -dir * stepY, -dir * 2 * stepY];
    const xOffsets = [0, -18, 18, -36, 36, -54, 54, -72, 72];

    let bestX = clamp(c.idealX, 2, vw - c.width - 2);
    let bestY = clamp(c.idealY, 2, vh - c.height - 2);
    let bestOverlap = Infinity;

    outer: for (const dy of yOffsets) {
      for (const dx of xOffsets) {
        const tx = clamp(c.idealX + dx, 2, vw - c.width - 2);
        const ty = clamp(c.idealY + dy, 2, vh - c.height - 2);

        let totalOverlap = 0;
        for (const p of placed) {
          totalOverlap += rectsOverlap(tx, ty, c.width, c.height, p.x, p.y, p.w, p.h);
          if (totalOverlap >= bestOverlap) break;
        }

        if (totalOverlap === 0) {
          bestX = tx;
          bestY = ty;
          bestOverlap = 0;
          break outer;
        }
        if (totalOverlap < bestOverlap) {
          bestOverlap = totalOverlap;
          bestX = tx;
          bestY = ty;
        }
      }
    }

    placed.push({ x: bestX, y: bestY, w: c.width, h: c.height });
    const pillEdgeX = bestX + c.width / 2;
    const pillEdgeY = bestY + c.height / 2 < c.anchorY ? bestY + c.height : bestY;
    const dist = Math.hypot(pillEdgeX - c.anchorX, pillEdgeY - c.anchorY);
    result.set(c.id, {
      x: bestX,
      y: bestY,
      width: c.width,
      height: c.height,
      anchorX: c.anchorX,
      anchorY: c.anchorY,
      needsLeader: dist > 7,
    });
  }

  return result;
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
  imageUrl,
  modality = 'panoramica',
  detectedTeeth = [],
  showToothMap = false,
  showRejected = false,
  selectedTooth = null,
  onSelectTooth,
  isEditMode = false,
  onUpdateFindingBox,
}) => {
  const isRadiograph = RADIOGRAPH_MODALITIES.has(modality);
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [hoveredTooth, setHoveredTooth] = useState<number | null>(null);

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
    if (f.verificationStatus === 'rejected' && !showRejected) return false;
    if (f.type === 'caries' || f.type === 'periapical') return visibleLayers.caries;
    if (f.type === 'anatomical') return visibleLayers.nerve;
    if (f.type === 'bone_loss') return visibleLayers.bone;
    return visibleLayers.teeth;
  };

  const visibleFindings = (findings || []).filter(isLayerVisible);

  const findingTeethSet = new Set(
    visibleFindings
      .filter((f) => typeof f.toothNumber === 'number')
      .map((f) => f.toothNumber as number)
  );

  const isCompactFinding = modality === 'radiodontica';
  const pillCandidates: PillCandidate[] = [];
  for (const f of visibleFindings) {
    if (f.overlay?.type === 'polygon' && f.overlay.points && f.overlay.points.length > 2) {
      const svgPts = f.overlay.points.map((p) => ({ x: toSvgX(p.x), y: toSvgY(p.y) }));
      const xs = svgPts.map((p) => p.x);
      const ys = svgPts.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;
      const style = getFindingVisualStyle(f.type, f.severity);
      const isConfirmed = f.verificationStatus === 'confirmed';
      const tagText = f.toothNumber
        ? `${f.toothNumber} · ${style.shortTag}`
        : `${style.shortTag} ${Math.round(f.probability)}%`;
      const extraCheckW = isConfirmed ? 11 : 0;
      const badgeWidth =
        (isCompactFinding
          ? Math.max(36, tagText.length * 5.2 + 9)
          : Math.max(48, tagText.length * 6.3 + 12)) + extraCheckW;
      const badgeHeight = isCompactFinding ? 13 : 16;
      const isUpperTooth = f.toothNumber
        ? f.toothNumber < 30 || (f.toothNumber >= 50 && f.toothNumber < 70)
        : centerY < vh * 0.5;
      const idealX = clamp(centerX - badgeWidth / 2, 2, vw - badgeWidth - 2);
      const idealY = isUpperTooth
        ? clamp(minY - badgeHeight - 4, 2, vh - badgeHeight - 2)
        : clamp(maxY + 4, 2, vh - badgeHeight - 2);

      pillCandidates.push({
        id: f.id,
        idealX,
        idealY,
        width: badgeWidth,
        height: badgeHeight,
        anchorX: centerX,
        anchorY: isUpperTooth ? minY : maxY,
        isUpper: isUpperTooth,
        priority: selectedFindingId === f.id ? 2 : hoveredFindingId === f.id ? 1 : 0,
      });
    }
  }
  const pillLayouts = resolvePillPositions(pillCandidates, vw, vh);

  return (
    <svg
      ref={svgRef}
      className="absolute inset-0 w-full h-full pointer-events-auto select-none"
      viewBox={`0 0 ${vw} ${vh}`}
      preserveAspectRatio="none"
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

      {/* Layer 1: Anatomical Tooth Contours (FDI Tooth Map) */}
      {showToothMap &&
        visibleLayers.teeth &&
        detectedTeeth.map((tooth, idx) => {
          const [ty1, tx1, ty2, tx2] = tooth.box2d;
          const sx1 = toSvgX(tx1);
          const sy1 = toSvgY(ty1);
          const sw = Math.max(4, toSvgX(tx2) - sx1);
          const sh = Math.max(4, toSvgY(ty2) - sy1);
          const isToothSelected = selectedTooth === tooth.toothNumber;
          const isToothHovered = hoveredTooth === tooth.toothNumber;
          const isUpper = tooth.toothNumber < 30 || (tooth.toothNumber >= 50 && tooth.toothNumber < 70);
          const hasActiveFinding = findingTeethSet.has(tooth.toothNumber);
          const style = getFindingVisualStyle(tooth.status || 'healthy');
          const stroke =
            tooth.status && tooth.status !== 'healthy' ? style.strokeColor : '#34d399';
          const isGermTooth = tooth.status === 'tooth_germ';

          const isCompact = modality === 'radiodontica' || sw < 28;
          const badgeW = isCompact ? 17 : 22;
          const badgeH = isCompact ? 11 : 13;
          const badgeFont = isCompact ? '7.2' : '8.5';
          const badgeTextY = isCompact ? 8.1 : 9.5;
          const badgeX = clamp(sx1 + sw / 2 - badgeW / 2, 2, vw - badgeW - 2);
          const badgeY = isUpper
            ? clamp(sy1 - badgeH - 2, 2, vh - badgeH - 2)
            : clamp(sy1 + sh + 2, 2, vh - badgeH - 2);

          const hasCustomPoly =
            Boolean(tooth.polygon && tooth.polygon.length > 2 && !isSimpleRect(tooth.polygon));

          const rectFallback = hasCustomPoly && tooth.polygon ? (
            <polygon
              points={tooth.polygon
                .map((p) => `${toSvgX(p.x).toFixed(1)},${toSvgY(p.y).toFixed(1)}`)
                .join(' ')}
              fill={isToothSelected ? 'rgba(99, 102, 241, 0.14)' : 'transparent'}
              stroke={isToothSelected ? '#818cf8' : stroke}
              strokeWidth={isToothSelected ? 1.8 : 1}
              strokeDasharray={isToothSelected ? undefined : isGermTooth ? '4 3' : '3 3'}
              opacity={hasActiveFinding && !isToothSelected ? 0.35 : 0.72}
            />
          ) : (
            <rect
              x={sx1}
              y={sy1}
              width={sw}
              height={sh}
              rx={Math.min(sw * 0.32, 9)}
              fill={isToothSelected ? 'rgba(99, 102, 241, 0.14)' : 'transparent'}
              stroke={isToothSelected ? '#818cf8' : stroke}
              strokeWidth={isToothSelected ? 1.8 : 1}
              strokeDasharray={isToothSelected ? undefined : isGermTooth ? '4 3' : '3 3'}
              opacity={hasActiveFinding && !isToothSelected ? 0.35 : 0.72}
            />
          );

          // Never auto-run Otsu mask extraction on all 32 background teeth on mount:
          // only run when a precomputed mask exists OR on the selected/hovered tooth.
          const shouldRenderToothMask =
            Boolean(tooth.maskDataUrl) ||
            (isRadiograph && Boolean(imageUrl) && (isToothSelected || isToothHovered));

          return (
            <g
              key={tooth.id || `tooth-map-${tooth.toothNumber}-${idx}`}
              className="cursor-pointer"
              onMouseDown={(e) => e.stopPropagation()}
              onMouseEnter={() => setHoveredTooth(tooth.toothNumber)}
              onMouseLeave={() => setHoveredTooth((prev) => (prev === tooth.toothNumber ? null : prev))}
              onClick={(e) => {
                e.stopPropagation();
                onSelectTooth?.(tooth.toothNumber);
              }}
            >
              {/* Transparent hit-target over the tooth */}
              <rect x={sx1} y={sy1} width={sw} height={sh} fill="transparent" />

              {shouldRenderToothMask ? (
                <g opacity={hasActiveFinding && !isToothSelected ? 0.35 : 0.88}>
                  <AnatomicalOverlayImage
                    maskDataUrl={tooth.maskDataUrl}
                    imageUrl={imageUrl}
                    box2d={tooth.box2d}
                    isRadiograph={isRadiograph}
                    allowRadiographFallback={isToothSelected || isToothHovered}
                    strokeColor={isToothSelected ? '#818cf8' : stroke}
                    fillAlpha={isToothSelected ? 0.22 : 0.08}
                    isHighlighted={isToothSelected}
                    x={sx1}
                    y={sy1}
                    width={sw}
                    height={sh}
                    fallback={rectFallback}
                  />
                </g>
              ) : (
                rectFallback
              )}

              {(!hasActiveFinding || isToothSelected) && (
                <g className="pointer-events-none">
                  <rect
                    x={badgeX}
                    y={badgeY}
                    width={badgeW}
                    height={badgeH}
                    rx={3}
                    fill="rgba(9, 9, 11, 0.82)"
                    stroke={isToothSelected ? '#818cf8' : stroke}
                    strokeWidth={0.85}
                  />
                  <text
                    x={badgeX + badgeW / 2}
                    y={badgeY + badgeTextY}
                    fill={isToothSelected ? '#c7d2fe' : '#e4e4e7'}
                    fontSize={badgeFont}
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
      {visibleFindings.map((f) => {
        const isSelected = selectedFindingId === f.id;
        const isHovered = hoveredFindingId === f.id;
        const isConfirmed = f.verificationStatus === 'confirmed';
        const isRejected = f.verificationStatus === 'rejected';
        const style = getFindingVisualStyle(f.type, f.severity);
        const strokeColor = f.overlay?.strokeColor || style.strokeColor;
        const fillColor = f.overlay?.fillColor || style.fillColor;
        const { overlay } = f;

        const pathFromPoints =
          overlay.type === 'path' && overlay.points && overlay.points.length > 1
            ? overlay.points
                .map((p, i) => `${i === 0 ? 'M' : 'L'}${toSvgX(p.x).toFixed(1)},${toSvgY(p.y).toFixed(1)}`)
                .join(' ')
            : undefined;
        const resolvedPathD = overlay.pathD || pathFromPoints;

        if (overlay.type === 'path' && resolvedPathD) {
          const isNerve = f.id.includes('nerve');
          return (
            <g
              key={f.id}
              className="cursor-pointer transition-colors duration-150"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onSelectFinding(f);
              }}
              onMouseEnter={() => onHoverFinding(f.id)}
              onMouseLeave={() => onHoverFinding(null)}
            >
              <path d={resolvedPathD} fill="none" stroke="transparent" strokeWidth={22} />
              <path
                d={resolvedPathD}
                fill="none"
                stroke={isNerve ? '#facc15' : strokeColor}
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
              ? fillColor.replace(/[\d.]+\)$/, '0.36)')
              : fillColor;

          const tagText = f.toothNumber
            ? `${f.toothNumber} · ${style.shortTag}`
            : `${style.shortTag} ${Math.round(f.probability)}%`;
          const badgeFont = isCompactFinding ? '7.5' : '9';
          const badgeTextOffsetY = isCompactFinding ? 9.2 : 11;
          const layout = pillLayouts.get(f.id);
          const badgeWidth = layout?.width ?? (isCompactFinding ? 44 : 58);
          const badgeHeight = layout?.height ?? (isCompactFinding ? 13 : 16);
          const badgeX = layout?.x ?? clamp(centerX - badgeWidth / 2, 2, vw - badgeWidth - 2);
          const badgeY = layout?.y ?? clamp(minY - badgeHeight - 4, 2, vh - badgeHeight - 2);

          const isEditableSelected = isEditMode && isSelected && Boolean(f.box2d);
          const isGerm = f.type === 'tooth_germ';
          const strokeDash = isEditableSelected
            ? '5 3'
            : isRejected
              ? '2 3'
              : isGerm
                ? overlay.strokeDasharray || '4 3'
                : overlay.strokeDasharray;
          const isClinicalFinding =
            f.type !== 'healthy' &&
            f.type !== 'missing' &&
            f.type !== 'anatomical' &&
            f.type !== 'tooth_germ';
          const shouldRenderFindingMask =
            Boolean(f.maskDataUrl) ||
            (isRadiograph &&
              Boolean(imageUrl) &&
              Boolean(f.box2d) &&
              (isClinicalFinding || isSelected || isHovered));

          const vectorShapeFallback = simpleRect ? (
            <rect
              x={minX}
              y={minY}
              width={boxW}
              height={boxH}
              rx={Math.min(boxW * 0.32, 9)}
              fill={isGerm ? 'rgba(20, 184, 166, 0.10)' : activeFill}
              stroke={isSelected ? '#ffffff' : strokeColor}
              strokeWidth={isSelected || isHovered ? 2.4 : overlay.strokeWidth || 2}
              strokeDasharray={strokeDash}
              opacity={isRejected ? 0.4 : 1}
              filter={isSelected || isHovered ? 'url(#glow-finding)' : undefined}
            />
          ) : (
            <polygon
              points={pointsStr}
              fill={isGerm ? 'rgba(20, 184, 166, 0.10)' : activeFill}
              stroke={isSelected ? '#ffffff' : strokeColor}
              strokeWidth={isSelected || isHovered ? 2.4 : overlay.strokeWidth || 2}
              strokeLinejoin="round"
              strokeDasharray={strokeDash}
              opacity={isRejected ? 0.4 : 1}
              filter={isSelected || isHovered ? 'url(#glow-finding)' : undefined}
            />
          );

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
              {/* Clickable hit area over the tooth/finding */}
              <rect x={minX} y={minY} width={boxW} height={boxH} fill="transparent" />

              {shouldRenderFindingMask && !isEditableSelected ? (
                <AnatomicalOverlayImage
                  maskDataUrl={f.maskDataUrl}
                  imageUrl={imageUrl}
                  box2d={f.box2d}
                  isRadiograph={isRadiograph}
                  allowRadiographFallback={isClinicalFinding || isSelected || isHovered}
                  strokeColor={strokeColor}
                  fillAlpha={isSelected || isHovered ? 0.32 : 0.18}
                  isHighlighted={isSelected || isHovered}
                  x={minX}
                  y={minY}
                  width={boxW}
                  height={boxH}
                  fallback={vectorShapeFallback}
                />
              ) : (
                vectorShapeFallback
              )}

              {/* Dashed edit outline when in manual adjust mode */}
              {isEditableSelected && (
                <rect
                  x={minX}
                  y={minY}
                  width={boxW}
                  height={boxH}
                  rx={4}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={1.8}
                  strokeDasharray="4 3"
                  className="pointer-events-none"
                />
              )}

              {/* Optional focal lesion highlight inside/around tooth */}
              {f.lesionOverlay?.box2d ? (
                (() => {
                  const [ly1, lx1, ly2, lx2] = f.lesionOverlay.box2d;
                  const rx = Math.max(4, (toSvgX(lx2) - toSvgX(lx1)) / 2);
                  const ry = Math.max(4, (toSvgY(ly2) - toSvgY(ly1)) / 2);
                  const lcx = toSvgX(lx1) + rx;
                  const lcy = toSvgY(ly1) + ry;
                  return (
                    <ellipse
                      cx={lcx}
                      cy={lcy}
                      rx={rx}
                      ry={ry}
                      fill={style.fillColor}
                      stroke={strokeColor}
                      strokeWidth={1.8}
                      strokeDasharray="3 2"
                      className="pointer-events-none"
                    />
                  );
                })()
              ) : (
                f.lesionOverlay?.points &&
                f.lesionOverlay.points.length > 2 && (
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
                )
              )}

              {/* Clean FDI + Category pill badge with leader line & confirmed checkmark */}
              <g className="pointer-events-none" opacity={isRejected ? 0.5 : 1}>
                {layout?.needsLeader && (
                  <line
                    x1={layout.anchorX}
                    y1={layout.anchorY}
                    x2={badgeX + badgeWidth / 2}
                    y2={badgeY + badgeHeight / 2 < layout.anchorY ? badgeY + badgeHeight : badgeY}
                    stroke={isSelected ? '#ffffff' : strokeColor}
                    strokeWidth={0.9}
                    strokeDasharray="2.5 2"
                    opacity={0.78}
                  />
                )}
                <rect
                  x={badgeX}
                  y={badgeY}
                  width={badgeWidth}
                  height={badgeHeight}
                  rx={4}
                  fill="rgba(9, 9, 11, 0.90)"
                  stroke={isSelected ? '#ffffff' : isConfirmed ? '#10b981' : strokeColor}
                  strokeWidth={isSelected ? 1.4 : 1.05}
                />
                <text
                  x={badgeX + (isConfirmed ? (badgeWidth - 10) / 2 : badgeWidth / 2)}
                  y={badgeY + badgeTextOffsetY}
                  fill="#f4f4f5"
                  fontSize={badgeFont}
                  fontWeight="bold"
                  fontFamily="monospace"
                  textAnchor="middle"
                >
                  {tagText}
                </text>
                {isConfirmed && (
                  <g>
                    <circle
                      cx={badgeX + badgeWidth - 6.5}
                      cy={badgeY + badgeHeight / 2}
                      r={4}
                      fill="#10b981"
                    />
                    <path
                      d={`M${badgeX + badgeWidth - 8.4},${badgeY + badgeHeight / 2} l1.3,1.4 l2.5,-2.7`}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={1.25}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                )}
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
