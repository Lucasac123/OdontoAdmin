import React from 'react';
import { RadiographicFinding } from '../../data/radiologyMockData';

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
}

export const SVGSegmentationLayer: React.FC<SVGSegmentationLayerProps> = ({
  findings = [],
  selectedFindingId,
  hoveredFindingId,
  onSelectFinding,
  onHoverFinding,
  visibleLayers,
  overlayOpacity
}) => {
  return (
    <svg 
      className="absolute inset-0 w-full h-full pointer-events-auto select-none"
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      style={{ opacity: overlayOpacity }}
    >
      <defs>
        {/* Glow filter for highlighted pathologies */}
        <filter id="glow-pink" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
        <filter id="glow-green" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
        <linearGradient id="nerveGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#22c55e" />
          <stop offset="50%" stopColor="#84cc16" />
          <stop offset="100%" stopColor="#eab308" />
        </linearGradient>
      </defs>

      {/* Render Findings Overlays */}
      {(findings || []).map((f) => {
        const isSelected = selectedFindingId === f.id;
        const isHovered = hoveredFindingId === f.id;

        // Layer filtering
        if (f.type === 'caries' && !visibleLayers.caries) return null;
        if (f.type === 'anatomical' && f.id.includes('nerve') && !visibleLayers.nerve) return null;
        if (f.type === 'anatomical' && f.id.includes('mandibula') && !visibleLayers.bone) return null;
        if ((f.type === 'restoration' || f.type === 'impacted' || f.type === 'healthy') && !visibleLayers.teeth) return null;

        const { overlay } = f;

        // Path rendering (lines such as nerve, jaw contour)
        if (overlay.type === 'path' && overlay.pathD) {
          const isNerve = f.id.includes('nerve');
          return (
            <g 
              key={f.id}
              className="cursor-pointer transition-all duration-200"
              onClick={(e) => {
                e.stopPropagation();
                onSelectFinding(f);
              }}
              onMouseEnter={() => onHoverFinding(f.id)}
              onMouseLeave={() => onHoverFinding(null)}
            >
              {/* Invisible thicker stroke for easy hover/clicking */}
              <path
                d={overlay.pathD}
                fill="none"
                stroke="transparent"
                strokeWidth={24}
              />
              {/* Visible path */}
              <path
                d={overlay.pathD}
                fill="none"
                stroke={isNerve ? 'url(#nerveGrad)' : overlay.strokeColor}
                strokeWidth={isSelected || isHovered ? (overlay.strokeWidth || 3) + 3 : (overlay.strokeWidth || 3)}
                strokeDasharray={overlay.strokeDasharray}
                strokeLinecap="round"
                strokeLinejoin="round"
                filter={isSelected || isHovered ? 'url(#glow-green)' : undefined}
                className={isHovered ? 'animate-pulse' : ''}
              />
              {/* Text label near nerve for clarity */}
              {isNerve && (isSelected || isHovered) && (
                <text
                  x={f.id.includes('left') ? 700 : 250}
                  y={640}
                  fill="#86efac"
                  fontSize="18"
                  fontWeight="bold"
                  fontFamily="monospace"
                  className="pointer-events-none drop-shadow-md"
                >
                  Canal do N. Alveolar Inferior
                </text>
              )}
            </g>
          );
        }

        // Polygon rendering (lesion / caries / impacted tooth mask)
        if (overlay.type === 'polygon' && overlay.points && overlay.points.length > 2) {
          const pointsStr = overlay.points.map(p => `${p.x},${p.y}`).join(' ');
          const isCaries = f.type === 'caries';

          return (
            <g
              key={f.id}
              className="cursor-pointer transition-all duration-200"
              onClick={(e) => {
                e.stopPropagation();
                onSelectFinding(f);
              }}
              onMouseEnter={() => onHoverFinding(f.id)}
              onMouseLeave={() => onHoverFinding(null)}
            >
              {/* Background polygon mask */}
              <polygon
                points={pointsStr}
                fill={isSelected || isHovered ? 'rgba(236, 72, 153, 0.70)' : overlay.fillColor || 'rgba(236, 72, 153, 0.45)'}
                stroke={isSelected || isHovered ? '#f43f5e' : overlay.strokeColor}
                strokeWidth={isSelected || isHovered ? 4 : overlay.strokeWidth || 2}
                filter={isCaries ? 'url(#glow-pink)' : undefined}
                className="transition-all duration-200"
              />

              {/* Pin badge showing probability over the lesion */}
              {isCaries && overlay.points[0] && (
                <g className="pointer-events-none">
                  {/* Circle locator */}
                  <circle
                    cx={overlay.points[0].x}
                    cy={overlay.points[0].y}
                    r={isSelected ? 7 : 5}
                    fill="#f43f5e"
                    stroke="#ffffff"
                    strokeWidth={2}
                    className="animate-ping opacity-75 origin-center"
                  />
                  <circle
                    cx={overlay.points[0].x}
                    cy={overlay.points[0].y}
                    r={isSelected ? 6 : 4}
                    fill="#f43f5e"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />

                  {/* Percentage label badge floating over the lesion */}
                  <rect
                    x={overlay.points[0].x - 42}
                    y={overlay.points[0].y - 32}
                    width={84}
                    height={22}
                    rx={6}
                    fill="#18181b"
                    stroke="#f43f5e"
                    strokeWidth={1.5}
                    className="shadow-xl"
                  />
                  <text
                    x={overlay.points[0].x}
                    y={overlay.points[0].y - 17}
                    fill="#fda4af"
                    fontSize="11"
                    fontWeight="bold"
                    textAnchor="middle"
                    fontFamily="monospace"
                  >
                    CÁRIE {f.probability.toFixed(1)}%
                  </text>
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
