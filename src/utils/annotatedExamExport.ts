import { ROOD_SHEHAB_SIGNS } from '../components/radiology/ClinicalMeasurementLayer';

export interface AnnotatedExportOptions {
  patientMode?: boolean;
  includeHealthy?: boolean;
  includeMeasurements?: boolean;
}

interface ExportPoint {
  x: number;
  y: number;
}

const FINDING_COLOR_MAP: Record<string, { stroke: string; fill: string; clinician: string; patient: string }> = {
  caries: {
    stroke: '#ec4899',
    fill: 'rgba(236, 72, 153, 0.22)',
    clinician: 'Cárie',
    patient: 'Ponto de atenção (cárie)',
  },
  periapical: {
    stroke: '#ef4444',
    fill: 'rgba(239, 68, 68, 0.24)',
    clinician: 'Lesão Periapical',
    patient: 'Alteração na raiz',
  },
  endodontic: {
    stroke: '#06b6d4',
    fill: 'rgba(6, 182, 212, 0.22)',
    clinician: 'Endodontia',
    patient: 'Tratamento de canal',
  },
  bone_loss: {
    stroke: '#f59e0b',
    fill: 'rgba(245, 158, 11, 0.22)',
    clinician: 'Perda Óssea',
    patient: 'Acompanhamento ósseo/gengival',
  },
  impacted: {
    stroke: '#a855f7',
    fill: 'rgba(168, 85, 247, 0.22)',
    clinician: 'Dente Incluso',
    patient: 'Dente retido / incluso',
  },
  restoration: {
    stroke: '#3b82f6',
    fill: 'rgba(59, 130, 246, 0.20)',
    clinician: 'Restauração',
    patient: 'Restauração existente',
  },
  missing: {
    stroke: '#f87171',
    fill: 'rgba(248, 113, 113, 0.16)',
    clinician: 'Ausência Dentária',
    patient: 'Espaço de dente ausente',
  },
  implant: {
    stroke: '#14b8a6',
    fill: 'rgba(20, 184, 166, 0.22)',
    clinician: 'Implante',
    patient: 'Implante dentário',
  },
  tooth_germ: {
    stroke: '#8b5cf6',
    fill: 'rgba(139, 92, 246, 0.20)',
    clinician: 'Germe Dentário',
    patient: 'Dente permanente em formação',
  },
  anatomical: {
    stroke: '#22c55e',
    fill: 'rgba(34, 197, 94, 0.16)',
    clinician: 'Anatômico',
    patient: 'Estrutura anatômica',
  },
  healthy: {
    stroke: '#10b981',
    fill: 'rgba(16, 185, 129, 0.14)',
    clinician: 'Hígido',
    patient: 'Dente saudável',
  },
};

function isVisibleFinding(f: any, includeHealthy: boolean): boolean {
  if (!f) return false;
  if (f.verificationStatus === 'rejected' || f.status === 'rejected' || f.isRejected === true) {
    return false;
  }
  if (!includeHealthy && f.type === 'healthy') {
    return false;
  }
  return true;
}

function getStyleForType(type?: string, fallbackStroke?: string, fallbackFill?: string) {
  const key = (type || 'restoration').toLowerCase();
  const base = FINDING_COLOR_MAP[key] || FINDING_COLOR_MAP.restoration;
  return {
    stroke: fallbackStroke || base.stroke,
    fill: fallbackFill || base.fill,
    clinician: base.clinician,
    patient: base.patient,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  bgColor: string,
  borderColor: string,
  textColor: string,
  fontSize: number,
  maxCanvasW: number,
  maxCanvasH: number
) {
  ctx.save();
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
  const textMetrics = ctx.measureText(text);
  const padX = Math.round(fontSize * 0.6);
  const padY = Math.round(fontSize * 0.35);
  const pillW = Math.ceil(textMetrics.width + padX * 2);
  const pillH = Math.ceil(fontSize + padY * 2);

  const px = clamp(cx - pillW / 2, 6, Math.max(6, maxCanvasW - pillW - 6));
  const py = clamp(cy - pillH / 2, 6, Math.max(6, maxCanvasH - pillH - 6));

  drawRoundedRectPath(ctx, px, py, pillW, pillH, pillH / 2);
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.lineWidth = Math.max(1.2, fontSize * 0.1);
  ctx.strokeStyle = borderColor;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, px + pillW / 2, py + pillH / 2 + 0.5);
  ctx.restore();
}

async function loadImageForExport(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível carregar a imagem do exame para exportação.'));
    img.src = src;
  });
}

export async function renderAnnotatedExamToDataUrl(
  exam: any,
  options: AnnotatedExportOptions = {}
): Promise<string> {
  const {
    patientMode = false,
    includeHealthy = false,
    includeMeasurements = true,
  } = options;

  const src = exam?.imageBase64 || exam?.imageUrl;
  if (!src || typeof src !== 'string') {
    throw new Error('Exame não possui imagem 2D disponível para exportação.');
  }

  const img = await loadImageForExport(src);
  const w = img.naturalWidth || 1200;
  const h = img.naturalHeight || 600;
  const footerH = Math.max(52, Math.round(h * 0.07));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h + footerH;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto 2D indisponível para renderizar o exame.');
  }

  // Background + Radiograph image
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, w, h);

  const scaleX = w / 1000;
  const scaleY = h / 1000;
  const baseStroke = Math.max(2, Math.round(Math.min(w, h) * 0.0032));
  const fontSize = Math.max(12, Math.round(Math.min(w, h) * 0.017));

  const findings: any[] = Array.isArray(exam?.findings)
    ? exam.findings.filter((f: any) => isVisibleFinding(f, includeHealthy))
    : [];

  const legendTypes = new Set<string>();

  for (const f of findings) {
    const typeKey = String(f.type || 'restoration').toLowerCase();
    legendTypes.add(typeKey);
    const style = getStyleForType(typeKey, f.overlay?.strokeColor, f.overlay?.fillColor);

    let anchorX = w * 0.5;
    let anchorY = h * 0.5;
    let drewShape = false;

    if (f.overlay?.type === 'path' && typeof f.overlay?.pathD === 'string' && typeof Path2D !== 'undefined') {
      ctx.save();
      ctx.scale(scaleX, scaleY);
      const path2d = new Path2D(f.overlay.pathD);
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = (f.overlay.strokeWidth || 2.5) * Math.max(1, baseStroke / 2);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(path2d);
      ctx.restore();
      drewShape = true;
      if (Array.isArray(f.box2d) && f.box2d.length === 4) {
        const [ymin, xmin, , xmax] = f.box2d;
        anchorX = ((xmin + xmax) / 2) * scaleX;
        anchorY = ymin * scaleY - fontSize;
      }
    } else if (Array.isArray(f.overlay?.points) && f.overlay.points.length >= 3) {
      const pts: ExportPoint[] = f.overlay.points.map((p: ExportPoint) => ({
        x: p.x * scaleX,
        y: p.y * scaleY,
      }));
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = style.fill;
      ctx.fill();
      ctx.lineWidth = baseStroke;
      ctx.strokeStyle = style.stroke;
      ctx.stroke();
      ctx.restore();
      drewShape = true;

      const minY = Math.min(...pts.map((p) => p.y));
      const avgX = pts.reduce((acc, p) => acc + p.x, 0) / pts.length;
      anchorX = avgX;
      anchorY = minY - fontSize * 0.85;
    } else if (Array.isArray(f.box2d) && f.box2d.length === 4) {
      const [ymin, xmin, ymax, xmax] = f.box2d;
      const bx = xmin * scaleX;
      const by = ymin * scaleY;
      const bw = Math.max(6, (xmax - xmin) * scaleX);
      const bh = Math.max(6, (ymax - ymin) * scaleY);
      ctx.save();
      drawRoundedRectPath(ctx, bx, by, bw, bh, Math.min(12, bw * 0.2));
      ctx.fillStyle = style.fill;
      ctx.fill();
      ctx.lineWidth = baseStroke;
      ctx.strokeStyle = style.stroke;
      ctx.stroke();
      ctx.restore();
      drewShape = true;

      anchorX = bx + bw / 2;
      anchorY = by - fontSize * 0.85;
    }

    // Optional lesionOverlay highlight
    if (f.lesionOverlay?.box2d && Array.isArray(f.lesionOverlay.box2d)) {
      const [ly1, lx1, ly2, lx2] = f.lesionOverlay.box2d;
      const cx = ((lx1 + lx2) / 2) * scaleX;
      const cy = ((ly1 + ly2) / 2) * scaleY;
      const rx = Math.max(4, ((lx2 - lx1) / 2) * scaleX);
      const ry = Math.max(4, ((ly2 - ly1) / 2) * scaleY);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = f.lesionOverlay.fillColor || style.fill;
      ctx.fill();
      ctx.lineWidth = baseStroke;
      ctx.strokeStyle = f.lesionOverlay.strokeColor || style.stroke;
      ctx.stroke();
      ctx.restore();
      if (!drewShape) {
        anchorX = cx;
        anchorY = cy - ry - fontSize * 0.85;
        drewShape = true;
      }
    }

    if (drewShape) {
      const labelCore = patientMode ? style.patient : style.clinician;
      const toothPrefix = f.toothNumber ? `Dente ${f.toothNumber} · ` : '';
      const probSuffix =
        !patientMode && typeof f.probability === 'number' ? ` ${Math.round(f.probability)}%` : '';
      const pillText = `${toothPrefix}${labelCore}${probSuffix}`;
      drawPill(
        ctx,
        pillText,
        anchorX,
        anchorY,
        'rgba(9, 9, 11, 0.88)',
        style.stroke,
        '#f4f4f5',
        fontSize,
        w,
        h
      );
    }
  }

  // Draw clinical measurements if present
  const measurements: any[] = includeMeasurements
    ? exam?.measurements || exam?.clinicalMeasurements || []
    : [];

  if (Array.isArray(measurements)) {
    for (const m of measurements) {
      const pts: ExportPoint[] = Array.isArray(m?.points)
        ? m.points.map((p: ExportPoint) => ({ x: p.x * scaleX, y: p.y * scaleY }))
        : [];
      if (pts.length < 2) continue;

      ctx.save();
      ctx.lineWidth = Math.max(2, baseStroke);
      ctx.lineCap = 'round';

      if (m.kind === 'ruler') {
        ctx.strokeStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        ctx.stroke();
      } else if (m.kind === 'perio_ratio' && pts.length >= 3) {
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[2].x, pts[2].y);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.strokeStyle = '#ef4444';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        ctx.stroke();
      } else if (m.kind === 'winter_angle' && pts.length >= 4) {
        ctx.strokeStyle = '#34d399';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        ctx.stroke();

        ctx.strokeStyle = '#c084fc';
        ctx.beginPath();
        ctx.moveTo(pts[2].x, pts[2].y);
        ctx.lineTo(pts[3].x, pts[3].y);
        ctx.stroke();
      }

      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(4, baseStroke * 1.6), 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#09090b';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();

      const labelText = [m.valueLabel, m.stageLabel].filter(Boolean).join(' · ');
      if (labelText) {
        const anchor =
          m.kind === 'ruler'
            ? { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 - fontSize }
            : { x: pts[1].x, y: pts[1].y - fontSize };
        drawPill(
          ctx,
          labelText,
          anchor.x,
          anchor.y,
          'rgba(15, 23, 42, 0.92)',
          '#38bdf8',
          '#e0f2fe',
          Math.max(11, fontSize - 1),
          w,
          h
        );
      }
    }
  }

  // Watermark & Legend Footer Bar
  ctx.save();
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, h, w, footerH);
  ctx.strokeStyle = '#27272a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(w, h);
  ctx.stroke();

  const footerFont = Math.max(11, Math.round(footerH * 0.28));
  ctx.font = `600 ${footerFont}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = '#e4e4e7';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const patientLabel = exam?.patientName || 'Paciente';
  const examDate = exam?.date || '';
  const modeTag = patientMode ? 'Explicação ao Paciente' : 'Laudo Técnico';
  const leftText = `OdontoAdmin · Diagnóstico Visual  |  ${patientLabel}${examDate ? ` · ${examDate}` : ''}  (${modeTag})`;
  ctx.fillText(leftText, 16, h + footerH / 2);

  // Legend items aligned right
  let cursorX = w - 16;
  const legendEntries = Array.from(legendTypes).slice(0, 5);
  ctx.font = `600 ${Math.max(10, footerFont - 1)}px system-ui, -apple-system, sans-serif`;
  for (const t of legendEntries) {
    const st = getStyleForType(t);
    const label = patientMode ? st.patient : st.clinician;
    const textW = ctx.measureText(label).width;
    const dotRadius = Math.max(4, Math.round(footerFont * 0.35));
    const itemW = dotRadius * 2 + 6 + textW + 14;
    if (cursorX - itemW < w * 0.45) break;

    ctx.textAlign = 'right';
    ctx.fillStyle = '#d4d4d8';
    ctx.fillText(label, cursorX, h + footerH / 2);

    ctx.beginPath();
    ctx.arc(cursorX - textW - 6 - dotRadius, h + footerH / 2, dotRadius, 0, Math.PI * 2);
    ctx.fillStyle = st.stroke;
    ctx.fill();

    cursorX -= itemW;
  }
  ctx.restore();

  try {
    return canvas.toDataURL('image/png');
  } catch {
    return canvas.toDataURL('image/jpeg', 0.92);
  }
}

const PATIENT_PLAIN_EXPLANATIONS: Record<string, string> = {
  caries: 'sinal sugestivo de cárie (desgaste no esmalte que pode precisar de restauração)',
  endodontic: 'tratamento de canal identificado para acompanhamento',
  periapical: 'alteração/inflamação próxima à ponta da raiz que merece atenção',
  bone_loss: 'redução no nível do osso de suporte ao redor do dente (cuidado periodontal)',
  impacted: 'dente incluso/retido que não nasceu completamente',
  restoration: 'restauração existente para acompanhamento preventivo',
  missing: 'região com ausência dentária (podemos avaliar opções de reabilitação)',
  implant: 'implante dentário identificado para controle periódico',
  tooth_germ: 'dente permanente em fase de formação',
};

export function buildWhatsAppPatientSummary(exam: any): string {
  const fullName = String(exam?.patientName || '').trim();
  const firstName = fullName ? fullName.split(/\s+/)[0] : 'paciente';
  const examTitle = exam?.title || exam?.modalityLabel || 'exame radiográfico';
  const examDate = exam?.date ? ` (${exam.date})` : '';

  const findings: any[] = Array.isArray(exam?.findings)
    ? exam.findings.filter((f: any) => isVisibleFinding(f, false))
    : [];

  const clinicallyRelevant = findings.filter(
    (f) => f.type !== 'anatomical' && f.type !== 'healthy'
  );

  const lines: string[] = [
    `Olá, *${firstName}*! 😊`,
    `Passando para compartilhar um resumo simples da avaliação do seu exame *${examTitle}*${examDate}:`,
    '',
  ];

  if (clinicallyRelevant.length === 0) {
    lines.push(
      '✅ *Boas notícias:* não identificamos alterações urgentes no exame avaliado. Seguiremos apenas com seu acompanhamento preventivo de rotina.'
    );
  } else {
    lines.push('*Pontos observados para conversarmos em consulta:*');
    for (const f of clinicallyRelevant) {
      const toothRef = f.toothNumber ? `*Dente ${f.toothNumber}*` : `*${f.structureName || 'Região avaliada'}*`;
      const plainDesc =
        PATIENT_PLAIN_EXPLANATIONS[String(f.type || '').toLowerCase()] ||
        f.label ||
        'ponto para avaliação clínica';
      lines.push(`• ${toothRef}: ${plainDesc}.`);
    }
  }

  lines.push('');
  lines.push(
    'Este resumo é informativo e complementa o exame clínico presencial. Se tiver qualquer dúvida ou quiser agendar seu retorno, é só responder por aqui!'
  );

  return lines.join('\n');
}

function getQuadrantKey(toothNumber?: number):
  | 'Q1'
  | 'Q2'
  | 'Q3'
  | 'Q4'
  | 'DECIDUOUS'
  | 'GENERAL' {
  if (typeof toothNumber !== 'number' || Number.isNaN(toothNumber)) return 'GENERAL';
  if (toothNumber >= 11 && toothNumber <= 18) return 'Q1';
  if (toothNumber >= 21 && toothNumber <= 28) return 'Q2';
  if (toothNumber >= 31 && toothNumber <= 38) return 'Q3';
  if (toothNumber >= 41 && toothNumber <= 48) return 'Q4';
  if (toothNumber >= 51 && toothNumber <= 85) return 'DECIDUOUS';
  return 'GENERAL';
}

export function buildStructuredLaudoMarkdown(exam: any): string {
  const findings: any[] = Array.isArray(exam?.findings)
    ? exam.findings.filter((f: any) => isVisibleFinding(f, true))
    : [];

  const buckets: Record<ReturnType<typeof getQuadrantKey>, any[]> = {
    Q1: [],
    Q2: [],
    Q3: [],
    Q4: [],
    DECIDUOUS: [],
    GENERAL: [],
  };

  for (const f of findings) {
    buckets[getQuadrantKey(f.toothNumber)].push(f);
  }

  const formatBucket = (title: string, items: any[]) => {
    const out: string[] = [`### ${title}`];
    if (items.length === 0) {
      out.push('- Sem achados radiográficos patológicos registrados neste quadrante.');
    } else {
      const sorted = [...items].sort((a, b) => (a.toothNumber || 999) - (b.toothNumber || 999));
      for (const f of sorted) {
        const style = getStyleForType(f.type);
        const toothStr = f.toothNumber ? `**Dente ${f.toothNumber}**` : `**${f.structureName || 'Estrutura'}**`;
        const probStr = typeof f.probability === 'number' ? ` (${Math.round(f.probability)}%)` : '';
        const locStr = f.locationDesc ? ` — ${f.locationDesc}` : '';
        const alertStr = f.anatomicalProximityAlert ? ` ⚠️ *${f.anatomicalProximityAlert}*` : '';
        out.push(`- ${toothStr} [${style.clinician}${probStr}]: ${f.label}${locStr}.${alertStr}`);
      }
    }
    return out.join('\n');
  };

  // Anatomical checklist extraction
  const anatomicalFindings = findings.filter(
    (f) => f.type === 'anatomical' || f.type === 'bone_loss'
  );
  const findStructureNote = (pattern: RegExp, fallback: string): string => {
    const match = anatomicalFindings.find((f) =>
      pattern.test(`${f.structureName || ''} ${f.label || ''} ${f.locationDesc || ''}`)
    );
    if (!match) return fallback;
    return `${match.label}${match.locationDesc ? ` (${match.locationDesc})` : ''}`;
  };

  const checklist = exam?.anatomicalChecklist || {};
  const atmNote = checklist.atm || findStructureNote(/atm|c[oô]ndilo|temporomandibular/i, 'Côndilos mandibulares avaliados sem assimetrias grosseiras descritas.');
  const sinusNote = checklist.sinus || findStructureNote(/seio|maxilar|antral/i, 'Seios maxilares normotransparentes, sem velamento aparente.');
  const canalNote = checklist.mandibularCanal || findStructureNote(/canal|alveolar inferior|mentual/i, 'Trajeto do canal mandibular preservado e corticalizado.');
  const crestNote = checklist.alveolarCrests || findStructureNote(/crista|ósse|perio/i, 'Cristas ósseas alveolares avaliadas conforme achados periodontais.');

  const sections: string[] = [
    `# Laudo Radiográfico Estruturado`,
    `**Paciente:** ${exam?.patientName || 'Não informado'}  `,
    `**Exame:** ${exam?.title || 'Exame Odontológico'} (${exam?.modalityLabel || exam?.modality || '2D'})  `,
    `**Data:** ${exam?.date || 'Não informada'}`,
    '',
    '## Resumo Clínico',
    exam?.clinicalSummary || 'Avaliação radiográfica assistida por IA para apoio diagnóstico clínico.',
    '',
    '## Achados por Quadrante (FDI)',
    formatBucket('Quadrante 1 (Superior Direito · 11–18)', buckets.Q1),
    '',
    formatBucket('Quadrante 2 (Superior Esquerdo · 21–28)', buckets.Q2),
    '',
    formatBucket('Quadrante 3 (Inferior Esquerdo · 31–38)', buckets.Q3),
    '',
    formatBucket('Quadrante 4 (Inferior Direito · 41–48)', buckets.Q4),
  ];

  if (buckets.DECIDUOUS.length > 0) {
    sections.push('', formatBucket('Dentição Decídua (51–85)', buckets.DECIDUOUS));
  }

  if (buckets.GENERAL.length > 0) {
    sections.push('', formatBucket('Estruturas Gerais / Sem Elemento FDI Específico', buckets.GENERAL));
  }

  sections.push(
    '',
    '## Checklist Anatômico',
    `- **ATM:** ${atmNote}`,
    `- **Seios Maxilares:** ${sinusNote}`,
    `- **Canal Mandibular:** ${canalNote}`,
    `- **Cristas Alveolares:** ${crestNote}`
  );

  // Measurements & Rood & Shehab (1990)
  const measurements: any[] = exam?.measurements || exam?.clinicalMeasurements || [];
  const roodChecks: string[] = Array.isArray(exam?.roodShehabChecks) ? exam.roodShehabChecks : [];

  if (measurements.length > 0 || roodChecks.length > 0) {
    sections.push('', '## Medições Clínicas e Critérios de Rood & Shehab (1990)');
    for (const m of measurements) {
      const kindLabel =
        m.kind === 'ruler'
          ? 'Régua Linear'
          : m.kind === 'perio_ratio'
            ? 'Índice Periodontal (JCE/Crista/Ápice)'
            : 'Angulação de Winter (3º Molar)';
      sections.push(`- **${kindLabel}:** ${m.valueLabel}${m.stageLabel ? ` (${m.stageLabel})` : ''}`);
    }
    if (roodChecks.length > 0) {
      const signNames = roodChecks
        .map((id) => ROOD_SHEHAB_SIGNS.find((s) => s.id === id)?.label || id)
        .join(', ');
      sections.push(
        `- **Rood & Shehab (${roodChecks.length}/7 sinais):** ${signNames}.`,
        `- **Conduta Sugerida:** Presença de sinal radiográfico de relação íntima com o canal mandibular — considerar solicitação de Tomografia Computadorizada de Feixe Cônico (TCFC).`
      );
    }
  }

  return sections.join('\n');
}
