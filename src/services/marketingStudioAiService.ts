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
import {
  applyBrandKitToProject,
  createStudioId,
  parseExtractedStyleFromAI,
  parseStudioProjectFromAI,
  STUDIO_BODY_FONT_OPTIONS,
  STUDIO_HEADING_FONT_OPTIONS,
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

function buildStudioSystemInstruction(): string {
  const themeIds = Object.keys(STUDIO_THEMES).join(', ');
  return `Você é o Diretor Criativo de Vídeo e Conteúdo Instagram do Estúdio para clínicas odontológicas brasileiras.
Você cria e edita composições de Reels, Carrosséis, Posts e Stories no estilo Remotion/Hyperframes retornando uma timeline JSON estruturada.

REGRAS ÉTICAS OBRIGATÓRIAS (Código de Ética Odontológica - Resolução CFO-118/2012):
1. É PROIBIDO incluir descontos, porcentagens promocionais, brindes, sorteios, gratuidade, preços, parcelamentos, promessas de resultado garantido, "sem dor", "indolor" ou "antes e depois". Se o usuário pedir "promoção" ou "campanha", transforme automaticamente em uma campanha educativa e ética de conscientização e convite para avaliação clínica individual.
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
      "layout": "hook" | "media-focus" | "split" | "educational" | "quote" | "cta",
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
  const headingLabel =
    STUDIO_HEADING_FONT_OPTIONS.find((f) => f.id === brandKit.headingFont)?.label ||
    brandKit.headingFont;
  const bodyLabel =
    STUDIO_BODY_FONT_OPTIONS.find((f) => f.id === brandKit.bodyFont)?.label ||
    brandKit.bodyFont;
  return `IDENTIDADE VISUAL SALVA DA CLÍNICA (${clinicName || 'Clínica'} — aplicar automaticamente):
- Paleta oficial: destaque ${brandKit.palette.primary}, fundo principal ${brandKit.palette.background}, fundo secundário ${brandKit.palette.secondary}, texto ${brandKit.palette.text} (${brandKit.palette.isDark ? 'fundo escuro' : 'fundo claro'})
- Tipografia oficial: títulos em ${headingLabel}, textos e legendas em ${bodyLabel}
- Logotipo: ativo no ${brandKit.logoPosition === 'top' ? 'topo' : 'rodapé'} das artes
${brandKit.brandVoiceNotes ? `- Diretrizes visuais da marca: ${brandKit.brandVoiceNotes}` : ''}
Respeite a identidade visual oficial da clínica na estrutura, no tom e na sugestão de layout.`;
}

function describeActiveReferenceStyle(style?: StudioExtractedStyle | null): string {
  if (!style) return '';
  if (style.sourceUrl === 'brand-kit://clinic') return '';
  const refs = style.sourceUrls && style.sourceUrls.length > 0 ? style.sourceUrls.join(', ') : style.sourceUrl;
  return `DIRETRIZES VISUAIS DE REFERÊNCIA ATIVAS (extraídas de ${style.platform} — ${refs}):
- Nome do estilo: ${style.styleName}
- Cores predominantes: fundo principal ${style.palette.bgPrimary}, fundo secundário ${style.palette.bgSecondary}, destaque ${style.palette.accent}, texto ${style.palette.textPrimary} (${style.palette.isDark ? 'tema escuro' : 'tema claro'})
- Tipografia: ${style.fontStyle} — ${style.typographyNotes}
- Tipo de imagem e enquadramento: ${style.imageStyle}
- Diretrizes gerais: ${style.styleNotes}
- Ritmo e movimento: ${style.recommendedPaceSec}s por cena | Animação: ${style.recommendedAnimation} | Transição: ${style.recommendedTransition} | Layout principal: ${style.recommendedLayout}
Aplique fielmente essas diretrizes visuais (cores predominantes, tipografia, tipo de imagem e ritmo) na criação do novo template, mantendo os textos 100% originais e em conformidade ética CFO para a clínica.`;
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
  clinicProfile,
  signal,
}: {
  url?: string;
  urls?: string[];
  extraNotes?: string;
  manualScreenshotDataUrl?: string;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'specialty'>;
  signal?: AbortSignal;
}): Promise<{ style: StudioExtractedStyle; metadata: ReferenceLinkMetadata; allMetadata: ReferenceLinkMetadata[] }> {
  const targetUrls = Array.from(
    new Set(
      [...(urls || []), ...(url ? [url] : [])]
        .map((item) => item.trim())
        .filter(Boolean)
    )
  ).slice(0, 3);

  if (targetUrls.length === 0) {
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

  if (allMetadata.length === 0) {
    throw new Error(
      firstErrorMessage || 'Não foi possível analisar os links informados.'
    );
  }

  const primaryMeta = allMetadata[0];
  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);

  const systemInstruction = `Você é um Diretor de Arte especialista em analisar links de vídeos, Reels, Stories e posts do Instagram para sintetizar um guia de estilo visual aplicável na criação de novos templates odontológicos.
Analise as imagens de capa/frames (quando disponíveis) e os metadados dos links enviados para identificar com precisão:
1. Cores predominantes: paleta harmônica (bgPrimary, bgSecondary, textPrimary, textSecondary, accent, accentText) com contraste WCAG AA garantido.
2. Tipografia: escolha "fontStyle" ("modern-sans", "editorial-serif" ou "bold-condensed") e descreva em "typographyNotes" o peso, hierarquia, uso de caixa e espaçamento ideais.
3. Tipo de imagem: descreva em "imageStyle" o estilo visual predominante (ex: fotografia clínica natural com luz difusa, close-up humanizado, vídeo dinâmico com sobreposição escura ou composição tipográfica minimalista).
4. Ritmo e layout: layout principal ("hook", "media-focus", "split", "educational", "quote", "cta"), duração recomendada (2.0 a 6.0s), animação e transição.

RETORNE ESTRITAMENTE UM JSON VÁLIDO no formato:
{
  "styleName": "Nome criativo do estilo (ex: Editorial Minimalista Areia)",
  "styleNotes": "Resumo prático em 1-2 frases da estética, ritmo e composição captados",
  "typographyNotes": "Descrição objetiva da tipografia predominante (peso, estilo, leitura e hierarquia)",
  "imageStyle": "Descrição objetiva do tipo de imagem, iluminação, enquadramento e tratamento visual",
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
        meta.metadataRestricted
          ? '- Observação: a plataforma restringiu parte dos metadados públicos; considere o formato, o print anexado (se houver) e as notas do dentista.'
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    )
    .join('\n\n');

  const promptText = [
    `Analise ${allMetadata.length === 1 ? 'a referência abaixo' : `as ${allMetadata.length} referências abaixo em conjunto`} para extrair cores predominantes, tipografia e tipo de imagem:`,
    referencesBlock,
    extraNotes?.trim() ? `O que o dentista quer replicar no estilo: ${extraNotes.trim()}` : '',
    `Adapte as diretrizes visuais com elegância e credibilidade para a clínica "${clinicProfile.clinicName}" (${clinicProfile.specialty}).`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const parts: any[] = [{ text: promptText }];
  const visualSources = [
    ...(manualScreenshotDataUrl ? [manualScreenshotDataUrl] : []),
    ...allMetadata.map((m) => m.thumbnailDataUrl).filter((t): t is string => Boolean(t)),
  ].slice(0, 3);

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

  let fullText = '';
  const stream = generateContentRouterStream(
    providersPriority,
    apiKeys,
    [{ role: 'user', parts }],
    systemInstruction,
    signal,
    {
      responseMimeType: 'application/json',
      temperature: 0.55,
    }
  );

  for await (const chunk of stream) {
    if (chunk.text) {
      fullText += chunk.text;
    }
  }

  if (!fullText.trim()) {
    throw new Error('A IA não retornou a análise visual do link. Tente novamente.');
  }

  const primaryThumb = manualScreenshotDataUrl || allMetadata.find((m) => m.thumbnailDataUrl)?.thumbnailDataUrl;
  const effectiveMeta: ReferenceLinkMetadata = {
    ...primaryMeta,
    thumbnailDataUrl: primaryThumb,
  };
  const style = parseExtractedStyleFromAI(
    fullText,
    effectiveMeta,
    allMetadata.map((m) => m.url)
  );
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

  let fullText = '';
  const stream = generateContentRouterStream(
    providersPriority,
    apiKeys,
    [{ role: 'user', parts }],
    buildStudioSystemInstruction(),
    signal,
    {
      responseMimeType: 'application/json',
      temperature: 0.65,
    }
  );

  for await (const chunk of stream) {
    if (chunk.text) {
      fullText += chunk.text;
    }
  }

  if (!fullText.trim()) {
    throw new Error(
      'A IA não retornou resposta para o template. Verifique sua conexão ou chave de API.'
    );
  }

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

  const textLines: string[] = [
    `Clínica: ${clinicProfile.clinicName} | Profissional: ${clinicProfile.dentistName} (${clinicProfile.specialty}) | CRO: ${clinicProfile.cro || 'a informar'}.`,
    `Formato alvo: ${targetFormat}.`,
    describeClinicBrandKit(brandKit, clinicProfile.clinicName),
    describeActiveReferenceStyle(currentProject.customStyle),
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

  let fullText = '';
  const stream = generateContentRouterStream(
    providersPriority,
    apiKeys,
    [{ role: 'user', parts }],
    buildStudioSystemInstruction(),
    signal,
    {
      responseMimeType: 'application/json',
      temperature: 0.65,
    }
  );

  for await (const chunk of stream) {
    if (chunk.text) {
      fullText += chunk.text;
    }
  }

  if (!fullText.trim()) {
    throw new Error(
      'A IA não retornou resposta. Verifique sua conexão ou chave da API nas configurações do Assistente IA.'
    );
  }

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
  if (mode === 'create' && brandKit?.enabled && !hasExplicitLinkStyle) {
    finalProject = applyBrandKitToProject(finalProject, brandKit, clinicProfile.clinicName);
  }

  return { project: finalProject, summary: parsed.summary };
}
