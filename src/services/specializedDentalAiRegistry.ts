import type { RadiographicExam } from '../data/radiologyMockData';

export type DentalSpecialistModality = 'panoramic' | 'periapical' | 'cbct' | 'stl3d';

export interface DentalSpecialistModelOption {
  id: string;
  name: string;
  vendor: string;
  licenseType: 'open_source' | 'commercial_api';
  specialtySummary: string;
  capabilities: string[];
  docsUrl: string;
  defaultApiHint?: string;
}

export interface DentalModalityTrackSpec {
  modality: DentalSpecialistModality;
  title: string;
  shortLabel: string;
  acceptedFormats: string;
  envVarPrefix: string;
  defaultModelId: string;
  models: DentalSpecialistModelOption[];
}

export interface ModalitySpecialistConfig {
  selectedModelId: string;
  endpointUrl: string;
  apiKey?: string;
}

export type AllModalitiesSpecialistConfig = Record<
  DentalSpecialistModality,
  ModalitySpecialistConfig
>;

export const DENTAL_SPECIALIST_TRACKS: Record<
  DentalSpecialistModality,
  DentalModalityTrackSpec
> = {
  panoramic: {
    modality: 'panoramic',
    title: 'Radiografia Panorâmica (2D)',
    shortLabel: 'Panorâmica',
    acceptedFormats: 'JPG, PNG, WEBP, DICOM 2D',
    envVarPrefix: 'DENTAL_AI_PANORAMIC',
    defaultModelId: 'argos-dentsight-v5',
    models: [
      {
        id: 'argos-dentsight-v5',
        name: 'Argos-DentSight v5 + Stage-2 Conditions',
        vendor: 'Hugging Face / ONNX Local',
        licenseType: 'open_source',
        specialtySummary:
          'Modelo treinado exclusivamente em panorâmicas dentárias para numeração FDI dos 32 dentes + detecção de cáries, lesões periapicais, raízes residuais e terceiros molares inclusos.',
        capabilities: [
          'Segmentação FDI (32 dentes)',
          'Cárie e restaurações',
          'Lesão periapical e impacção',
          'Roda local (ONNX) ou Hugging Face Space',
        ],
        docsUrl: 'https://huggingface.co/Mobe1/argos-dentsight-stage1-fdi-v5',
        defaultApiHint: 'https://<seu-space>.hf.space/predict',
      },
      {
        id: 'dentex-roboflow-yolo',
        name: 'DENTEX / Roboflow Dental Panoramic YOLO',
        vendor: 'MICCAI DENTEX / Roboflow',
        licenseType: 'open_source',
        specialtySummary:
          'Dataset clínico MICCAI DENTEX para detecção hierárquica em panorâmicas (quadrante, dente FDI e 4 patologias principais).',
        capabilities: [
          'Detecção de cárie profunda',
          'Lesão periapical',
          'Dente impactado',
          'Endpoint REST Roboflow Serverless',
        ],
        docsUrl: 'https://universe.roboflow.com/',
        defaultApiHint: 'https://detect.roboflow.com/<projeto>/<versao>',
      },
      {
        id: 'diagnocat-2d',
        name: 'Diagnocat 2D Dental Radiology',
        vendor: 'Diagnocat',
        licenseType: 'commercial_api',
        specialtySummary:
          'IA radiológica odontológica dedicada com laudo estruturado para mais de 65 condições em radiografias panorâmicas.',
        capabilities: [
          '65+ achados radiográficos',
          'Mapeamento periodontal e ósseo',
          'Integração via API clínica',
        ],
        docsUrl: 'https://diagnocat.com/',
        defaultApiHint: 'https://api.diagnocat.com/v1/studies',
      },
    ],
  },
  periapical: {
    modality: 'periapical',
    title: 'Radiografia Periapical & Bitewing',
    shortLabel: 'Periapical',
    acceptedFormats: 'JPG, PNG, WEBP, RVG/Sensor',
    envVarPrefix: 'DENTAL_AI_PERIAPICAL',
    defaultModelId: 'periapical-yolo-caries-apex',
    models: [
      {
        id: 'periapical-yolo-caries-apex',
        name: 'Periapical Caries & Apex YOLO',
        vendor: 'Roboflow / Hugging Face Intraoral',
        licenseType: 'open_source',
        specialtySummary:
          'Treinado especificamente em radiografias periapicais e interproximais (bitewings) de alta resolução para detectar cárie interproximal inicial, rarefação periapical, tratamento endodôntico e perda óssea.',
        capabilities: [
          'Cárie proximal em esmalte/dentina',
          'Rarefação / lesão apical',
          'Avaliação de obturação endodôntica',
          'Nível de crista óssea alveolar',
        ],
        docsUrl: 'https://universe.roboflow.com/',
        defaultApiHint: 'https://detect.roboflow.com/<modelo-periapical>/<versao>',
      },
      {
        id: 'pearl-second-opinion',
        name: 'Pearl Second Opinion (Intraoral)',
        vendor: 'Pearl (FDA-Cleared)',
        licenseType: 'commercial_api',
        specialtySummary:
          'IA clínica aprovada pelo FDA especializada em radiografias intraorais (periapicais e interproximais) em tempo real.',
        capabilities: [
          'Cárie incipiente e recorrente',
          'Cálculo subgengival',
          'Radiolucidez periapical',
          'Margem de restauração/coroa',
        ],
        docsUrl: 'https://www.hellopearl.com/',
        defaultApiHint: 'https://api.hellopearl.com/v1/analyze',
      },
      {
        id: 'videa-ai-intraoral',
        name: 'VideaAI Dental Assist',
        vendor: 'VideaHealth (FDA-Cleared)',
        licenseType: 'commercial_api',
        specialtySummary:
          'Detecção dedicada para sensores periapicais e interproximais com quantificação automática de perda óssea em milímetros.',
        capabilities: [
          'Medição de perda óssea (mm)',
          'Cáries interproximais',
          'Lesões periapicais',
        ],
        docsUrl: 'https://www.videa.ai/',
        defaultApiHint: 'https://api.videa.ai/v1/radiographs',
      },
    ],
  },
  cbct: {
    modality: 'cbct',
    title: 'Tomografia Computadorizada (CBCT / DICOM)',
    shortLabel: 'Tomografia CBCT',
    acceptedFormats: 'DCM (DICOM), cortes CBCT',
    envVarPrefix: 'DENTAL_AI_CBCT',
    defaultModelId: 'toothfairy3-cbct-nnunet',
    models: [
      {
        id: 'toothfairy3-cbct-nnunet',
        name: 'ToothFairy2 / ToothFairy3 (nnU-Net · U-Mamba2)',
        vendor: 'MICCAI ToothFairy / AImageLab',
        licenseType: 'open_source',
        specialtySummary:
          'Modelo referência mundial open-source treinado em volumes CBCT 3D para segmentar até 77 estruturas anatômicas: canal mandibular, nervo alveolar inferior, seio maxilar, raízes e lesões ósseas.',
        capabilities: [
          'Traçado do canal mandibular (NAI)',
          'Segmentação de seio maxilar e raízes 3D',
          'Detecção de lesões periapicais volumétricas',
          'Planejamento de implantes em CBCT',
        ],
        docsUrl: 'https://toothfairy3.grand-challenge.org/',
        defaultApiHint: 'https://<seu-servidor-cbct>/predict-cbct',
      },
      {
        id: 'diagnocat-3d-cbct',
        name: 'Diagnocat 3D CBCT AI',
        vendor: 'Diagnocat',
        licenseType: 'commercial_api',
        specialtySummary:
          'Plataforma clínica especializada em tomografia computadorizada de feixe cônico (CBCT) com reconstrução panorâmica, cortes transaxiais e laudo volumétrico.',
        capabilities: [
          'Laudo CBCT dente a dente',
          'Qualidade endodôntica 3D (canais não obturados)',
          'Avaliação de osso disponível para implantes',
        ],
        docsUrl: 'https://diagnocat.com/',
        defaultApiHint: 'https://api.diagnocat.com/v1/cbct',
      },
    ],
  },
  stl3d: {
    modality: 'stl3d',
    title: 'Modelos 3D & Escaneamento Intraoral (STL)',
    shortLabel: 'Modelos 3D (STL)',
    acceptedFormats: 'STL (malha 3D intraoral)',
    envVarPrefix: 'DENTAL_AI_STL3D',
    defaultModelId: '3dteethseg-meshsegnet',
    models: [
      {
        id: '3dteethseg-meshsegnet',
        name: '3DTeethSeg / MeshSegNet (MICCAI 3D)',
        vendor: 'MICCAI 3DTeethSeg / Open-Source',
        licenseType: 'open_source',
        specialtySummary:
          'Rede neural geométrica dedicada a malhas 3D intraorais (STL/PLY) que segmenta coroas dentárias por numeração FDI, analisa apinhamento, desgastes oclusais e simetria de arcada.',
        capabilities: [
          'Segmentação de malha 3D por dente FDI',
          'Análise de dimensão da arcada (mm)',
          'Detecção de apinhamento e giroversão',
          'Integrado ao analisador geométrico STL local',
        ],
        docsUrl: 'https://github.com/abenhamadou/3DTeethSeg22_challenge',
        defaultApiHint: 'https://<seu-servidor-stl>/segment-mesh',
      },
      {
        id: 'dental-cad-mesh-api',
        name: 'API Externa de Segmentação 3D (CAD/Ortodontia)',
        vendor: 'Custom / FastAPI GPU',
        licenseType: 'commercial_api',
        specialtySummary:
          'Conecte seu próprio microserviço FastAPI/PyTorch3D para segmentação de alinhadores, prótese CAD ou medição oclusal em STL.',
        capabilities: [
          'Recebe malha STL em base64',
          'Retorna achados e rótulos FDI',
          'Proxy seguro pelo backend do OdontoAdmin',
        ],
        docsUrl: 'https://pytorch3d.org/',
        defaultApiHint: 'https://<seu-endpoint-3d>/analyze-stl',
      },
    ],
  },
};

const STORAGE_KEY = 'odontoadmin_specialized_dental_ai_v1';

export function resolveDentalSpecialistModality(
  examModality?: RadiographicExam['modality'] | string,
  isStl?: boolean
): DentalSpecialistModality {
  if (isStl) return 'stl3d';
  const norm = String(examModality || '').toLowerCase().trim();
  if (norm === 'escaneamento' || norm === 'stl3d' || norm === 'stl') return 'stl3d';
  if (norm === 'tomografia' || norm === 'cbct' || norm === 'dcm' || norm === 'dicom') {
    return 'cbct';
  }
  if (norm === 'periapical' || norm === 'interproximal' || norm === 'bitewing') {
    return 'periapical';
  }
  return 'panoramic';
}

export function getDefaultSpecializedDentalAiConfig(): AllModalitiesSpecialistConfig {
  return {
    panoramic: {
      selectedModelId: DENTAL_SPECIALIST_TRACKS.panoramic.defaultModelId,
      endpointUrl: '',
    },
    periapical: {
      selectedModelId: DENTAL_SPECIALIST_TRACKS.periapical.defaultModelId,
      endpointUrl: '',
    },
    cbct: {
      selectedModelId: DENTAL_SPECIALIST_TRACKS.cbct.defaultModelId,
      endpointUrl: '',
    },
    stl3d: {
      selectedModelId: DENTAL_SPECIALIST_TRACKS.stl3d.defaultModelId,
      endpointUrl: '',
    },
  };
}

export function loadSpecializedDentalAiConfig(): AllModalitiesSpecialistConfig {
  const defaults = getDefaultSpecializedDentalAiConfig();
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return defaults;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      // Backward compatibility with legacy single endpoint key
      const legacyUrl = (localStorage.getItem('odontoadmin_dental_seg_endpoint') || '').trim();
      if (legacyUrl) {
        defaults.panoramic.endpointUrl = legacyUrl;
      }
      return defaults;
    }
    const parsed = JSON.parse(raw);
    const out = { ...defaults };
    for (const mod of ['panoramic', 'periapical', 'cbct', 'stl3d'] as DentalSpecialistModality[]) {
      if (parsed?.[mod] && typeof parsed[mod] === 'object') {
        const validModels = DENTAL_SPECIALIST_TRACKS[mod].models;
        const rawModelId = String(parsed[mod].selectedModelId || '');
        const selectedModelId = validModels.some((m) => m.id === rawModelId)
          ? rawModelId
          : defaults[mod].selectedModelId;
        out[mod] = {
          selectedModelId,
          endpointUrl: typeof parsed[mod].endpointUrl === 'string' ? parsed[mod].endpointUrl.trim() : '',
          apiKey: typeof parsed[mod].apiKey === 'string' ? parsed[mod].apiKey.trim() : undefined,
        };
      }
    }
    return out;
  } catch {
    return defaults;
  }
}

export function saveSpecializedDentalAiConfig(config: AllModalitiesSpecialistConfig): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore quota errors
  }
}

export function getActiveSpecialistModelForExam(
  examModality?: RadiographicExam['modality'] | string,
  isStl?: boolean
): {
  modality: DentalSpecialistModality;
  track: DentalModalityTrackSpec;
  model: DentalSpecialistModelOption;
  config: ModalitySpecialistConfig;
} {
  const modality = resolveDentalSpecialistModality(examModality, isStl);
  const track = DENTAL_SPECIALIST_TRACKS[modality];
  const all = loadSpecializedDentalAiConfig();
  const config = all[modality];
  const model =
    track.models.find((m) => m.id === config.selectedModelId) || track.models[0];
  return { modality, track, model, config };
}
