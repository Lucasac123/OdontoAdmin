import { auth } from '../firebase';
import { ClinicProfile } from '../hooks/useClinicProfile';
import {
  ReferenceLinkMetadata,
  StudioBrandKit,
  StudioExtractedStyle,
  StudioFormat,
  StudioMediaAsset,
  StudioProject,
  StudioTemplateTone,
} from '../types/marketingStudio';
import { generateContentRouterStream } from './aiRouter';
import { getApiUrl } from './gemini';
import { buildInventoryAiRouterConfig } from './inventoryAiService';
import { generateStudioImageWithAI } from './studioAiMediaService';
import {
  applyBrandKitToProject,
  brandKitToCustomStyle,
  clampNumber,
  computeContrastTextColor,
  createProjectFromPreset,
  createStudioId,
  extractMeasuredPaletteFromDataUrl,
  getFormatConfig,
  parseExtractedStyleFromAI,
  parseStudioJsonPayload,
  parseStudioProjectFromAI,
  sanitizeHexColor,
  sanitizeStudioBrandKit,
  STUDIO_BODY_FONT_OPTIONS,
  STUDIO_FONT_PAIRINGS,
  STUDIO_HEADING_FONT_OPTIONS,
  STUDIO_PRESET_TEMPLATES,
  STUDIO_SURFACE_STYLES,
  STUDIO_TEMPLATE_TONES,
  STUDIO_THEMES,
} from '../utils/marketingStudioUtils';
import {
  ensureClinicMediaIntegratedInProject,
  getStudioMediaCategoryLabel,
  MAX_STUDIO_MEDIA_DATA_URL_LENGTH,
  selectRelevantClinicMediaForTopic,
} from '../utils/studioMediaUtils';

/**
 * Reads an uploaded image or video file, measures dimensions/duration,
 * and captures a compact JPEG thumbnail (<= 480px) so multimodal AI can inspect it.
 */
export async function extractMediaAssetFromFile(
  file: File
): Promise<StudioMediaAsset> {
  const isVideo = file.type.startsWith('video/');
  const isImage = file.type.startsWith('image/');

  if (!isVideo && !isImage) {
    throw new Error('Envie apenas arquivos de imagem (JPG, PNG, WebP) ou vídeo (MP4, WebM, MOV).');
  }

  const url = URL.createObjectURL(file);
  const id = createStudioId(isVideo ? 'vid' : 'img');

  if (isImage) {
    const { width, height, thumbnailDataUrl } = await new Promise<{
      width: number;
      height: number;
      thumbnailDataUrl?: string;
    }>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxW = 480;
        const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        let thumb: string | undefined;
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          thumb = canvas.toDataURL('image/jpeg', 0.72);
        }
        resolve({
          width: img.naturalWidth,
          height: img.naturalHeight,
          thumbnailDataUrl: thumb,
        });
      };
      img.onerror = () => resolve({ width: 1080, height: 1080 });
      img.src = url;
    });

    return {
      id,
      name: file.name,
      kind: 'image',
      url,
      thumbnailDataUrl,
      mimeType: file.type || 'image/jpeg',
      width,
      height,
    };
  }

  // Video asset: inspect duration, resolution, and grab representative frame
  const videoMeta = await new Promise<{
    width: number;
    height: number;
    durationSec: number;
    thumbnailDataUrl?: string;
  }>((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    const finishFallback = () =>
      resolve({
        width: video.videoWidth || 1080,
        height: video.videoHeight || 1920,
        durationSec:
          Number.isFinite(video.duration) && video.duration > 0
            ? Number(video.duration.toFixed(1))
            : 8,
      });

    const timeout = setTimeout(finishFallback, 4000);

    video.onloadeddata = () => {
      const seekPoint = Math.min(1, (video.duration || 2) * 0.2);
      const captureFrame = () => {
        clearTimeout(timeout);
        const maxW = 420;
        const vw = video.videoWidth || 1080;
        const vh = video.videoHeight || 1920;
        const scale = vw > maxW ? maxW / vw : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vw * scale));
        canvas.height = Math.max(1, Math.round(vh * scale));
        const ctx = canvas.getContext('2d');
        let thumb: string | undefined;
        if (ctx) {
          try {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            thumb = canvas.toDataURL('image/jpeg', 0.68);
          } catch {
            // Ignore canvas capture error
          }
        }
        resolve({
          width: vw,
          height: vh,
          durationSec:
            Number.isFinite(video.duration) && video.duration > 0
              ? Number(video.duration.toFixed(1))
              : 8,
          thumbnailDataUrl: thumb,
        });
      };

      if (seekPoint > 0.1) {
        video.onseeked = captureFrame;
        try {
          video.currentTime = seekPoint;
        } catch {
          captureFrame();
        }
      } else {
        captureFrame();
      }
    };

    video.onerror = () => {
      clearTimeout(timeout);
      finishFallback();
    };

    video.src = url;
  });

  return {
    id,
    name: file.name,
    kind: 'video',
    url,
    thumbnailDataUrl: videoMeta.thumbnailDataUrl,
    mimeType: file.type || 'video/mp4',
    durationSec: videoMeta.durationSec,
    width: videoMeta.width,
    height: videoMeta.height,
  };
}

/**
 * Resizes an uploaded clinic logo into a compact PNG/WebP data URL (<= 320px)
 * preserving transparency so it persists cleanly in Firestore and renders crisply on canvas.
 */
export async function compressLogoImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Envie um arquivo de imagem (PNG, WebP ou JPG) para o logotipo.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 320;
        const largest = Math.max(img.naturalWidth || 1, img.naturalHeight || 1);
        const scale = largest > maxSide ? maxSide / largest : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.naturalWidth || maxSide) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || maxSide) * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Não foi possível processar o logotipo.'));
          return;
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let output = canvas.toDataURL('image/png');
        if (output.length > 170_000) {
          output = canvas.toDataURL('image/webp', 0.85);
        }
        if (output.length > 170_000) {
          output = canvas.toDataURL('image/jpeg', 0.82);
        }
        resolve(output);
      };
      img.onerror = () => reject(new Error('Não foi possível ler a imagem do logotipo.'));
      img.src = objectUrl;
    });
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Compresses an uploaded real clinic photo into a crisp JPEG (<= 960px, < 440KB)
 * plus a lightweight thumbnail (<= 360px) for Firestore persistence, Canvas 2D rendering,
 * and multimodal AI inspection.
 */
export async function compressClinicMediaImageFile(file: File): Promise<{
  dataUrl: string;
  thumbnailDataUrl: string;
  width: number;
  height: number;
  mimeType: string;
}> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Envie apenas fotos (JPG, PNG ou WebP) para a biblioteca da clínica.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const naturalW = img.naturalWidth || 960;
        const naturalH = img.naturalHeight || 720;

        const renderResized = (maxSide: number, quality: number) => {
          const largest = Math.max(naturalW, naturalH);
          const scale = largest > maxSide ? maxSide / largest : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(naturalW * scale));
          canvas.height = Math.max(1, Math.round(naturalH * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('Não foi possível processar a foto da clínica.');
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return {
            url: canvas.toDataURL('image/jpeg', quality),
            width: canvas.width,
            height: canvas.height,
          };
        };

        try {
          let main = renderResized(960, 0.8);
          if (main.url.length > MAX_STUDIO_MEDIA_DATA_URL_LENGTH) {
            main = renderResized(800, 0.72);
          }
          if (main.url.length > MAX_STUDIO_MEDIA_DATA_URL_LENGTH) {
            main = renderResized(680, 0.65);
          }
          const thumb = renderResized(360, 0.7);
          resolve({
            dataUrl: main.url,
            thumbnailDataUrl: thumb.url,
            width: main.width,
            height: main.height,
            mimeType: 'image/jpeg',
          });
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () =>
        reject(new Error('Não foi possível ler a imagem enviada. Tente JPG, PNG ou WebP.'));
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function formatStudioAiError(err: any): string {
  if (err?.name === 'AbortError' || err?.code === 'ABORTED') {
    return 'Geração cancelada.';
  }
  const msg = String(err?.message || err || '').trim();
  const lower = msg.toLowerCase();
  const code = String(err?.code || '').toUpperCase();
  const status = Number(err?.status || 0);

  if (code === 'OFFLINE' || lower.includes('offline')) {
    return 'Você está offline. Conecte-se à internet para gerar conteúdo com IA.';
  }
  if (
    status === 429 ||
    code === 'RATE_LIMIT' ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('resource_exhausted')
  ) {
    return 'Limite de requisições da IA atingido no momento. Aguarde alguns instantes ou ajuste o modelo/chave nas configurações do Assistente IA.';
  }
  if (
    status === 401 ||
    status === 403 ||
    code === 'INVALID_API_KEY' ||
    code === 'MISSING_API_KEY' ||
    code === 'UNAUTHORIZED'
  ) {
    return msg || 'Chave de API ausente ou inválida, ou sessão expirada. Verifique Ajustes da IA.';
  }
  if (status === 504 || code === 'TIMEOUT_ERROR' || lower.includes('expir') || lower.includes('timeout')) {
    return 'A IA demorou mais do que o esperado para responder. Tente novamente ou simplifique o prompt.';
  }
  if (code === 'RESPONSE_BLOCKED') {
    return msg || 'O filtro da IA bloqueou o conteúdo. Reformule o prompt mantendo termos educativos.';
  }
  return msg || 'Não foi possível gerar com a IA neste momento. Tente novamente.';
}

function isNonRetriableStudioAiError(err: any, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (err?.name === 'AbortError' || err?.code === 'ABORTED') return true;
  const code = String(err?.code || '').toUpperCase();
  const status = Number(err?.status || 0);
  return (
    code === 'OFFLINE' ||
    code === 'MISSING_API_KEY' ||
    code === 'INVALID_API_KEY' ||
    code === 'UNAUTHORIZED' ||
    code === 'RATE_LIMIT' ||
    status === 401 ||
    status === 403 ||
    status === 429
  );
}

async function runStudioJsonPrompt({
  providersPriority,
  apiKeys,
  parts,
  systemInstruction,
  temperature,
  maxOutputTokens = 4096,
  signal,
}: {
  providersPriority: string[];
  apiKeys: Record<string, string>;
  parts: any[];
  systemInstruction: string;
  temperature: number;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const collectStreamText = async (
    requestParts: any[],
    extraConfig: Record<string, any>
  ): Promise<string> => {
    let text = '';
    const stream = generateContentRouterStream(
      providersPriority,
      apiKeys,
      [{ role: 'user', parts: requestParts }],
      systemInstruction,
      signal,
      extraConfig
    );
    for await (const chunk of stream) {
      if (chunk.text) {
        text += chunk.text;
      }
    }
    return text.trim();
  };

  try {
    const primaryText = await collectStreamText(parts, {
      responseMimeType: 'application/json',
      temperature,
      maxOutputTokens,
      thinkingConfig: { thinkingBudget: 0 },
    });
    if (primaryText) {
      parseStudioJsonPayload(primaryText);
      return primaryText;
    }
    throw new Error('A IA retornou uma resposta vazia.');
  } catch (primaryErr: any) {
    if (isNonRetriableStudioAiError(primaryErr, signal)) {
      throw new Error(formatStudioAiError(primaryErr));
    }
    console.warn('[Studio AI] Primary JSON/multimodal call failed, retrying text-only:', primaryErr);

    const textOnlyParts = parts
      .filter((p) => typeof p?.text === 'string' && p.text.trim())
      .map((p) => ({ text: p.text }));
    if (textOnlyParts.length === 0) {
      throw new Error(formatStudioAiError(primaryErr));
    }
    textOnlyParts.push({
      text: 'IMPORTANTE: Responda EXCLUSIVAMENTE com um objeto JSON válido completo, começando com { e terminando com }, sem comentários nem texto fora do JSON.',
    });

    try {
      const fallbackText = await collectStreamText(textOnlyParts, {
        temperature,
        maxOutputTokens,
        thinkingConfig: { thinkingBudget: 0 },
      });
      if (!fallbackText) {
        throw primaryErr;
      }
      parseStudioJsonPayload(fallbackText);
      return fallbackText;
    } catch (fallbackErr: any) {
      throw new Error(formatStudioAiError(fallbackErr || primaryErr));
    }
  }
}

function buildStudioSystemInstruction(): string {
  const themeIds = Object.keys(STUDIO_THEMES).join(', ');
  return `Você é o Diretor Criativo de Vídeo e Conteúdo Instagram do Estúdio para clínicas odontológicas brasileiras.
Você cria e edita composições de Reels, Carrosséis, Posts e Stories no estilo Remotion/Hyperframes retornando uma timeline JSON estruturada.

REGRAS ÉTICAS OBRIGATÓRIAS (Código de Ética Odontológica - Resoluções CFO-118/2012 e CFO-196/2019):
1. É PROIBIDO incluir descontos, porcentagens promocionais, brindes, sorteios, gratuidade, preços, parcelamentos, promessas de resultado garantido, "sem dor" ou "indolor". Antes e Depois clínico É PERMITIDO com fotos reais autorizadas pelo paciente (TCLE) e identificação do dentista/CRO (sem sensacionalismo). Se o usuário pedir "promoção", transforme em campanha educativa de conscientização e convite para avaliação clínica individual.
2. Use linguagem educativa, clara, acolhedora e profissional em português do Brasil, personalizada para a clínica e especialidade informadas.
3. Os textos nas cenas devem ser concisos para leitura rápida em tela de celular (título até 55 caracteres, subtítulo até 120 caracteres, legenda em tela até 70 caracteres).
4. Quando houver fotos reais da clínica (consultório, equipe, equipamentos, atendimento) ou mídias enviadas com IDs listados no prompt, integre esses "assetId" automaticamente nas cenas que mais combinam com o tema (usando layouts "media-focus", "split" ou "hook" com "overlayOpacity" entre 0.38 e 0.55 para manter ótima leitura) e, para vídeos, defina recortes "mediaTrimStartSec" e "mediaTrimEndSec" coerentes com a duração real.

RETORNE ESTRITAMENTE UM JSON VÁLIDO (sem texto extra) no formato:
{
  "title": "Nome curto do projeto",
  "format": "reels" | "post" | "carousel" | "story",
  "theme": ${themeIds.split(', ').map((t) => `"${t}"`).join(' | ')},
  "summary": "Resumo em 1 frase do que foi criado ou alterado",
  "layoutSuggestionReason": "Explicação objetiva em 1-2 frases do porquê esse layout visual, paleta e estrutura foram sugeridos para a clínica",
  "instagramCaption": "Legenda pronta e completa para o Instagram em português",
  "hashtags": ["#odontologia", "#saudebucal"],
  "scenes": [
    {
      "title": "Título principal da cena",
      "subtitle": "Subtítulo complementar",
      "caption": "Legenda curta estilo Reels exibida na parte inferior",
      "durationSec": 3.5,
      "layout": "hook" | "media-focus" | "split" | "educational" | "quote" | "cta" | "myth-truth" | "checklist" | "ig-question" | "metric-stat" | "review-quote" | "cta-profile",
      "textAlign": "left" | "center",
      "blockData": {
        "myth": "Mito comum (opcional para myth-truth)",
        "truth": "Verdade clínica (opcional para myth-truth)",
        "checklistItems": ["Passo 1", "Passo 2", "Passo 3"],
        "questionPrompt": "Pergunta para caixinha (opcional para ig-question)",
        "statValue": "6 meses (opcional para metric-stat)",
        "statLabel": "Descrição curta do dado (opcional para metric-stat)",
        "reviewQuote": "Relato humanizado (opcional para review-quote)",
        "ctaLabel": "Agendar avaliação pelo WhatsApp (opcional para cta-profile)"
      },
      "animation": "fade-up" | "kinetic-pop" | "slide-left" | "none",
      "transition": "fade" | "slide-up" | "zoom" | "cut",
      "assetId": "id_do_asset_ou_null",
      "mediaTrimStartSec": 0,
      "mediaTrimEndSec": 3.5,
      "overlayOpacity": 0.45,
      "badgeText": "Kicker curto opcional (ex: Dica 01)"
    }
  ]
}`;
}

function describeClinicBrandKit(
  brandKit?: StudioBrandKit | null,
  clinicName?: string
): string {
  if (!brandKit || !brandKit.enabled) return '';
  const safe = sanitizeStudioBrandKit(brandKit);
  const headingLabel =
    STUDIO_HEADING_FONT_OPTIONS.find((f) => f.id === safe.headingFont)?.label ||
    safe.headingFont;
  const bodyLabel =
    STUDIO_BODY_FONT_OPTIONS.find((f) => f.id === safe.bodyFont)?.label ||
    safe.bodyFont;
  const pairMeta = STUDIO_FONT_PAIRINGS.find((p) => p.id === safe.fontPairing);
  const surfaceMeta = STUDIO_SURFACE_STYLES.find((s) => s.id === safe.surfaceStyle);
  const vi = safe.verbalIdentity;
  const verbalParts = [
    vi?.instagramHandle ? `Instagram oficial: ${vi.instagramHandle}` : '',
    vi?.neighborhoodCity ? `Localização: ${vi.neighborhoodCity}` : '',
    vi?.signature ? `Assinatura da clínica: ${vi.signature}` : '',
    vi?.differentials ? `Diferenciais: ${vi.differentials}` : '',
    vi?.avoidWords ? `Palavras/abordagens a EVITAR: ${vi.avoidWords}` : '',
  ].filter(Boolean);

  return `IDENTIDADE VISUAL E VERBAL DA CLÍNICA (${clinicName || 'Clínica'} — aplicar automaticamente):
- Paleta oficial: destaque ${safe.palette.primary}, fundo principal ${safe.palette.background}, fundo secundário ${safe.palette.secondary}, texto ${safe.palette.text} (${safe.palette.isDark ? 'fundo escuro' : 'fundo claro'})
- Tipografia e acabamento: ${pairMeta ? `${pairMeta.label} (${pairMeta.description})` : `${headingLabel} + ${bodyLabel}`} · Superfície ${surfaceMeta?.label || 'Limpa'}
- Logotipo: ativo no ${safe.logoPosition === 'top' ? 'topo' : 'rodapé'} das artes
${safe.photoDirection ? `- Direção fotográfica padrão: ${safe.photoDirection}` : ''}
${safe.brandVoiceNotes ? `- Diretrizes visuais da marca: ${safe.brandVoiceNotes}` : ''}
${verbalParts.length > 0 ? `- Identidade verbal: ${verbalParts.join(' | ')}` : ''}
Respeite rigorosamente essa identidade visual e verbal na estrutura, no tom, nas legendas e na sugestão de layout.`;
}

function describeActiveReferenceStyle(
  style?: StudioExtractedStyle | null,
  promptHasOverrides = false
): string {
  if (!style) return '';
  if (style.sourceUrl === 'brand-kit://clinic') return '';
  const refs = style.sourceUrls && style.sourceUrls.length > 0 ? style.sourceUrls.join(', ') : style.sourceUrl;
  const overrideRule = promptHasOverrides
    ? 'IMPORTANTE — PRIORIDADE DE ESTILO: O prompt do usuário informou cores hex ou fontes explícitas. As cores e fontes do PROMPT PREVALECEM obrigatoriamente sobre a paleta/tipografia desta referência; use a referência para guiar direção de arte, ritmo, espaçamento, hierarquia visual e preencher tudo o que o prompt não especificou.'
    : 'Aplique fielmente essas diretrizes visuais (cores predominantes, tipografia, tipo de imagem e ritmo) na criação, mantendo os textos 100% originais e em conformidade ética CFO para a clínica.';
  return `DIRETRIZES VISUAIS DE REFERÊNCIA ATIVAS (extraídas de ${style.platform} — ${refs}):
- Nome do estilo: ${style.styleName}
- Cores da referência: fundo principal ${style.palette.bgPrimary}, fundo secundário ${style.palette.bgSecondary}, destaque ${style.palette.accent}, texto ${style.palette.textPrimary} (${style.palette.isDark ? 'tema escuro' : 'tema claro'})
- Tipografia da referência: ${style.fontStyle} — ${style.typographyNotes}
- Tipo de imagem e enquadramento: ${style.imageStyle}
- Diretrizes gerais: ${style.styleNotes}
- Ritmo e movimento: ${style.recommendedPaceSec}s por cena | Animação: ${style.recommendedAnimation} | Transição: ${style.recommendedTransition} | Layout principal: ${style.recommendedLayout}
${overrideRule}`;
}

export function promptHasExplicitStyleOverrides(prompt: string): boolean {
  const txt = prompt || '';
  const hasHex = /#[0-9a-f]{3,6}\b/i.test(txt);
  const hasFont =
    /\b(Plus Jakarta Sans|Inter|Outfit|Montserrat|DM Sans|Playfair Display|Cormorant Garamond|Source Serif|Poppins|Roboto)\b/i.test(
      txt
    );
  return hasHex || hasFont;
}

export function detectPromptRequestedFormat(
  prompt: string,
  fallback: StudioFormat
): StudioFormat {
  const txt = prompt || '';
  if (/\b(?:16\s*:\s*9|1920\s*[x×]\s*1080|widescreen|horizontal)\b/i.test(txt)) {
    return 'landscape';
  }
  if (/\b(?:9\s*:\s*16|1080\s*[x×]\s*1920)\b/i.test(txt)) {
    return fallback === 'story' ? 'story' : 'reels';
  }
  if (/\b(?:stories|story)\b/i.test(txt) && !/\breels\b/i.test(txt)) {
    return 'story';
  }
  if (/\breels\b/i.test(txt)) {
    return 'reels';
  }
  return fallback;
}

export function promptRequestsVoiceover(prompt: string): boolean {
  return /narra[çc][ãa]o|\btts\b|locu[çc][ãa]o|[áa]udio\s+narrado|gere\s+narra/i.test(
    prompt || ''
  );
}

export async function fetchReferenceLinkMetadata(
  url: string
): Promise<ReferenceLinkMetadata> {
  await auth.authStateReady().catch(() => {});
  const idToken = await auth.currentUser?.getIdToken().catch(() => null);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idToken) {
    headers['Authorization'] = `Bearer ${idToken}`;
  }

  const res = await fetch(getApiUrl('/api/studio-reference'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ url }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      data?.error || 'Não foi possível inspecionar o link de referência.'
    );
  }

  return data as ReferenceLinkMetadata;
}

export async function extractVisualStyleFromLinkWithAI({
  url,
  urls,
  extraNotes,
  manualScreenshotDataUrl,
  manualScreenshotDataUrls,
  clinicProfile,
  signal,
}: {
  url?: string;
  urls?: string[];
  extraNotes?: string;
  manualScreenshotDataUrl?: string;
  manualScreenshotDataUrls?: string[];
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'specialty'>;
  signal?: AbortSignal;
}): Promise<{ style: StudioExtractedStyle; metadata: ReferenceLinkMetadata; allMetadata: ReferenceLinkMetadata[] }> {
  const manualFrames = Array.from(
    new Set([
      ...(manualScreenshotDataUrls || []),
      ...(manualScreenshotDataUrl ? [manualScreenshotDataUrl] : []),
    ])
  ).filter(Boolean);
  const targetUrls = Array.from(
    new Set(
      [...(urls || []), ...(url ? [url] : [])]
        .map((item) => item.trim())
        .filter(Boolean)
    )
  ).slice(0, 3);

  if (targetUrls.length === 0 && manualFrames.length === 0) {
    throw new Error('Cole pelo menos um link de vídeo ou post do Instagram para analisar.');
  }

  const settled = await Promise.allSettled(
    targetUrls.map((link) => fetchReferenceLinkMetadata(link))
  );

  const allMetadata: ReferenceLinkMetadata[] = [];
  let firstErrorMessage: string | null = null;

  for (const result of settled) {
    if (result.status === 'fulfilled') {
      allMetadata.push(result.value);
    } else if (!firstErrorMessage) {
      firstErrorMessage =
        result.reason instanceof Error
          ? result.reason.message
          : 'Não foi possível inspecionar o link de referência.';
    }
  }

  if (allMetadata.length === 0 && manualFrames.length > 0) {
    allMetadata.push({
      url: 'video-enviado://referencia',
      platform: 'Vídeo enviado',
      formatHint: 'reels',
      title: 'Vídeo de referência enviado',
      description: '',
      thumbnailDataUrl: manualFrames[0],
      metadataRestricted: false,
    });
  }

  if (allMetadata.length === 0) {
    throw new Error(
      firstErrorMessage || 'Não foi possível analisar os links informados.'
    );
  }

  // Paleta medida dos pixels do primeiro frame (prioridade sobre a leitura da IA)
  const firstVisualForPalette =
    manualFrames[0] || allMetadata.find((m) => m.thumbnailDataUrl)?.thumbnailDataUrl;
  const measuredPalette = firstVisualForPalette
    ? await extractMeasuredPaletteFromDataUrl(firstVisualForPalette).catch(() => null)
    : null;

  const primaryMeta = allMetadata[0];
  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);

  const systemInstruction = `Você é um Diretor de Arte especialista em analisar links de vídeos, Reels, Stories e posts do Instagram para sintetizar um guia de estilo visual aplicável na criação de novos templates odontológicos.
Analise as imagens de capa/frames (quando disponíveis) e os metadados dos links enviados para identificar com precisão:
1. Cores predominantes: paleta harmônica (bgPrimary, bgSecondary, textPrimary, textSecondary, accent, accentText) com contraste WCAG AA garantido.
2. Tipografia: escolha "fontStyle" ("modern-sans", "editorial-serif" ou "bold-condensed") e descreva em "typographyNotes" o peso, hierarquia, uso de caixa e espaçamento ideais.
3. Tipo de imagem: descreva em "imageStyle" o estilo visual predominante (ex: fotografia clínica natural com luz difusa, close-up humanizado, vídeo dinâmico com sobreposição escura ou composição tipográfica minimalista).
4. Ritmo e layout: layout principal ("hook", "media-focus", "split", "educational", "quote", "cta"), duração recomendada (2.0 a 6.0s), animação e transição.
5. Movimento: compare os frames em ordem cronológica e descreva em "motionNotes" zoom/pan contínuo, cortes secos, texto sobre vídeo, parallax ou tela cheia tipográfica, e como a abertura (primeiros frames) prende atenção. As imagens são amostras por cena (meio de cada cena detectada) seguidas da capa; se houver métricas medidas de cortes/min e movimento no prompt, use-as como verdade para ritmo e transição.
6. Legenda: descreva em "captionNotes" o estilo de legenda observado (palavra destacada, barra inferior, texto gigante, sem legenda).
Quando uma paleta medida dos pixels for fornecida, use-a como base das cores.

RETORNE ESTRITAMENTE UM JSON VÁLIDO no formato:
{
  "styleName": "Nome criativo do estilo (ex: Editorial Minimalista Areia)",
  "styleNotes": "Resumo prático em 1-2 frases da estética, ritmo e composição captados",
  "typographyNotes": "Descrição objetiva da tipografia predominante (peso, estilo, leitura e hierarquia)",
  "imageStyle": "Descrição objetiva do tipo de imagem, iluminação, enquadramento e tratamento visual",
  "motionNotes": "Movimento, cortes, zoom e abertura observados entre os frames",
  "captionNotes": "Estilo de legenda predominante",
  "recommendedFormat": "reels" | "post" | "carousel" | "story",
  "recommendedLayout": "hook" | "media-focus" | "split" | "educational" | "quote" | "cta",
  "recommendedAnimation": "fade-up" | "kinetic-pop" | "slide-left" | "none",
  "recommendedTransition": "fade" | "slide-up" | "zoom" | "cut",
  "recommendedPaceSec": 3.0,
  "fontStyle": "modern-sans" | "editorial-serif" | "bold-condensed",
  "palette": {
    "bgPrimary": "#121316",
    "bgSecondary": "#1E222A",
    "textPrimary": "#F8F7F4",
    "textSecondary": "#B8B4AC",
    "accent": "#D48C55",
    "accentText": "#141210",
    "isDark": true
  }
}`;

  const referencesBlock = allMetadata
    .map((meta, idx) =>
      [
        `Referência ${idx + 1}: ${meta.url}`,
        `- Plataforma: ${meta.platform} (formato sugerido: ${meta.formatHint})`,
        `- Título capturado: ${meta.title}`,
        meta.authorName ? `- Autor/Perfil: ${meta.authorName}` : '',
        meta.description ? `- Descrição/Legenda: ${meta.description}` : '',
        meta.themeColor ? `- Cor de tema detectada: ${meta.themeColor}` : '',
        meta.frameDataUrls?.length
          ? `- Frames amostrados do vídeo: ${meta.frameDataUrls.length} (capa + sequência cronológica anexada)`
          : '',
        meta.metadataRestricted
          ? '- Observação: a plataforma restringiu parte dos metadados públicos; considere o formato, o print anexado (se houver) e as notas do dentista.'
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    )
    .join('\n\n');

  const promptText = [
    `Analise ${allMetadata.length === 1 ? 'a referência abaixo' : `as ${allMetadata.length} referências abaixo em conjunto`} para extrair cores predominantes, tipografia, tipo de imagem, movimento entre os frames e estilo de legenda:`,
    referencesBlock,
    measuredPalette
      ? `Paleta MEDIDA dos pixels do frame principal (use como base, não invente outra): fundo ${measuredPalette.bgPrimary}, secundário ${measuredPalette.bgSecondary}, texto ${measuredPalette.textPrimary}, texto secundário ${measuredPalette.textSecondary}, destaque ${measuredPalette.accent} (tema ${measuredPalette.isDark ? 'escuro' : 'claro'}).`
      : '',
    extraNotes?.trim() ? `O que o dentista quer replicar no estilo: ${extraNotes.trim()}` : '',
    `Adapte as diretrizes visuais com elegância e credibilidade para a clínica "${clinicProfile.clinicName}" (${clinicProfile.specialty}).`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const parts: any[] = [{ text: promptText }];
  const visualSources = Array.from(
    new Set([
      ...manualFrames,
      ...allMetadata.flatMap((m) => [
        ...(m.frameDataUrls || []),
        ...(m.thumbnailDataUrl ? [m.thumbnailDataUrl] : []),
      ]),
    ])
  ).slice(0, 10);

  for (const visualSource of visualSources) {
    const match = visualSource.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match) {
      parts.push({
        inlineData: {
          mimeType: match[1],
          data: match[2],
        },
      });
    }
  }

  const fullText = await runStudioJsonPrompt({
    providersPriority,
    apiKeys,
    parts,
    systemInstruction,
    temperature: 0.55,
    maxOutputTokens: 2048,
    signal,
  });

  const primaryThumb = manualFrames[0] || allMetadata.find((m) => m.thumbnailDataUrl)?.thumbnailDataUrl;
  const effectiveMeta: ReferenceLinkMetadata = {
    ...primaryMeta,
    thumbnailDataUrl: primaryThumb,
  };
  const parsedStyle = parseExtractedStyleFromAI(
    fullText,
    effectiveMeta,
    allMetadata.map((m) => m.url)
  );
  const style: StudioExtractedStyle = {
    ...parsedStyle,
    // A paleta medida dos pixels vence a impressão visual da IA quando existe.
    ...(measuredPalette
      ? { palette: measuredPalette, paletteSource: 'measured' as const }
      : { paletteSource: 'ai' as const }),
    sampledFrameCount: visualSources.length,
  };
  return { style, metadata: effectiveMeta, allMetadata };
}

export async function generatePostTemplateWithAI({
  topicLabel,
  topicBrief,
  format,
  tone,
  clinicProfile,
  brandKit,
  activeStyle,
  assets,
  autoUseClinicMedia = true,
  currentProject,
  signal,
}: {
  topicLabel: string;
  topicBrief?: string;
  format: StudioFormat;
  tone: StudioTemplateTone;
  clinicProfile: Pick<
    ClinicProfile,
    'clinicName' | 'dentistName' | 'cro' | 'specialty' | 'phone' | 'city'
  >;
  brandKit?: StudioBrandKit | null;
  activeStyle?: StudioExtractedStyle | null;
  assets: StudioMediaAsset[];
  autoUseClinicMedia?: boolean;
  currentProject: StudioProject;
  signal?: AbortSignal;
}): Promise<{ project: StudioProject; summary: string }> {
  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);
  const toneMeta =
    STUDIO_TEMPLATE_TONES.find((t) => t.id === tone) || STUDIO_TEMPLATE_TONES[0];

  const eligibleAssets = autoUseClinicMedia
    ? selectRelevantClinicMediaForTopic(
        `${topicLabel} ${topicBrief || ''}`,
        assets,
        6
      )
    : assets.filter((a) => a.source !== 'library');

  const assetCatalog =
    eligibleAssets.length > 0
      ? eligibleAssets
          .map((a, idx) => {
            const originTag =
              a.source === 'library'
                ? `Foto real da clínica · ${getStudioMediaCategoryLabel(a.category || 'clinic')}`
                : `Mídia da sessão · ${a.kind}`;
            const details = [
              `id="${a.id}"`,
              `título="${a.name}"`,
              a.description ? `contexto="${a.description}"` : '',
              a.tags && a.tags.length > 0 ? `tags="${a.tags.join(', ')}"` : '',
              a.durationSec ? `duração=${a.durationSec}s` : '',
            ]
              .filter(Boolean)
              .join(', ');
            return `- Asset ${idx + 1} [${originTag}]: ${details}`;
          })
          .join('\n')
      : 'Nenhuma mídia anexada (crie um layout editorial tipográfico de alto impacto visual).';

  const formatGuidance =
    format === 'post'
      ? 'Crie 1 arte principal (Post Feed 4:5) com título forte, apoio educativo e legenda completa para o Instagram.'
      : format === 'carousel'
        ? 'Crie um Carrossel educativo de 4 a 5 slides (capa com gancho, 2-3 slides didáticos e 1 slide final CTA com convite ético).'
        : format === 'story'
          ? 'Crie uma sequência de 3 telas verticais (Story 9:16) leves, interativas e diretas.'
          : 'Crie um roteiro de Reels vertical (9:16) com 4 cenas dinâmicas (12s a 16s) com legendas curtas em tela.';

  const prompt = [
    `TAREFA: Gerar um template completo de post para o Instagram totalmente personalizado para o perfil da clínica abaixo.`,
    `PERFIL DA CLÍNICA:
- Clínica: ${clinicProfile.clinicName}
- Profissional: ${clinicProfile.dentistName}
- Especialidade: ${clinicProfile.specialty}
- CRO: ${clinicProfile.cro || 'a informar'}
- Cidade: ${clinicProfile.city || 'Brasil'}
- Telefone/WhatsApp: ${clinicProfile.phone || 'a informar'}`,
    `TEMA ESCOLHIDO PELO DENTISTA: "${topicLabel}"`,
    topicBrief?.trim() ? `Contexto do tema: ${topicBrief.trim()}` : '',
    `TOM DESEJADO: ${toneMeta.label} (${toneMeta.guidance})`,
    `FORMATO: ${format} — ${formatGuidance}`,
    describeClinicBrandKit(brandKit, clinicProfile.clinicName),
    describeActiveReferenceStyle(activeStyle),
    `MÍDIAS E FOTOS REAIS DA CLÍNICA DISPONÍVEIS (integre os "assetId" mais adequados nas cenas):\n${assetCatalog}`,
    `Preencha a legenda do Instagram completa, hashtags estratégicas, escolha o melhor layout visual para cada cena e explique em "layoutSuggestionReason" por que esse layout (e as fotos reais da clínica integradas, se houver) funcionam bem para o tema e perfil da clínica.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const parts: any[] = [{ text: prompt }];
  const visualAssets = eligibleAssets
    .filter((a) => Boolean(a.thumbnailDataUrl))
    .slice(0, 3);
  for (const asset of visualAssets) {
    const match = asset.thumbnailDataUrl?.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match) {
      parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    }
  }

  const fullText = await runStudioJsonPrompt({
    providersPriority,
    apiKeys,
    parts,
    systemInstruction: buildStudioSystemInstruction(),
    temperature: 0.65,
    maxOutputTokens: 4096,
    signal,
  });

  const parsed = parseStudioProjectFromAI(
    fullText,
    { ...currentProject, format, customStyle: activeStyle ?? currentProject.customStyle },
    assets
  );

  const hasExplicitLinkStyle = Boolean(
    activeStyle && activeStyle.sourceUrl !== 'brand-kit://clinic'
  );
  let finalProject: StudioProject = {
    ...parsed.project,
    customStyle: activeStyle ?? currentProject.customStyle ?? null,
  };

  if (autoUseClinicMedia && eligibleAssets.length > 0) {
    finalProject = ensureClinicMediaIntegratedInProject(finalProject, eligibleAssets);
  }

  if (brandKit?.enabled) {
    if (hasExplicitLinkStyle) {
      finalProject = {
        ...finalProject,
        brandOverlay: {
          ...finalProject.brandOverlay,
          showLogo: true,
          showClinicName: true,
          position: brandKit.logoPosition,
        },
      };
    } else {
      finalProject = applyBrandKitToProject(finalProject, brandKit, clinicProfile.clinicName);
    }
  }

  return {
    project: finalProject,
    summary: parsed.summary,
  };
}

export async function runStudioDirectorWithAI({
  mode,
  prompt,
  targetFormat,
  currentProject,
  assets,
  autoUseClinicMedia = true,
  clinicProfile,
  brandKit,
  signal,
}: {
  mode: 'create' | 'edit';
  prompt: string;
  targetFormat: StudioFormat;
  currentProject: StudioProject;
  assets: StudioMediaAsset[];
  autoUseClinicMedia?: boolean;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'specialty' | 'phone'>;
  brandKit?: StudioBrandKit | null;
  signal?: AbortSignal;
}): Promise<{ project: StudioProject; summary: string }> {
  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);

  const eligibleAssets = autoUseClinicMedia
    ? selectRelevantClinicMediaForTopic(prompt, assets, 6)
    : assets.filter((a) => a.source !== 'library');

  const assetCatalog =
    eligibleAssets.length > 0
      ? eligibleAssets
          .map((a, idx) => {
            const originTag =
              a.source === 'library'
                ? `Foto real da clínica · ${getStudioMediaCategoryLabel(a.category || 'clinic')}`
                : `Mídia da sessão · ${a.kind}`;
            const details = [
              `id="${a.id}"`,
              `título="${a.name}"`,
              a.description ? `contexto="${a.description}"` : '',
              a.tags && a.tags.length > 0 ? `tags="${a.tags.join(', ')}"` : '',
              a.durationSec ? `duração=${a.durationSec}s` : '',
            ]
              .filter(Boolean)
              .join(', ');
            return `- Asset ${idx + 1} [${originTag}]: ${details}`;
          })
          .join('\n')
      : 'Nenhuma mídia enviada (use composição tipográfica editorial limpa com assetId: null).';

  const hasExplicitOverrides = promptHasExplicitStyleOverrides(prompt);
  const textLines: string[] = [
    `Clínica: ${clinicProfile.clinicName} | Profissional: ${clinicProfile.dentistName} (${clinicProfile.specialty}) | CRO: ${clinicProfile.cro || 'a informar'}.`,
    `Formato alvo: ${targetFormat}.`,
    describeClinicBrandKit(brandKit, clinicProfile.clinicName),
    describeActiveReferenceStyle(currentProject.customStyle, hasExplicitOverrides),
    `Mídias e fotos reais da clínica disponíveis para referência e encaixe nas cenas:\n${assetCatalog}`,
  ].filter(Boolean);

  if (mode === 'edit') {
    const compactState = {
      title: currentProject.title,
      format: currentProject.format,
      theme: currentProject.theme,
      instagramCaption: currentProject.instagramCaption,
      hashtags: currentProject.hashtags,
      scenes: currentProject.scenes.map((s) => ({
        id: s.id,
        title: s.title,
        subtitle: s.subtitle,
        caption: s.caption,
        durationSec: s.durationSec,
        layout: s.layout,
        animation: s.animation,
        transition: s.transition,
        assetId: s.assetId ?? null,
        mediaTrimStartSec: s.mediaTrimStartSec,
        mediaTrimEndSec: s.mediaTrimEndSec,
        overlayOpacity: s.overlayOpacity,
        badgeText: s.badgeText,
      })),
    };
    textLines.push(
      `ESTADO ATUAL DO PROJETO (aplique apenas as mudanças solicitadas mantendo o restante coerente):\n${JSON.stringify(compactState)}`
    );
    textLines.push(`COMANDO DE EDIÇÃO DO USUÁRIO:\n"${prompt.trim()}"`);
  } else {
    const sceneGuidance =
      targetFormat === 'post'
        ? 'Crie exatamente 1 cena principal com impacto visual para Post Feed.'
        : targetFormat === 'carousel'
          ? 'Crie de 4 a 5 slides educativos em sequência lógica (capa, conteúdo, CTA final).'
          : 'Crie de 3 a 5 cenas dinâmicas com ritmo ágil (total entre 12s e 20s) para vídeo vertical.';
    textLines.push(sceneGuidance);
    textLines.push(`PROMPT CRIATIVO DO USUÁRIO:\n"${prompt.trim()}"`);
  }

  const parts: any[] = [{ text: textLines.join('\n\n') }];

  const visualAssets = eligibleAssets
    .filter((a) => Boolean(a.thumbnailDataUrl))
    .slice(0, 3);
  for (const asset of visualAssets) {
    const match = asset.thumbnailDataUrl?.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match) {
      parts.push({
        inlineData: {
          mimeType: match[1],
          data: match[2],
        },
      });
    }
  }

  const fullText = await runStudioJsonPrompt({
    providersPriority,
    apiKeys,
    parts,
    systemInstruction: buildStudioSystemInstruction(),
    temperature: 0.65,
    maxOutputTokens: 4096,
    signal,
  });

  const parsed = parseStudioProjectFromAI(
    fullText,
    { ...currentProject, format: targetFormat },
    assets
  );

  let finalProject = parsed.project;
  if (mode === 'create' && autoUseClinicMedia && eligibleAssets.length > 0) {
    finalProject = ensureClinicMediaIntegratedInProject(finalProject, eligibleAssets);
  }
  const hasExplicitLinkStyle = Boolean(
    currentProject.customStyle &&
      currentProject.customStyle.sourceUrl !== 'brand-kit://clinic'
  );
  if (mode === 'create' && hasExplicitOverrides && finalProject.customStyle) {
    finalProject = {
      ...finalProject,
      customStyle: {
        ...finalProject.customStyle,
        palette: {
          ...STUDIO_THEMES[finalProject.theme],
        },
      },
    };
  }
  if (mode === 'create' && brandKit?.enabled && !hasExplicitLinkStyle && !hasExplicitOverrides) {
    finalProject = applyBrandKitToProject(finalProject, brandKit, clinicProfile.clinicName);
  }

  return { project: finalProject, summary: parsed.summary };
}

function buildHyperframesCodeSystemInstruction(isSlidesMode: boolean): string {
  return `Você é o Diretor de Motion Graphics e Design Editorial HyperFrames para clínicas odontológicas brasileiras.
Você cria composições autocontidas em HTML5 + CSS3 + SVGs vetoriais limpos${isSlidesMode ? '' : ' + GSAP 3'}.

REGRAS ÉTICAS OBRIGATÓRIAS (Resolução CFO-118/2012):
- PROIBIDO incluir preços, descontos, promoções, gratuidade, sorteios, promessas de resultado garantido, "sem dor", "indolor" ou montagens de "antes e depois".

REGRAS TÉCNICAS DA COMPOSIÇÃO:
1. Retorne ESTRITAMENTE um JSON válido (sem markdown fora do JSON) no formato:
{
  "title": "Título curto do projeto",
  "format": "landscape" | "reels" | "story" | "carousel" | "post",
  "summary": "Resumo em 1 frase do que foi criado ou adaptado",
  "durationSec": 65,
  "slideCount": 1,
  "chapters": [ { "label": "Cena 1 · Abertura", "startSec": 0 } ],
  "narrationScript": "Texto completo contínuo da narração em PT-BR (ou vazio se não aplicável)",
  "instagramCaption": "Legenda pronta para publicação em PT-BR",
  "hashtags": ["#odontologia", "#saudebucal"],
  "imagePrompts": [ { "placeholderId": "slot-1", "prompt": "Descrição fotográfica/editorial em PT-BR ou EN", "aspectRatio": "3:4" } ],
  "html": "<!DOCTYPE html>..."
}
2. ${
    isSlidesMode
      ? `MODO SLIDES (Post / Carrossel 1080×1350):
- Cada slide deve ser <section class="hf-slide" data-slide-index="0">...</section> (0, 1, 2...), ocupando exatamente width: 100%; height: 100%; overflow: hidden; box-sizing: border-box.
- Use tipografia geométrica via Google Fonts (@import), contraste forte, cards limpos, SVGs vetoriais nítidos e ZERO texto cortado ou vazando da área 1080×1350.
- Se o post ou slides se beneficiarem de foto/ilustração editorial realista, coloque <img data-ai-img="slot-1" alt="..." style="object-fit:cover;..." /> (máximo 3 slots: slot-1, slot-2, slot-3) e descreva cada um em "imagePrompts" para que o Nano Banana 2.1 gere a imagem com a referência visual.`
      : `MODO VÍDEO MOTION GRAPHICS (GSAP 3 + SVG):
- Crie o HTML na resolução EXATA pedida (1920×1080 para landscape/16:9, ou 1080×1920 para reels/story 9:16), com container raiz position:relative; width:100%; height:100%; overflow:hidden.
- Inclua <script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js"></script> antes do script de animação.
- CRIE uma única timeline GSAP pausada atribuída a window.__hfTimeline = gsap.timeline({ paused: true }); contendo TODAS as cenas em sequência exata de tempo (ex: 0s-8s, 8s-22s, etc.), somando exatamente "durationSec" segundos!
- NUNCA deixe a primeira cena invisível em t=0 (deixe o estado inicial de abertura visível ou use .fromTo com immediateRender apropriado para que em t=0 haja composição clara na tela).
- Use SVGs vetoriais inline ricos e limpos (ícones anatômicos, cortes de dente, partículas animadas, cards modernos, checks, badges) animados via GSAP (x, y, scale, opacity, strokeDashoffset, rotation) com easing power3.out.
- Inclua uma barra/pílula discreta de legendas dinâmicas na parte inferior (z-index alto) alternando frases sincronizadas na timeline GSAP conforme a narração.
- NÃO inclua tag <audio> nem botões de UI no HTML (o player do Estúdio injeta o áudio TTS e os controles).`
  }
3. Se o prompt pedir explicitamente cores hex ou fontes, elas TÊM PRIORIDADE ABSOLUTA sobre a referência por link.
4. No modo EDIÇÃO, adapte estruturalmente o HTML/CSS/GSAP existente (ex.: ao adaptar de 16:9 para 9:16, troque as dimensões para 1080×1920 e reorganize grids horizontais em flex-direction: column / pilha vertical sem cortes nem sobreposição).`;
}

export async function runHyperframesCodeDirectorWithAI({
  mode,
  prompt,
  targetFormat,
  currentProject,
  assets,
  autoUseClinicMedia = true,
  clinicProfile,
  brandKit,
  signal,
}: {
  mode: 'create' | 'edit';
  prompt: string;
  targetFormat: StudioFormat;
  currentProject: StudioProject;
  assets: StudioMediaAsset[];
  autoUseClinicMedia?: boolean;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'specialty' | 'phone'>;
  brandKit?: StudioBrandKit | null;
  signal?: AbortSignal;
}): Promise<{ project: StudioProject; summary: string }> {
  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);
  const resolvedFormat =
    mode === 'create'
      ? detectPromptRequestedFormat(prompt, targetFormat)
      : detectPromptRequestedFormat(prompt, currentProject.format);
  const fmtCfg = getFormatConfig(resolvedFormat);
  const isSlidesMode = !fmtCfg.isVideo;
  const hasExplicitOverrides = promptHasExplicitStyleOverrides(prompt);

  const eligibleAssets = autoUseClinicMedia
    ? selectRelevantClinicMediaForTopic(prompt, assets, 6)
    : assets.filter((a) => a.source !== 'library');

  const assetHints = eligibleAssets
    .filter((a) => a.url.startsWith('https://'))
    .slice(0, 4)
    .map((a) => `- "${a.name}" (${a.kind}): ${a.url}`)
    .join('\n');

  const textLines: string[] = [
    `Clínica: ${clinicProfile.clinicName} | Profissional: ${clinicProfile.dentistName} (${clinicProfile.specialty}) | CRO: ${clinicProfile.cro || 'a informar'}.`,
    `RESOLUÇÃO ALVO OBRIGATÓRIA: ${fmtCfg.width}×${fmtCfg.height}px (${fmtCfg.label}, proporção ${fmtCfg.ratioLabel}).`,
    describeClinicBrandKit(brandKit, clinicProfile.clinicName),
    describeActiveReferenceStyle(currentProject.customStyle, hasExplicitOverrides),
    assetHints ? `URLs de mídia real da clínica (use se pertinente):\n${assetHints}` : '',
  ].filter(Boolean);

  if (mode === 'edit' && currentProject.customHyperframes?.html) {
    const prevCh = currentProject.customHyperframes;
    const htmlSnapshot = prevCh.html.slice(0, 36_000);
    textLines.push(
      `PROJETO ATUAL (${prevCh.width}×${prevCh.height}, ${prevCh.durationSec}s, engine=${prevCh.engine}):\n${htmlSnapshot}`
    );
    textLines.push(
      `COMANDO DE EDIÇÃO/ADAPTAÇÃO DO USUÁRIO (mantenha conteúdo e fidelidade clínica aplicando exatamente a mudança pedida, ajustando CSS/GSAP para ${fmtCfg.width}×${fmtCfg.height}):\n"${prompt.trim()}"`
    );
  } else {
    textLines.push(`PROMPT CRIATIVO DO USUÁRIO:\n"${prompt.trim()}"`);
  }

  const parts: any[] = [{ text: textLines.join('\n\n') }];
  const refThumb = currentProject.customStyle?.thumbnailDataUrl;
  if (refThumb) {
    const m = refThumb.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (m) {
      parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
    }
  }

  const fullText = await runStudioJsonPrompt({
    providersPriority,
    apiKeys,
    parts,
    systemInstruction: buildHyperframesCodeSystemInstruction(isSlidesMode),
    temperature: 0.55,
    maxOutputTokens: 16384,
    signal,
  });

  const parsed = parseStudioJsonPayload(fullText) || {};
  let html = typeof parsed.html === 'string' ? parsed.html.trim() : '';
  if (!html) {
    throw new Error('A IA não retornou o código HTML da composição HyperFrames.');
  }

  // Hybrid Posts/Carousels: generate editorial visuals via Nano Banana 2.1 using reference thumbnail
  const imagePrompts: { placeholderId: string; prompt: string; aspectRatio?: string }[] =
    Array.isArray(parsed.imagePrompts)
      ? parsed.imagePrompts
          .filter(
            (ip: any) =>
              ip &&
              typeof ip.placeholderId === 'string' &&
              typeof ip.prompt === 'string' &&
              ip.prompt.trim().length > 0
          )
          .slice(0, 3)
      : [];

  if (imagePrompts.length > 0) {
    const refUrls: string[] = [];
    if (refThumb) refUrls.push(refThumb);
    const brandCtx = currentProject.customStyle
      ? `${currentProject.customStyle.styleName}: ${currentProject.customStyle.styleNotes}`
      : brandKit?.enabled
        ? `Cores ${brandKit.palette.primary} e ${brandKit.palette.background}`
        : undefined;

    const results = await Promise.allSettled(
      imagePrompts.map(async (slot) => {
        const aspectRatio =
          slot.aspectRatio === '1:1' || slot.aspectRatio === '3:4' || slot.aspectRatio === '9:16'
            ? slot.aspectRatio
            : fmtCfg.ratioLabel === '4:5'
              ? '3:4'
              : '1:1';
        const res = await generateStudioImageWithAI({
          prompt: slot.prompt,
          aspectRatio,
          referenceImageUrls: refUrls.length > 0 ? refUrls : undefined,
          brandContext: brandCtx,
          clinicProfile,
        });
        return { placeholderId: slot.placeholderId, url: res.url };
      })
    );

    for (const r of results) {
      if (r.status === 'fulfilled' && r.value.url) {
        const escId = r.value.placeholderId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const tagRegex = new RegExp(
          `(<img\\b[^>]*\\bdata-ai-img\\s*=\\s*["']${escId}["'][^>]*)(>)`,
          'gi'
        );
        html = html.replace(tagRegex, (_full, openTag: string, close: string) => {
          if (/\bsrc\s*=/i.test(openTag)) {
            return (
              openTag.replace(/\bsrc\s*=\s*["'][^"']*["']/i, `src="${r.value.url}"`) +
              close
            );
          }
          return `${openTag} src="${r.value.url}"${close}`;
        });
      }
    }
  }

  const finalFormat: StudioFormat =
    parsed.format === 'landscape' ||
    parsed.format === 'reels' ||
    parsed.format === 'story' ||
    parsed.format === 'carousel' ||
    parsed.format === 'post'
      ? detectPromptRequestedFormat(prompt, parsed.format)
      : resolvedFormat;
  const finalFmtCfg = getFormatConfig(finalFormat);

  const chapters = Array.isArray(parsed.chapters)
    ? parsed.chapters
        .filter((c: any) => c && typeof c.label === 'string')
        .slice(0, 20)
        .map((c: any) => ({
          label: String(c.label).trim().slice(0, 80),
          startSec: clampNumber(c.startSec, 0, 180, 0),
        }))
    : [];

  const slideCount = isSlidesMode
    ? Math.max(
        1,
        Math.min(
          12,
          Number(parsed.slideCount) ||
            (html.match(/data-slide-index=|class=["'][^"']*hf-slide/gi)?.length || 1)
        )
      )
    : undefined;

  const durationSec = isSlidesMode
    ? slideCount || 1
    : clampNumber(parsed.durationSec, 3, 180, 30);

  const narrationScript =
    typeof parsed.narrationScript === 'string'
      ? parsed.narrationScript.trim().slice(0, 4000)
      : '';

  const now = new Date().toISOString();
  const nextProject: StudioProject = {
    ...currentProject,
    mode: 'hyperframes_code',
    title:
      typeof parsed.title === 'string' && parsed.title.trim()
        ? parsed.title.trim().slice(0, 90)
        : currentProject.title,
    format: finalFormat,
    instagramCaption:
      typeof parsed.instagramCaption === 'string' && parsed.instagramCaption.trim()
        ? parsed.instagramCaption.trim().slice(0, 1800)
        : currentProject.instagramCaption,
    hashtags: Array.isArray(parsed.hashtags)
      ? parsed.hashtags
          .filter((h: unknown): h is string => typeof h === 'string' && h.trim().length > 0)
          .slice(0, 10)
      : currentProject.hashtags,
    customHyperframes: {
      html,
      htmlBlobUrl: null,
      durationSec,
      width: finalFmtCfg.width,
      height: finalFmtCfg.height,
      ...(slideCount ? { slideCount } : {}),
      ...(narrationScript ? { narrationScript } : {}),
      ...(chapters.length > 0 ? { chapters } : {}),
      engine: isSlidesMode ? 'html-slides' : 'gsap-svg',
      updatedAt: now,
    },
    updatedAt: now,
  };

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 220)
      : `Composição HyperFrames (${finalFmtCfg.width}×${finalFmtCfg.height}) gerada com sucesso.`;

  return { project: nextProject, summary };
}

export async function extractBrandSystemWithAI({
  clinicProfile,
  logoDataUrl,
  referenceUrls,
  screenshotDataUrls,
  notes,
  signal,
}: {
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'specialty'> & {
    city?: string;
  };
  logoDataUrl?: string | null;
  referenceUrls?: string[];
  screenshotDataUrls?: string[];
  notes?: string;
  signal?: AbortSignal;
}): Promise<Partial<StudioBrandKit>> {
  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);
  const validPairIds = STUDIO_FONT_PAIRINGS.map((p) => `${p.id} (${p.description})`).join(', ');
  const validSurfaceIds = STUDIO_SURFACE_STYLES.map((s) => s.id).join(' | ');

  const systemInstruction = `Você é um Diretor de Arte especialista em identidade visual para clínicas odontológicas brasileiras.
Analise o logotipo, as imagens/prints de referência (Instagram/site) e o contexto da clínica para sintetizar um Brand System coeso e com contraste WCAG AA (>= 4.5:1 entre background e text).
RETORNE ESTRITAMENTE JSON VÁLIDO:
{
  "palette": {
    "primary": "#9A4A17",
    "secondary": "#ECE4D8",
    "background": "#F7F3EC",
    "text": "#1C1917",
    "isDark": false
  },
  "fontPairing": "editorial-sereno" | "clinica-contemporanea" | "boutique-classica" | "moderna-direta" | "humanizada-suave",
  "surfaceStyle": ${validSurfaceIds.split(' | ').map((s) => `"${s}"`).join(' | ')},
  "photoDirection": "Prompt fixo curto de fotografia da clínica (iluminação, ambiente, lente, paleta natural, sem estética artificial)",
  "brandVoiceNotes": "Diretriz visual e de posicionamento em até 160 caracteres"
}`;

  const textParts = [
    `Clínica: ${clinicProfile.clinicName} | Dentista: ${clinicProfile.dentistName} (${clinicProfile.specialty}) | Cidade: ${clinicProfile.city || 'Brasil'}.`,
    `Pares tipográficos permitidos: ${validPairIds}.`,
    referenceUrls && referenceUrls.length > 0 ? `Links de referência: ${referenceUrls.join(', ')}` : '',
    notes?.trim() ? `Preferências informadas: ${notes.trim()}` : '',
    'Extraia cores harmônicas do logotipo/referências garantindo legibilidade máxima entre background e text.',
  ]
    .filter(Boolean)
    .join('\n');

  const parts: any[] = [{ text: textParts }];
  const images = [logoDataUrl, ...(screenshotDataUrls || [])].filter(
    (u): u is string => typeof u === 'string' && u.startsWith('data:image/')
  );
  for (const img of images.slice(0, 4)) {
    const match = img.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match) {
      parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    }
  }

  const fullText = await runStudioJsonPrompt({
    providersPriority,
    apiKeys,
    parts,
    systemInstruction,
    temperature: 0.35,
    maxOutputTokens: 2048,
    signal,
  });

  const parsed = parseStudioJsonPayload<any>(fullText);
  const sanitized = sanitizeStudioBrandKit({
    palette: {
      primary: sanitizeHexColor(parsed?.palette?.primary, '#9A4A17'),
      secondary: sanitizeHexColor(parsed?.palette?.secondary, '#ECE4D8'),
      background: sanitizeHexColor(parsed?.palette?.background, '#F7F3EC'),
      text: sanitizeHexColor(
        parsed?.palette?.text,
        computeContrastTextColor(parsed?.palette?.background || '#F7F3EC')
      ),
      isDark: Boolean(parsed?.palette?.isDark),
    },
    fontPairing: parsed?.fontPairing,
    surfaceStyle: parsed?.surfaceStyle,
    photoDirection: parsed?.photoDirection,
    brandVoiceNotes: parsed?.brandVoiceNotes,
  });

  const pairMeta =
    STUDIO_FONT_PAIRINGS.find((p) => p.id === sanitized.fontPairing) ||
    STUDIO_FONT_PAIRINGS[0];

  return {
    palette: sanitized.palette,
    fontPairing: sanitized.fontPairing,
    headingFont: pairMeta.headingFont,
    bodyFont: pairMeta.bodyFont,
    surfaceStyle: sanitized.surfaceStyle,
    photoDirection: sanitized.photoDirection,
    brandVoiceNotes: sanitized.brandVoiceNotes,
  };
}

export async function generateThreeDirectionsWithAI({
  prompt,
  targetFormat,
  currentProject,
  assets,
  autoUseClinicMedia = true,
  clinicProfile,
  brandKit,
  signal,
}: {
  prompt: string;
  targetFormat: StudioFormat;
  currentProject: StudioProject;
  assets: StudioMediaAsset[];
  autoUseClinicMedia?: boolean;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'specialty' | 'phone'>;
  brandKit?: StudioBrandKit | null;
  signal?: AbortSignal;
}): Promise<{ project: StudioProject; directionLabel: string; summary: string }[]> {
  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);
  const eligibleAssets = autoUseClinicMedia
    ? selectRelevantClinicMediaForTopic(prompt, assets, 6)
    : assets.filter((a) => a.source !== 'library');

  const assetCatalog =
    eligibleAssets.length > 0
      ? eligibleAssets.map((a) => `id="${a.id}" (${a.name})`).join(', ')
      : 'nenhuma mídia anexada';

  const systemInstruction = `Você cria 3 direções criativas distintas (ex: 1. Editorial Direta, 2. Didática com Bloco Mito/Checklist, 3. Humanizada/Autoridade) para um mesmo tema odontológico ético (CFO-118/2012 e CFO-196/2019 — zero preços, descontos, promoções ou promessas garantidas; Antes e Depois apenas com fotos reais e TCLE).
RETORNE ESTRITAMENTE JSON VÁLIDO:
{
  "directions": [
    {
      "directionLabel": "Nome curto da direção criativa",
      "project": { ...mesma estrutura de StudioProject JSON com title, format, theme, summary, layoutSuggestionReason, instagramCaption, hashtags, scenes... }
    }
  ]
}`;

  const userPrompt = [
    `Clínica: ${clinicProfile.clinicName} | Profissional: ${clinicProfile.dentistName} (${clinicProfile.specialty}) | CRO: ${clinicProfile.cro || 'a informar'}`,
    `Formato: ${targetFormat}.`,
    describeClinicBrandKit(brandKit, clinicProfile.clinicName),
    `Mídias disponíveis: ${assetCatalog}`,
    `TEMA / BRIEFING PARA GERAR 3 DIREÇÕES DISTINTAS:\n"${prompt.trim()}"`,
    'Varie temas visuais, ângulos narrativos e use blocos ricos (myth-truth, checklist, metric-stat, ig-question, review-quote, cta-profile) quando enriquecer o conteúdo.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const fullText = await runStudioJsonPrompt({
    providersPriority,
    apiKeys,
    parts: [{ text: userPrompt }],
    systemInstruction,
    temperature: 0.75,
    maxOutputTokens: 6144,
    signal,
  });
  const parsedRoot = parseStudioJsonPayload<any>(fullText);
  const rawDirs: any[] = Array.isArray(parsedRoot?.directions)
    ? parsedRoot.directions
    : Array.isArray(parsedRoot)
      ? parsedRoot
      : [];
  if (rawDirs.length === 0) {
    throw new Error('Nenhuma direção criativa válida foi retornada.');
  }

  return rawDirs.slice(0, 3).map((d, idx) => {
    const rawProj = d?.project || d;
    const baseCopy = {
      ...currentProject,
      id: createStudioId('studio'),
      format: targetFormat,
    };
    const { project, summary } = parseStudioProjectFromAI(
      JSON.stringify(rawProj),
      baseCopy,
      assets
    );
    let finalProj = project;
    if (autoUseClinicMedia && eligibleAssets.length > 0) {
      finalProj = ensureClinicMediaIntegratedInProject(finalProj, eligibleAssets);
    }
    if (brandKit?.enabled) {
      finalProj = applyBrandKitToProject(finalProj, brandKit, clinicProfile.clinicName);
    }
    return {
      project: finalProj,
      directionLabel:
        typeof d?.directionLabel === 'string' && d.directionLabel.trim()
          ? d.directionLabel.trim().slice(0, 40)
          : `Direção ${idx + 1}`,
      summary,
    };
  });
}

export async function generateBatchEditorialCalendarWithAI({
  horizon,
  postsPerWeek,
  focusThemes,
  startDate,
  clinicProfile,
  brandKit,
  assets,
  autoUseClinicMedia = true,
  signal,
}: {
  horizon: 'week' | 'month';
  postsPerWeek: 2 | 3 | 5;
  focusThemes: string;
  startDate: string;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'specialty' | 'phone'>;
  brandKit?: StudioBrandKit | null;
  assets: StudioMediaAsset[];
  autoUseClinicMedia?: boolean;
  signal?: AbortSignal;
}): Promise<StudioProject[]> {
  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);
  const totalPosts = horizon === 'week' ? postsPerWeek : Math.min(12, postsPerWeek * 4);
  const eligibleAssets = autoUseClinicMedia ? assets.slice(0, 10) : [];
  const assetList =
    eligibleAssets.length > 0
      ? eligibleAssets.map((a) => `id="${a.id}" (${a.name}, ${a.category || 'clinic'})`).join('\n')
      : 'Sem fotos cadastradas — usar composição editorial limpa.';

  const systemInstruction = `Você é Estrategista de Conteúdo Odontológico (CFO-118/2012 e CFO-196/2019).
Planeje ${totalPosts} rascunhos completos e variados (Posts, Carrosséis, Stories e Reels educativos) para o calendário editorial.
REGRAS CFO: ZERO preços, descontos, promoções, brindes ou promessas garantidas. Antes e Depois clínico apenas com fotos reais e TCLE.
RETORNE ESTRITAMENTE JSON VÁLIDO:
{
  "posts": [
    {
      "dayOffset": 0,
      "recommendedTime": "18:00",
      "project": { "title": "...", "format": "carousel" | "post" | "reels" | "story", "theme": "editorial-warm", "instagramCaption": "...", "hashtags": ["#saudebucal"], "scenes": [ { "title": "...", "subtitle": "...", "caption": "...", "durationSec": 4, "layout": "hook" | "educational" | "myth-truth" | "checklist" | "cta-profile", "animation": "fade-up", "transition": "fade", "assetId": null, "overlayOpacity": 0.45, "badgeText": "Educativo", "blockData": {} } ] }
    }
  ]
}`;

  const prompt = [
    `Clínica: ${clinicProfile.clinicName} | Dentista: ${clinicProfile.dentistName} (${clinicProfile.specialty}) | CRO: ${clinicProfile.cro || 'a informar'}`,
    `Quantidade exata de publicações no array "posts": ${totalPosts} distribuídas ao longo de ${horizon === 'week' ? '7 dias' : '28 dias'}.`,
    `Foco editorial pedido: ${focusThemes.trim() || 'Prevenção, bastidores da clínica, tirar dúvidas e posicionamento ético.'}`,
    describeClinicBrandKit(brandKit, clinicProfile.clinicName),
    `Fotos da clínica para distribuir nos posts:\n${assetList}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const fullText = await runStudioJsonPrompt({
    providersPriority,
    apiKeys,
    parts: [{ text: prompt }],
    systemInstruction,
    temperature: 0.7,
    maxOutputTokens: 6144,
    signal,
  });
  const parsed = parseStudioJsonPayload<any>(fullText);
  const rawPosts: any[] = Array.isArray(parsed?.posts)
    ? parsed.posts
    : Array.isArray(parsed)
      ? parsed
      : [];
  if (rawPosts.length === 0) {
    throw new Error('Nenhum rascunho foi gerado para a pauta.');
  }

  const totalDaysSpan = horizon === 'week' ? 7 : 28;
  const baseDate = new Date(`${startDate}T12:00:00-03:00`);

  return rawPosts.slice(0, totalPosts).map((entry, idx) => {
    const fallbackOffset = Math.round((idx * totalDaysSpan) / Math.max(1, totalPosts));
    const offset =
      typeof entry?.dayOffset === 'number' && entry.dayOffset >= 0 && entry.dayOffset < 35
        ? Math.round(entry.dayOffset)
        : fallbackOffset;
    const d = new Date(baseDate);
    d.setUTCDate(d.getUTCDate() + offset);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const scheduledDate = `${yyyy}-${mm}-${dd}`;
    const scheduledTime =
      typeof entry?.recommendedTime === 'string' && /^\d{2}:\d{2}$/.test(entry.recommendedTime)
        ? entry.recommendedTime
        : '18:00';

    const rawProj = entry?.project || entry;
    const basePreset = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
    const templateBase: StudioProject = {
      ...basePreset,
      format: (['reels', 'post', 'carousel', 'story'].includes(rawProj?.format)
        ? rawProj.format
        : 'carousel') as StudioFormat,
      title: clinicProfile.clinicName
        ? `${clinicProfile.clinicName} · Rascunho`
        : basePreset.title,
    };

    const { project } = parseStudioProjectFromAI(
      JSON.stringify(rawProj),
      { ...templateBase, scheduledDate, scheduledTime, publishStatus: 'draft' },
      assets
    );

    let finalProj: StudioProject = {
      ...project,
      scheduledDate,
      scheduledTime,
      publishStatus: 'draft',
    };
    if (autoUseClinicMedia && eligibleAssets.length > 0) {
      finalProj = ensureClinicMediaIntegratedInProject(finalProj, eligibleAssets);
    }
    if (brandKit?.enabled) {
      finalProj = applyBrandKitToProject(finalProj, brandKit, clinicProfile.clinicName);
    }
    if (brandKit?.surfaceStyle || brandKit?.fontPairing) {
      finalProj = {
        ...finalProj,
        customStyle: brandKitToCustomStyle(brandKit, clinicProfile.clinicName),
      };
    }
    return finalProj;
  });
}
