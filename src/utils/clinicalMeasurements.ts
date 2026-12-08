export interface Point2D {
  x: number;
  y: number;
}

export interface PerioBoneLossResult {
  percentage: number;
  stage: 'Estágio I' | 'Estágio II' | 'Estágio III/IV';
  stageLabel: string;
  cejToCrestPx: number;
  cejToApexPx: number;
  reference: string;
}

/**
 * Computes scale-invariant radiographic bone loss percentage (RBL%) using the CEJ-Crest / CEJ-Apex ratio.
 * Immune to panoramic horizontal magnification distortion.
 * Classification per Tonetti et al. (2018) AAP/EFP & Shin et al. (2026).
 */
export function computePerioBoneLoss(
  cej: Point2D,
  crest: Point2D,
  apex: Point2D
): PerioBoneLossResult {
  const cejToCrestPx = Math.hypot(crest.x - cej.x, crest.y - cej.y);
  const cejToApexPx = Math.hypot(apex.x - cej.x, apex.y - cej.y);

  if (!Number.isFinite(cejToApexPx) || cejToApexPx < 1e-6) {
    return {
      percentage: 0,
      stage: 'Estágio I',
      stageLabel: 'Estágio I (<15%)',
      cejToCrestPx: 0,
      cejToApexPx: 0,
      reference: 'Tonetti et al. (2018) AAP/EFP; Shin et al. (2026)',
    };
  }

  const rawPct = (cejToCrestPx / cejToApexPx) * 100;
  const percentage = Math.max(0, Math.min(100, Number(rawPct.toFixed(1))));

  let stage: PerioBoneLossResult['stage'] = 'Estágio I';
  let stageLabel = 'Estágio I (<15%)';
  if (percentage > 33) {
    stage = 'Estágio III/IV';
    stageLabel = 'Estágio III/IV (>33%)';
  } else if (percentage >= 15) {
    stage = 'Estágio II';
    stageLabel = 'Estágio II (15–33%)';
  }

  return {
    percentage,
    stage,
    stageLabel,
    cejToCrestPx: Number(cejToCrestPx.toFixed(2)),
    cejToApexPx: Number(cejToApexPx.toFixed(2)),
    reference: 'Tonetti et al. (2018) AAP/EFP; Shin et al. (2026)',
  };
}

export type WinterClassification =
  | 'Vertical'
  | 'Mesioangular'
  | 'Horizontal'
  | 'Distoangular'
  | 'Invertido';

export interface WinterImpactionResult {
  angleDeg: number;
  absAngleDeg: number;
  classification: WinterClassification;
  label: string;
  reference: string;
}

/**
 * Computes Winter's 3rd molar impaction angulation relative to the 2nd molar long axis.
 * Uses the 2nd molar's position as the mesial reference so left/right and upper/lower arches
 * classify consistently without side-inversion errors.
 * Ranges per Winter (1926) & Patel et al. (2020):
 * - Vertical: -10° to +10°
 * - Mesioangular: 11° to 79° (crown tilted toward 2nd molar)
 * - Horizontal: 80° to 100°
 * - Distoangular: < -10° (crown tilted away from 2nd molar)
 */
export function computeWinterImpactionAngle(
  m2Crown: Point2D,
  m2Apex: Point2D,
  m3Crown: Point2D,
  m3Apex: Point2D
): WinterImpactionResult {
  const v2x = m2Crown.x - m2Apex.x;
  const v2y = m2Crown.y - m2Apex.y;
  const len2 = Math.hypot(v2x, v2y);

  const v3x = m3Crown.x - m3Apex.x;
  const v3y = m3Crown.y - m3Apex.y;
  const len3 = Math.hypot(v3x, v3y);

  if (len2 < 1e-6 || len3 < 1e-6) {
    return {
      angleDeg: 0,
      absAngleDeg: 0,
      classification: 'Vertical',
      label: 'Vertical (0.0°)',
      reference: 'Winter (1926); Patel et al. (2020)',
    };
  }

  const u2x = v2x / len2;
  const u2y = v2y / len2;
  const u3x = v3x / len3;
  const u3y = v3y / len3;

  // Mesial reference vector pointing from 3rd molar toward 2nd molar
  const m2MidX = (m2Crown.x + m2Apex.x) / 2;
  const m2MidY = (m2Crown.y + m2Apex.y) / 2;
  const m3MidX = (m3Crown.x + m3Apex.x) / 2;
  const m3MidY = (m3Crown.y + m3Apex.y) / 2;

  const toMesialX = m2MidX - m3MidX;
  const toMesialY = m2MidY - m3MidY;
  const dotMesialU2 = toMesialX * u2x + toMesialY * u2y;

  let perpMesialX = toMesialX - dotMesialU2 * u2x;
  let perpMesialY = toMesialY - dotMesialU2 * u2y;
  let perpLen = Math.hypot(perpMesialX, perpMesialY);

  if (perpLen < 1e-6) {
    // Degenerate collinear fallback
    perpMesialX = -u2y;
    perpMesialY = u2x;
    perpLen = 1;
  }

  const uMesialX = perpMesialX / perpLen;
  const uMesialY = perpMesialY / perpLen;

  const axialComp = u3x * u2x + u3y * u2y;
  const mesialComp = u3x * uMesialX + u3y * uMesialY;

  const rawAngle = (Math.atan2(mesialComp, axialComp) * 180) / Math.PI;
  const angleDeg = Number(rawAngle.toFixed(1));
  const absAngleDeg = Number(Math.abs(angleDeg).toFixed(1));

  let classification: WinterClassification;
  if (angleDeg >= -10 && angleDeg <= 10) {
    classification = 'Vertical';
  } else if (angleDeg > 10 && angleDeg < 80) {
    classification = 'Mesioangular';
  } else if (angleDeg >= 80 && angleDeg <= 100) {
    classification = 'Horizontal';
  } else if (angleDeg < -10 && angleDeg >= -100) {
    classification = 'Distoangular';
  } else {
    classification = 'Invertido';
  }

  const signStr = angleDeg > 0 ? `+${angleDeg}` : `${angleDeg}`;
  return {
    angleDeg,
    absAngleDeg,
    classification,
    label: `${classification} (${signStr}°)`,
    reference: 'Winter (1926); Patel et al. (2020)',
  };
}

export interface RoodShehabSign {
  id: string;
  label: string;
  description: string;
}

export const ROOD_SHEHAB_SIGNS: readonly RoodShehabSign[] = [
  {
    id: 'root_darkening',
    label: 'Escurecimento apical',
    description: 'Perda da densidade radicular quando as raízes cruzam o canal mandibular.',
  },
  {
    id: 'white_line_interruption',
    label: 'Interrupção da linha branca do canal',
    description: 'Descontinuidade da cortical superior ou inferior do canal mandibular.',
  },
  {
    id: 'canal_diversion',
    label: 'Desvio do canal',
    description: 'Alteração súbita no trajeto do canal mandibular ao cruzar o terceiro molar.',
  },
  {
    id: 'root_deflection',
    label: 'Deflexão radicular',
    description: 'Curvatura/dilaceração abrupta das raízes ao atingir o canal mandibular.',
  },
  {
    id: 'root_narrowing',
    label: 'Estreitamento radicular',
    description: 'Redução localizada do diâmetro radicular na projeção do canal.',
  },
  {
    id: 'dark_bifid_apex',
    label: 'Ápice bífido/escuro',
    description: 'Imagem escura e bífida no ápice radicular cruzando o teto do canal.',
  },
  {
    id: 'canal_narrowing',
    label: 'Estreitamento do canal',
    description: 'Diminuição visível do calibre do canal mandibular na região apical.',
  },
] as const;

export interface RoodShehabEvaluation {
  count: number;
  selectedSigns: RoodShehabSign[];
  riskLevel: 'low' | 'moderate' | 'high';
  recommendTcfc: boolean;
  summary: string;
  reference: string;
}

/**
 * Evaluates Inferior Alveolar Nerve (NAI) proximity risk from the 7 validated radiographic signs
 * of Rood & Shehab (1990), citing meta-analytic NPV 95.9–97.7% (Su et al., 2017).
 */
export function evaluateRoodShehabRisk(selectedIds: string[]): RoodShehabEvaluation {
  const validSet = new Set(ROOD_SHEHAB_SIGNS.map((s) => s.id));
  const uniqueIds = Array.from(new Set(selectedIds.filter((id) => validSet.has(id))));
  const selectedSigns = ROOD_SHEHAB_SIGNS.filter((s) => uniqueIds.includes(s.id));
  const count = selectedSigns.length;

  const reference = 'Rood & Shehab (1990); Su et al. (2017) — especificidade 81–97%, VPN 95,9–97,7%';

  if (count === 0) {
    return {
      count,
      selectedSigns,
      riskLevel: 'low',
      recommendTcfc: false,
      summary:
        'Nenhum sinal de Rood & Shehab marcado. Ausência dos 7 sinais apresenta alto valor preditivo negativo (VPN 95,9–97,7%, Su et al., 2017) para relação íntima com o NAI.',
      reference,
    };
  }

  if (count === 1) {
    return {
      count,
      selectedSigns,
      riskLevel: 'moderate',
      recommendTcfc: true,
      summary:
        `1 sinal de Rood & Shehab presente (${selectedSigns[0].label}). Recomenda-se solicitar TCFC (Tomografia Cone Beam) pré-operatória para avaliar contato cortical com o canal mandibular (VPN 95,9–97,7%, Su et al., 2017).`,
      reference,
    };
  }

  return {
    count,
    selectedSigns,
    riskLevel: 'high',
    recommendTcfc: true,
    summary:
      `Alto risco neurovascular (${count} sinais de Rood & Shehab: ${selectedSigns
        .map((s) => s.label)
        .join(', ')}). TCFC obrigatória antes da exodontia para planejamento cirúrgico e preservação do NAI.`,
    reference,
  };
}

export interface CalibratedDistanceResult {
  mm: number;
  pixelDistance: number;
  isCalibrated: boolean;
  verticalMf: number;
  disclaimer: string;
}

/**
 * Computes calibrated linear distance (mm) from normalized 0..1000 radiograph points.
 * Accounts for panoramic vertical magnification factor (MF 1.27× per Vazquez et al., 2011)
 * and enforces a 1.5 mm neural safety margin warning.
 */
export function computeCalibratedDistanceMm(
  p1: Point2D,
  p2: Point2D,
  imgW: number,
  imgH: number,
  calibrationPxPerMm?: number,
  verticalMf = 1.27
): CalibratedDistanceResult {
  const safeW = Math.max(1, imgW || 1000);
  const safeH = Math.max(1, imgH || 550);
  const safeMf = Number.isFinite(verticalMf) && verticalMf > 0.5 ? verticalMf : 1.27;

  const dxPx = ((p2.x - p1.x) / 1000) * safeW;
  const dyPx = ((p2.y - p1.y) / 1000) * safeH;
  const pixelDistance = Math.hypot(dxPx, dyPx);

  const isCalibrated = Boolean(
    calibrationPxPerMm && Number.isFinite(calibrationPxPerMm) && calibrationPxPerMm > 0
  );

  let mm: number;
  if (isCalibrated) {
    mm = pixelDistance / calibrationPxPerMm!;
  } else {
    // Uncalibrated panoramic estimate (~250 mm arch span across width) corrected by vertical MF 1.27x
    const estimatedPxPerMm = safeW / 250;
    mm = pixelDistance / (estimatedPxPerMm * safeMf);
  }

  const disclaimer = isCalibrated
    ? `Medição calibrada por referência conhecida. Em panorâmicas (MF vertical médio ${safeMf.toFixed(
        2
      )}×, Vazquez et al., 2011), mantenha margem de segurança mínima de 1,5 mm em relação ao canal mandibular e confirme distâncias críticas em TCFC.`
    : `Estimativa não calibrada (MF vertical ${safeMf.toFixed(
        2
      )}×, Vazquez et al., 2011). Distorções horizontais podem ocorrer fora do plano focal; calibre com implante/objeto conhecido e mantenha margem de segurança de 1,5 mm para estruturas neurais.`;

  return {
    mm: Number(mm.toFixed(2)),
    pixelDistance: Number(pixelDistance.toFixed(1)),
    isCalibrated,
    verticalMf: safeMf,
    disclaimer,
  };
}
