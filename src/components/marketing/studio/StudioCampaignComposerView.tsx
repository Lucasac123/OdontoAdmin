import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarCheck2,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Instagram,
  Layers,
  Link2,
  Loader2,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioClinicMediaItem,
  StudioEditorialStyleVariant,
  StudioExtractedStyle,
  StudioMediaAsset,
  StudioProject,
} from '../../../types/marketingStudio';
import {
  exportProjectSlidesToBlobUrls,
  extractStyleFromReferenceImageWithAI,
  generateWeeklyCampaignWithAI,
  MAX_CAMPAIGN_POSTS,
  MIN_CAMPAIGN_POSTS,
  POST_CATEGORY_META,
  regenerateSinglePostWithAI,
  regenerateSingleSlideImageWithAI,
} from '../../../services/studioCampaignPlannerService';
import { uploadFileToStudioBlob } from '../../../services/studioAiMediaService';
import {
  CanvaBrandTemplateSummary,
  CanvaPluginStatus,
  connectCanvaPluginPopup,
  createCanvaDesignViaMcp,
  listCanvaBrandTemplates,
  syncCanvaDesignExport,
} from '../../../services/studioPluginsService';
import {
  detectMentionedPlugins,
  getActiveMentionAutocomplete,
  insertPluginMentionAtRange,
  StudioPluginId,
} from '../../../utils/studioPluginsUtils';
import {
  cycleEditorialStyleVariant,
  resolveEditorialStyleVariant,
  STUDIO_EDITORIAL_STYLE_VARIANTS,
} from '../../../utils/studioEditorialLayouts';
import {
  loadProjectMediaMap,
  renderStudioFrame,
} from '../../../utils/marketingStudioRenderer';
import { createStudioId, getFormatConfig } from '../../../utils/marketingStudioUtils';

interface StudioCampaignComposerViewProps {
  clinicProfile: ClinicProfile;
  brandKit: StudioBrandKit;
  availableAssets: StudioMediaAsset[];
  logoImage: HTMLImageElement | null;
  instagramConnected: boolean;
  enabledPlugins: StudioPluginId[];
  canvaStatus: CanvaPluginStatus | null;
  onRefreshCanvaStatus: () => Promise<void>;
  onOpenPluginsModal: () => void;
  initialPrompt?: string;
  onEditPostInVisualEditor: (
    project: StudioProject,
    onDoneEditing?: (updated: StudioProject) => void
  ) => void;
  onApproveAndScheduleBatch: (projects: StudioProject[]) => Promise<void>;
  onGoToBrandAndMedia: () => void;
  onAddClinicMedia?: (item: StudioClinicMediaItem) => Promise<void>;
}

const QUICK_CAMPAIGN_PRESETS = [
  {
    label: 'Semana completa (5 posts)',
    count: 5,
    prompt:
      'Quero 5 posts para postar essa semana: 2 educativos, 2 de antes e depois e 1 mostrando a minha clínica.',
  },
  {
    label: '3 posts de autoridade',
    count: 3,
    prompt:
      'Crie 3 posts para essa semana: 1 educativo sobre prevenção e check-up, 1 de antes e depois e 1 de bastidores da equipe.',
  },
  {
    label: '1 post educativo rápido',
    count: 1,
    prompt:
      'Crie 1 carrossel educativo elegante tirando dúvidas sobre estética dental e cuidados diários.',
  },
  {
    label: 'Semana intensa (7 posts)',
    count: 7,
    prompt:
      'Monte 7 posts para a semana inteira: 3 educativos, 2 de antes e depois, 1 mostrando a clínica e 1 de bastidores.',
  },
];

/**
 * Renders a crisp live Canvas preview thumbnail for a StudioProject slide inside the batch grid.
 */
const CampaignPostCanvasPreview: React.FC<{
  project: StudioProject;
  slideIndex: number;
  clinicProfile: ClinicProfile;
  availableAssets: StudioMediaAsset[];
  logoImage: HTMLImageElement | null;
}> = ({ project, slideIndex, clinicProfile, availableAssets, logoImage }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const formatCfg = useMemo(() => getFormatConfig(project.format), [project.format]);

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = formatCfg.width;
      canvas.height = formatCfg.height;

      const mediaMap = await loadProjectMediaMap(project, availableAssets);
      if (cancelled) return;

      renderStudioFrame(ctx, project, 0, clinicProfile, mediaMap, {
        showSafeZones: false,
        staticSlideIndex: slideIndex,
        logoImage,
        settleAnimations: true,
      });
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [project, slideIndex, clinicProfile, availableAssets, logoImage, formatCfg.width, formatCfg.height]);

  const aspectClass =
    project.format === 'story' || project.format === 'reels'
      ? 'aspect-[9/16]'
      : project.format === 'landscape'
        ? 'aspect-video'
        : 'aspect-[4/5]';

  return (
    <div className={`relative w-full overflow-hidden rounded-xl bg-stone-100 border border-stone-200 ${aspectClass}`}>
      <canvas
        ref={canvasRef}
        className="w-full h-full object-contain block"
      />
    </div>
  );
};

export const StudioCampaignComposerView: React.FC<StudioCampaignComposerViewProps> = ({
  clinicProfile,
  brandKit,
  availableAssets,
  logoImage,
  instagramConnected,
  enabledPlugins,
  canvaStatus,
  onRefreshCanvaStatus,
  onOpenPluginsModal,
  initialPrompt,
  onEditPostInVisualEditor,
  onApproveAndScheduleBatch,
  onGoToBrandAndMedia,
  onAddClinicMedia,
}) => {
  const [prompt, setPrompt] = useState<string>(
    initialPrompt ||
      'Quero 5 posts para postar essa semana: 2 educativos, 2 de antes e depois e 1 mostrando a minha clínica.'
  );
  const [cursorPos, setCursorPos] = useState<number>(0);
  const [mentionActiveIdx, setMentionActiveIdx] = useState<number>(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const promptTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [postCount, setPostCount] = useState<number | null>(null); // null = follow prompt automatically
  const [styleVariant, setStyleVariant] = useState<StudioEditorialStyleVariant>('magazine');
  const [generateAiVisuals, setGenerateAiVisuals] = useState(true);
  const [autoPublishEnabled, setAutoPublishEnabled] = useState(true);

  // Plugin / Canva MCP state
  const [showCanvaConnectCard, setShowCanvaConnectCard] = useState(false);
  const [connectingCanvaInline, setConnectingCanvaInline] = useState(false);
  const [canvaTemplates, setCanvaTemplates] = useState<CanvaBrandTemplateSummary[]>([]);
  const [selectedCanvaTemplateId, setSelectedCanvaTemplateId] = useState<string>('');
  const [syncingCanvaPostId, setSyncingCanvaPostId] = useState<string | null>(null);

  // Optional visual reference
  const [referenceImageDataUrl, setReferenceImageDataUrl] = useState<string | null>(null);
  const [referenceStyle, setReferenceStyle] = useState<StudioExtractedStyle | null>(null);
  const [extractingRef, setExtractingRef] = useState(false);
  const refInputRef = useRef<HTMLInputElement | null>(null);

  // Campaign generation state
  const [generating, setGenerating] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [strategySummary, setStrategySummary] = useState<string | null>(null);
  const [draftPosts, setDraftPosts] = useState<StudioProject[]>([]);
  const [slideIndexByPost, setSlideIndexByPost] = useState<Record<string, number>>({});

  // Per-post regeneration & video picker state
  const [recreateOpenId, setRecreateOpenId] = useState<string | null>(null);
  const [recreateInstruction, setRecreateInstruction] = useState('');
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [addingSinglePost, setAddingSinglePost] = useState(false);
  const [videoPickerOpenPostId, setVideoPickerOpenPostId] = useState<string | null>(null);
  const [uploadingVideoForPostId, setUploadingVideoForPostId] = useState<string | null>(null);
  const [localAttachedVideos, setLocalAttachedVideos] = useState<Record<string, StudioMediaAsset>>({});

  // Scheduling & export state
  const [schedulingBatch, setSchedulingBatch] = useState(false);
  const [scheduleProgressText, setScheduleProgressText] = useState<string | null>(null);

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      setPrompt(initialPrompt.trim());
    }
  }, [initialPrompt]);

  const detectedPlugins = useMemo(() => detectMentionedPlugins(prompt), [prompt]);
  const canvaPluginEnabled = enabledPlugins.includes('canva');
  const canvaConnected = Boolean(canvaStatus?.connected);

  // Load user's Canva Brand Templates (Pro+) when Canva is connected & requested
  useEffect(() => {
    let cancelled = false;
    if (canvaConnected && detectedPlugins.hasCanva && canvaTemplates.length === 0) {
      listCanvaBrandTemplates()
        .then((tpls) => {
          if (!cancelled) setCanvaTemplates(tpls);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [canvaConnected, detectedPlugins.hasCanva, canvaTemplates.length]);

  const activeMention = useMemo(() => {
    if (mentionDismissed) return null;
    return getActiveMentionAutocomplete(prompt, cursorPos, enabledPlugins);
  }, [prompt, cursorPos, enabledPlugins, mentionDismissed]);

  const handleSelectMentionSuggestion = (mention: string) => {
    if (!activeMention) return;
    const { nextText, nextCursor } = insertPluginMentionAtRange(
      prompt,
      activeMention.startIndex,
      activeMention.endIndex,
      mention
    );
    setPrompt(nextText);
    setCursorPos(nextCursor);
    setMentionDismissed(true);
    setMentionActiveIdx(0);
    requestAnimationFrame(() => {
      const el = promptTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  // All clinic photos (including Before/After photos) + clinic videos
  const clinicPhotoCount = useMemo(
    () =>
      availableAssets.filter(
        (a) => a.kind === 'image' && !a.aiGenerated
      ).length,
    [availableAssets]
  );
  const clinicVideos = useMemo(() => {
    const map = new Map<string, StudioMediaAsset>();
    for (const a of availableAssets) {
      if (a.kind === 'video') map.set(a.id, a);
    }
    for (const v of Object.values(localAttachedVideos)) {
      map.set(v.id, v);
    }
    return Array.from(map.values());
  }, [availableAssets, localAttachedVideos]);
  const clinicVideoCount = clinicVideos.length;

  const handleUploadVisualReference = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrorText('Envie uma imagem (JPG, PNG ou WebP) como referência visual.');
      return;
    }
    setExtractingRef(true);
    setErrorText(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler imagem de referência.'));
        reader.readAsDataURL(file);
      });
      setReferenceImageDataUrl(dataUrl);
      const extracted = await extractStyleFromReferenceImageWithAI({
        imageDataUrl: dataUrl,
        fileName: file.name,
      });
      setReferenceStyle(extracted.style);
      setStyleVariant(extracted.variant);
    } catch (err: any) {
      setErrorText(err?.message || 'Não foi possível analisar a referência visual.');
    } finally {
      setExtractingRef(false);
    }
  };

  const runCampaignGeneration = async (options?: { forceNative?: boolean }) => {
    if (!prompt.trim()) {
      setErrorText('Descreva quais posts deseja criar para a semana.');
      return;
    }

    const wantsCanva = !options?.forceNative && detectedPlugins.hasCanva;
    if (wantsCanva && (!canvaConnected || !canvaPluginEnabled)) {
      // Antigravity-style inline Plugin Connect Card instead of silently ignoring Canva!
      setShowCanvaConnectCard(true);
      setErrorText(null);
      return;
    }

    setShowCanvaConnectCard(false);
    setGenerating(true);
    setErrorText(null);
    setProgressText(
      wantsCanva
        ? 'Planejando roteiros e preparando briefing para o plugin @canva...'
        : 'Montando estratégia editorial e roteiros...'
    );

    try {
      const cleanBriefPrompt = detectedPlugins.cleanedPrompt || prompt.trim();
      const result = await generateWeeklyCampaignWithAI({
        prompt: cleanBriefPrompt,
        explicitCount: postCount,
        clinicProfile,
        brandKit,
        referenceStyle,
        referenceImageDataUrl,
        availableAssets,
        generateAiVisuals: wantsCanva ? false : generateAiVisuals,
        preferredVariant: styleVariant,
        onProgress: (ev) => setProgressText(ev.message),
      });

      let finalProjects = result.projects;

      // If @canva (or natural-language Canva request) is active & connected, build designs via Canva MCP!
      if (wantsCanva && canvaConnected) {
        const canvaBuilt: StudioProject[] = [];
        for (let i = 0; i < result.projects.length; i++) {
          const proj = result.projects[i];
          setProgressText(
            `Criando arte ${i + 1}/${result.projects.length} no Canva (${proj.title})...`
          );

          const slidesSummary = proj.scenes
            .map(
              (sc, sIdx) =>
                `Slide ${sIdx + 1}: "${sc.title}"${sc.subtitle ? ` — ${sc.subtitle}` : ''}${
                  sc.blockData?.checklistItems?.length
                    ? ` | Itens: ${sc.blockData.checklistItems.join('; ')}`
                    : ''
                }${
                  sc.blockData?.myth && sc.blockData?.truth
                    ? ` | Mito: ${sc.blockData.myth} / Verdade: ${sc.blockData.truth}`
                    : ''
                }`
            )
            .join('\n');

          const briefForCanva = [
            `Crie um design editorial odontológico moderno em português do Brasil para ${clinicProfile.clinicName || 'Clínica Odontológica'} (${clinicProfile.cro || 'CRO'}).`,
            `Título: ${proj.title}.`,
            `Estrutura de páginas:\n${slidesSummary}`,
            brandKit.enabled
              ? `Paleta da clínica: primária ${brandKit.palette.primary}, fundo ${brandKit.palette.background}, texto ${brandKit.palette.text}.`
              : '',
            'Regras éticas CFO-118/2012 e CFO-196/2019: sem preços, descontos, promoções ou promessas garantidas.',
          ]
            .filter(Boolean)
            .join('\n');

          // Pass public HTTPS clinic photo URLs so Canva MCP can upload & place them
          const refPhotoUrls: string[] = [];
          for (const sc of proj.scenes) {
            if (sc.assetId) {
              const found = availableAssets.find((a) => a.id === sc.assetId);
              if (found?.blobUrl?.startsWith('https://')) refPhotoUrls.push(found.blobUrl);
            }
            if (sc.blockData?.beforeImageUrl?.startsWith('https://')) {
              refPhotoUrls.push(sc.blockData.beforeImageUrl);
            }
            if (sc.blockData?.afterImageUrl?.startsWith('https://')) {
              refPhotoUrls.push(sc.blockData.afterImageUrl);
            }
          }

          try {
            const canvaRes = await createCanvaDesignViaMcp({
              title: proj.title,
              brief: briefForCanva,
              format: proj.format,
              brandTemplateId: selectedCanvaTemplateId || undefined,
              referenceImageUrls: refPhotoUrls,
            });
            canvaBuilt.push({
              ...proj,
              canvaDesignId: canvaRes.designId || undefined,
              canvaDesignUrl: canvaRes.editUrl || canvaRes.viewUrl || undefined,
              ...(canvaRes.exportedImageUrls.length > 0
                ? { publishedMediaUrls: canvaRes.exportedImageUrls }
                : {}),
              updatedAt: new Date().toISOString(),
            });
          } catch (canvaErr: any) {
            console.warn('[StudioCampaignComposer] Canva MCP fallback for post:', proj.title, canvaErr);
            setErrorText(
              `Aviso no post "${proj.title}": ${canvaErr?.message || 'erro no Canva MCP'}. Mantivemos a arte no motor editorial nativo para você não perder o lote.`
            );
            canvaBuilt.push(proj);
          }
        }
        finalProjects = canvaBuilt;
      }

      setDraftPosts(finalProjects);
      setStrategySummary(result.strategySummary);
      setSlideIndexByPost({});
    } catch (err: any) {
      setErrorText(err?.message || 'Não foi possível gerar os posts agora. Tente novamente.');
    } finally {
      setGenerating(false);
      setProgressText(null);
    }
  };

  const handleGenerateCampaign = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await runCampaignGeneration();
  };

  const handleConnectCanvaInline = async () => {
    setConnectingCanvaInline(true);
    setErrorText(null);
    try {
      const res = await connectCanvaPluginPopup();
      if (res.ok) {
        await onRefreshCanvaStatus();
        setShowCanvaConnectCard(false);
      } else {
        setErrorText(
          res.error || 'Não foi possível conectar sua conta Canva agora. Verifique em Plugins.'
        );
      }
    } finally {
      setConnectingCanvaInline(false);
    }
  };

  const handleSyncCanvaPost = async (target: StudioProject) => {
    if (!target.canvaDesignId) return;
    setSyncingCanvaPostId(target.id);
    setErrorText(null);
    try {
      const urls = await syncCanvaDesignExport(
        target.canvaDesignId,
        target.format === 'reels' ? 'mp4' : 'png'
      );
      if (urls.length > 0) {
        setDraftPosts((prev) =>
          prev.map((p) =>
            p.id === target.id
              ? { ...p, publishedMediaUrls: urls, updatedAt: new Date().toISOString() }
              : p
          )
        );
        setSlideIndexByPost((prev) => ({ ...prev, [target.id]: 0 }));
      }
    } catch (err: any) {
      setErrorText(err?.message || 'Falha ao sincronizar arte atualizada do Canva.');
    } finally {
      setSyncingCanvaPostId(null);
    }
  };

  const handleRecreatePost = async (target: StudioProject, instruction: string) => {
    setBusyPostId(target.id);
    setErrorText(null);
    try {
      const updated = await regenerateSinglePostWithAI({
        existingProject: target,
        instruction,
        clinicProfile,
        brandKit,
        referenceStyle,
        availableAssets,
        regenerateVisual: generateAiVisuals,
      });
      setDraftPosts((prev) => prev.map((p) => (p.id === target.id ? updated : p)));
      setSlideIndexByPost((prev) => ({ ...prev, [target.id]: 0 }));
      setRecreateOpenId(null);
      setRecreateInstruction('');
    } catch (err: any) {
      setErrorText(err?.message || 'Não foi possível recriar este post.');
    } finally {
      setBusyPostId(null);
    }
  };

  const handleRegeneratePostImage = async (target: StudioProject) => {
    setBusyPostId(target.id);
    setErrorText(null);
    try {
      const activeSlide = slideIndexByPost[target.id] || 0;
      const updated = await regenerateSingleSlideImageWithAI({
        project: target,
        sceneIndex: activeSlide,
        clinicProfile,
        brandKit,
        referenceImageDataUrl,
      });
      setDraftPosts((prev) => prev.map((p) => (p.id === target.id ? updated : p)));
    } catch (err: any) {
      setErrorText(err?.message || 'Não foi possível gerar nova imagem IA para este slide.');
    } finally {
      setBusyPostId(null);
    }
  };

  const handleCycleLayoutVariant = (target: StudioProject) => {
    const current = resolveEditorialStyleVariant(target);
    const next = cycleEditorialStyleVariant(current);
    setDraftPosts((prev) =>
      prev.map((p) =>
        p.id === target.id
          ? { ...p, editorialStyleVariant: next, updatedAt: new Date().toISOString() }
          : p
      )
    );
  };

  const handleUpdatePostSchedule = (
    postId: string,
    patch: { scheduledDate?: string; scheduledTime?: string }
  ) => {
    setDraftPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, ...patch } : p))
    );
  };

  const handleRemoveDraftPost = (postId: string) => {
    setDraftPosts((prev) =>
      prev
        .filter((p) => p.id !== postId)
        .map((p, idx) => ({ ...p, campaignOrder: idx + 1 }))
    );
  };

  const handleAddOneMorePost = async () => {
    if (draftPosts.length >= MAX_CAMPAIGN_POSTS) return;
    setAddingSinglePost(true);
    setErrorText(null);
    try {
      const lastDate = draftPosts[draftPosts.length - 1]?.scheduledDate || undefined;
      const result = await generateWeeklyCampaignWithAI({
        prompt: 'Crie 1 post educativo complementar de alto valor para reforçar autoridade da clínica nesta semana.',
        explicitCount: 1,
        clinicProfile,
        brandKit,
        referenceStyle,
        referenceImageDataUrl,
        availableAssets,
        generateAiVisuals,
        preferredVariant: styleVariant,
        startDateIso: lastDate,
      });
      if (result.projects[0]) {
        const extra: StudioProject = {
          ...result.projects[0],
          campaignOrder: draftPosts.length + 1,
        };
        setDraftPosts((prev) => [...prev, extra]);
      }
    } catch (err: any) {
      setErrorText(err?.message || 'Falha ao adicionar post extra.');
    } finally {
      setAddingSinglePost(false);
    }
  };

  const handleAttachVideoToPost = (postId: string, slideIdx: number, video: StudioMediaAsset) => {
    setDraftPosts((prev) =>
      prev.map((post) => {
        if (post.id !== postId) return post;
        const nextScenes = post.scenes.map((scene, idx) =>
          idx === slideIdx ? { ...scene, assetId: video.id } : scene
        );
        const videoPublicUrl = video.blobUrl || (video.url.startsWith('https://') ? video.url : '');
        return {
          ...post,
          format: post.scenes.length === 1 ? 'reels' : post.format,
          scenes: nextScenes,
          ...(videoPublicUrl && post.scenes.length === 1
            ? { publishedMediaUrls: [videoPublicUrl] }
            : {}),
          updatedAt: new Date().toISOString(),
        };
      })
    );
    setVideoPickerOpenPostId(null);
  };

  const handleRemoveVideoFromPost = (postId: string, slideIdx: number) => {
    setDraftPosts((prev) =>
      prev.map((post) => {
        if (post.id !== postId) return post;
        return {
          ...post,
          format: post.format === 'reels' ? 'post' : post.format,
          scenes: post.scenes.map((scene, idx) =>
            idx === slideIdx ? { ...scene, assetId: null } : scene
          ),
          publishedMediaUrls: undefined,
          updatedAt: new Date().toISOString(),
        };
      })
    );
  };

  const handleQuickUploadVideoForPost = async (
    postId: string,
    slideIdx: number,
    file: File
  ) => {
    if (!file.type.startsWith('video/') && !/\.(mp4|mov|webm|m4v)$/i.test(file.name)) {
      setErrorText('Selecione um arquivo de vídeo válido (MP4, MOV ou WebM).');
      return;
    }
    if (file.size > 115 * 1024 * 1024) {
      setErrorText('O vídeo excede o limite de 115 MB.');
      return;
    }
    setUploadingVideoForPostId(postId);
    setErrorText(null);
    try {
      const uploaded = await uploadFileToStudioBlob(file, file.name, 'videos');
      if (uploaded.storage !== 'blob' || !uploaded.url.startsWith('https://')) {
        throw new Error('Armazenamento de vídeo na nuvem indisponível neste ambiente.');
      }
      const now = new Date().toISOString();
      const id = createStudioId('vid');
      const title =
        file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 120) ||
        'Vídeo da Clínica';
      const newAsset: StudioMediaAsset = {
        id,
        name: title,
        kind: 'video',
        url: uploaded.url,
        blobUrl: uploaded.url,
        thumbnailDataUrl: '',
        mimeType: file.type || 'video/mp4',
        width: 1080,
        height: 1920,
        source: 'library',
        category: 'clinic',
        autoUseInAI: true,
      };
      setLocalAttachedVideos((prev) => ({ ...prev, [id]: newAsset }));
      if (onAddClinicMedia) {
        await onAddClinicMedia({
          id,
          kind: 'video',
          title,
          category: 'clinic',
          description: 'Vídeo enviado direto no post da Campanha IA',
          tags: ['video', 'reels'],
          dataUrl: '',
          blobUrl: uploaded.url,
          thumbnailDataUrl: '',
          mimeType: file.type || 'video/mp4',
          width: 1080,
          height: 1920,
          autoUseInAI: true,
          createdAt: now,
          updatedAt: now,
        });
      }
      handleAttachVideoToPost(postId, slideIdx, newAsset);
    } catch (err: any) {
      setErrorText(err?.message || 'Não foi possível enviar o vídeo.');
    } finally {
      setUploadingVideoForPostId(null);
    }
  };

  const handleApproveAndScheduleAll = async () => {
    if (draftPosts.length === 0) return;
    setSchedulingBatch(true);
    setErrorText(null);
    try {
      const prepared: StudioProject[] = [];
      for (let i = 0; i < draftPosts.length; i++) {
        const post = draftPosts[i];
        setScheduleProgressText(
          `Preparando mídia em alta definição (${i + 1}/${draftPosts.length}): ${post.title}...`
        );
        let mediaUrls: string[] = post.publishedMediaUrls || [];

        // If any slide has an attached clinic video with a public blob URL, preserve it for Reels/video publishing
        const attachedVideoUrls = post.scenes
          .map((s) => clinicVideos.find((v) => v.id === s.assetId))
          .filter((v): v is StudioMediaAsset => Boolean(v && (v.blobUrl || v.url.startsWith('https://'))))
          .map((v) => v.blobUrl || v.url);

        if (mediaUrls.length === 0 && attachedVideoUrls.length > 0 && post.scenes.length === 1) {
          mediaUrls = attachedVideoUrls;
        }

        if (mediaUrls.length === 0) {
          try {
            const uploaded = await exportProjectSlidesToBlobUrls({
              project: post,
              clinicProfile,
              availableAssets,
              logoImage,
            });
            if (uploaded.length > 0) {
              mediaUrls = uploaded;
            }
          } catch (uploadErr) {
            console.warn('[StudioCampaignComposer] Slide upload skipped for post:', post.id, uploadErr);
          }
        }

        prepared.push({
          ...post,
          publishStatus: post.scheduledDate ? 'scheduled' : 'draft',
          autoPublish: Boolean(autoPublishEnabled && post.scheduledDate),
          ...(mediaUrls.length > 0 ? { publishedMediaUrls: mediaUrls } : {}),
          updatedAt: new Date().toISOString(),
        });
      }

      setScheduleProgressText('Salvando calendário de posts...');
      await onApproveAndScheduleBatch(prepared);
      setDraftPosts([]);
      setStrategySummary(null);
    } catch (err: any) {
      setErrorText(err?.message || 'Erro ao agendar lote de posts.');
    } finally {
      setSchedulingBatch(false);
      setScheduleProgressText(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. HERO CAMPAIGN COMPOSER CARD */}
      <form
        onSubmit={handleGenerateCampaign}
        className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 shadow-sm space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-accent">
              <Sparkles className="w-3.5 h-3.5" />
              Diretor Criativo de Posts com IA
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-stone-900 mt-0.5">
              Peça os posts da semana em um só comando
            </h2>
            <p className="text-xs sm:text-sm text-stone-500 mt-1">
              A IA combina sua identidade visual, fotos reais da clínica e casos de Antes e Depois
              para montar as artes, sugerir a melhor ordem e agendar no calendário. Digite{' '}
              <code className="px-1 py-0.5 rounded bg-stone-100 text-stone-700 font-semibold">@</code>{' '}
              para acionar plugins conectados.
            </p>
          </div>

          {/* Connected Clinic Resources Pill (single Plugins button lives in Studio toolbar) */}
          <div className="self-start sm:self-center flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onGoToBrandAndMedia}
              className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 px-3 py-2 text-xs text-stone-700 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1 font-medium">
                <Palette className="w-3.5 h-3.5 text-accent" />
                {brandKit.enabled ? 'Marca ativa' : 'Configurar marca'}
              </span>
              <span className="text-stone-300">·</span>
              <span>
                {clinicPhotoCount} {clinicPhotoCount === 1 ? 'foto' : 'fotos'}
              </span>
              <span className="text-stone-300">·</span>
              <span>
                {clinicVideoCount} {clinicVideoCount === 1 ? 'vídeo' : 'vídeos'}
              </span>
            </button>
          </div>
        </div>

        {/* Natural-Language Prompt Box with @ Mention Autocomplete */}
        <div className="space-y-2.5 relative">
          <div className="relative">
            <textarea
              ref={promptTextareaRef}
              value={prompt}
              onChange={(e) => {
                setPrompt(e.target.value);
                setCursorPos(e.target.selectionStart || 0);
                setMentionDismissed(false);
                setMentionActiveIdx(0);
              }}
              onClick={(e) => setCursorPos((e.target as HTMLTextAreaElement).selectionStart || 0)}
              onKeyUp={(e) => setCursorPos((e.target as HTMLTextAreaElement).selectionStart || 0)}
              onKeyDown={(e) => {
                if (!activeMention) return;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setMentionActiveIdx((i) => (i + 1) % activeMention.suggestions.length);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setMentionActiveIdx(
                    (i) => (i - 1 + activeMention.suggestions.length) % activeMention.suggestions.length
                  );
                } else if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault();
                  const chosen = activeMention.suggestions[mentionActiveIdx];
                  if (chosen) handleSelectMentionSuggestion(chosen.mention);
                } else if (e.key === 'Escape') {
                  setMentionDismissed(true);
                }
              }}
              rows={3}
              placeholder="Ex: Quero 5 posts para postar essa semana: 2 educativos, 2 de antes e depois e 1 mostrando a minha clínica... (digite @ para usar plugins)"
              className="w-full rounded-xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-sm text-stone-900 placeholder:text-stone-400 focus:bg-white focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 resize-none"
            />

            {/* Antigravity/Gemini-style @ Mention Autocomplete Popover */}
            {activeMention && (
              <div className="absolute left-0 right-0 sm:right-auto sm:w-96 top-full mt-1.5 z-30 rounded-xl border border-stone-200 bg-white shadow-xl overflow-hidden">
                <div className="px-3 py-1.5 bg-stone-50 border-b border-stone-100 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                  Plugins disponíveis
                </div>
                <div className="divide-y divide-stone-100">
                  {activeMention.suggestions.map((plugin, idx) => {
                    const isSelected = idx === mentionActiveIdx;
                    const isPlugConnected =
                      plugin.id === 'canva'
                        ? canvaConnected
                        : plugin.id === 'instagram'
                          ? instagramConnected
                          : true;
                    return (
                      <button
                        key={plugin.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectMentionSuggestion(plugin.mention);
                        }}
                        className={`w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isSelected ? 'bg-stone-100' : 'hover:bg-stone-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: plugin.accentColor }}
                            />
                            <span className="text-xs font-bold text-stone-900">
                              {plugin.mention}
                            </span>
                            <span className="text-[11px] text-stone-500 truncate">
                              {plugin.name}
                            </span>
                          </div>
                          <p className="text-[11px] text-stone-500 truncate mt-0.5">
                            {plugin.shortDescription}
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                            isPlugConnected
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-stone-200 text-stone-600'
                          }`}
                        >
                          {isPlugConnected ? 'Conectado' : 'Conectar'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Active @canva indicator + Optional Canva Brand Template picker when connected */}
          {detectedPlugins.hasCanva && canvaConnected && (
            <div className="rounded-xl border border-violet-200 bg-violet-50/70 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-xs text-violet-900">
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-600 text-white px-2 py-0.5 text-[11px] font-bold">
                  @canva
                </span>
                <span>
                  A IA vai gerar artes editáveis diretamente na sua conta Canva
                  {canvaStatus?.displayName ? ` (${canvaStatus.displayName})` : ''}.
                </span>
              </div>
              {canvaTemplates.length > 0 && (
                <select
                  value={selectedCanvaTemplateId}
                  onChange={(e) => setSelectedCanvaTemplateId(e.target.value)}
                  className="rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-800 focus:border-violet-500 focus:outline-none"
                >
                  <option value="">Canva AI (criar design novo)</option>
                  {canvaTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      Template: {t.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Antigravity-style inline Plugin Connect Card when user asks for Canva before connecting */}
          {(showCanvaConnectCard || (detectedPlugins.hasCanva && !canvaConnected)) && (
            <div className="rounded-2xl border border-violet-200 bg-gradient-to-r from-violet-50/90 via-white to-white p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Palette className="w-5 h-5" />
                </div>
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-stone-900">
                      Conectar plugin Canva AI &amp; Templates
                    </h3>
                    <code className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-violet-100 text-violet-800">
                      @canva
                    </code>
                  </div>
                  <p className="text-xs text-stone-600 leading-relaxed">
                    Para criar e editar os posts diretamente no Canva usando seus templates,
                    conecte sua conta Canva em 1 clique.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleConnectCanvaInline}
                  disabled={connectingCanvaInline}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 shadow-xs transition-colors cursor-pointer"
                >
                  {connectingCanvaInline ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Conectando...
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" />
                      Conectar Canva
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onOpenPluginsModal}
                  className="rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold px-3 py-2 cursor-pointer"
                >
                  Configurar
                </button>
                {showCanvaConnectCard && (
                  <button
                    type="button"
                    onClick={() => void runCampaignGeneration({ forceNative: true })}
                    className="rounded-xl text-stone-500 hover:text-stone-800 text-xs font-medium px-2 py-2 cursor-pointer"
                  >
                    Usar Estúdio nativo
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Quick Suggestion Chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_CAMPAIGN_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setPrompt(preset.prompt);
                  setPostCount(preset.count);
                }}
                className="rounded-full border border-stone-200 bg-white hover:border-accent/40 hover:bg-accent/5 px-3 py-1 text-xs font-medium text-stone-600 hover:text-accent transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Controls Grid: Quantity + Editorial Style + Optional Visual Reference */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
          {/* Quantity Selector (1..12) */}
          <div className="rounded-xl border border-stone-200 bg-stone-50/60 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-stone-700">Quantidade de posts</span>
              <span className="text-[11px] text-stone-500">
                {postCount ? `${postCount} ${postCount === 1 ? 'post' : 'posts'}` : 'Automático pelo pedido'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[null, 1, 3, 5, 7].map((val) => {
                const active = postCount === val;
                return (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => setPostCount(val)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-stone-900 text-white'
                        : 'bg-white border border-stone-200 text-stone-600 hover:border-stone-300'
                    }`}
                  >
                    {val === null ? 'Auto' : val}
                  </button>
                );
              })}
              <input
                type="number"
                min={MIN_CAMPAIGN_POSTS}
                max={MAX_CAMPAIGN_POSTS}
                value={postCount ?? ''}
                placeholder="1–12"
                onChange={(e) => {
                  const n = parseInt(e.target.value, 10);
                  setPostCount(
                    Number.isFinite(n)
                      ? Math.max(MIN_CAMPAIGN_POSTS, Math.min(MAX_CAMPAIGN_POSTS, n))
                      : null
                  );
                }}
                className="w-16 rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs font-semibold text-stone-800 text-center focus:border-accent focus:outline-none"
                aria-label="Quantidade personalizada de posts (1 a 12)"
              />
            </div>
          </div>

          {/* Editorial Style Variant Selector */}
          <div className="rounded-xl border border-stone-200 bg-stone-50/60 p-3.5 space-y-2">
            <span className="text-xs font-semibold text-stone-700 block">
              Estilo gráfico das artes
            </span>
            <select
              value={styleVariant}
              onChange={(e) => setStyleVariant(e.target.value as StudioEditorialStyleVariant)}
              className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-800 focus:border-accent focus:outline-none"
            >
              {STUDIO_EDITORIAL_STYLE_VARIANTS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-[11px] text-stone-600 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={generateAiVisuals}
                onChange={(e) => setGenerateAiVisuals(e.target.checked)}
                className="rounded border-stone-300 text-accent focus:ring-accent"
              />
              Gerar imagens editoriais IA nos posts educativos
            </label>
          </div>

          {/* Optional Visual Reference Upload (Clean Native Copy) */}
          <div className="rounded-xl border border-stone-200 bg-stone-50/60 p-3.5 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-stone-700">
                Referência visual (opcional)
              </span>
              {referenceImageDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setReferenceImageDataUrl(null);
                    setReferenceStyle(null);
                  }}
                  className="text-[11px] text-stone-400 hover:text-rose-600 inline-flex items-center gap-0.5"
                >
                  <X className="w-3 h-3" /> Remover
                </button>
              )}
            </div>

            <input
              ref={refInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadVisualReference(file);
                e.target.value = '';
              }}
            />

            {referenceImageDataUrl ? (
              <div className="flex items-center gap-2.5">
                <img
                  src={referenceImageDataUrl}
                  alt="Referência visual"
                  className="w-11 h-11 rounded-lg object-cover border border-stone-200 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-stone-800 truncate">
                    {extractingRef ? 'Analisando estilo...' : referenceStyle?.styleName || 'Estilo capturado'}
                  </p>
                  {referenceStyle && (
                    <div className="flex items-center gap-1 mt-1">
                      {[
                        referenceStyle.palette.bgPrimary,
                        referenceStyle.palette.accent,
                        referenceStyle.palette.textPrimary,
                      ].map((hex, i) => (
                        <span
                          key={i}
                          className="w-3.5 h-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => refInputRef.current?.click()}
                disabled={extractingRef}
                className="w-full flex items-center justify-center gap-2 rounded-lg border border-dashed border-stone-300 bg-white hover:border-accent hover:text-accent px-3 py-2 text-xs font-medium text-stone-600 transition-colors"
              >
                {extractingRef ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                Usar imagem como inspiração de estilo
              </button>
            )}
          </div>
        </div>

        {/* Submit Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="text-xs text-stone-500">
            {progressText ? (
              <span className="inline-flex items-center gap-2 text-accent font-medium">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {progressText}
              </span>
            ) : (
              <span>
                Conformidade automática CFO-118/2012 e CFO-196/2019 (Antes e Depois com fotos reais e CRO).
              </span>
            )}
          </div>
          <button
            type="submit"
            disabled={generating || !prompt.trim()}
            className={`inline-flex items-center justify-center gap-2 rounded-xl disabled:opacity-60 text-white font-semibold text-sm px-5 py-2.5 shadow-sm transition-all cursor-pointer ${
              detectedPlugins.hasCanva && canvaConnected
                ? 'bg-violet-600 hover:bg-violet-700'
                : 'bg-accent hover:bg-accent/90'
            }`}
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {detectedPlugins.hasCanva && canvaConnected
                  ? 'Criando no @canva...'
                  : 'Criando posts...'}
              </>
            ) : detectedPlugins.hasCanva && canvaConnected ? (
              <>
                <Palette className="w-4 h-4" />
                Gerar posts com @canva
              </>
            ) : (
              <>
                <Wand2 className="w-4 h-4" />
                Gerar posts da semana
              </>
            )}
          </button>
        </div>

        {errorText && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            {errorText}
          </div>
        )}
      </form>

      {/* 2. GENERATED CAMPAIGN BATCH PREVIEW & APPROVAL WORKBENCH */}
      {draftPosts.length > 0 && (
        <div className="space-y-4">
          {/* Batch Strategy Summary & Approval Bar */}
          <div className="rounded-2xl border border-accent/25 bg-gradient-to-r from-amber-50/70 via-white to-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 text-accent px-2.5 py-0.5 text-xs font-bold">
                  {draftPosts.length} {draftPosts.length === 1 ? 'post pronto' : 'posts prontos'}
                </span>
                <span className="text-xs text-stone-500">
                  Revise, edite ou recrie qualquer post antes de agendar
                </span>
              </div>
              {strategySummary && (
                <p className="text-sm text-stone-700 leading-relaxed">{strategySummary}</p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
              <label className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPublishEnabled}
                  onChange={(e) => setAutoPublishEnabled(e.target.checked)}
                  className="rounded border-stone-300 text-accent focus:ring-accent"
                />
                <Instagram className="w-3.5 h-3.5 text-pink-600" />
                <span>
                  Auto-postar no Instagram
                  {!instagramConnected && (
                    <span className="text-amber-600 ml-1">(conectar em Marca & Fotos)</span>
                  )}
                </span>
              </label>

              <button
                type="button"
                onClick={handleApproveAndScheduleAll}
                disabled={schedulingBatch}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm px-5 py-2.5 shadow-sm transition-colors cursor-pointer"
              >
                {schedulingBatch ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Agendando...
                  </>
                ) : (
                  <>
                    <CalendarCheck2 className="w-4 h-4" />
                    Aprovar e agendar lote
                  </>
                )}
              </button>
            </div>
          </div>

          {scheduleProgressText && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {scheduleProgressText}
            </div>
          )}

          {/* Batch Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {draftPosts.map((post, idx) => {
              const cat = post.postCategory || 'educativo';
              const catMeta = POST_CATEGORY_META[cat];
              const activeSlide = slideIndexByPost[post.id] || 0;
              const isBusy = busyPostId === post.id;
              const isSyncingCanva = syncingCanvaPostId === post.id;
              const isCanvaPost = Boolean(post.canvaDesignUrl);
              const canvaSlides =
                isCanvaPost &&
                Array.isArray(post.publishedMediaUrls) &&
                post.publishedMediaUrls.length > 0
                  ? post.publishedMediaUrls
                  : null;
              const totalSlides = canvaSlides ? canvaSlides.length : post.scenes.length;
              const safeSlideIndex = Math.min(activeSlide, Math.max(0, totalSlides - 1));
              const currentVariant = resolveEditorialStyleVariant(post);
              const variantLabel =
                STUDIO_EDITORIAL_STYLE_VARIANTS.find((v) => v.id === currentVariant)?.label ||
                'Editorial';
              const activeScene = post.scenes[Math.min(activeSlide, Math.max(0, post.scenes.length - 1))];
              const activeVideoAsset = activeScene?.assetId
                ? clinicVideos.find((v) => v.id === activeScene.assetId)
                : undefined;

              return (
                <div
                  key={post.id}
                  className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm flex flex-col gap-3.5 relative"
                >
                  {/* Top Header: Order + Category + @canva / Video Badge + Remove */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-stone-900 text-white text-xs font-bold shrink-0">
                        {idx + 1}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-accent/10 text-accent px-2.5 py-0.5 text-[11px] font-semibold truncate">
                        {catMeta.shortLabel}
                      </span>
                      {activeVideoAsset && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-stone-900 text-white px-2 py-0.5 text-[10px] font-bold shrink-0">
                          <Film className="w-2.5 h-2.5" />
                          Vídeo
                        </span>
                      )}
                      {isCanvaPost && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 text-violet-800 px-2 py-0.5 text-[10px] font-bold shrink-0">
                          <Palette className="w-2.5 h-2.5" />
                          @canva
                        </span>
                      )}
                      <span className="text-[11px] text-stone-400">
                        {totalSlides} {totalSlides === 1 ? 'slide' : 'slides'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveDraftPost(post.id)}
                      className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      title="Remover este post do lote"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Live Rendered Preview (Video, Canva Exported PNG, or Native Editorial Canvas) + Slide Flipper */}
                  <div className="relative">
                    {activeVideoAsset ? (
                      <div className="relative w-full rounded-xl overflow-hidden border border-stone-200 bg-black aspect-[4/5] flex items-center justify-center">
                        <video
                          src={activeVideoAsset.blobUrl || activeVideoAsset.url}
                          poster={activeVideoAsset.thumbnailDataUrl || undefined}
                          controls
                          playsInline
                          muted
                          className="w-full h-full object-cover"
                        />
                        <div className="pointer-events-none absolute inset-x-0 top-0 p-3 bg-gradient-to-b from-black/70 via-black/30 to-transparent">
                          <p className="text-xs font-bold text-white line-clamp-2 drop-shadow-sm">
                            {activeScene?.title || post.title}
                          </p>
                          {clinicProfile.clinicName && (
                            <span className="text-[10px] text-white/80">
                              {clinicProfile.clinicName}
                            </span>
                          )}
                        </div>
                      </div>
                    ) : canvaSlides ? (
                      <div className="w-full rounded-xl overflow-hidden border border-violet-200 bg-stone-100 aspect-[4/5] flex items-center justify-center">
                        <img
                          src={canvaSlides[safeSlideIndex]}
                          alt={`${post.title} - Slide ${safeSlideIndex + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <CampaignPostCanvasPreview
                        project={post}
                        slideIndex={Math.min(activeSlide, Math.max(0, post.scenes.length - 1))}
                        clinicProfile={clinicProfile}
                        availableAssets={availableAssets}
                        logoImage={logoImage}
                      />
                    )}
                    {(isBusy || isSyncingCanva) && (
                      <div className="absolute inset-0 rounded-xl bg-white/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-xs font-semibold text-stone-800">
                        <Loader2 className="w-5 h-5 animate-spin text-accent" />
                        {isSyncingCanva
                          ? 'Sincronizando arte do Canva...'
                          : 'Atualizando post com IA...'}
                      </div>
                    )}
                    {totalSlides > 1 && (
                      <div className="mt-2 flex items-center justify-between px-1">
                        <button
                          type="button"
                          onClick={() =>
                            setSlideIndexByPost((prev) => ({
                              ...prev,
                              [post.id]: Math.max(0, safeSlideIndex - 1),
                            }))
                          }
                          disabled={safeSlideIndex === 0}
                          className="p-1 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50 disabled:opacity-30 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-[11px] font-medium text-stone-500">
                          Slide {safeSlideIndex + 1} de {totalSlides}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSlideIndexByPost((prev) => ({
                              ...prev,
                              [post.id]: Math.min(totalSlides - 1, safeSlideIndex + 1),
                            }))
                          }
                          disabled={safeSlideIndex >= totalSlides - 1}
                          className="p-1 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50 disabled:opacity-30 cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Title & Strategic Rationale */}
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-stone-900 line-clamp-2">
                      {post.title}
                    </h3>
                    {post.campaignRationale && (
                      <p className="text-xs text-stone-500 line-clamp-2">
                        {post.campaignRationale}
                      </p>
                    )}
                  </div>

                  {/* Editable Schedule Date & Time */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-stone-400">
                        Data
                      </span>
                      <input
                        type="date"
                        value={post.scheduledDate || ''}
                        onChange={(e) =>
                          handleUpdatePostSchedule(post.id, { scheduledDate: e.target.value })
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 bg-stone-50 px-2 py-1.5 text-xs font-medium text-stone-800 focus:bg-white focus:border-accent focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-stone-400 flex items-center gap-1">
                        <Clock className="w-2.5 h-2.5" /> Horário
                      </span>
                      <input
                        type="time"
                        value={post.scheduledTime || '18:30'}
                        onChange={(e) =>
                          handleUpdatePostSchedule(post.id, { scheduledTime: e.target.value })
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 bg-stone-50 px-2 py-1.5 text-xs font-medium text-stone-800 focus:bg-white focus:border-accent focus:outline-none"
                      />
                    </label>
                  </div>

                  {/* Inline Recreate Instruction Drawer */}
                  {recreateOpenId === post.id && (
                    <div className="rounded-xl border border-accent/30 bg-amber-50/50 p-2.5 space-y-2">
                      <input
                        type="text"
                        value={recreateInstruction}
                        onChange={(e) => setRecreateInstruction(e.target.value)}
                        placeholder="Opcional: ex. deixe mais curto, foque em lentes..."
                        className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-800 focus:border-accent focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setRecreateOpenId(null);
                            setRecreateInstruction('');
                          }}
                          className="px-2.5 py-1 rounded-lg text-xs text-stone-500 hover:bg-stone-100 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRecreatePost(post, recreateInstruction)}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent/90 cursor-pointer"
                        >
                          <Check className="w-3 h-3" /> Recriar agora
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Video Picker Drawer */}
                  {videoPickerOpenPostId === post.id && (
                    <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-stone-800 inline-flex items-center gap-1">
                          <Film className="w-3.5 h-3.5 text-accent" />
                          Inserir vídeo neste slide
                        </span>
                        <button
                          type="button"
                          onClick={() => setVideoPickerOpenPostId(null)}
                          className="text-stone-400 hover:text-stone-700 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {clinicVideos.length > 0 ? (
                        <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
                          {clinicVideos.map((vid) => {
                            const selected = activeScene?.assetId === vid.id;
                            return (
                              <button
                                key={vid.id}
                                type="button"
                                onClick={() =>
                                  handleAttachVideoToPost(post.id, safeSlideIndex, vid)
                                }
                                className={`p-1.5 rounded-lg border text-left transition-colors cursor-pointer flex items-center gap-2 ${
                                  selected
                                    ? 'border-accent bg-accent/10'
                                    : 'border-stone-200 bg-white hover:border-stone-400'
                                }`}
                              >
                                <div className="w-8 h-8 rounded bg-stone-900 overflow-hidden flex items-center justify-center shrink-0">
                                  {vid.thumbnailDataUrl ? (
                                    <img
                                      src={vid.thumbnailDataUrl}
                                      alt={vid.name}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <Film className="w-3.5 h-3.5 text-white" />
                                  )}
                                </div>
                                <span className="text-[11px] font-medium text-stone-800 truncate">
                                  {vid.name}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-stone-500">
                          Nenhum vídeo na biblioteca ainda. Envie um vídeo abaixo (MP4, MOV ou WebM):
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-semibold cursor-pointer">
                          {uploadingVideoForPostId === post.id ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Enviando vídeo...
                            </>
                          ) : (
                            <>
                              <Upload className="w-3 h-3" />
                              Subir vídeo agora
                            </>
                          )}
                          <input
                            type="file"
                            accept="video/mp4,video/quicktime,video/webm"
                            disabled={uploadingVideoForPostId === post.id}
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                void handleQuickUploadVideoForPost(post.id, safeSlideIndex, file);
                              }
                              e.target.value = '';
                            }}
                          />
                        </label>

                        {activeVideoAsset && (
                          <button
                            type="button"
                            onClick={() => handleRemoveVideoFromPost(post.id, safeSlideIndex)}
                            className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
                          >
                            Remover vídeo
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Per-Post Action Buttons */}
                  <div className="grid grid-cols-2 gap-1.5 pt-1 mt-auto border-t border-stone-100">
                    {isCanvaPost ? (
                      <>
                        <a
                          href={post.canvaDesignUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white px-2.5 py-2 text-xs font-semibold transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Abrir no Canva
                        </a>

                        {post.canvaDesignId ? (
                          <button
                            type="button"
                            disabled={isSyncingCanva || isBusy}
                            onClick={() => void handleSyncCanvaPost(post)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-violet-200 hover:bg-violet-50 bg-white px-2.5 py-2 text-xs font-semibold text-violet-700 transition-colors cursor-pointer disabled:opacity-60"
                            title="Reimportar imagem atualizada após editar no Canva"
                          >
                            {isSyncingCanva ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" />
                            )}
                            Sincronizar
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setRecreateOpenId((cur) => (cur === post.id ? null : post.id))
                            }
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 hover:border-accent hover:text-accent bg-white px-2.5 py-2 text-xs font-semibold text-stone-700 transition-colors cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Recriar post
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            onEditPostInVisualEditor(post, (edited) => {
                              setDraftPosts((prev) =>
                                prev.map((p) => (p.id === edited.id ? edited : p))
                              );
                            })
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 hover:bg-stone-50 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-600 transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-stone-500" />
                          Legenda / Editor
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setVideoPickerOpenPostId((cur) =>
                              cur === post.id ? null : post.id
                            )
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 hover:bg-stone-50 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-600 transition-colors cursor-pointer"
                        >
                          <Film className="w-3 h-3 text-accent" />
                          {activeVideoAsset ? 'Trocar vídeo' : 'Inserir vídeo'}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onEditPostInVisualEditor(post, (edited) => {
                              setDraftPosts((prev) =>
                                prev.map((p) => (p.id === edited.id ? edited : p))
                              );
                            })
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Editar arte
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            setRecreateOpenId((cur) => (cur === post.id ? null : post.id))
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 hover:border-accent hover:text-accent bg-white px-2.5 py-2 text-xs font-semibold text-stone-700 transition-colors cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Recriar post
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCycleLayoutVariant(post)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 hover:bg-stone-50 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-600 transition-colors cursor-pointer"
                          title="Alternar estilo gráfico deste post"
                        >
                          <Layers className="w-3 h-3 text-accent" />
                          {variantLabel}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setVideoPickerOpenPostId((cur) =>
                              cur === post.id ? null : post.id
                            )
                          }
                          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                            activeVideoAsset
                              ? 'border-stone-900 bg-stone-900/5 text-stone-900'
                              : 'border-stone-200 hover:bg-stone-50 bg-white text-stone-600'
                          }`}
                          title="Inserir um vídeo da clínica neste post"
                        >
                          <Film className="w-3 h-3 text-accent" />
                          {activeVideoAsset ? 'Trocar vídeo' : 'Inserir vídeo'}
                        </button>

                        {cat !== 'antes_depois' && !activeVideoAsset && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRegeneratePostImage(post)}
                            className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 hover:bg-stone-50 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-600 transition-colors cursor-pointer"
                            title="Gerar outra imagem editorial com IA para este slide"
                          >
                            <ImageIcon className="w-3 h-3 text-accent" />
                            Nova imagem IA
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Add +1 Post Card */}
            {draftPosts.length < MAX_CAMPAIGN_POSTS && (
              <button
                type="button"
                onClick={handleAddOneMorePost}
                disabled={addingSinglePost}
                className="rounded-2xl border-2 border-dashed border-stone-200 hover:border-accent hover:bg-accent/5 p-6 flex flex-col items-center justify-center gap-2 text-stone-500 hover:text-accent transition-colors min-h-[260px]"
              >
                {addingSinglePost ? (
                  <>
                    <Loader2 className="w-6 h-6 animate-spin text-accent" />
                    <span className="text-xs font-semibold">Criando mais 1 post...</span>
                  </>
                ) : (
                  <>
                    <div className="w-11 h-11 rounded-full bg-stone-100 flex items-center justify-center">
                      <Plus className="w-5 h-5" />
                    </div>
                    <span className="text-sm font-semibold">Adicionar +1 post ao lote</span>
                    <span className="text-xs text-stone-400">
                      Até {MAX_CAMPAIGN_POSTS} posts por campanha
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
