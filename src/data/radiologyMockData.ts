export interface SuggestedTreatment {
  id: string;
  title: string;
  description: string;
  procedureCode?: string;
  tooth?: number;
  faces?: string;
  estimatedValue: number;
  urgency: 'preventivo' | 'urgente' | 'eletivo';
}

export interface RadiographicFinding {
  id: string;
  toothNumber?: number; // 18 a 48 (FDI)
  structureName: string; // ex: 'Dente 38', 'N. alveolar inferior', 'Mandíbula'
  type: 'caries' | 'endodontic' | 'periapical' | 'bone_loss' | 'impacted' | 'restoration' | 'healthy' | 'missing' | 'anatomical';
  label: string; // ex: 'Sugestivo de lesão cariosa'
  probability: number; // ex: 99.88
  confidenceLabel?: string; // 'Alta Confiabilidade'
  severity: 'low' | 'moderate' | 'high' | 'critical';
  locationDesc: string; // 'Ocluso-distal profunda com aproximação pulpar'
  anatomicalProximityAlert?: string; // 'Aviso: Proximidade íntima ao canal do nervo alveolar inferior (1.2mm) e invasão da câmara pulpar'
  suggestedTreatments: SuggestedTreatment[];
  // Coordenadas normalizadas (base 0 a 1000) para responsividade perfeita
  overlay: {
    type: 'polygon' | 'path' | 'rect' | 'circle';
    points?: { x: number; y: number }[]; // para polígonos fechados (ex: cárie)
    pathD?: string; // para caminhos abertos (ex: linha do nervo)
    strokeColor: string;
    fillColor?: string;
    strokeWidth?: number;
    strokeDasharray?: string;
  };
}

export interface RadiographicExam {
  id: string;
  patientId: string;
  patientName: string;
  date: string;
  title: string;
  modality: 'panoramica' | 'periapical' | 'tomografia' | 'intraoral' | 'extraoral' | 'escaneamento' | 'teleradiografia';
  modalityLabel: string;
  imageUrl: string;
  imageBase64?: string;
  isStl?: boolean;
  stlBase64?: string;
  stlSummary?: string;
  isAiAnalyzed: boolean;
  aiError?: string | null;
  analyzedAt?: string;
  overallHealthScore?: number;
  findingsCount: number;
  criticalAlertsCount: number;
  findings: RadiographicFinding[];
  clinicalSummary: string;
  qaHistory?: { role: 'user' | 'model'; text: string }[];
}

// Dentes no padrão FDI
export const DENTAL_ELEMENTS = [
  // Arcada Superior: 18 a 11 e 21 a 28
  18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28,
  // Arcada Inferior: 48 a 41 e 31 a 38
  48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38
];

export const INITIAL_RADIOLOGY_EXAMS: RadiographicExam[] = [];
