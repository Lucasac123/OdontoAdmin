import {
  StudioClinicMediaCategory,
  StudioClinicMediaItem,
  StudioMediaAsset,
  StudioProject,
} from '../types/marketingStudio';

export const MAX_STUDIO_CLINIC_MEDIA_ITEMS = 40;
export const MAX_STUDIO_MEDIA_DATA_URL_LENGTH = 440_000;
export const MAX_STUDIO_MEDIA_THUMB_LENGTH = 115_000;

export interface StudioMediaCategoryMeta {
  id: StudioClinicMediaCategory;
  label: string;
  shortLabel: string;
  description: string;
  keywords: string[];
}

export const STUDIO_MEDIA_CATEGORIES: StudioMediaCategoryMeta[] = [
  {
    id: 'clinic',
    label: 'Consultório & Recepção',
    shortLabel: 'Consultório',
    description: 'Recepção, cadeira odontológica, salas clínicas e detalhes do espaço.',
    keywords: [
      'consultorio',
      'clinica',
      'recepcao',
      'estrutura',
      'ambiente',
      'espaco',
      'localizacao',
      'conforto',
      'acolhedor',
      'bastidores',
    ],
  },
  {
    id: 'team',
    label: 'Equipe & Dentistas',
    shortLabel: 'Equipe',
    description: 'Retratos dos dentistas, equipe sorrindo e apresentação profissional.',
    keywords: [
      'equipe',
      'dentista',
      'profissional',
      'doutor',
      'doutora',
      'time',
      'especialista',
      'bastidores',
      'apresentacao',
      'atendimento',
      'humanizado',
      'infantil',
      'cuidado',
    ],
  },
  {
    id: 'equipment',
    label: 'Tecnologia & Equipamentos',
    shortLabel: 'Equipamentos',
    description: 'Scanner intraoral, raio-X digital, biossegurança e tecnologia clínica.',
    keywords: [
      'tecnologia',
      'equipamento',
      'scanner',
      'alinhador',
      'ortodontia',
      'clareamento',
      'implante',
      'estetica',
      'check-up',
      'checkup',
      'diagnostico',
      'biosseguranca',
    ],
  },
  {
    id: 'care',
    label: 'Atendimento & Rotina',
    shortLabel: 'Atendimento',
    description: 'Cenas de acolhimento, explicações em modelo anatômico e dia a dia.',
    keywords: [
      'atendimento',
      'higiene',
      'prevencao',
      'gengiva',
      'rotina',
      'consulta',
      'avaliacao',
      'clareamento',
      'harmonizacao',
      'cuidado',
      'sorriso',
      'dicas',
    ],
  },
  {
    id: 'before_after',
    label: 'Antes e Depois (Casos Clínicos)',
    shortLabel: 'Antes e Depois',
    description: 'Registros reais de casos clínicos com TCLE assinado (CFO-196/2019).',
    keywords: [
      'antes',
      'depois',
      'antes e depois',
      'caso clinico',
      'resultado',
      'clareamento',
      'lente',
      'faceta',
      'resina',
      'ortodontia',
      'alinhador',
      'implante',
      'reabilitacao',
      'estetica',
      'sorriso',
    ],
  },
  {
    id: 'other',
    label: 'Outros',
    shortLabel: 'Outros',
    description: 'Detalhes institucionais, materiais informativos ou fotos complementares.',
    keywords: ['clinica', 'odontologia', 'saude'],
  },
];

const VALID_CATEGORIES = new Set<StudioClinicMediaCategory>(
  STUDIO_MEDIA_CATEGORIES.map((c) => c.id)
);

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_IMAGE_DATA_URL_PATTERN = /^data:image\/(jpeg|jpg|png|webp|svg\+xml);base64,/i;

export function getStudioMediaCategoryLabel(category: StudioClinicMediaCategory): string {
  return (
    STUDIO_MEDIA_CATEGORIES.find((c) => c.id === category)?.shortLabel || 'Outros'
  );
}

export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function parseMediaTagsInput(raw: string): string[] {
  const tokens = raw
    .split(/[,;#\n]+/)
    .map((t) => t.trim().slice(0, 30))
    .filter((t) => t.length >= 2);
  return Array.from(new Set(tokens)).slice(0, 8);
}

export function sanitizeStudioClinicMediaItem(
  raw: unknown
): StudioClinicMediaItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<StudioClinicMediaItem>;

  const id =
    typeof candidate.id === 'string' && SAFE_ID_PATTERN.test(candidate.id.trim())
      ? candidate.id.trim()
      : '';
  if (!id) return null;

  const blobUrl =
    typeof candidate.blobUrl === 'string' &&
    candidate.blobUrl.trim().startsWith('https://') &&
    candidate.blobUrl.trim().length <= 1000
      ? candidate.blobUrl.trim()
      : undefined;

  const dataUrl =
    typeof candidate.dataUrl === 'string' &&
    SAFE_IMAGE_DATA_URL_PATTERN.test(candidate.dataUrl) &&
    candidate.dataUrl.length <= MAX_STUDIO_MEDIA_DATA_URL_LENGTH
      ? candidate.dataUrl
      : '';
  if (!dataUrl && !blobUrl) return null;

  const kind: 'image' | 'video' | 'audio' =
    candidate.kind === 'video' || candidate.kind === 'audio'
      ? candidate.kind
      : 'image';

  const thumbnailDataUrl =
    typeof candidate.thumbnailDataUrl === 'string' &&
    SAFE_IMAGE_DATA_URL_PATTERN.test(candidate.thumbnailDataUrl) &&
    candidate.thumbnailDataUrl.length <= MAX_STUDIO_MEDIA_THUMB_LENGTH
      ? candidate.thumbnailDataUrl
      : dataUrl.length <= MAX_STUDIO_MEDIA_THUMB_LENGTH
        ? dataUrl
        : '';

  const title =
    typeof candidate.title === 'string' && candidate.title.trim().length > 0
      ? candidate.title.trim().slice(0, 120)
      : 'Foto da Clínica';

  const category: StudioClinicMediaCategory = VALID_CATEGORIES.has(
    candidate.category as StudioClinicMediaCategory
  )
    ? (candidate.category as StudioClinicMediaCategory)
    : 'clinic';

  const description =
    typeof candidate.description === 'string'
      ? candidate.description.trim().slice(0, 240)
      : '';

  const tags = Array.isArray(candidate.tags)
    ? Array.from(
        new Set(
          candidate.tags
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim().slice(0, 30))
            .filter((t) => t.length >= 2)
        )
      ).slice(0, 8)
    : [];

  const mimeType =
    typeof candidate.mimeType === 'string' &&
    (candidate.mimeType.startsWith('image/') ||
      candidate.mimeType.startsWith('video/') ||
      candidate.mimeType.startsWith('audio/'))
      ? candidate.mimeType.slice(0, 40)
      : kind === 'video'
        ? 'video/mp4'
        : kind === 'audio'
          ? 'audio/wav'
          : 'image/jpeg';

  const width =
    typeof candidate.width === 'number' && Number.isFinite(candidate.width) && candidate.width >= 0
      ? Math.round(candidate.width)
      : kind === 'audio'
        ? 0
        : 960;

  const height =
    typeof candidate.height === 'number' && Number.isFinite(candidate.height) && candidate.height >= 0
      ? Math.round(candidate.height)
      : kind === 'audio'
        ? 0
        : 720;

  const now = new Date().toISOString();
  const createdAt =
    typeof candidate.createdAt === 'string' && candidate.createdAt.trim()
      ? candidate.createdAt.trim().slice(0, 40)
      : now;
  const updatedAt =
    typeof candidate.updatedAt === 'string' && candidate.updatedAt.trim()
      ? candidate.updatedAt.trim().slice(0, 40)
      : createdAt;

  const item: StudioClinicMediaItem = {
    id,
    kind,
    title,
    category,
    description,
    tags,
    dataUrl,
    ...(blobUrl ? { blobUrl } : {}),
    thumbnailDataUrl,
    mimeType,
    width,
    height,
    ...(typeof candidate.durationSec === 'number' && Number.isFinite(candidate.durationSec)
      ? { durationSec: Math.max(0, Number(candidate.durationSec.toFixed(1))) }
      : {}),
    ...(typeof candidate.aiGenerated === 'boolean'
      ? { aiGenerated: candidate.aiGenerated }
      : {}),
    ...(candidate.beforeAfterRole === 'before' || candidate.beforeAfterRole === 'after'
      ? { beforeAfterRole: candidate.beforeAfterRole }
      : {}),
    ...(typeof candidate.caseGroup === 'string' && candidate.caseGroup.trim()
      ? { caseGroup: candidate.caseGroup.trim().slice(0, 80) }
      : {}),
    ...(typeof candidate.tcleAuthorized === 'boolean'
      ? { tcleAuthorized: candidate.tcleAuthorized }
      : {}),
    autoUseInAI: candidate.autoUseInAI !== false,
    createdAt,
    updatedAt,
  };

  if (typeof candidate.dentistId === 'string' && candidate.dentistId.trim()) {
    item.dentistId = candidate.dentistId.trim().slice(0, 128);
  }

  return item;
}

export function studioClinicMediaToAsset(
  item: StudioClinicMediaItem
): StudioMediaAsset {
  const mediaUrl = item.blobUrl || item.dataUrl;
  return {
    id: item.id,
    name: item.title,
    kind: item.kind === 'video' ? 'video' : 'image',
    url: mediaUrl,
    ...(item.blobUrl ? { blobUrl: item.blobUrl } : {}),
    thumbnailDataUrl: item.thumbnailDataUrl || (item.kind !== 'video' ? mediaUrl : ''),
    mimeType: item.mimeType || 'image/jpeg',
    durationSec: item.durationSec,
    width: item.width,
    height: item.height,
    ...(typeof item.aiGenerated === 'boolean' ? { aiGenerated: item.aiGenerated } : {}),
    source: 'library',
    category: item.category,
    description: item.description,
    tags: item.tags,
    autoUseInAI: item.autoUseInAI,
    ...(item.beforeAfterRole ? { beforeAfterRole: item.beforeAfterRole } : {}),
    ...(item.caseGroup ? { caseGroup: item.caseGroup } : {}),
    ...(typeof item.tcleAuthorized === 'boolean'
      ? { tcleAuthorized: item.tcleAuthorized }
      : {}),
  };
}

export interface StudioBeforeAfterPair {
  caseGroup: string;
  label: string;
  beforeAsset: StudioMediaAsset;
  afterAsset: StudioMediaAsset;
  tcleAuthorized: boolean;
}

/**
 * Groups clinic Before/After clinical photos into ready-to-render pairs.
 * Only pairs real images (never AI-generated images) so clinical authenticity
 * per CFO-196/2019 is preserved.
 */
export function pairBeforeAfterMedia(
  allAssets: StudioMediaAsset[]
): StudioBeforeAfterPair[] {
  const candidates = allAssets.filter(
    (asset) =>
      asset.kind === 'image' &&
      !asset.aiGenerated &&
      (asset.source !== 'library' || asset.autoUseInAI !== false) &&
      (asset.category === 'before_after' || Boolean(asset.beforeAfterRole))
  );

  const byGroup = new Map<
    string,
    { before?: StudioMediaAsset; after?: StudioMediaAsset; label?: string }
  >();
  const ungroupedBefore: StudioMediaAsset[] = [];
  const ungroupedAfter: StudioMediaAsset[] = [];

  for (const asset of candidates) {
    const normalizedName = normalizeSearchText(
      `${asset.name} ${asset.description || ''} ${(asset.tags || []).join(' ')}`
    );
    const inferredRole: 'before' | 'after' | null =
      asset.beforeAfterRole ||
      (/\bantes\b/.test(normalizedName)
        ? 'before'
        : /\bdepois\b/.test(normalizedName)
          ? 'after'
          : null);

    if (!inferredRole) continue;

    if (asset.caseGroup && asset.caseGroup.trim()) {
      const key = normalizeSearchText(asset.caseGroup);
      const entry = byGroup.get(key) || { label: asset.caseGroup.trim() };
      if (inferredRole === 'before' && !entry.before) entry.before = asset;
      if (inferredRole === 'after' && !entry.after) entry.after = asset;
      byGroup.set(key, entry);
    } else if (inferredRole === 'before') {
      ungroupedBefore.push(asset);
    } else {
      ungroupedAfter.push(asset);
    }
  }

  const pairs: StudioBeforeAfterPair[] = [];
  for (const [key, entry] of byGroup.entries()) {
    if (entry.before && entry.after) {
      pairs.push({
        caseGroup: key,
        label: entry.label || entry.before.name,
        beforeAsset: entry.before,
        afterAsset: entry.after,
        tcleAuthorized: Boolean(
          entry.before.tcleAuthorized || entry.after.tcleAuthorized
        ),
      });
    }
  }

  const ungroupedCount = Math.min(ungroupedBefore.length, ungroupedAfter.length);
  for (let i = 0; i < ungroupedCount; i += 1) {
    const beforeAsset = ungroupedBefore[i];
    const afterAsset = ungroupedAfter[i];
    pairs.push({
      caseGroup: `caso-${i + 1}`,
      label: beforeAsset.name.replace(/\bantes\b/gi, '').trim() || `Caso Clínico ${i + 1}`,
      beforeAsset,
      afterAsset,
      tcleAuthorized: Boolean(beforeAsset.tcleAuthorized || afterAsset.tcleAuthorized),
    });
  }

  return pairs;
}

/**
 * Ranks available studio assets (session uploads + AI-enabled clinic library photos)
 * by relevance to the chosen post topic or creative prompt.
 */
export function selectRelevantClinicMediaForTopic(
  topicText: string,
  allAssets: StudioMediaAsset[],
  maxCount = 4
): StudioMediaAsset[] {
  const eligible = allAssets.filter(
    (asset) => asset.source !== 'library' || asset.autoUseInAI !== false
  );
  if (eligible.length === 0) return [];

  const normalizedQuery = normalizeSearchText(topicText);
  const queryWords = normalizedQuery
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  const scored = eligible.map((asset, index) => {
    let score = 0;

    // Session assets explicitly uploaded for this post get a gentle baseline boost
    if (asset.source !== 'library') {
      score += 4;
    } else {
      score += 2;
    }

    const catMeta = asset.category
      ? STUDIO_MEDIA_CATEGORIES.find((c) => c.id === asset.category)
      : undefined;

    if (catMeta) {
      for (const kw of catMeta.keywords) {
        if (normalizedQuery.includes(kw)) {
          score += 5;
        }
      }
    }

    const assetHaystack = normalizeSearchText(
      [asset.name, asset.description || '', ...(asset.tags || [])].join(' ')
    );

    for (const word of queryWords) {
      if (assetHaystack.includes(word)) {
        score += 6;
      }
    }

    return { asset, score, index };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });

  return scored.slice(0, maxCount).map((entry) => entry.asset);
}

/**
 * Deterministic safety net: if the user enabled automatic clinic media integration
 * and the AI omitted assetIds across all scenes, assigns relevant clinic photos
 * to cover/visual scenes while preserving any valid AI selections untouched.
 */
export function ensureClinicMediaIntegratedInProject(
  project: StudioProject,
  candidateAssets: StudioMediaAsset[]
): StudioProject {
  if (candidateAssets.length === 0 || project.scenes.length === 0) {
    return project;
  }

  const validIds = new Set(candidateAssets.map((a) => a.id));
  const alreadyHasAssignedAsset = project.scenes.some(
    (scene) => Boolean(scene.assetId && validIds.has(scene.assetId))
  );

  if (alreadyHasAssignedAsset) {
    return project;
  }

  // Assign clinic photos naturally: cover scene + alternating/CTA scenes
  const totalScenes = project.scenes.length;
  const targetIndices: number[] =
    totalScenes === 1
      ? [0]
      : totalScenes === 2
        ? [0, 1]
        : [0, Math.min(2, totalScenes - 1), totalScenes - 1];
  const uniqueTargetSet = new Set(targetIndices);

  let assetCursor = 0;
  const nextScenes = project.scenes.map((scene, idx) => {
    if (!uniqueTargetSet.has(idx)) return scene;
    const chosen = candidateAssets[assetCursor % candidateAssets.length];
    assetCursor += 1;
    const nextLayout =
      scene.layout === 'educational'
        ? idx === 0
          ? 'media-focus'
          : 'split'
        : scene.layout;
    return {
      ...scene,
      assetId: chosen.id,
      layout: nextLayout,
      overlayOpacity: Math.max(scene.overlayOpacity || 0.45, 0.42),
    };
  });

  return {
    ...project,
    scenes: nextScenes,
  };
}

/**
 * Deterministic lightweight SVG sample photos strictly for the dev-only preview route
 * (`/__studio-preview`) so the Media Manager and Canvas 2D rendering can be verified offline.
 */
export function buildSampleDevClinicMedia(): StudioClinicMediaItem[] {
  const encodeSvgDataUrl = (svg: string) =>
    `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;

  const clinicSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720" viewBox="0 0 960 720">
    <defs>
      <linearGradient id="bg1" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#EDE4D7"/>
        <stop offset="100%" stop-color="#D7C3AE"/>
      </linearGradient>
    </defs>
    <rect width="960" height="720" fill="url(#bg1)"/>
    <rect x="70" y="90" width="820" height="540" rx="28" fill="#FAF7F2" opacity="0.9"/>
    <rect x="130" y="170" width="320" height="220" rx="20" fill="#E5D8C7"/>
    <circle cx="660" cy="280" r="110" fill="#9A4A17" opacity="0.16"/>
    <rect x="530" y="340" width="270" height="170" rx="24" fill="#9A4A17" opacity="0.22"/>
    <rect x="130" y="430" width="320" height="110" rx="18" fill="#D9C7B2"/>
    <text x="130" y="145" font-family="sans-serif" font-size="24" font-weight="700" fill="#4A3728">Consultório OdontoVida · Sala 01</text>
  </svg>`;

  const teamSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720" viewBox="0 0 960 720">
    <defs>
      <linearGradient id="bg2" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1E2528"/>
        <stop offset="100%" stop-color="#354348"/>
      </linearGradient>
    </defs>
    <rect width="960" height="720" fill="url(#bg2)"/>
    <circle cx="340" cy="285" r="88" fill="#E5B994"/>
    <path d="M210 560 C210 440 470 440 470 560 Z" fill="#F4F1EA"/>
    <circle cx="620" cy="300" r="82" fill="#D9A782"/>
    <path d="M500 560 C500 450 740 450 740 560 Z" fill="#E6DFD3"/>
    <rect x="80" y="560" width="800" height="90" rx="16" fill="#0F1416" opacity="0.55"/>
    <text x="120" y="614" font-family="sans-serif" font-size="24" font-weight="700" fill="#F8F5EE">Dra. Camila Nogueira &amp; Equipe Clínica</text>
  </svg>`;

  const clinicUrl = encodeSvgDataUrl(clinicSvg);
  const teamUrl = encodeSvgDataUrl(teamSvg);
  const now = new Date().toISOString();

  return [
    {
      id: 'med_sample_clinic_01',
      title: 'Consultório Principal · Luz Natural',
      category: 'clinic',
      description: 'Sala clínica moderna e acolhedora com cadeira ergonômica e iluminação natural.',
      tags: ['consultorio', 'estrutura', 'acolhedor', 'sala'],
      dataUrl: clinicUrl,
      thumbnailDataUrl: clinicUrl,
      mimeType: 'image/svg+xml',
      width: 960,
      height: 720,
      autoUseInAI: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'med_sample_team_01',
      title: 'Dra. Camila e Equipe no Atendimento',
      category: 'team',
      description: 'Equipe odontológica sorrindo em ambiente clínico humanizado.',
      tags: ['equipe', 'dentista', 'bastidores', 'atendimento'],
      dataUrl: teamUrl,
      thumbnailDataUrl: teamUrl,
      mimeType: 'image/svg+xml',
      width: 960,
      height: 720,
      autoUseInAI: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
}
