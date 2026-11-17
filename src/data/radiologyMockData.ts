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
  modality: 'panoramica' | 'periapical' | 'tomografia' | 'teleradiografia';
  modalityLabel: string;
  imageUrl: string;
  isAiAnalyzed: boolean;
  analyzedAt?: string;
  overallHealthScore?: number;
  findingsCount: number;
  criticalAlertsCount: number;
  findings: RadiographicFinding[];
  clinicalSummary: string;
}

// Dentes no padrão FDI
export const DENTAL_ELEMENTS = [
  // Arcada Superior: 18 a 11 e 21 a 28
  18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28,
  // Arcada Inferior: 48 a 41 e 31 a 38
  48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38
];

export const INITIAL_RADIOLOGY_EXAMS: RadiographicExam[] = [
  {
    id: 'exam-pan-01',
    patientId: 'patient-default',
    patientName: 'Paciente: Teste turma 38 Q.',
    date: '13/08/2024',
    title: 'Radiografia Panorâmica Digital (OPG)',
    modality: 'panoramica',
    modalityLabel: 'Panorâmica Digital',
    imageUrl: '/assets/radiology/video_frame_ref.jpg',
    isAiAnalyzed: true,
    analyzedAt: '13/08/2024 14:32',
    overallHealthScore: 82,
    findingsCount: 6,
    criticalAlertsCount: 2,
    clinicalSummary: 'Radiografia panorâmica digital com evidência de lesão cariosa oclusal profunda no elemento 38 (99,88% probabilidade) com proximidade íntima ao corno pulpar e ao trajeto do canal mandibular (N. Alveolar Inferior). Dente 48 mesioangulado/impactado.',
    findings: [
      {
        id: 'find-caries-38',
        toothNumber: 38,
        structureName: 'Dente 38 (Terceiro Molar Inferior Esquerdo)',
        type: 'caries',
        label: 'Sugestivo de lesão cariosa profunda',
        probability: 99.88,
        confidenceLabel: 'Precisão Extrema',
        severity: 'critical',
        locationDesc: 'Região ocluso-distal da coroa com radiolucência compatível com desmineralização avançada',
        anatomicalProximityAlert: 'Proximidade ao corno pulpar (< 0.5mm) e trajeto do Canal Mandibular (N. Alveolar Inferior). Risco iminente de exposição pulpar / necessidade de tratamento de canal.',
        suggestedTreatments: [
          {
            id: 'treat-endo-38',
            title: 'Tratamento Endodôntico (Canal) em Molar',
            description: 'Biopulpectomia / instrumentação mecanizada e obturação tridimensional do elemento 38',
            procedureCode: 'ENDO-03',
            tooth: 38,
            estimatedValue: 850,
            urgency: 'urgente'
          },
          {
            id: 'treat-rest-38',
            title: 'Restauração em Resina Composta Direta (2 Faces)',
            description: 'Restauração pós-endodôntica ou capeamento pulpar ocluso-distal',
            procedureCode: 'DENT-02',
            tooth: 38,
            faces: 'OD',
            estimatedValue: 260,
            urgency: 'preventivo'
          },
          {
            id: 'treat-exo-38',
            title: 'Exodontia de Terceiro Molar',
            description: 'Remoção cirúrgica caso opte por não tratar endodonticamente o elemento 38',
            procedureCode: 'CIR-01',
            tooth: 38,
            estimatedValue: 390,
            urgency: 'eletivo'
          }
        ],
        overlay: {
          type: 'polygon',
          points: [
            { x: 742, y: 565 },
            { x: 785, y: 555 },
            { x: 808, y: 588 },
            { x: 782, y: 625 },
            { x: 738, y: 605 }
          ],
          strokeColor: '#ec4899',
          fillColor: 'rgba(236, 72, 153, 0.48)',
          strokeWidth: 3
        }
      },
      {
        id: 'find-nerve-inf-left',
        structureName: 'N. alveolar inferior (Esquerdo)',
        type: 'anatomical',
        label: 'Canal Mandibular / N. Alveolar Inferior',
        probability: 99.45,
        confidenceLabel: 'Mapeamento Anatômico',
        severity: 'moderate',
        locationDesc: 'Trajeto corticalizado do forame mandibular esquerdo até o forame mentual',
        anatomicalProximityAlert: 'Relação de proximidade íntima com os ápices radiculares dos molares 37 e 38 (distância radiográfica < 1.0mm). Requer cautela em exodontias ou anestesia troncular.',
        suggestedTreatments: [
          {
            id: 'treat-cbct-nerve',
            title: 'Tomografia Computadorizada Cone-Beam (CBCT Mandibular)',
            description: 'Avaliação volumétrica 3D da relação tridimensional entre o ápice do 38 e a cortical do canal mandibular',
            procedureCode: 'EXA-CBCT',
            tooth: 38,
            estimatedValue: 350,
            urgency: 'preventivo'
          }
        ],
        overlay: {
          type: 'path',
          pathD: 'M 910 500 Q 820 620 740 655 T 610 680 T 545 685',
          strokeColor: '#22c55e',
          strokeWidth: 4,
          strokeDasharray: '6 3'
        }
      },
      {
        id: 'find-nerve-inf-right',
        structureName: 'N. alveolar inferior (Direito)',
        type: 'anatomical',
        label: 'Canal Mandibular / N. Alveolar Inferior',
        probability: 99.20,
        confidenceLabel: 'Mapeamento Anatômico',
        severity: 'low',
        locationDesc: 'Trajeto anatômico regular do feixe vásculo-nervoso mandibular direito',
        suggestedTreatments: [],
        overlay: {
          type: 'path',
          pathD: 'M 90 500 Q 180 620 260 655 T 390 680 T 455 685',
          strokeColor: '#22c55e',
          strokeWidth: 4,
          strokeDasharray: '6 3'
        }
      },
      {
        id: 'find-mandibula',
        structureName: 'Mandíbula (Base Óssea e Ramo)',
        type: 'anatomical',
        label: 'Contorno Basilar Mandibular',
        probability: 99.70,
        confidenceLabel: 'Estrutura Óssea',
        severity: 'low',
        locationDesc: 'Cortical óssea contínua, sínfise mandibular, ângulo e ramos ascendentes sem solução de continuidade',
        suggestedTreatments: [],
        overlay: {
          type: 'path',
          pathD: 'M 60 410 L 80 570 Q 120 750 240 820 L 500 850 L 760 820 Q 880 750 920 570 L 940 410',
          strokeColor: '#06b6d4',
          strokeWidth: 3
        }
      },
      {
        id: 'find-impacted-48',
        toothNumber: 48,
        structureName: 'Dente 48 (Terceiro Molar Inferior Direito)',
        type: 'impacted',
        label: 'Terceiro Molar Incluso / Mesioangulado',
        probability: 97.90,
        confidenceLabel: 'Alta Precisão',
        severity: 'moderate',
        locationDesc: 'Coroa inclinada em direção à raiz distal do segundo molar (dente 47)',
        anatomicalProximityAlert: 'Ponto de contato na junção amelocementária do dente 47 com risco de reabsorção radicular externa ou cárie distal.',
        suggestedTreatments: [
          {
            id: 'treat-exo-48',
            title: 'Exodontia Cirúrgica de Dente Incluso (48)',
            description: 'Odonto-secção e osteotomia preventiva para preservação do dente 47',
            procedureCode: 'CIR-02',
            tooth: 48,
            estimatedValue: 460,
            urgency: 'eletivo'
          }
        ],
        overlay: {
          type: 'polygon',
          points: [
            { x: 195, y: 550 },
            { x: 250, y: 560 },
            { x: 258, y: 620 },
            { x: 210, y: 635 },
            { x: 185, y: 590 }
          ],
          strokeColor: '#a855f7',
          fillColor: 'rgba(168, 85, 247, 0.40)',
          strokeWidth: 2
        }
      },
      {
        id: 'find-rest-46',
        toothNumber: 46,
        structureName: 'Dente 46 (Primeiro Molar Inferior Direito)',
        type: 'restoration',
        label: 'Restauração Radiopaca Preservada',
        probability: 98.30,
        confidenceLabel: 'Condição Controlada',
        severity: 'low',
        locationDesc: 'Material restaurador radiopaco ocluso-mesial sem gaps evidentes ou recidiva de cárie',
        suggestedTreatments: [
          {
            id: 'treat-check-46',
            title: 'Profilaxia e Polimento de Restauração',
            description: 'Manutenção periódica e checagem de oclusão',
            procedureCode: 'PREV-01',
            tooth: 46,
            estimatedValue: 120,
            urgency: 'preventivo'
          }
        ],
        overlay: {
          type: 'polygon',
          points: [
            { x: 280, y: 535 },
            { x: 320, y: 538 },
            { x: 322, y: 565 },
            { x: 282, y: 562 }
          ],
          strokeColor: '#3b82f6',
          fillColor: 'rgba(59, 130, 246, 0.35)',
          strokeWidth: 2
        }
      }
    ]
  },
  {
    id: 'exam-periapical-02',
    patientId: 'patient-default',
    patientName: 'Paciente: Teste turma 38 Q.',
    date: '05/09/2024',
    title: 'Radiografia Periapical Setor 3 (Dentes 36, 37, 38)',
    modality: 'periapical',
    modalityLabel: 'Periapical Digital',
    imageUrl: '/assets/radiology/video_frame_ref.jpg',
    isAiAnalyzed: true,
    analyzedAt: '05/09/2024 10:15',
    overallHealthScore: 78,
    findingsCount: 3,
    criticalAlertsCount: 1,
    clinicalSummary: 'Exame periapical focalizado confirmando cárie profunda no elemento 38 com invasão dentinária e proximidade ao teto da câmara pulpar.',
    findings: [
      {
        id: 'find-peri-38',
        toothNumber: 38,
        structureName: 'Dente 38 (Terceiro Molar)',
        type: 'caries',
        label: 'Lesão Cariosa Profunda Oclusal',
        probability: 99.92,
        severity: 'critical',
        locationDesc: 'Dentinária profunda com rarefação radiolúcida compatível com cárie ativa',
        anatomicalProximityAlert: 'Câmara pulpar a menos de 0.3mm da margem da lesão radiolúcida.',
        suggestedTreatments: [
          {
            id: 'treat-peri-endo',
            title: 'Tratamento de Canal ou Exodontia',
            description: 'Indicação após confirmação periapical de acometimento pulpar',
            tooth: 38,
            estimatedValue: 850,
            urgency: 'urgente'
          }
        ],
        overlay: {
          type: 'polygon',
          points: [
            { x: 742, y: 565 },
            { x: 785, y: 555 },
            { x: 808, y: 588 },
            { x: 782, y: 625 },
            { x: 738, y: 605 }
          ],
          strokeColor: '#ec4899',
          fillColor: 'rgba(236, 72, 153, 0.55)',
          strokeWidth: 3
        }
      }
    ]
  },
  {
    id: 'exam-cbct-03',
    patientId: 'patient-default',
    patientName: 'Paciente: Teste turma 38 Q.',
    date: '12/09/2024',
    title: 'Tomografia Cone-Beam (CBCT) - Mandíbula e Nervo',
    modality: 'tomografia',
    modalityLabel: 'Tomografia CBCT',
    imageUrl: '/assets/radiology/video_frame_ref.jpg',
    isAiAnalyzed: true,
    analyzedAt: '12/09/2024 16:40',
    overallHealthScore: 85,
    findingsCount: 4,
    criticalAlertsCount: 1,
    clinicalSummary: 'Cortes tomográficos parassagitais evidenciando íntimo contato entre o ápice mesial do 38 e a cortical superior do canal mandibular, sem reabsorção das paredes.',
    findings: []
  }
];
