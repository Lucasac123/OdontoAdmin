import { generateContent } from './gemini';
import { RadiographicExam, RadiographicFinding } from '../data/radiologyMockData';

const MODALITY_LABELS: Record<RadiographicExam['modality'], string> = {
  panoramica: 'Panorâmica Digital',
  periapical: 'Radiografia Periapical',
  tomografia: 'Tomografia / DICOM',
  intraoral: 'Fotografia Intraoral',
  extraoral: 'Fotografia Extraoral / HOF',
  escaneamento: 'Escaneamento 3D (STL)',
  teleradiografia: 'Telerradiografia',
};

function box2dToPolygon(box2d: unknown): { x: number; y: number }[] | null {
  if (!Array.isArray(box2d) || box2d.length !== 4) return null;
  const [ymin, xmin, ymax, xmax] = box2d.map((n) => Number(n));
  if ([ymin, xmin, ymax, xmax].some((n) => Number.isNaN(n))) return null;
  const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
  const y1 = clamp(ymin);
  const x1 = clamp(xmin);
  const y2 = clamp(ymax);
  const x2 = clamp(xmax);
  if (x2 <= x1 || y2 <= y1) return null;
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
}

function normalizeModality(raw: string | undefined, fileType: 'image' | 'dcm' | 'stl'): RadiographicExam['modality'] {
  if (fileType === 'stl') return 'escaneamento';
  const val = (raw || '').toLowerCase();
  if (val.includes('periapical')) return 'periapical';
  if (val.includes('tomo') || val.includes('cbct') || val.includes('dicom')) return 'tomografia';
  if (val.includes('intra')) return 'intraoral';
  if (val.includes('extra') || val.includes('hof') || val.includes('facial')) return 'extraoral';
  if (val.includes('tele') || val.includes('cefal')) return 'teleradiografia';
  if (val.includes('escan') || val.includes('stl') || val.includes('3d')) return 'escaneamento';
  if (fileType === 'dcm') return 'tomografia';
  return 'panoramica';
}

export interface AnalyzeVisualExamParams {
  fileType: 'image' | 'dcm' | 'stl';
  dataUrl: string;
  base64: string;
  fileName: string;
  stlSummary?: string;
  patientId?: string;
  patientName?: string;
  patientContext?: string;
  userQuestion?: string;
}

export async function analyzeVisualExamWithAI(
  params: AnalyzeVisualExamParams
): Promise<{ exam: RadiographicExam; briefChatReply: string }> {
  const {
    fileType,
    dataUrl,
    base64,
    fileName,
    stlSummary,
    patientId = '',
    patientName = 'Sem paciente vinculado',
    patientContext = '',
    userQuestion = '',
  } = params;

  const isStl = fileType === 'stl';

  const prompt = `Você é um especialista em Radiologia Odontológica, Estomatologia, Estética Orofacial e Odontologia Digital.
Identifique AUTOMATICAMENTE o tipo/modalidade do exame enviado (${isStl ? 'modelo 3D STL' : fileType === 'dcm' ? 'imagem DICOM' : 'imagem clínica ou radiográfica'}) e realize a análise diagnóstica.
${patientContext ? `\nContexto clínico do paciente:\n${patientContext}\n` : ''}
${userQuestion ? `\nPergunta/solicitação do dentista: "${userQuestion}"\n` : ''}
${isStl && stlSummary ? `\nDados geométricos da malha 3D STL:\n${stlSummary}\n` : ''}

Instruções obrigatórias:
1. Classifique "modality" exatamente como uma destas opções: "panoramica", "periapical", "tomografia", "intraoral", "extraoral", "escaneamento" ou "teleradiografia".
2. Use Notação FDI (11-48) para identificar dentes sempre que aplicável.
3. Em "briefChatReply", escreva uma resposta curta e objetiva (2 a 4 frases em português do Brasil) resumindo o exame detectado, os principais achados ou respondendo diretamente à pergunta do dentista, convidando-o a explorar os detalhes no Diagnóstico Visual.
4. Em "summary", escreva o parecer técnico estruturado para o painel de Diagnóstico Visual.
5. Em "findings", liste os achados clínicos ou radiográficos relevantes. Para imagens 2D, inclua "box_2d": [ymin, xmin, ymax, xmax] normalizado de 0 a 1000 quando conseguir delimitar a região (omita box_2d se for STL ou não localizável).

Responda APENAS com JSON válido no formato:
{
  "modality": "panoramica",
  "modalityLabel": "Panorâmica Digital",
  "briefChatReply": "Resumo clínico curto em 2-4 frases.",
  "summary": "Parecer técnico detalhado para o painel lateral.",
  "findings": [
    {
      "toothNumber": 38,
      "structureName": "Dente 38",
      "type": "caries",
      "label": "Sugestivo de lesão cariosa profunda",
      "probability": 91,
      "severity": "high",
      "locationDesc": "Descrição anatômica objetiva do achado",
      "proximityAlert": "Opcional: alerta se próximo a nervo, seio maxilar ou câmara pulpar",
      "box_2d": [520, 710, 620, 790],
      "treatments": [
        { "title": "Nome do procedimento", "description": "Conduta clínica sugerida", "value": 450, "urgency": "urgente" }
      ]
    }
  ]
}`;

  const parts: any[] = [{ text: prompt }];
  if (!isStl && base64) {
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: base64,
      },
    });
  }

  const res = await generateContent(
    'gemini-2.5-flash',
    [{ role: 'user', parts }],
    { responseMimeType: 'application/json' }
  );

  const rawText = res.text || '';
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('A IA retornou uma resposta fora do formato JSON esperado.');
  }

  const parsed = JSON.parse(jsonMatch[0]);
  const modality = normalizeModality(parsed.modality, fileType);
  const modalityLabel = parsed.modalityLabel || MODALITY_LABELS[modality];
  const summary = parsed.summary || 'Análise visual concluída.';
  const briefChatReply =
    parsed.briefChatReply ||
    `Identifiquei este arquivo como **${modalityLabel}**. ${summary}`;

  const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];
  const findings: RadiographicFinding[] = rawFindings.map((f: any, idx: number) => {
    const polygonPoints = !isStl ? box2dToPolygon(f.box_2d) : null;
    const isCritical = f.severity === 'critical' || f.severity === 'high';
    const strokeColor = isCritical ? '#ec4899' : '#6366f1';
    const fillColor = isCritical ? 'rgba(236, 72, 153, 0.24)' : 'rgba(99, 102, 241, 0.18)';

    return {
      id: `ai-find-${Date.now()}-${idx}`,
      toothNumber: typeof f.toothNumber === 'number' ? f.toothNumber : undefined,
      structureName:
        f.structureName || (f.toothNumber ? `Dente ${f.toothNumber}` : `Achado ${idx + 1}`),
      type: f.type || 'caries',
      label: f.label || 'Achado Clínico',
      probability: Number(f.probability) || 85,
      confidenceLabel: 'IA Multimodal',
      severity: f.severity || 'moderate',
      locationDesc: f.locationDesc || '',
      anatomicalProximityAlert: f.proximityAlert || undefined,
      suggestedTreatments: Array.isArray(f.treatments)
        ? f.treatments.map((t: any, tidx: number) => ({
            id: `treat-${Date.now()}-${idx}-${tidx}`,
            title: t.title || 'Avaliação Clínica',
            description: t.description || '',
            tooth: typeof f.toothNumber === 'number' ? f.toothNumber : undefined,
            estimatedValue: Number(t.value) || 0,
            urgency: t.urgency || 'eletivo',
          }))
        : [],
      overlay: polygonPoints
        ? {
            type: 'polygon',
            points: polygonPoints,
            strokeColor,
            fillColor,
            strokeWidth: 3,
          }
        : {
            type: 'polygon',
            strokeColor,
          },
    };
  });

  const cleanTitle = fileName.replace(/\.[^/.]+$/, '') || 'Exame Clínico';
  const exam: RadiographicExam = {
    id: `exam-${Date.now()}`,
    patientId,
    patientName,
    date: new Date().toLocaleDateString('pt-BR'),
    title: cleanTitle,
    modality,
    modalityLabel,
    imageUrl: isStl ? '' : dataUrl,
    imageBase64: isStl ? undefined : base64,
    isStl,
    stlBase64: isStl ? base64 : undefined,
    stlSummary: isStl ? stlSummary : undefined,
    isAiAnalyzed: true,
    aiError: null,
    analyzedAt: new Date().toLocaleString('pt-BR'),
    findingsCount: findings.length,
    criticalAlertsCount: findings.filter((f) => f.severity === 'critical').length,
    findings,
    clinicalSummary: summary,
    qaHistory: [],
  };

  return { exam, briefChatReply };
}

export async function askAboutVisualExam(
  exam: RadiographicExam,
  question: string
): Promise<string> {
  const base64 = exam.imageBase64 || (exam.imageUrl?.startsWith('data:image/') ? exam.imageUrl.split(',')[1] : '');
  const historyText = (exam.qaHistory || [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Dentista' : 'IA'}: ${m.text}`)
    .join('\n');

  const prompt = `Você está no módulo Diagnóstico Visual analisando o exame "${exam.title}" (${exam.modalityLabel}).
Resumo já gerado: ${exam.clinicalSummary}
${exam.stlSummary ? `Dados 3D STL: ${exam.stlSummary}\n` : ''}
${
  exam.findings.length > 0
    ? `Achados mapeados:\n${exam.findings
        .map((f) => `- ${f.structureName}: ${f.label} (${f.locationDesc})`)
        .join('\n')}\n`
    : ''
}
${historyText ? `Histórico recente da discussão sobre este exame:\n${historyText}\n` : ''}
Pergunta do cirurgião-dentista: "${question}"

Responda de forma clara, técnica e objetiva em português do Brasil (use Notação FDI quando citar dentes).`;

  const parts: any[] = [{ text: prompt }];
  if (!exam.isStl && base64) {
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: base64,
      },
    });
  }

  const res = await generateContent('gemini-2.5-flash', [{ role: 'user', parts }]);
  return res.text?.trim() || 'Não foi possível gerar uma resposta para esta pergunta.';
}
