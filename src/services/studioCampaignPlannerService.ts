import { ClinicProfile } from '../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioEditorialStyleVariant,
  StudioExtractedStyle,
  StudioFormat,
  StudioMediaAsset,
  StudioPostCategory,
  StudioProject,
  StudioScene,
  StudioSceneLayout,
  StudioVisualTheme,
} from '../types/marketingStudio';
import { generateContentRouterStream } from './aiRouter';
import { buildInventoryAiRouterConfig } from './inventoryAiService';
import {
  generateStudioImageWithAI,
  uploadFileToStudioBlob,
} from './studioAiMediaService';
import {
  applyBrandKitToProject,
  brandKitToCustomStyle,
  createProjectFromPreset,
  createStudioId,
  extractMeasuredPaletteFromDataUrl,
  parseStudioJsonPayload,
  sanitizeSceneBlock,
  STUDIO_PRESET_TEMPLATES,
  STUDIO_THEMES,
} from '../utils/marketingStudioUtils';
import {
  exportSceneAsPng,
  loadProjectMediaMap,
} from '../utils/marketingStudioRenderer';
import { resolveEditorialStyleVariant } from '../utils/studioEditorialLayouts';
import {
  pairBeforeAfterMedia,
  selectRelevantClinicMediaForTopic,
  StudioBeforeAfterPair,
} from '../utils/studioMediaUtils';

import {
  buildStrategicScheduleSlots,
  CampaignRequestHint,
  interleaveCampaignCategories,
  MAX_CAMPAIGN_POSTS,
  MIN_CAMPAIGN_POSTS,
  parseCampaignRequestHint,
  POST_CATEGORY_META,
  ScheduledSlot,
} from '../utils/studioCampaignPlannerUtils';

export {
  buildStrategicScheduleSlots,
  interleaveCampaignCategories,
  MAX_CAMPAIGN_POSTS,
  MIN_CAMPAIGN_POSTS,
  parseCampaignRequestHint,
  POST_CATEGORY_META,
};
export type { CampaignRequestHint, ScheduledSlot };

const VALID_SCENE_LAYOUTS = new Set<StudioSceneLayout>([
  'hook',
  'media-focus',
  'split',
  'educational',
  'quote',
  'cta',
  'myth-truth',
  'checklist',
  'ig-question',
  'metric-stat',
  'before-after',
  'review-quote',
  'cta-profile',
]);

function normalizeAiScenes(
  rawScenes: unknown,
  category: StudioPostCategory,
  fallbackTitle: string,
  clinicName: string
): StudioScene[] {
  const arr = Array.isArray(rawScenes) ? rawScenes.slice(0, 6) : [];
  if (arr.length === 0) {
    return buildFallbackScenesForCategory(category, fallbackTitle, clinicName);
  }

  return arr.map((item: any, idx: number) => {
    const rawLayout = String(item?.layout || '').trim() as StudioSceneLayout;
    const defaultLayout: StudioSceneLayout =
      category === 'antes_depois' && idx === 0
        ? 'before-after'
        : category === 'clinica' && idx === 0
          ? 'media-focus'
          : idx === 0
            ? 'hook'
            : idx === arr.length - 1 && arr.length > 1
              ? 'cta-profile'
              : 'educational';
    const layout = VALID_SCENE_LAYOUTS.has(rawLayout) ? rawLayout : defaultLayout;
    const safeBlock = sanitizeSceneBlock(item?.blockData);
    return {
      id: createStudioId('sc'),
      title:
        typeof item?.title === 'string' && item.title.trim()
          ? item.title.trim().slice(0, 105)
          : fallbackTitle,
      subtitle:
        typeof item?.subtitle === 'string' ? item.subtitle.trim().slice(0, 210) : '',
      caption:
        typeof item?.caption === 'string' ? item.caption.trim().slice(0, 110) : '',
      durationSec: 4,
      layout,
      animation: idx === 0 ? 'fade-up' : 'slide-left',
      transition: 'fade',
      assetId: null,
      overlayOpacity: 0.45,
      badgeText:
        typeof item?.badgeText === 'string' && item.badgeText.trim()
          ? item.badgeText.trim().slice(0, 32)
          : POST_CATEGORY_META[category].badge,
      ...(typeof item?.aiImagePrompt === 'string' && item.aiImagePrompt.trim()
        ? { aiImagePrompt: item.aiImagePrompt.trim().slice(0, 280) }
        : {}),
      ...(safeBlock ? { blockData: safeBlock } : {}),
    };
  });
}

function buildFallbackScenesForCategory(
  category: StudioPostCategory,
  title: string,
  clinicName: string
): StudioScene[] {
  if (category === 'antes_depois') {
    return [
      {
        id: createStudioId('sc'),
        title: title || 'Reabilitação Estética com Naturalidade',
        subtitle: 'Planejamento individualizado preservando a estrutura dental.',
        caption: '',
        durationSec: 4,
        layout: 'before-after',
        animation: 'fade-up',
        transition: 'fade',
        assetId: null,
        overlayOpacity: 0.35,
        badgeText: 'CASO CLÍNICO',
        blockData: {
          beforeLabel: 'ANTES',
          afterLabel: 'DEPOIS',
          tcleNote:
            'Imagens reais autorizadas pelo paciente (TCLE · CFO-196/2019). Resultados variam conforme avaliação.',
        },
      },
    ];
  }

  if (category === 'clinica' || category === 'bastidores') {
    return [
      {
        id: createStudioId('sc'),
        title: title || `Conheça o ambiente da ${clinicName}`,
        subtitle: 'Conforto, tecnologia e acolhimento pensados para cada consulta.',
        caption: '',
        durationSec: 4,
        layout: 'media-focus',
        animation: 'fade-up',
        transition: 'fade',
        assetId: null,
        overlayOpacity: 0.4,
        badgeText: POST_CATEGORY_META[category].badge,
      },
    ];
  }

  return [
    {
      id: createStudioId('sc'),
      title: title || 'Cuidados essenciais com seu sorriso',
      subtitle: 'Pequenos hábitos diários que fazem grande diferença na saúde bucal.',
      caption: '',
      durationSec: 4,
      layout: 'hook',
      animation: 'fade-up',
      transition: 'fade',
      assetId: null,
      overlayOpacity: 0.45,
      badgeText: 'DICA CLÍNICA',
    },
    {
      id: createStudioId('sc'),
      title: '3 pilares da prevenção',
      subtitle: 'Acompanhamento regular evita tratamentos complexos.',
      caption: '',
      durationSec: 4,
      layout: 'checklist',
      animation: 'fade-up',
      transition: 'fade',
      assetId: null,
      overlayOpacity: 0.35,
      badgeText: 'PASSO A PASSO',
      blockData: {
        checklistItems: [
          'Escovação suave com escova de cerdas macias',
          'Uso diário de fio dental antes de dormir',
          'Check-up preventivo a cada 6 meses',
        ],
      },
    },
    {
      id: createStudioId('sc'),
      title: 'Vamos cuidar do seu sorriso?',
      subtitle: 'Agende sua avaliação clínica personalizada.',
      caption: '',
      durationSec: 4,
      layout: 'cta-profile',
      animation: 'fade-up',
      transition: 'fade',
      assetId: null,
      overlayOpacity: 0.35,
      badgeText: 'AVALIAÇÃO CLÍNICA',
      blockData: { ctaLabel: 'Agendar avaliação' },
    },
  ];
}

function attachRealMediaToProject(
  project: StudioProject,
  category: StudioPostCategory,
  availableAssets: StudioMediaAsset[],
  beforeAfterPairs: StudioBeforeAfterPair[],
  pairCursorRef: { idx: number },
  clinicPhotoCursorRef: { idx: number }
): StudioProject {
  const realPhotos = availableAssets.filter(
    (a) =>
      a.kind === 'image' &&
      !a.aiGenerated &&
      (a.source !== 'library' || a.autoUseInAI !== false)
  );

  if (category === 'antes_depois') {
    const pair =
      beforeAfterPairs.length > 0
        ? beforeAfterPairs[pairCursorRef.idx % beforeAfterPairs.length]
        : undefined;
    if (pair) pairCursorRef.idx += 1;

    const scenes = project.scenes.map((scene, idx) => {
      if (idx === 0 || scene.layout === 'before-after') {
        const beforeUrl = pair
          ? pair.beforeAsset.blobUrl || pair.beforeAsset.url || pair.beforeAsset.thumbnailDataUrl
          : scene.blockData?.beforeImageUrl;
        const afterUrl = pair
          ? pair.afterAsset.blobUrl || pair.afterAsset.url || pair.afterAsset.thumbnailDataUrl
          : scene.blockData?.afterImageUrl;
        return {
          ...scene,
          layout: 'before-after' as StudioSceneLayout,
          blockData: {
            ...scene.blockData,
            beforeLabel: scene.blockData?.beforeLabel || 'ANTES',
            afterLabel: scene.blockData?.afterLabel || 'DEPOIS',
            ...(pair ? { beforeAssetId: pair.beforeAsset.id, afterAssetId: pair.afterAsset.id } : {}),
            ...(beforeUrl ? { beforeImageUrl: beforeUrl } : {}),
            ...(afterUrl ? { afterImageUrl: afterUrl } : {}),
            tcleNote:
              scene.blockData?.tcleNote ||
              'Imagens reais autorizadas pelo paciente (TCLE · CFO-196/2019). Resultados variam conforme avaliação clínica.',
          },
        };
      }
      return scene;
    });
    return { ...project, scenes };
  }

  if (category === 'clinica' || category === 'bastidores') {
    const preferred = realPhotos.filter(
      (a) =>
        a.category === 'clinic' ||
        a.category === 'team' ||
        a.category === 'equipment' ||
        a.category === 'care'
    );
    const pool = preferred.length > 0 ? preferred : realPhotos;
    if (pool.length > 0) {
      const relevant = selectRelevantClinicMediaForTopic(
        `${project.title} ${project.scenes[0]?.title || ''}`,
        pool,
        pool.length
      );
      const chosen =
        relevant[clinicPhotoCursorRef.idx % relevant.length] ||
        pool[clinicPhotoCursorRef.idx % pool.length];
      clinicPhotoCursorRef.idx += 1;
      const scenes = project.scenes.map((scene, idx) =>
        idx === 0
          ? {
              ...scene,
              assetId: chosen.id,
              layout:
                scene.layout === 'before-after'
                  ? ('media-focus' as StudioSceneLayout)
                  : scene.layout === 'educational'
                    ? ('media-focus' as StudioSceneLayout)
                    : scene.layout,
            }
          : scene
      );
      return { ...project, scenes };
    }
  }

  return project;
}

function buildBrandContextText(
  clinicProfile: Partial<ClinicProfile>,
  brandKit?: StudioBrandKit | null,
  referenceStyle?: StudioExtractedStyle | null
): string {
  const parts: string[] = [];
  if (clinicProfile.clinicName) parts.push(`Clínica: ${clinicProfile.clinicName}`);
  if (clinicProfile.specialty) parts.push(`Especialidade: ${clinicProfile.specialty}`);
  if (brandKit?.enabled) {
    parts.push(
      `Paleta da marca: primária ${brandKit.palette.primary}, secundária ${brandKit.palette.secondary}, fundo ${brandKit.palette.background}`
    );
    if (brandKit.photoDirection) parts.push(`Direção fotográfica: ${brandKit.photoDirection}`);
    if (brandKit.brandVoiceNotes) parts.push(`Tom de voz: ${brandKit.brandVoiceNotes}`);
  }
  if (referenceStyle) {
    parts.push(
      `Referência visual escolhida: ${referenceStyle.styleName} (${referenceStyle.styleNotes}). Paleta: fundo ${referenceStyle.palette.bgPrimary}, destaque ${referenceStyle.palette.accent}.`
    );
  }
  return parts.join('. ');
}

export interface CampaignProgressEvent {
  stage: 'planning' | 'visuals' | 'done';
  message: string;
  current?: number;
  total?: number;
}

export interface CampaignClarifyingQuestion {
  id: string;
  question: string;
  options: string[];
  helper?: string;
}

export interface CampaignClarifyingAnswer {
  question: string;
  answer: string;
}

export interface GrillMeStepResult {
  done: boolean;
  summary?: string;
  question?: CampaignClarifyingQuestion;
}

export interface GeneratedCampaignResult {
  campaignId: string;
  strategySummary: string;
  projects: StudioProject[];
  usedStyleVariant: StudioEditorialStyleVariant;
}

const FALLBACK_GRILL_ME_QUESTIONS: Array<{
  question: string;
  helper: string;
  options: string[];
}> = [
  {
    question: 'Qual tratamento ou foco principal você quer priorizar nesses posts?',
    helper: 'Isso define o ângulo central dos títulos, slides e exemplos clínicos.',
    options: [
      'Clareamento & Estética do Sorriso',
      'Implantes & Reabilitação Oral',
      'Ortodontia / Alinhadores Invisíveis',
      'Prevenção, Limpeza e Saúde Bucal',
    ],
  },
  {
    question: 'Qual perfil de paciente você quer atrair mais agora?',
    helper: 'Ajuda a calibrar o vocabulário e as dores abordadas nos ganchos.',
    options: [
      'Adultos buscando estética natural',
      'Pacientes com receio ou medo de dentista',
      'Famílias e atendimento infantil',
      'Público geral da região',
    ],
  },
  {
    question: 'Qual tom de voz representa melhor a sua clínica nesta semana?',
    helper: 'Define se a copy será mais próxima, técnica ou sofisticada.',
    options: [
      'Acolhedor e descomplicado',
      'Autoridade clínica e sofisticado',
      'Direto, prático e educativo',
      'Humanizado com bastidores da equipe',
    ],
  },
  {
    question: 'Qual chamada para ação (CTA) você prefere no final dos posts?',
    helper: 'Direciona o próximo passo do paciente após ler o conteúdo.',
    options: [
      'Agendar avaliação pelo WhatsApp',
      'Enviar dúvida no Direct',
      'Salvar o post para consultar depois',
      'Comentar uma dúvida nos comentários',
    ],
  },
];

/**
 * Antigravity `/grill-me`-style adaptive interview for `@me_pergunte`.
 * Asks ONE sharp question at a time based on every previous answer;
 * prefers converging in 3-5 turns, with no artificial hard limit if
 * important ambiguities remain. Returns `done: true` as soon as the
 * creative direction is crisp enough to generate the campaign.
 */
export async function getNextGrillMeStepWithAI({
  prompt,
  clinicProfile,
  brandKit,
  history = [],
  webInfoSummary,
}: {
  prompt: string;
  clinicProfile: Partial<ClinicProfile>;
  brandKit?: StudioBrandKit | null;
  history?: CampaignClarifyingAnswer[];
  webInfoSummary?: string;
}): Promise<GrillMeStepResult> {
  const clinicName = clinicProfile.clinicName || 'Clínica Odontológica';
  const brandContext = buildBrandContextText(clinicProfile, brandKit, null);
  const turnNumber = history.length + 1;

  const systemInstruction = `Você está executando a skill @me_pergunte (entrevista interativa estilo /grill-me) para um dentista antes de criar uma campanha de posts no Instagram.
Seu papel: conduzir uma entrevista rápida, inteligente e adaptativa — UMA pergunta por vez — resolvendo decisões criativas e ambiguidades antes da produção.

Regras rigorosas:
1. Na pergunta 1 (quando não há respostas ainda), SEMPRE faça 1 pergunta (done: false).
2. A partir da resposta 3, avalie honestamente se já tem clareza suficiente sobre foco, público, ângulo/objeção, tom e CTA.
3. Preferencialmente conclua em até 5 perguntas (3 a 5 turnos é o ideal), mas NÃO há limite rígido: se a resposta do dentista abrir uma decisão importante que ainda precisa ser definida, faça a próxima pergunta cirúrgica.
4. NUNCA repita algo já respondido pelo dentista ou já explícito no pedido inicial.
5. Quando fizer uma pergunta, forneça 3 ou 4 opções curtas, concretas e clicáveis (a primeira opção deve ser sua recomendação principal quando houver). O dentista também pode digitar resposta livre.
6. Quando já tiver clareza suficiente para criar posts excelentes, retorne done: true com um resumo curto (1-2 frases) do alinhamento fechado.

Retorne APENAS JSON válido em UM dos dois formatos:
Se ainda precisa perguntar:
{
  "done": false,
  "question": "Pergunta direta e específica em português?",
  "helper": "Por que essa decisão importa para os posts (máx 90 chars)",
  "options": ["Opção recomendada", "Opção 2", "Opção 3", "Opção 4"]
}
Se já está 100% alinhado para gerar os posts:
{
  "done": true,
  "summary": "Resumo objetivo do direcionamento confirmado em 1-2 frases."
}`;

  const historyBlock =
    history.length > 0
      ? `\nEntrevista até agora (${history.length} ${history.length === 1 ? 'resposta' : 'respostas'}):\n${history
          .map((h, i) => `P${i + 1}: ${h.question}\nR${i + 1}: ${h.answer}`)
          .join('\n\n')}`
      : '\nEntrevista iniciando agora (nenhuma resposta ainda — faça a pergunta #1 mais decisiva).';

  const webBlock = webInfoSummary?.trim()
    ? `\nContexto da pesquisa web (@web_info):\n${webInfoSummary.trim().slice(0, 650)}`
    : '';

  const userPrompt = `Pedido inicial do dentista: "${prompt.trim()}"
Clínica: ${clinicName}
${brandContext}${webBlock}${historyBlock}

Turno atual: Pergunta #${turnNumber} (preferencialmente conclua em até 5 perguntas se já estiver alinhado; sem limite rígido caso ainda haja ponto decisivo em aberto).`;

  try {
    const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);
    let fullResponse = '';
    const stream = generateContentRouterStream(
      providersPriority,
      apiKeys,
      [{ role: 'user', parts: [{ text: userPrompt }] }],
      systemInstruction,
      undefined,
      { temperature: 0.55 }
    );
    for await (const chunk of stream) {
      if (chunk.text) fullResponse += chunk.text;
    }

    const parsed = parseStudioJsonPayload<any>(fullResponse);
    if (parsed && parsed.done === true && history.length > 0) {
      return {
        done: true,
        summary:
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim().slice(0, 260)
            : 'Direcionamento alinhado! Iniciando a criação dos posts sob medida.',
      };
    }

    const qText =
      typeof parsed?.question === 'string' ? parsed.question.trim() : '';
    if (qText) {
      const options = Array.isArray(parsed?.options)
        ? parsed.options
            .filter((o: unknown): o is string => typeof o === 'string' && o.trim().length > 0)
            .map((o: string) => o.trim().slice(0, 72))
            .slice(0, 4)
        : [];
      return {
        done: false,
        question: {
          id: createStudioId(`grill${turnNumber}`),
          question: qText.slice(0, 200),
          options:
            options.length >= 2
              ? options
              : FALLBACK_GRILL_ME_QUESTIONS[
                  Math.min(history.length, FALLBACK_GRILL_ME_QUESTIONS.length - 1)
                ].options,
          ...(typeof parsed?.helper === 'string' && parsed.helper.trim()
            ? { helper: parsed.helper.trim().slice(0, 110) }
            : {}),
        },
      };
    }
  } catch (err) {
    console.warn('[studioCampaignPlanner] Grill-me step fallback:', err);
  }

  // Deterministic fallback if model response fails
  if (history.length >= FALLBACK_GRILL_ME_QUESTIONS.length) {
    return {
      done: true,
      summary: 'Alinhamento concluído! Criando os posts com suas preferências.',
    };
  }
  const fb = FALLBACK_GRILL_ME_QUESTIONS[history.length];
  return {
    done: false,
    question: {
      id: createStudioId(`grill${turnNumber}`),
      question: fb.question,
      helper: fb.helper,
      options: fb.options,
    },
  };
}

/**
 * Generates a cohesive batch of 1..12 posts from a single natural-language prompt:
 * - Parses count & category mix (e.g. "5 posts: 2 educativos, 2 antes e depois, 1 clínica")
 * - Suggests strategic posting order, dates, peak times, and rationale
 * - Pairs real clinic & Before/After photos (CFO-196/2019 safe)
 * - Optionally creates editorial artwork via Nano Banana 3/2.1 for educational covers
 * - Supports @me_pergunte answers, @web_info grounding, and @web_image photos
 */
export async function generateWeeklyCampaignWithAI({
  prompt,
  explicitCount,
  clinicProfile,
  brandKit,
  referenceStyle,
  referenceImageDataUrl,
  availableAssets,
  generateAiVisuals = true,
  preferredVariant,
  startDateIso,
  clarifyingAnswers,
  webInfoSummary,
  webImageUrls,
  onProgress,
}: {
  prompt: string;
  explicitCount?: number | null;
  clinicProfile: Partial<ClinicProfile>;
  brandKit?: StudioBrandKit | null;
  referenceStyle?: StudioExtractedStyle | null;
  referenceImageDataUrl?: string | null;
  availableAssets: StudioMediaAsset[];
  generateAiVisuals?: boolean;
  preferredVariant?: StudioEditorialStyleVariant;
  startDateIso?: string;
  clarifyingAnswers?: CampaignClarifyingAnswer[];
  webInfoSummary?: string;
  webImageUrls?: string[];
  onProgress?: (event: CampaignProgressEvent) => void;
}): Promise<GeneratedCampaignResult> {
  const hint = parseCampaignRequestHint(prompt, explicitCount);
  const slots = buildStrategicScheduleSlots(
    hint.totalPosts,
    hint.orderedCategories,
    startDateIso
  );
  const beforeAfterPairs = pairBeforeAfterMedia(availableAssets);
  const realClinicPhotos = availableAssets.filter(
    (a) =>
      a.kind === 'image' &&
      !a.aiGenerated &&
      a.category !== 'before_after' &&
      (a.source !== 'library' || a.autoUseInAI !== false)
  );

  onProgress?.({
    stage: 'planning',
    message: `Planejando estratégia editorial de ${hint.totalPosts} ${hint.totalPosts === 1 ? 'post' : 'posts'}...`,
  });

  const clinicName = clinicProfile.clinicName || 'Clínica Odontológica';
  const brandContext = buildBrandContextText(clinicProfile, brandKit, referenceStyle);

  const slotBrief = hint.orderedCategories
    .map((cat, idx) => {
      const slot = slots[idx];
      return `Post #${idx + 1} (${slot.dayLabel} ${slot.date} às ${slot.time}): categoria="${cat}" (${POST_CATEGORY_META[cat].label})`;
    })
    .join('\n');

  const pairsSummary =
    beforeAfterPairs.length > 0
      ? `Casos reais de Antes e Depois disponíveis na biblioteca: ${beforeAfterPairs
          .map((p, i) => `Caso ${i + 1}: "${p.label}"`)
          .join('; ')}.`
      : 'Nenhum par de fotos Antes e Depois cadastrado ainda (monte a estrutura completa do post deixando os espaços prontos para as fotos reais).';

  const clinicPhotosSummary =
    realClinicPhotos.length > 0
      ? `Fotos reais da clínica disponíveis: ${realClinicPhotos
          .slice(0, 6)
          .map((p) => `"${p.name}"`)
          .join(', ')}.`
      : 'Sem fotos da clínica cadastradas ainda.';

  const systemInstruction = `Você é Diretor de Criação e Estrategista de Instagram para clínicas odontológicas brasileiras de alto padrão.
REGRAS ÉTICAS OBRIGATÓRIAS (CFO-118/2012 e CFO-196/2019):
- PROIBIDO incluir preços, descontos, promoções, sorteios, brindes, "sem dor", "indolor" ou promessas de resultado garantido.
- Antes e Depois clínico É PERMITIDO pela CFO-196/2019 usando fotos reais autorizadas com TCLE e identificação do dentista/CRO (sem sensacionalismo).
- Textos curtos, escaneáveis, elegantes e persuasivos em português do Brasil (sem clichês robóticos).

Retorne APENAS JSON válido neste formato exato:
{
  "strategySummary": "Explicação curta (1-2 frases) da ordem estratégica da semana.",
  "editorialStyleVariant": "magazine | minimal-card | bold-editorial | organic-curves",
  "posts": [
    {
      "order": 1,
      "category": "educativo | antes_depois | clinica | bastidores | institucional",
      "format": "carousel | post | story",
      "title": "Título curto do post (máx 60 chars)",
      "rationale": "Por que postar neste dia/horário e nesta ordem (máx 110 chars)",
      "scheduledDate": "YYYY-MM-DD",
      "scheduledTime": "HH:MM",
      "instagramCaption": "Legenda envolvente pronta para publicar, com quebra de linha, convite ético para avaliação e menção ao CRO.",
      "hashtags": ["#odontologia", "#saudebucal"],
      "scenes": [
        {
          "layout": "hook | split | educational | checklist | myth-truth | metric-stat | before-after | media-focus | quote | ig-question | cta-profile",
          "badgeText": "TAG CURTA",
          "title": "Headline de impacto (máx 58 chars)",
          "subtitle": "Texto complementar objetivo (máx 135 chars)",
          "aiImagePrompt": "Prompt visual editorial limpo em inglês/português SEM TEXTO para o fundo/ilustração (apenas para slides educativos ou capas sem foto real)",
          "blockData": {
            "checklistItems": ["Item 1", "Item 2", "Item 3"],
            "myth": "...",
            "truth": "...",
            "statValue": "6 meses",
            "statLabel": "...",
            "ctaLabel": "Agendar avaliação"
          }
        }
      ]
    }
  ]
}

Diretrizes de qualidade visual:
- Para posts "educativo": crie carrosséis de 3 a 4 slides ricos (Slide 1: hook ou split com aiImagePrompt limpo; Slide 2: myth-truth, checklist ou metric-stat; Slide 3: educational ou checklist; Slide final: cta-profile).
- Para posts "antes_depois": crie 1 ou 2 slides (Slide 1: layout "before-after" com título elegante sobre o procedimento; opcional Slide 2: cta-profile convidando para avaliação). NÃO invente aiImagePrompt para slide before-after (usará fotos reais!).
- Para posts "clinica" ou "bastidores": crie 1 ou 2 slides (Slide 1: layout "media-focus" destacando acolhimento/tecnologia/equipe; opcional Slide 2: cta-profile).
- Retorne EXATAMENTE ${hint.totalPosts} posts no array "posts", respeitando rigorosamente a ordem e categorias solicitadas.`;

  const alignmentSection =
    clarifyingAnswers && clarifyingAnswers.length > 0
      ? `\n\nDirecionamento confirmado pelo dentista (@me_pergunte):\n${clarifyingAnswers
          .map((item) => `- ${item.question}: ${item.answer}`)
          .join('\n')}`
      : '';

  const webInfoSection = webInfoSummary?.trim()
    ? `\n\nInformações atualizadas pesquisadas na web (@web_info — use dados e referências reais com linguagem ética e acessível):\n${webInfoSummary.trim().slice(0, 1500)}`
    : '';

  const userPrompt = `Pedido do dentista: "${prompt.trim()}"
${brandContext}
Dentista responsável: ${clinicProfile.dentistName || 'Equipe Clínica'} ${clinicProfile.cro ? `(${clinicProfile.cro})` : ''}
Telefone/WhatsApp: ${clinicProfile.phone || 'sob consulta'}
${pairsSummary}
${clinicPhotosSummary}${alignmentSection}${webInfoSection}

Ordem e slots planejados (${hint.totalPosts} posts):
${slotBrief}`;

  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);
  let fullResponse = '';
  const stream = generateContentRouterStream(
    providersPriority,
    apiKeys,
    [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    systemInstruction,
    undefined,
    { temperature: 0.72 }
  );

  for await (const chunk of stream) {
    if (chunk.text) fullResponse += chunk.text;
  }

  let parsed: any = null;
  try {
    parsed = parseStudioJsonPayload<any>(fullResponse);
  } catch (err) {
    console.warn('[studioCampaignPlanner] AI JSON parse fallback:', err);
  }

  const campaignId = createStudioId('camp');
  const rawPosts: any[] = Array.isArray(parsed?.posts) ? parsed.posts : [];
  const chosenVariant: StudioEditorialStyleVariant =
    preferredVariant ||
    (['magazine', 'minimal-card', 'bold-editorial', 'organic-curves'].includes(
      parsed?.editorialStyleVariant
    )
      ? parsed.editorialStyleVariant
      : brandKit?.surfaceStyle === 'organic'
        ? 'organic-curves'
        : brandKit?.surfaceStyle === 'sharp'
          ? 'bold-editorial'
          : brandKit?.surfaceStyle === 'framed'
            ? 'minimal-card'
            : 'magazine');

  const pairCursorRef = { idx: 0 };
  const clinicPhotoCursorRef = { idx: 0 };

  const baseTheme: StudioVisualTheme = brandKit?.enabled
    ? brandKit.palette.isDark
      ? 'clinical-dark'
      : 'editorial-warm'
    : 'editorial-warm';

  const builtProjects: StudioProject[] = [];

  for (let i = 0; i < hint.totalPosts; i++) {
    const item = rawPosts[i] || {};
    const expectedCategory = hint.orderedCategories[i] || 'educativo';
    const rawCat = String(item?.category || '').trim() as StudioPostCategory;
    const category: StudioPostCategory = POST_CATEGORY_META[rawCat]
      ? rawCat
      : expectedCategory;
    const slot = slots[i];

    const rawFormat = String(item?.format || '').trim() as StudioFormat;
    const format: StudioFormat =
      rawFormat === 'carousel' || rawFormat === 'post' || rawFormat === 'story' || rawFormat === 'reels'
        ? rawFormat
        : POST_CATEGORY_META[category].defaultFormat;

    const fallbackTitle = `${POST_CATEGORY_META[category].shortLabel} #${i + 1}`;
    const title =
      typeof item?.title === 'string' && item.title.trim()
        ? item.title.trim().slice(0, 90)
        : fallbackTitle;

    const scenes = normalizeAiScenes(item?.scenes, category, title, clinicName);
    const effectiveFormat: StudioFormat =
      scenes.length > 1 && format === 'post' ? 'carousel' : format;

    const baseProject = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);

    const hashtags: string[] = Array.isArray(item?.hashtags)
      ? item.hashtags
          .filter((h: unknown): h is string => typeof h === 'string' && h.trim().length > 1)
          .map((h: string) => (h.trim().startsWith('#') ? h.trim() : `#${h.trim()}`))
          .slice(0, 8)
      : ['#odontologia', '#saudebucal', '#sorriso'];

    let project: StudioProject = {
      ...baseProject,
      id: createStudioId('proj'),
      mode: 'composition',
      title,
      format: effectiveFormat,
      theme: baseTheme,
      customStyle: referenceStyle
        ? referenceStyle
        : brandKit?.enabled
          ? brandKitToCustomStyle(brandKit, clinicName)
          : baseProject.customStyle,
      editorialStyleVariant: chosenVariant,
      campaignId,
      campaignOrder: i + 1,
      campaignRationale:
        typeof item?.rationale === 'string' && item.rationale.trim()
          ? item.rationale.trim().slice(0, 220)
          : `Publicação estratégica de ${POST_CATEGORY_META[category].shortLabel.toLowerCase()} para manter constância no feed.`,
      postCategory: category,
      scheduledDate:
        typeof item?.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.scheduledDate)
          ? item.scheduledDate
          : slot.date,
      scheduledTime:
        typeof item?.scheduledTime === 'string' && /^\d{2}:\d{2}$/.test(item.scheduledTime)
          ? item.scheduledTime
          : slot.time,
      publishStatus: 'draft',
      autoPublish: true,
      scenes,
      instagramCaption:
        typeof item?.instagramCaption === 'string' && item.instagramCaption.trim()
          ? item.instagramCaption.trim().slice(0, 1800)
          : `${title}\n\nAgende sua avaliação personalizada na ${clinicName}.${clinicProfile.cro ? `\n${clinicProfile.cro}` : ''}`,
      hashtags,
      promptHistory: [
        {
          id: createStudioId('msg'),
          role: 'user',
          text: prompt.trim(),
          timestamp: new Date().toISOString(),
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (brandKit?.enabled && !referenceStyle) {
      project = applyBrandKitToProject(project, brandKit, clinicName);
    }

    project = attachRealMediaToProject(
      project,
      category,
      availableAssets,
      beforeAfterPairs,
      pairCursorRef,
      clinicPhotoCursorRef
    );

    builtProjects.push(project);
  }

  // Apply imported @web_image photos to non-Before/After posts when requested
  const cleanWebImages = (webImageUrls || []).filter(
    (u): u is string => typeof u === 'string' && u.trim().length > 0
  );
  if (cleanWebImages.length > 0) {
    let webImgCursor = 0;
    for (let idx = 0; idx < builtProjects.length && webImgCursor < cleanWebImages.length; idx++) {
      const proj = builtProjects[idx];
      if (proj.postCategory === 'antes_depois') continue;
      if (proj.scenes[0]?.assetId || proj.scenes[0]?.generatedImageUrl) continue;
      const chosenUrl = cleanWebImages[webImgCursor++];
      const updatedScenes = proj.scenes.map((sc, sIdx) =>
        sIdx === 0
          ? {
              ...sc,
              generatedImageUrl: chosenUrl,
              layout:
                sc.layout === 'educational'
                  ? ('split' as StudioSceneLayout)
                  : sc.layout,
            }
          : sc
      );
      builtProjects[idx] = { ...proj, scenes: updatedScenes };
    }
  }

  // Generate Nano Banana 3/2.1 editorial cover art for educational/institutional posts
  if (generateAiVisuals) {
    const visualTargets = builtProjects
      .map((proj, idx) => ({ proj, idx }))
      .filter(
        ({ proj }) =>
          proj.postCategory !== 'antes_depois' &&
          !proj.scenes[0]?.assetId &&
          !proj.scenes[0]?.generatedImageUrl
      )
      .slice(0, 6); // Keep batch fast & predictable

    for (let v = 0; v < visualTargets.length; v++) {
      const { proj, idx } = visualTargets[v];
      onProgress?.({
        stage: 'visuals',
        message: `Gerando arte editorial com IA (${v + 1}/${visualTargets.length}): ${proj.title}...`,
        current: v + 1,
        total: visualTargets.length,
      });

      const coverScene = proj.scenes[0];
      const visualPrompt =
        coverScene?.aiImagePrompt?.trim() ||
        `Fotografia editorial odontológica moderna e acolhedora representando "${proj.title}", iluminação suave natural, estética clean de revista de saúde, espaço negativo elegante`;

      try {
        const aspectRatio =
          proj.format === 'story' || proj.format === 'reels' ? '9:16' : '3:4';
        const imgRes = await generateStudioImageWithAI({
          prompt: visualPrompt,
          aspectRatio,
          referenceImageUrls: referenceImageDataUrl ? [referenceImageDataUrl] : undefined,
          brandContext,
          clinicProfile,
        });
        if (imgRes.url) {
          const updatedScenes = proj.scenes.map((sc, sIdx) =>
            sIdx === 0
              ? {
                  ...sc,
                  generatedImageUrl: imgRes.url,
                  layout:
                    sc.layout === 'educational'
                      ? ('split' as StudioSceneLayout)
                      : sc.layout,
                }
              : sc
          );
          builtProjects[idx] = { ...proj, scenes: updatedScenes };
        }
      } catch (imgErr) {
        // Non-fatal: the modern editorial Canvas engine still renders a polished typographic card!
        console.warn('[studioCampaignPlanner] Optional cover image skipped:', imgErr);
      }
    }
  }

  onProgress?.({
    stage: 'done',
    message: `${builtProjects.length} ${builtProjects.length === 1 ? 'post pronto' : 'posts prontos'} para revisão e agendamento.`,
  });

  return {
    campaignId,
    strategySummary:
      typeof parsed?.strategySummary === 'string' && parsed.strategySummary.trim()
        ? parsed.strategySummary.trim()
        : `Sequência de ${builtProjects.length} posts intercalando autoridade clínica, casos reais e apresentação da clínica nos melhores horários da semana.`,
    projects: builtProjects,
    usedStyleVariant: chosenVariant,
  };
}

/**
 * Regenerates a single post (inside a batch OR already saved in the Calendar)
 * with an optional adjustment instruction, without touching any other post.
 */
export async function regenerateSinglePostWithAI({
  existingProject,
  instruction,
  clinicProfile,
  brandKit,
  referenceStyle,
  availableAssets,
  regenerateVisual = true,
}: {
  existingProject: StudioProject;
  instruction?: string;
  clinicProfile: Partial<ClinicProfile>;
  brandKit?: StudioBrandKit | null;
  referenceStyle?: StudioExtractedStyle | null;
  availableAssets: StudioMediaAsset[];
  regenerateVisual?: boolean;
}): Promise<StudioProject> {
  const category = existingProject.postCategory || 'educativo';
  const tweak = instruction?.trim()
    ? `Instrução específica do dentista para recriar este post: "${instruction.trim()}".`
    : 'Crie uma nova abordagem criativa diferente, com gancho mais forte e copy renovada sobre o mesmo objetivo.';

  const prompt = `Crie 1 post da categoria ${POST_CATEGORY_META[category].shortLabel} renovando o tema "${existingProject.title}". ${tweak}`;

  const result = await generateWeeklyCampaignWithAI({
    prompt,
    explicitCount: 1,
    clinicProfile,
    brandKit,
    referenceStyle: referenceStyle || existingProject.customStyle,
    availableAssets,
    generateAiVisuals: regenerateVisual && category !== 'antes_depois',
    preferredVariant: existingProject.editorialStyleVariant,
    startDateIso: existingProject.scheduledDate || undefined,
  });

  const fresh = result.projects[0];
  if (!fresh) return existingProject;

  // Preserve original identity, calendar slot, and Before/After photos if already attached
  const existingFirstBlock = existingProject.scenes[0]?.blockData;
  const mergedScenes = fresh.scenes.map((sc, idx) => {
    if (
      idx === 0 &&
      category === 'antes_depois' &&
      (existingFirstBlock?.beforeImageUrl || existingFirstBlock?.afterImageUrl)
    ) {
      return {
        ...sc,
        layout: 'before-after' as StudioSceneLayout,
        blockData: {
          ...sc.blockData,
          beforeImageUrl: existingFirstBlock.beforeImageUrl,
          afterImageUrl: existingFirstBlock.afterImageUrl,
          beforeAssetId: existingFirstBlock.beforeAssetId,
          afterAssetId: existingFirstBlock.afterAssetId,
          beforeLabel: existingFirstBlock.beforeLabel || sc.blockData?.beforeLabel || 'ANTES',
          afterLabel: existingFirstBlock.afterLabel || sc.blockData?.afterLabel || 'DEPOIS',
        },
      };
    }
    return sc;
  });

  return {
    ...fresh,
    id: existingProject.id,
    campaignId: existingProject.campaignId,
    campaignOrder: existingProject.campaignOrder,
    scheduledDate: existingProject.scheduledDate,
    scheduledTime: existingProject.scheduledTime,
    publishStatus: existingProject.publishStatus || 'draft',
    autoPublish: existingProject.autoPublish,
    postCategory: category,
    scenes: mergedScenes,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Regenerates only the AI editorial background/illustration of a specific slide via Nano Banana 3/2.1.
 */
export async function regenerateSingleSlideImageWithAI({
  project,
  sceneIndex = 0,
  customPrompt,
  clinicProfile,
  brandKit,
  referenceImageDataUrl,
}: {
  project: StudioProject;
  sceneIndex?: number;
  customPrompt?: string;
  clinicProfile: Partial<ClinicProfile>;
  brandKit?: StudioBrandKit | null;
  referenceImageDataUrl?: string | null;
}): Promise<StudioProject> {
  const scene = project.scenes[sceneIndex];
  if (!scene) return project;

  const brandContext = buildBrandContextText(clinicProfile, brandKit, project.customStyle);
  const prompt =
    customPrompt?.trim() ||
    scene.aiImagePrompt?.trim() ||
    `Fotografia editorial odontológica contemporânea ilustrando "${scene.title}", luz natural suave, paleta harmoniosa, composição limpa com área livre para tipografia`;

  const aspectRatio =
    project.format === 'story' || project.format === 'reels' ? '9:16' : '3:4';

  const img = await generateStudioImageWithAI({
    prompt,
    aspectRatio,
    referenceImageUrls: referenceImageDataUrl ? [referenceImageDataUrl] : undefined,
    brandContext,
    clinicProfile,
  });

  const nextScenes = project.scenes.map((sc, idx) =>
    idx === sceneIndex
      ? {
          ...sc,
          generatedImageUrl: img.url,
          aiImagePrompt: prompt.slice(0, 280),
        }
      : sc
  );

  return {
    ...project,
    scenes: nextScenes,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Extracts a cohesive visual identity (measured pixel palette + editorial layout variant
 * + typography) from an uploaded visual reference image.
 */
export async function extractStyleFromReferenceImageWithAI({
  imageDataUrl,
  fileName,
}: {
  imageDataUrl: string;
  fileName?: string;
}): Promise<{
  style: StudioExtractedStyle;
  variant: StudioEditorialStyleVariant;
}> {
  const measuredPalette = await extractMeasuredPaletteFromDataUrl(imageDataUrl).catch(
    () => null
  );

  const fallbackPalette = measuredPalette || {
    bgPrimary: STUDIO_THEMES['editorial-warm'].bgPrimary,
    bgSecondary: STUDIO_THEMES['editorial-warm'].bgSecondary,
    textPrimary: STUDIO_THEMES['editorial-warm'].textPrimary,
    textSecondary: STUDIO_THEMES['editorial-warm'].textSecondary,
    accent: STUDIO_THEMES['editorial-warm'].accent,
    accentText: STUDIO_THEMES['editorial-warm'].accentText,
    isDark: false,
  };

  let aiStyle: any = null;
  try {
    const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    const parts: any[] = [
      {
        text: `Analise esta imagem de referência visual para posts odontológicos.
Retorne APENAS JSON válido:
{
  "styleName": "Nome curto do estilo (2-4 palavras)",
  "styleNotes": "Resumo da atmosfera visual (1 frase)",
  "typographyNotes": "Estilo tipográfico observado",
  "imageStyle": "Direção fotográfica / cores",
  "fontStyle": "modern-sans | editorial-serif | bold-condensed",
  "bodyFont": "inter | outfit | serif",
  "surfaceStyle": "editorial-clean | framed | sharp | organic",
  "editorialStyleVariant": "magazine | minimal-card | bold-editorial | organic-curves"
}`,
      },
    ];
    if (match) {
      parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    }

    const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);
    let raw = '';
    const stream = generateContentRouterStream(
      providersPriority,
      apiKeys,
      [{ role: 'user', parts }],
      undefined,
      undefined,
      { temperature: 0.3 }
    );
    for await (const chunk of stream) {
      if (chunk.text) raw += chunk.text;
    }
    aiStyle = parseStudioJsonPayload<any>(raw);
  } catch (err) {
    console.warn('[extractStyleFromReferenceImageWithAI] Falling back to pixel analysis:', err);
  }

  const variant: StudioEditorialStyleVariant = [
    'magazine',
    'minimal-card',
    'bold-editorial',
    'organic-curves',
  ].includes(aiStyle?.editorialStyleVariant)
    ? aiStyle.editorialStyleVariant
    : aiStyle?.surfaceStyle === 'organic'
      ? 'organic-curves'
      : aiStyle?.surfaceStyle === 'sharp'
        ? 'bold-editorial'
        : aiStyle?.surfaceStyle === 'framed'
          ? 'minimal-card'
          : 'magazine';

  const style: StudioExtractedStyle = {
    sourceUrl: 'local-visual-reference',
    platform: 'Referência Visual',
    referenceTitle: fileName || 'Referência Visual da Clínica',
    thumbnailDataUrl: imageDataUrl,
    styleName:
      typeof aiStyle?.styleName === 'string' && aiStyle.styleName.trim()
        ? aiStyle.styleName.trim().slice(0, 50)
        : 'Estilo Editorial Personalizado',
    styleNotes:
      typeof aiStyle?.styleNotes === 'string' && aiStyle.styleNotes.trim()
        ? aiStyle.styleNotes.trim().slice(0, 180)
        : 'Paleta e ritmo visual extraídos da referência enviada.',
    typographyNotes:
      typeof aiStyle?.typographyNotes === 'string' && aiStyle.typographyNotes.trim()
        ? aiStyle.typographyNotes.trim().slice(0, 140)
        : 'Tipografia moderna de alta legibilidade',
    imageStyle:
      typeof aiStyle?.imageStyle === 'string' && aiStyle.imageStyle.trim()
        ? aiStyle.imageStyle.trim().slice(0, 140)
        : 'Fotografia natural limpa com contraste editorial',
    palette: fallbackPalette,
    recommendedLayout: 'hook',
    recommendedAnimation: 'fade-up',
    recommendedTransition: 'fade',
    recommendedPaceSec: 4,
    fontStyle:
      aiStyle?.fontStyle === 'editorial-serif' || aiStyle?.fontStyle === 'bold-condensed'
        ? aiStyle.fontStyle
        : 'modern-sans',
    bodyFont:
      aiStyle?.bodyFont === 'outfit' || aiStyle?.bodyFont === 'serif'
        ? aiStyle.bodyFont
        : 'inter',
    surfaceStyle:
      aiStyle?.surfaceStyle === 'framed' ||
      aiStyle?.surfaceStyle === 'sharp' ||
      aiStyle?.surfaceStyle === 'organic'
        ? aiStyle.surfaceStyle
        : 'editorial-clean',
    paletteSource: measuredPalette ? 'measured' : 'ai',
  };

  return {
    style,
    variant: variant || resolveEditorialStyleVariant({ customStyle: style, theme: 'editorial-warm' }),
  };
}

/**
 * Renders every slide of a StudioProject into HD PNGs and uploads them to public HTTPS Blob URLs
 * so scheduled auto-posting on Instagram has ready-to-publish media URLs.
 */
export async function exportProjectSlidesToBlobUrls({
  project,
  clinicProfile,
  availableAssets,
  logoImage,
}: {
  project: StudioProject;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>;
  availableAssets: StudioMediaAsset[];
  logoImage?: HTMLImageElement | null;
}): Promise<string[]> {
  const mediaMap = await loadProjectMediaMap(project, availableAssets);
  const uploadedUrls: string[] = [];

  for (let i = 0; i < project.scenes.length; i++) {
    const { blob, fileName } = await exportSceneAsPng(
      project,
      i,
      clinicProfile,
      mediaMap,
      logoImage,
      { skipDownload: true }
    );
    const uploaded = await uploadFileToStudioBlob(blob, fileName, 'exports');
    if (uploaded.storage === 'blob' && uploaded.url.startsWith('https://')) {
      uploadedUrls.push(uploaded.url);
    }
  }

  return uploadedUrls;
}
