import React from 'react';
import { motion } from 'motion/react';
import {
  FaceKey,
  getToothAnatomy,
  getToothFacesMapping,
} from './dentalAnatomyData';
import { DentalSvgDefs } from './DentalSvgDefs';
import { PeriodontalToothRisk } from '../../services/clinicalSyncService';

export type ToothStatus =
  | 'healthy'
  | 'caries'
  | 'restored'
  | 'extracted'
  | 'missing'
  | 'implant'
  | 'endo'
  | 'periodontia'
  | 'protese'
  | 'faceta'
  | 'onlay'
  | 'inlay'
  | 'pino';

// ============================================================================
// IMPLANTE DE TITÂNIO REALISTA (COMPARTILHADO ODONTOGRAMA + PERIOGRAMA)
// ============================================================================
interface RealisticImplantFixtureProps {
  prefix: string;
  neckY: number;
  apexY: number;
  neckWidth: number;
  apexWidth: number;
  centerX?: number;
  showAbutment?: boolean;
  neutral?: boolean;
}

export const RealisticImplantFixture: React.FC<RealisticImplantFixtureProps> = ({
  prefix,
  neckY,
  apexY,
  neckWidth,
  apexWidth,
  centerX = 24,
  showAbutment = true,
  neutral = false,
}) => {
  const isUpper = apexY < neckY;
  const dir = isUpper ? -1 : 1; // direção do colo ao ápice
  const totalLen = Math.abs(apexY - neckY);
  const halfNeck = neckWidth / 2;
  const halfApex = apexWidth / 2;

  // Corpo cônico do implante
  const collarHeight = Math.min(4.5, totalLen * 0.12);
  const bodyStartY = neckY + dir * collarHeight;
  const bodyPath = [
    `M ${centerX - halfNeck} ${neckY}`,
    `L ${centerX + halfNeck} ${neckY}`,
    `L ${centerX + halfNeck * 0.94} ${bodyStartY}`,
    `L ${centerX + halfApex} ${apexY - dir * 3}`,
    `Q ${centerX} ${apexY + dir * 2} ${centerX - halfApex} ${apexY - dir * 3}`,
    `L ${centerX - halfNeck * 0.94} ${bodyStartY}`,
    'Z',
  ].join(' ');

  // 7 espiras helicoidais graduadas ao longo do corpo
  const threadCount = 7;
  const threadStart = collarHeight + 2.5;
  const threadEnd = totalLen - 5;
  const threads = Array.from({ length: threadCount }, (_, i) => {
    const t = i / (threadCount - 1);
    const dist = threadStart + t * (threadEnd - threadStart);
    const y = neckY + dir * dist;
    const w = halfNeck * 0.96 - t * (halfNeck * 0.96 - halfApex * 1.02);
    return { y, w };
  });

  // Pilar protético (abutment)
  const abutmentPath = isUpper
    ? `M ${centerX - halfNeck * 0.78} ${neckY} L ${centerX + halfNeck * 0.78} ${neckY} L ${centerX + halfNeck * 0.56} ${neckY + 6.5} L ${centerX - halfNeck * 0.56} ${neckY + 6.5} Z`
    : `M ${centerX - halfNeck * 0.78} ${neckY} L ${centerX + halfNeck * 0.78} ${neckY} L ${centerX + halfNeck * 0.56} ${neckY - 6.5} L ${centerX - halfNeck * 0.56} ${neckY - 6.5} Z`;

  return (
    <g>
      {/* Corpo do parafuso de titânio */}
      <path
        d={bodyPath}
        fill={`url(#${prefix}-implant-body)`}
        stroke="#334155"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      {/* Colar polido */}
      <line
        x1={centerX - halfNeck * 0.92}
        y1={bodyStartY}
        x2={centerX + halfNeck * 0.92}
        y2={bodyStartY}
        stroke="#475569"
        strokeWidth="0.8"
      />
      {/* Roscas helicoidais (sombra + filete metálico) */}
      {threads.map((th, idx) => (
        <g key={idx}>
          <path
            d={`M ${centerX - th.w - 0.8} ${th.y - dir * 0.7} L ${centerX + th.w + 0.8} ${th.y + dir * 0.7}`}
            stroke="#1E293B"
            strokeWidth="1.35"
            strokeLinecap="round"
            opacity="0.72"
          />
          <path
            d={`M ${centerX - th.w - 0.4} ${th.y - dir * 1.3} L ${centerX + th.w + 0.4} ${th.y + dir * 0.1}`}
            stroke="#F8FAFC"
            strokeWidth="0.65"
            strokeLinecap="round"
            opacity="0.7"
          />
        </g>
      ))}
      {/* Ranhura apical antirrotacional */}
      <line
        x1={centerX}
        y1={apexY - dir * 1}
        x2={centerX}
        y2={apexY - dir * 7}
        stroke="#334155"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.65"
      />
      {/* Pilar protético / cicatrizador */}
      {showAbutment && (
        <path
          d={abutmentPath}
          fill={neutral ? `url(#${prefix}-implant-body)` : `url(#${prefix}-implant-abutment)`}
          stroke={neutral ? '#334155' : '#92400E'}
          strokeWidth="0.85"
          strokeLinejoin="round"
        />
      )}
    </g>
  );
};

// ============================================================================
// ELEMENTO DENTAL REALISTA NO ODONTOGRAMA (2 VISTAS: VESTIBULAR + OCLUSAL)
// ============================================================================
export interface RealisticToothSvgProps {
  id: number;
  prefix: string;
  status: ToothStatus;
  statuses?: ToothStatus[];
  faces?: Record<FaceKey, boolean>;
  isSelected: boolean;
  proteseType?: string;
  isLinkedByProtese?: boolean;
  perioRisk?: PeriodontalToothRisk;
  isPrint?: boolean;
  onClick: () => void;
  onToggleFace?: (face: FaceKey) => void;
}

export const RealisticToothSvg: React.FC<RealisticToothSvgProps> = ({
  id,
  prefix,
  status,
  statuses,
  faces,
  isSelected,
  proteseType,
  isLinkedByProtese,
  perioRisk,
  isPrint = false,
  onClick,
  onToggleFace,
}) => {
  const activeStatuses = statuses && statuses.length > 0 ? statuses : [status];
  const { template, mirrorX, isUpper } = getToothAnatomy(id);
  const frontal = template.vestibular;
  const occlusal = template.occlusal;

  const isMissing = activeStatuses.includes('missing');
  const isExtracted = activeStatuses.includes('extracted');
  const isAbsent = isMissing || isExtracted;
  const isImplant = activeStatuses.includes('implant');
  const isProtese = activeStatuses.includes('protese') || Boolean(isLinkedByProtese);
  const isSobreImplante = isProtese && proteseType === 'sobre_implante';
  const hasImplantRoot = isImplant || isSobreImplante;
  const hasCrown = !isImplant || isProtese;

  const hasCaries = activeStatuses.includes('caries');
  const hasRestored = activeStatuses.includes('restored');
  const hasFaceta = activeStatuses.includes('faceta');
  const hasOnlay = activeStatuses.includes('onlay');
  const hasInlay = activeStatuses.includes('inlay');
  const hasEndo = activeStatuses.includes('endo');
  const hasPino = activeStatuses.includes('pino');
  const hasPerio = activeStatuses.includes('periodontia');

  const canDirectToggleFaces = isSelected && Boolean(onToggleFace) && (hasCaries || hasRestored);
  const mirrorTransform = mirrorX ? 'translate(48, 0) scale(-1, 1)' : undefined;

  // Estilo base da coroa
  const getCrownBaseFill = () => {
    if (isProtese) {
      if (proteseType === 'provisorio') return `url(#${prefix}-provisorio)`;
      return `url(#${prefix}-porcelain)`;
    }
    return `url(#${prefix}-crown-enamel)`;
  };

  // Estilo de cada face na vista oclusal (em coordenadas canônicas direitas)
  const getCanonicalFaceFill = (canonicalFace: 'center' | 'top' | 'bottom' | 'left' | 'right') => {
    const faceKey: FaceKey =
      canonicalFace === 'center'
        ? 'O'
        : canonicalFace === 'top'
        ? isUpper
          ? 'V'
          : 'L'
        : canonicalFace === 'bottom'
        ? isUpper
          ? 'P'
          : 'V'
        : canonicalFace === 'left'
        ? 'D'
        : 'M';

    const hasAnyActiveFace = faces && Object.values(faces).some(Boolean);
    const isActive =
      faces?.[faceKey] === true ||
      (!hasAnyActiveFace && canonicalFace === 'center' && (hasCaries || hasRestored));

    if (isActive) {
      if (hasCaries) return `url(#${prefix}-caries)`;
      if (hasRestored) return `url(#${prefix}-restored)`;
    }

    // Faceta cerâmica tinge sutilmente a face vestibular na vista oclusal
    if (hasFaceta && faceKey === 'V') {
      return `url(#${prefix}-faceta)`;
    }

    if (isProtese) {
      if (proteseType === 'provisorio') return `url(#${prefix}-provisorio)`;
      return `url(#${prefix}-porcelain)`;
    }

    return `url(#${prefix}-occlusal-enamel)`;
  };

  const getCanonicalFaceKey = (canonicalFace: 'center' | 'top' | 'bottom' | 'left' | 'right'): FaceKey => {
    if (canonicalFace === 'center') return 'O';
    if (canonicalFace === 'top') return isUpper ? 'V' : 'L';
    if (canonicalFace === 'bottom') return isUpper ? 'P' : 'V';
    if (canonicalFace === 'left') return 'D';
    return 'M';
  };

  const handleFaceClick = (
    e: React.MouseEvent,
    canonicalFace: 'center' | 'top' | 'bottom' | 'left' | 'right'
  ) => {
    if (!canDirectToggleFaces || !onToggleFace) return;
    e.stopPropagation();
    onToggleFace(getCanonicalFaceKey(canonicalFace));
  };

  // Cor do badge FDI
  const getBadgeStyle = () => {
    if (isExtracted) return { bg: '#18181B', stroke: '#09090B', text: '#FFFFFF' };
    if (isMissing) return { bg: '#F4F4F5', stroke: '#D4D4D8', text: '#71717A' };
    if (isImplant) return { bg: '#F0FDFA', stroke: '#14B8A6', text: '#0F766E' };
    if (isProtese) {
      if (proteseType === 'provisorio') return { bg: '#FEF9C3', stroke: '#EAB308', text: '#A16207' };
      if (proteseType === 'total') return { bg: '#FFE4E6', stroke: '#F43F5E', text: '#BE123C' };
      return { bg: '#FEF3C7', stroke: '#F59E0B', text: '#B45309' };
    }
    if (hasCaries) return { bg: '#FFF1F2', stroke: '#F43F5E', text: '#BE123C' };
    if (hasRestored) return { bg: '#ECFEFF', stroke: '#06B6D4', text: '#0E7490' };
    if (hasEndo) return { bg: '#F5F3FF', stroke: '#8B5CF6', text: '#6D28D9' };
    if (hasPino) return { bg: '#FFFBEB', stroke: '#D97706', text: '#B45309' };
    if (hasFaceta || hasOnlay || hasInlay) return { bg: '#EFF6FF', stroke: '#3B82F6', text: '#1D4ED8' };
    if (hasPerio) return { bg: '#FFF1F2', stroke: '#FB7185', text: '#E11D48' };
    return isPrint
      ? { bg: '#F8FAFC', stroke: '#CBD5E1', text: '#0F172A' }
      : { bg: '#F4F4F5', stroke: '#D4D4D8', text: '#18181B' };
  };

  const badge = getBadgeStyle();
  const outlineStroke = isSelected
    ? 'var(--accent, #4F46E5)'
    : isPrint
    ? '#334155'
    : '#475569';
  const outlineWidth = isSelected ? 1.8 : 0.95;

  // Posicionamento vertical das 3 faixas (Frontal, Oclusal, Badge)
  const frontalY = isUpper ? 0 : 58;
  const occlusalY = isUpper ? 105 : 20;
  const badgeY = isUpper ? 147 : 2;

  const clipCrownId = `${prefix}-clip-crown-${id}`;
  const clipOcclusalId = `${prefix}-clip-occlusal-${id}`;

  const content = (
    <svg
      x="0"
      y="0"
      width="48"
      height="164"
      viewBox="0 0 48 164"
      className="overflow-visible"
    >
      <defs>
        <clipPath id={clipCrownId}>
          <path d={frontal.crown} />
        </clipPath>
        <clipPath id={clipOcclusalId}>
          <path d={occlusal.outline} />
        </clipPath>
      </defs>

      {/* Realce de seleção no dente */}
      {isSelected && (
        <rect
          x="1.5"
          y="1"
          width="45"
          height="162"
          rx="8"
          fill="var(--accent, #4F46E5)"
          fillOpacity="0.08"
          stroke="var(--accent, #4F46E5)"
          strokeWidth="1.4"
          strokeDasharray="3 2"
        />
      )}

      {/* ================================================================= */}
      {/* 1. VISTA VESTIBULAR COMPLETA (RAIZ + COROA)                       */}
      {/* ================================================================= */}
      <g transform={`translate(0, ${frontalY}) scale(1, 0.96)`}>
        <g transform={mirrorTransform}>
          {isAbsent ? (
            <g opacity="0.28">
              {frontal.frontRoots.map((d, i) => (
                <path
                  key={`ghost-r-${i}`}
                  d={d}
                  fill="none"
                  stroke="#64748B"
                  strokeWidth="0.9"
                  strokeDasharray="2.5 2.5"
                />
              ))}
              <path
                d={frontal.crown}
                fill="none"
                stroke="#64748B"
                strokeWidth="1"
                strokeDasharray="2.5 2.5"
              />
              {isExtracted && (
                <path
                  d={
                    isUpper
                      ? 'M 10 18 L 38 92 M 38 18 L 10 92'
                      : 'M 10 16 L 38 90 M 38 16 L 10 90'
                  }
                  stroke="#E11D48"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  opacity="0.85"
                />
              )}
            </g>
          ) : (
            <>
              {/* Camada Radicular */}
              {hasImplantRoot ? (
                <RealisticImplantFixture
                  prefix={prefix}
                  neckY={frontal.implantBounds.neckY}
                  apexY={frontal.implantBounds.apexY}
                  neckWidth={frontal.implantBounds.neckWidth}
                  apexWidth={frontal.implantBounds.apexWidth}
                  showAbutment={isImplant}
                />
              ) : (
                <g>
                  {/* Raízes traseiras (3D depth) */}
                  {frontal.backRoots.map((d, i) => (
                    <path
                      key={`back-root-${i}`}
                      d={d}
                      fill={`url(#${prefix}-root-back)`}
                      stroke="#6B4F28"
                      strokeWidth="0.75"
                      strokeLinejoin="round"
                    />
                  ))}
                  {/* Raízes frontais */}
                  {frontal.frontRoots.map((d, i) => (
                    <path
                      key={`front-root-${i}`}
                      d={d}
                      fill={`url(#${prefix}-root-front)`}
                      stroke="#6B4F28"
                      strokeWidth="0.85"
                      strokeLinejoin="round"
                    />
                  ))}
                  {/* Sulcos / estrias radiculares */}
                  {frontal.rootContours.map((d, i) => (
                    <path
                      key={`r-contour-${i}`}
                      d={d}
                      fill="none"
                      stroke="#8D6938"
                      strokeWidth="0.55"
                      strokeLinecap="round"
                      opacity="0.45"
                    />
                  ))}
                </g>
              )}

              {/* Camada da Coroa (Oculta apenas em implante puro sem prótese) */}
              {hasCrown && (
                <g>
                  <path
                    d={frontal.crown}
                    fill={getCrownBaseFill()}
                    stroke={outlineStroke}
                    strokeWidth={outlineWidth}
                    strokeLinejoin="round"
                  />

                  <g clipPath={`url(#${clipCrownId})`}>
                    {/* Sombreamento anatômico cervical/proximal */}
                    <path d={frontal.crownShade} fill={`url(#${prefix}-crown-shade)`} />

                    {/* Reflexo clínico vestibular de cárie / restauração */}
                    {(hasCaries || hasRestored) && faces?.V && (
                      <path
                        d={
                          isUpper
                            ? 'M 14 60 Q 24 56 34 60 Q 33 76 24 78 Q 15 76 14 60 Z'
                            : 'M 14 48 Q 24 52 34 48 Q 33 32 24 30 Q 15 32 14 48 Z'
                        }
                        fill={hasCaries ? `url(#${prefix}-caries)` : `url(#${prefix}-restored)`}
                        opacity="0.82"
                      />
                    )}
                    {(hasCaries || hasRestored) && faces?.M && (
                      <ellipse
                        cx="36"
                        cy={isUpper ? 75 : 33}
                        rx="5.5"
                        ry="9"
                        fill={hasCaries ? `url(#${prefix}-caries)` : `url(#${prefix}-restored)`}
                        opacity="0.82"
                      />
                    )}
                    {(hasCaries || hasRestored) && faces?.D && (
                      <ellipse
                        cx="12"
                        cy={isUpper ? 75 : 33}
                        rx="5.5"
                        ry="9"
                        fill={hasCaries ? `url(#${prefix}-caries)` : `url(#${prefix}-restored)`}
                        opacity="0.82"
                      />
                    )}

                    {/* Faceta estética cerâmica na face vestibular */}
                    {hasFaceta && (
                      <g>
                        <path
                          d={frontal.crown}
                          fill={`url(#${prefix}-faceta)`}
                          opacity="0.72"
                        />
                        <path
                          d={isUpper ? 'M 16 62 Q 20 75 18 89' : 'M 16 46 Q 20 33 18 19'}
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          opacity="0.85"
                        />
                      </g>
                    )}

                    {/* Onlay na coroa frontal (cobertura cuspídea) */}
                    {hasOnlay && (
                      <rect
                        x="0"
                        y={isUpper ? 74 : 10}
                        width="48"
                        height="28"
                        fill={`url(#${prefix}-onlay)`}
                        opacity="0.78"
                      />
                    )}

                    {/* Brilho especular de esmalte */}
                    <path
                      d={frontal.enamelHighlight}
                      fill="#FFFFFF"
                      opacity="0.68"
                    />

                    {/* Detalhes anatômicos da coroa (sulcos de desenvolvimento / lóbulos) */}
                    {frontal.crownDetails.map((d, i) => (
                      <path
                        key={`c-det-${i}`}
                        d={d}
                        fill="none"
                        stroke="#94A3B8"
                        strokeWidth="0.65"
                        strokeLinecap="round"
                        opacity="0.55"
                      />
                    ))}

                    {/* Colar cervical em coroa protética */}
                    {isProtese && proteseType !== 'provisorio' && (
                      <path
                        d={frontal.cejLine}
                        fill="none"
                        stroke="#D97706"
                        strokeWidth="1.6"
                        opacity="0.75"
                      />
                    )}
                  </g>

                  {/* Linha da JCE */}
                  <path
                    d={frontal.cejLine}
                    fill="none"
                    stroke="#7C6342"
                    strokeWidth="0.8"
                    opacity="0.75"
                  />

                  {/* Re-contorno nítido da coroa */}
                  <path
                    d={frontal.crown}
                    fill="none"
                    stroke={outlineStroke}
                    strokeWidth={outlineWidth}
                    strokeLinejoin="round"
                  />
                </g>
              )}

              {/* Endodontia: canais radiculares obturados em guta-percha */}
              {hasEndo && !hasImplantRoot && (
                <g>
                  {frontal.canalPaths.map((d, i) => (
                    <path
                      key={`endo-${i}`}
                      d={d}
                      fill="none"
                      stroke="#DB2777"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  ))}
                  <circle
                    cx="24"
                    cy={isUpper ? 64 : 44}
                    r="2.4"
                    fill="#DB2777"
                    stroke="#9D174D"
                    strokeWidth="0.6"
                  />
                </g>
              )}

              {/* Pino Intraradicular + Núcleo de preenchimento */}
              {hasPino && !hasImplantRoot && (
                <g>
                  {frontal.canalPaths.slice(0, 1).map((d, i) => (
                    <path
                      key={`pino-${i}`}
                      d={d}
                      fill="none"
                      stroke={`url(#${prefix}-pino)`}
                      strokeWidth="2.8"
                      strokeLinecap="round"
                    />
                  ))}
                  <path
                    d={
                      isUpper
                        ? 'M 19 54 L 29 54 L 27 71 L 21 71 Z'
                        : 'M 19 56 L 29 56 L 27 39 L 21 39 Z'
                    }
                    fill={`url(#${prefix}-pino)`}
                    stroke="#92400E"
                    strokeWidth="0.8"
                  />
                </g>
              )}

              {/* Periodontia: faixa cervical inflamatória nítida */}
              {hasPerio && (
                <path
                  d={frontal.cejLine}
                  fill="none"
                  stroke="#E11D48"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  opacity="0.85"
                />
              )}
            </>
          )}
        </g>
      </g>

      {/* ================================================================= */}
      {/* 2. VISTA OCLUSAL / INCISAL ANATÔMICA (5 FACES CLICÁVEIS)          */}
      {/* ================================================================= */}
      <g transform={`translate(0, ${occlusalY}) scale(1, 0.95)`}>
        <g transform={mirrorTransform}>
          {isAbsent ? (
            <g opacity="0.28">
              <path
                d={occlusal.outline}
                fill="none"
                stroke="#64748B"
                strokeWidth="0.9"
                strokeDasharray="2.5 2.5"
              />
              {isExtracted && (
                <path
                  d="M 12 8 L 36 32 M 36 8 L 12 32"
                  stroke="#E11D48"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              )}
            </g>
          ) : isImplant && !isProtese ? (
            // Cicatrizador / Plataforma de Implante em vista oclusal
            <g>
              <circle
                cx="24"
                cy="20"
                r="10"
                fill={`url(#${prefix}-implant-body)`}
                stroke="#334155"
                strokeWidth="1"
              />
              <circle
                cx="24"
                cy="20"
                r="4.5"
                fill={`url(#${prefix}-implant-abutment)`}
                stroke="#92400E"
                strokeWidth="0.7"
              />
            </g>
          ) : (
            <g>
              <g clipPath={`url(#${clipOcclusalId})`}>
                {(['left', 'right', 'top', 'bottom', 'center'] as const).map((region) => (
                  <path
                    key={region}
                    d={occlusal.faces[region]}
                    fill={getCanonicalFaceFill(region)}
                    stroke="#94A3B8"
                    strokeWidth="0.35"
                    strokeOpacity="0.45"
                    onClick={(e) => handleFaceClick(e, region)}
                    className={canDirectToggleFaces ? 'cursor-pointer hover:opacity-85' : ''}
                  />
                ))}

                {/* Inlay anatômico intracoronal */}
                {hasInlay && (
                  <path
                    d={occlusal.inlayPath}
                    fill={`url(#${prefix}-inlay)`}
                    stroke="#6B21A8"
                    strokeWidth="0.8"
                    opacity="0.9"
                  />
                )}

                {/* Onlay anatômico cuspídeo */}
                {hasOnlay && (
                  <path
                    d={occlusal.onlayPath}
                    fill={`url(#${prefix}-onlay)`}
                    stroke="#3730A3"
                    strokeWidth="0.8"
                    opacity="0.86"
                  />
                )}

                {/* Sulcos anatômicos e fossas */}
                {occlusal.grooves.map((gPath, idx) => (
                  <path
                    key={`occ-g-${idx}`}
                    d={gPath}
                    fill="none"
                    stroke="#64748B"
                    strokeWidth="0.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.7"
                    className="pointer-events-none"
                  />
                ))}

                {/* Acesso endodôntico oclusal */}
                {hasEndo && (
                  <circle
                    cx="24"
                    cy="20"
                    r="2.6"
                    fill="#DB2777"
                    stroke="#9D174D"
                    strokeWidth="0.6"
                    className="pointer-events-none"
                  />
                )}

                {/* Orifício de acesso ao parafuso (prótese sobre implante) */}
                {isSobreImplante && (
                  <g className="pointer-events-none">
                    <circle cx="24" cy="20" r="3.6" fill="#334155" stroke="#CBD5E1" strokeWidth="0.7" />
                    <circle cx="24" cy="20" r="1.4" fill="#94A3B8" />
                  </g>
                )}
              </g>

              {/* Contorno externo oclusal */}
              <path
                d={occlusal.outline}
                fill="none"
                stroke={outlineStroke}
                strokeWidth={outlineWidth}
                strokeLinejoin="round"
                className="pointer-events-none"
              />
            </g>
          )}
        </g>
      </g>

      {/* ================================================================= */}
      {/* 3. BADGE DO NÚMERO FDI + ALERTA PERIODONTAL                       */}
      {/* ================================================================= */}
      <g transform={`translate(0, ${badgeY})`}>
        <rect
          x="11"
          y="0"
          width="26"
          height="14"
          rx="3.5"
          fill={badge.bg}
          stroke={isSelected ? 'var(--accent, #4F46E5)' : badge.stroke}
          strokeWidth={isSelected ? 1.4 : 0.9}
        />
        <text
          x="24"
          y="10.2"
          textAnchor="middle"
          fontSize="8.5"
          fontWeight="800"
          fill={badge.text}
          className="font-sans select-none pointer-events-none"
        >
          {id}
        </text>
        {perioRisk?.hasDeepPocket && (
          <g transform="translate(34, -2)" className="cursor-help">
            <title>{`Alerta Periodontal: Bolsa de ${perioRisk.maxDepth}mm`}</title>
            <circle cx="3" cy="3" r="3.2" fill="#E11D48" stroke="#FFFFFF" strokeWidth="1" />
          </g>
        )}
      </g>
    </svg>
  );

  if (isPrint) {
    return <g>{content}</g>;
  }

  return (
    <motion.g
      whileHover={{ scale: 1.04 }}
      whileTap={{ scale: 0.97 }}
      onClick={onClick}
      className="cursor-pointer select-none"
    >
      {content}
    </motion.g>
  );
};

// ============================================================================
// SELETOR ANATÔMICO DE FACES NO PAINEL LATERAL
// ============================================================================
const FACE_NAMES: Record<FaceKey, string> = {
  V: 'Vestibular',
  M: 'Mesial',
  D: 'Distal',
  O: 'Oclusal / Incisal',
  P: 'Palatina',
  L: 'Lingual',
};

interface AnatomicalFaceSelectorProps {
  id: number;
  faces: Record<FaceKey, boolean>;
  status: ToothStatus;
  onToggle: (face: FaceKey) => void;
}

export const AnatomicalFaceSelector: React.FC<AnatomicalFaceSelectorProps> = ({
  id,
  faces,
  status,
  onToggle,
}) => {
  const { template, mirrorX, isUpper } = getToothAnatomy(id);
  const occlusal = template.occlusal;
  const mapping = getToothFacesMapping(id);
  const mirrorTransform = mirrorX ? 'translate(48, 0) scale(-1, 1)' : undefined;
  const prefix = `face-sel-${id}`;

  const getCanonicalFaceKey = (region: 'center' | 'top' | 'bottom' | 'left' | 'right'): FaceKey => {
    if (region === 'center') return 'O';
    if (region === 'top') return isUpper ? 'V' : 'L';
    if (region === 'bottom') return isUpper ? 'P' : 'V';
    if (region === 'left') return 'D';
    return 'M';
  };

  const getRegionStyle = (region: 'center' | 'top' | 'bottom' | 'left' | 'right') => {
    const faceKey = getCanonicalFaceKey(region);
    const active = Boolean(faces?.[faceKey]);
    if (!active) {
      return {
        fill: `url(#${prefix}-occlusal-enamel)`,
        className: 'hover:opacity-80 cursor-pointer transition-opacity',
      };
    }
    if (status === 'caries') {
      return {
        fill: `url(#${prefix}-caries)`,
        className: 'hover:opacity-90 cursor-pointer transition-opacity',
      };
    }
    return {
      fill: `url(#${prefix}-restored)`,
      className: 'hover:opacity-90 cursor-pointer transition-opacity',
    };
  };

  const labelColor = (faceKey: FaceKey) =>
    faces?.[faceKey] ? '#FFFFFF' : '#334155';

  return (
    <div className="flex flex-col items-center justify-center p-4 bg-zinc-50 dark:bg-zinc-900/40 rounded-3xl border border-zinc-200 dark:border-zinc-800 space-y-3">
      <div className="text-center space-y-0.5">
        <p className="text-[10px] font-bold tracking-wider text-text-secondary uppercase select-none">
          Vista Oclusal — Dente {id}
        </p>
        <p className="text-[11px] text-text-secondary">
          Clique nas superfícies anatômicas para marcar
        </p>
      </div>

      <div className="relative w-44 h-36">
        <svg viewBox="0 0 48 40" className="w-full h-full overflow-visible drop-shadow-sm">
          <DentalSvgDefs prefix={prefix} />
          <defs>
            <clipPath id={`${prefix}-clip`}>
              <path d={occlusal.outline} />
            </clipPath>
          </defs>

          <g transform={mirrorTransform} clipPath={`url(#${prefix}-clip)`}>
            {(['left', 'right', 'top', 'bottom', 'center'] as const).map((region) => {
              const st = getRegionStyle(region);
              const fKey = getCanonicalFaceKey(region);
              return (
                <path
                  key={region}
                  d={occlusal.faces[region]}
                  fill={st.fill}
                  stroke="#94A3B8"
                  strokeWidth="0.45"
                  className={st.className}
                  onClick={() => onToggle(fKey)}
                />
              );
            })}

            {occlusal.grooves.map((gPath, idx) => (
              <path
                key={`sel-g-${idx}`}
                d={gPath}
                fill="none"
                stroke="#475569"
                strokeWidth="0.6"
                strokeLinecap="round"
                opacity="0.55"
                className="pointer-events-none"
              />
            ))}
          </g>

          <g transform={mirrorTransform} className="pointer-events-none">
            <path
              d={occlusal.outline}
              fill="none"
              stroke="#334155"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
          </g>

          {/* Rótulos das faces (sem espelhamento) */}
          <text
            x="24"
            y="8.5"
            textAnchor="middle"
            fontSize="4.2"
            fontWeight="800"
            fill={labelColor(mapping.top)}
            className="pointer-events-none select-none font-sans"
          >
            {mapping.top}
          </text>
          <text
            x="24"
            y="34.5"
            textAnchor="middle"
            fontSize="4.2"
            fontWeight="800"
            fill={labelColor(mapping.bottom)}
            className="pointer-events-none select-none font-sans"
          >
            {mapping.bottom}
          </text>
          <text
            x="9.5"
            y="21.5"
            textAnchor="middle"
            fontSize="4.2"
            fontWeight="800"
            fill={labelColor(mapping.left)}
            className="pointer-events-none select-none font-sans"
          >
            {mapping.left}
          </text>
          <text
            x="38.5"
            y="21.5"
            textAnchor="middle"
            fontSize="4.2"
            fontWeight="800"
            fill={labelColor(mapping.right)}
            className="pointer-events-none select-none font-sans"
          >
            {mapping.right}
          </text>
          <text
            x="24"
            y="21.5"
            textAnchor="middle"
            fontSize="4.4"
            fontWeight="900"
            fill={labelColor(mapping.center)}
            className="pointer-events-none select-none font-sans"
          >
            {mapping.center}
          </text>
        </svg>
      </div>

      <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-[10px] font-medium text-text-secondary select-none">
        {([mapping.top, mapping.bottom, mapping.left, mapping.right, mapping.center] as FaceKey[]).map(
          (fk) => (
            <button
              key={fk}
              type="button"
              onClick={() => onToggle(fk)}
              className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                faces?.[fk]
                  ? status === 'caries'
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 font-bold'
                    : 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300 font-bold'
                  : 'hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
              }`}
            >
              {fk}: {FACE_NAMES[fk]}
            </button>
          )
        )}
      </div>
    </div>
  );
};
