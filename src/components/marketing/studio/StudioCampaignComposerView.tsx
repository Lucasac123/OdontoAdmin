import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarCheck2,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Film,
  Globe,
  Image as ImageIcon,
  Instagram,
  Layers,
  Link2,
  Loader2,
  MessageCircleQuestion,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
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
  CampaignClarifyingAnswer,
  CampaignClarifyingQuestion,
  exportProjectSlidesToBlobUrls,
  extractStyleFromReferenceImageWithAI,
  generateWeeklyCampaignWithAI,
  getNextGrillMeStepWithAI,
  MAX_CAMPAIGN_POSTS,
  MIN_CAMPAIGN_POSTS,
  POST_CATEGORY_META,
  regenerateSinglePostWithAI,
  regenerateSingleSlideImageWithAI,
} from '../../../services/studioCampaignPlannerService';
import { uploadFileToStudioBlob } from '../../../services/studioAiMediaService';
import {
  CanvaBrandTemplateSummary,
  CanvaDesignSummary,
  CanvaPluginStatus,
  connectCanvaPluginPopup,
  createCanvaDesignViaMcp,
  importWebImageToStudioBlob,
  listCanvaBrandTemplates,
  listCanvaDesigns,
  searchWebImagesForStudio,
  searchWebInfoForStudio,
  StudioWebImageCandidate,
  StudioWebInfoResult,
  syncCanvaDesignExport,
} from '../../../services/studioPluginsService';
import {
  detectMentionedPlugins,
  getActiveMentionAutocomplete,
  insertPluginMentionAtRange,
  STUDIO_SKILLS_CATALOG,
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
import {
  createBlankScene,
  createStudioId,
  DEFAULT_BRAND_OVERLAY,
  getFormatConfig,
  serializeStudioProjectsForStorage,
  STUDIO_FPS,
} from '../../../utils/marketingStudioUtils';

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
  savedProjects?: StudioProject[];
  onSyncDraftPosts?: (nextDrafts: StudioProject[], removedId?: string) => void | Promise<void>;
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
  compact?: boolean;
}> = ({ project, slideIndex, clinicProfile, availableAssets, logoImage, compact = false }) => {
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

  if (compact) {
    return (
      <canvas
        ref={canvasRef}
        className="w-full h-full object-cover block"
      />
    );
  }

  const aspectClass =
    project.format === 'story' || project.format === 'reels'
      ? 'aspect-[9/16]'
      : project.format === 'landscape'
        ? 'aspect-video'
        : 'aspect-[4/5]';

  return (
    <div className={`relative w-full overflow-hidden rounded-xl bg-bg border border-border-subtle ${aspectClass}`}>
      <canvas
        ref={canvasRef}
        className="w-full h-full object-contain block"
      />
    </div>
  );
};

const CAMPAIGN_DRAFT_STORAGE_KEY = 'odontoadmin_studio_campaign_draft_v1';

interface StoredCampaignDraftCache {
  prompt?: string;
  strategySummary?: string | null;
  draftPosts?: StudioProject[];
  updatedAt?: string;
}

function readLocalCampaignDraftCache(): StoredCampaignDraftCache | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CAMPAIGN_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCampaignDraftCache;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalCampaignDraftCache(cache: StoredCampaignDraftCache): void {
  if (typeof window === 'undefined') return;
  try {
    if (!cache.draftPosts || cache.draftPosts.length === 0) {
      window.localStorage.removeItem(CAMPAIGN_DRAFT_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      CAMPAIGN_DRAFT_STORAGE_KEY,
      JSON.stringify({
        prompt: cache.prompt,
        strategySummary: cache.strategySummary ?? null,
        draftPosts: serializeStudioProjectsForStorage(cache.draftPosts),
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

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
  savedProjects = [],
  onSyncDraftPosts,
  onEditPostInVisualEditor,
  onApproveAndScheduleBatch,
  onGoToBrandAndMedia,
  onAddClinicMedia,
}) => {
  const initialCacheRef = useRef<StoredCampaignDraftCache | null>(readLocalCampaignDraftCache());
  const initialSavedDrafts = useMemo(
    () => savedProjects.filter((p) => p.publishStatus === 'draft'),
    [savedProjects]
  );

  const [prompt, setPrompt] = useState<string>(
    initialPrompt ||
      initialCacheRef.current?.prompt ||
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
  const [canvaDesigns, setCanvaDesigns] = useState<CanvaDesignSummary[]>([]);
  const [loadingCanvaDesigns, setLoadingCanvaDesigns] = useState(false);
  const [canvaDesignsError, setCanvaDesignsError] = useState<string | null>(null);
  const [canvaSearchQuery, setCanvaSearchQuery] = useState('');
  const [importingCanvaDesignId, setImportingCanvaDesignId] = useState<string | null>(null);
  const [canvaFetchLimit, setCanvaFetchLimit] = useState<number>(24);
  const [canvaVisibleRows, setCanvaVisibleRows] = useState<number>(2);
  const [canvaShowAll, setCanvaShowAll] = useState<boolean>(false);
  const [odontoShowAll, setOdontoShowAll] = useState<boolean>(false);
  const [odontoPage, setOdontoPage] = useState<number>(0);
  const [shelfCols, setShelfCols] = useState<number>(() => {
    if (typeof window === 'undefined') return 6;
    const w = window.innerWidth;
    if (w >= 1280) return 6;
    if (w >= 1024) return 5;
    if (w >= 768) return 4;
    if (w >= 640) return 3;
    return 2;
  });
  const draftSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const computeCols = () => {
      const w = window.innerWidth;
      if (w >= 1280) return 6;
      if (w >= 1024) return 5;
      if (w >= 768) return 4;
      if (w >= 640) return 3;
      return 2;
    };
    const handleResize = () => setShelfCols(computeCols());
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // AI Skills state: @me_pergunte (/grill-me), @web_info, @web_image
  const [grillActive, setGrillActive] = useState(false);
  const [grillLoading, setGrillLoading] = useState(false);
  const [grillCurrentQuestion, setGrillCurrentQuestion] =
    useState<CampaignClarifyingQuestion | null>(null);
  const [grillHistory, setGrillHistory] = useState<CampaignClarifyingAnswer[]>([]);
  const [grillCustomInput, setGrillCustomInput] = useState('');
  const [grillSummaryNote, setGrillSummaryNote] = useState<string | null>(null);
  const [webInfoResult, setWebInfoResult] = useState<StudioWebInfoResult | null>(null);
  const [webImageCandidates, setWebImageCandidates] = useState<StudioWebImageCandidate[]>([]);

  // Optional visual reference
  const [referenceImageDataUrl, setReferenceImageDataUrl] = useState<string | null>(null);
  const [referenceStyle, setReferenceStyle] = useState<StudioExtractedStyle | null>(null);
  const [extractingRef, setExtractingRef] = useState(false);
  const refInputRef = useRef<HTMLInputElement | null>(null);

  // Campaign generation state (hydrated from Firestore saved drafts or localStorage cache)
  const [generating, setGenerating] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [strategySummary, setStrategySummary] = useState<string | null>(
    initialCacheRef.current?.strategySummary ?? null
  );
  const [draftPosts, setDraftPostsState] = useState<StudioProject[]>(() => {
    if (initialSavedDrafts.length > 0) return initialSavedDrafts;
    if (Array.isArray(initialCacheRef.current?.draftPosts)) {
      return initialCacheRef.current!.draftPosts!;
    }
    return [];
  });
  const draftPostsRef = useRef<StudioProject[]>(draftPosts);
  const hasMutatedDraftsRef = useRef(false);
  const [slideIndexByPost, setSlideIndexByPost] = useState<Record<string, number>>({});

  useEffect(() => {
    draftPostsRef.current = draftPosts;
  }, [draftPosts]);

  // Hydrate drafts once Firestore savedProjects finishes loading after a page refresh
  useEffect(() => {
    if (hasMutatedDraftsRef.current) return;
    if (initialSavedDrafts.length > 0) {
      draftPostsRef.current = initialSavedDrafts;
      setDraftPostsState(initialSavedDrafts);
      writeLocalCampaignDraftCache({
        prompt,
        strategySummary,
        draftPosts: initialSavedDrafts,
      });
    }
  }, [initialSavedDrafts]);

  const updateDraftPosts = (
    nextOrUpdater: StudioProject[] | ((prev: StudioProject[]) => StudioProject[]),
    opts?: { removedId?: string; summary?: string | null; skipRemoteSync?: boolean }
  ) => {
    hasMutatedDraftsRef.current = true;
    const prev = draftPostsRef.current;
    const computed =
      typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
    const normalized = computed.map((p) => ({
      ...p,
      publishStatus: 'draft' as const,
    }));
    draftPostsRef.current = normalized;
    setDraftPostsState(normalized);
    const nextSummary = opts && 'summary' in opts ? opts.summary ?? null : strategySummary;
    if (opts && 'summary' in opts) {
      setStrategySummary(nextSummary);
    }
    writeLocalCampaignDraftCache({
      prompt,
      strategySummary: nextSummary,
      draftPosts: normalized,
    });
    if (!opts?.skipRemoteSync && onSyncDraftPosts) {
      void Promise.resolve(onSyncDraftPosts(normalized, opts?.removedId)).catch((err) => {
        console.warn('[StudioCampaignComposer] Background draft sync failed:', err);
      });
    }
  };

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

  // Native OdontoAdmin arts (newest first, deduplicated across savedProjects + current drafts)
  const odontoArts = useMemo(() => {
    const byId = new Map<string, StudioProject>();
    for (const p of savedProjects) {
      if (!p.canvaDesignId) byId.set(p.id, p);
    }
    for (const p of draftPosts) {
      if (!p.canvaDesignId) byId.set(p.id, p);
    }
    return Array.from(byId.values()).sort((a, b) => {
      const aTs = new Date(a.updatedAt || a.createdAt || 0).getTime() || 0;
      const bTs = new Date(b.updatedAt || b.createdAt || 0).getTime() || 0;
      return bTs - aTs;
    });
  }, [savedProjects, draftPosts]);

  const odontoTotalPages = Math.max(1, Math.ceil(odontoArts.length / shelfCols));

  useEffect(() => {
    if (odontoPage >= odontoTotalPages) {
      setOdontoPage(Math.max(0, odontoTotalPages - 1));
    }
  }, [odontoPage, odontoTotalPages]);

  const visibleOdontoArts = useMemo(() => {
    if (odontoShowAll) return odontoArts;
    const start = odontoPage * shelfCols;
    return odontoArts.slice(start, start + shelfCols);
  }, [odontoArts, odontoShowAll, odontoPage, shelfCols]);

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

  const loadUserCanvaDesigns = async (queryText?: string, limitOverride?: number) => {
    if (!canvaConnected) return;
    const nextLimit = limitOverride ?? canvaFetchLimit;
    setLoadingCanvaDesigns(true);
    setCanvaDesignsError(null);
    try {
      const items = await listCanvaDesigns(queryText, nextLimit);
      setCanvaDesigns(items);
      setCanvaFetchLimit(nextLimit);
    } catch (err: any) {
      setCanvaDesignsError(
        err?.message || 'Não foi possível listar suas artes do Canva agora.'
      );
    } finally {
      setLoadingCanvaDesigns(false);
    }
  };

  // Auto-load existing Canva designs whenever Canva plugin is connected
  useEffect(() => {
    if (!canvaConnected) {
      setCanvaDesigns([]);
      setCanvaDesignsError(null);
      setCanvaVisibleRows(2);
      setCanvaShowAll(false);
      return;
    }
    let cancelled = false;
    setLoadingCanvaDesigns(true);
    setCanvaDesignsError(null);
    listCanvaDesigns(undefined, 24)
      .then((items) => {
        if (!cancelled) {
          setCanvaDesigns(items);
          setCanvaFetchLimit(24);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setCanvaDesignsError(
            err?.message || 'Não foi possível listar suas artes do Canva agora.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCanvaDesigns(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canvaConnected]);

  const handleImportCanvaDesignToCampaign = async (design: CanvaDesignSummary) => {
    if (draftPosts.length >= MAX_CAMPAIGN_POSTS) {
      setErrorText(`Limite de ${MAX_CAMPAIGN_POSTS} posts por campanha atingido.`);
      return;
    }
    setImportingCanvaDesignId(design.id);
    setErrorText(null);
    try {
      let exportedUrls: string[] = [];
      try {
        exportedUrls = await syncCanvaDesignExport(design.id, 'png');
      } catch {
        // Fall back to thumbnail if direct PNG export is temporarily unavailable
      }
      const mediaUrls =
        exportedUrls.length > 0
          ? exportedUrls
          : design.thumbnailUrl
            ? [design.thumbnailUrl]
            : [];

      const now = new Date().toISOString();
      const inferredFormat: StudioProject['format'] =
        mediaUrls.length > 1
          ? 'carousel'
          : design.height && design.width && design.height > design.width * 1.45
            ? 'story'
            : 'post';
      const baseScene = createBlankScene(0);
      baseScene.title = design.title;

      const clinicTag = clinicProfile.clinicName
        ? ` — ${clinicProfile.clinicName}`
        : '';
      const importedProject: StudioProject = {
        id: createStudioId('proj'),
        title: design.title,
        format: inferredFormat,
        theme: 'editorial-warm',
        fps: STUDIO_FPS,
        scenes: [baseScene],
        brandOverlay: { ...DEFAULT_BRAND_OVERLAY },
        instagramCaption: `${design.title}${clinicTag}\n\nAgende sua avaliação pelo link na bio ou WhatsApp.`,
        hashtags: ['#odontologia', '#sorriso', '#saudebucal'],
        promptHistory: [],
        postCategory: 'clinica',
        canvaDesignId: design.id,
        canvaDesignUrl: design.editUrl || design.viewUrl || `https://www.canva.com/design/${design.id}/edit`,
        ...(mediaUrls.length > 0 ? { publishedMediaUrls: mediaUrls } : {}),
        createdAt: now,
        updatedAt: now,
      };

      updateDraftPosts((prev) => [...prev, importedProject]);
      requestAnimationFrame(() => {
        draftSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } catch (err: any) {
      setErrorText(
        err?.message || `Não foi possível importar "${design.title}" do Canva.`
      );
    } finally {
      setImportingCanvaDesignId(null);
    }
  };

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

  const startGrillMeInterview = async () => {
    const cleanBriefPrompt = detectedPlugins.cleanedPrompt || prompt.trim();
    if (!cleanBriefPrompt) {
      setErrorText('Descreva quais posts deseja criar para a semana.');
      return;
    }

    setGrillActive(true);
    setGrillLoading(true);
    setGrillHistory([]);
    setGrillCurrentQuestion(null);
    setGrillCustomInput('');
    setGrillSummaryNote(null);
    setErrorText(null);

    try {
      let cachedWeb: StudioWebInfoResult | null = webInfoResult;
      if (detectedPlugins.hasWebInfo && !cachedWeb) {
        setProgressText('Pesquisando informações atualizadas na web (@web_info)...');
        try {
          cachedWeb = await searchWebInfoForStudio(cleanBriefPrompt);
          setWebInfoResult(cachedWeb);
        } catch {
          cachedWeb = null;
        }
        setProgressText(null);
      }

      const step = await getNextGrillMeStepWithAI({
        prompt: cleanBriefPrompt,
        clinicProfile,
        brandKit,
        history: [],
        webInfoSummary: cachedWeb?.summary,
      });

      if (step.done || !step.question) {
        setGrillActive(false);
        await runCampaignGeneration({
          skipGrillMe: true,
          clarifyingAnswers: [],
          cachedWebInfo: cachedWeb,
        });
        return;
      }

      setGrillCurrentQuestion(step.question);
    } catch (err: any) {
      setErrorText(err?.message || 'Não foi possível iniciar as perguntas agora.');
      setGrillActive(false);
    } finally {
      setGrillLoading(false);
    }
  };

  const submitGrillMeAnswer = async (answerText: string) => {
    const cleanAnswer = answerText.trim();
    if (!cleanAnswer || !grillCurrentQuestion || grillLoading) return;

    const nextHistory: CampaignClarifyingAnswer[] = [
      ...grillHistory,
      { question: grillCurrentQuestion.question, answer: cleanAnswer },
    ];
    setGrillHistory(nextHistory);
    setGrillCustomInput('');
    setGrillLoading(true);
    setErrorText(null);

    try {
      const cleanBriefPrompt = detectedPlugins.cleanedPrompt || prompt.trim();
      const step = await getNextGrillMeStepWithAI({
        prompt: cleanBriefPrompt,
        clinicProfile,
        brandKit,
        history: nextHistory,
        webInfoSummary: webInfoResult?.summary,
      });

      if (step.done || !step.question) {
        setGrillCurrentQuestion(null);
        setGrillSummaryNote(step.summary || null);
        setGrillActive(false);
        setGrillLoading(false);
        await runCampaignGeneration({
          skipGrillMe: true,
          clarifyingAnswers: nextHistory,
          cachedWebInfo: webInfoResult,
        });
        return;
      }

      setGrillCurrentQuestion(step.question);
    } catch (err: any) {
      setErrorText(err?.message || 'Erro ao avançar para a próxima pergunta.');
    } finally {
      setGrillLoading(false);
    }
  };

  const runCampaignGeneration = async (options?: {
    forceNative?: boolean;
    skipGrillMe?: boolean;
    clarifyingAnswers?: CampaignClarifyingAnswer[];
    cachedWebInfo?: StudioWebInfoResult | null;
  }) => {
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

    // If @me_pergunte is active and we haven't interviewed yet, launch Antigravity-style /grill-me!
    if (detectedPlugins.hasMePergunte && !options?.skipGrillMe) {
      await startGrillMeInterview();
      return;
    }

    setShowCanvaConnectCard(false);
    setGrillActive(false);
    setGenerating(true);
    setErrorText(null);
    setProgressText(
      wantsCanva
        ? 'Planejando roteiros e preparando briefing para o plugin @canva...'
        : 'Montando estratégia editorial e roteiros...'
    );

    try {
      const cleanBriefPrompt = detectedPlugins.cleanedPrompt || prompt.trim();
      const answersToUse = options?.clarifyingAnswers ?? grillHistory;

      // 1. @web_info: real-time web search grounding
      let activeWebInfo: StudioWebInfoResult | null = options?.cachedWebInfo ?? null;
      if (detectedPlugins.hasWebInfo && !activeWebInfo) {
        setProgressText('Pesquisando informações atualizadas na web (@web_info)...');
        try {
          activeWebInfo = await searchWebInfoForStudio(cleanBriefPrompt);
          setWebInfoResult(activeWebInfo);
        } catch (webErr) {
          console.warn('[StudioCampaignComposer] @web_info fallback:', webErr);
        }
      } else if (!detectedPlugins.hasWebInfo) {
        setWebInfoResult(null);
      }

      // 2. @web_image: real web photo search + CORS-safe import to Vercel Blob
      let importedWebImageUrls: string[] = [];
      if (detectedPlugins.hasWebImage) {
        setProgressText('Buscando fotos reais na web (@web_image)...');
        try {
          const desiredPhotoCount = Math.min(8, Math.max(4, (postCount || 5) + 1));
          const candidates = await searchWebImagesForStudio(cleanBriefPrompt, desiredPhotoCount);
          setWebImageCandidates(candidates);
          if (candidates.length > 0) {
            setProgressText(
              `Importando ${Math.min(candidates.length, 6)} fotos da web para usar nos posts...`
            );
            const imported = await Promise.all(
              candidates.slice(0, 6).map((c) => importWebImageToStudioBlob(c.url))
            );
            importedWebImageUrls = imported.filter((u): u is string => Boolean(u));
          }
        } catch (imgErr) {
          console.warn('[StudioCampaignComposer] @web_image fallback:', imgErr);
        }
      } else {
        setWebImageCandidates([]);
      }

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
        clarifyingAnswers: answersToUse.length > 0 ? answersToUse : undefined,
        webInfoSummary: activeWebInfo?.summary || undefined,
        webImageUrls: importedWebImageUrls.length > 0 ? importedWebImageUrls : undefined,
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
            activeWebInfo?.summary
              ? `Referência web (@web_info): ${activeWebInfo.summary.slice(0, 360)}`
              : '',
            brandKit.enabled
              ? `Paleta da clínica: primária ${brandKit.palette.primary}, fundo ${brandKit.palette.background}, texto ${brandKit.palette.text}.`
              : '',
            'Regras éticas CFO-118/2012 e CFO-196/2019: sem preços, descontos, promoções ou promessas garantidas.',
          ]
            .filter(Boolean)
            .join('\n');

          // Pass public HTTPS clinic photo & imported @web_image URLs so Canva MCP can upload & place them
          const refPhotoUrls: string[] = [];
          for (const sc of proj.scenes) {
            if (sc.assetId) {
              const found = availableAssets.find((a) => a.id === sc.assetId);
              if (found?.blobUrl?.startsWith('https://')) refPhotoUrls.push(found.blobUrl);
            }
            if (sc.generatedImageUrl?.startsWith('https://')) {
              refPhotoUrls.push(sc.generatedImageUrl);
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

      updateDraftPosts(finalProjects, { summary: result.strategySummary });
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
        updateDraftPosts((prev) =>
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
      updateDraftPosts((prev) => prev.map((p) => (p.id === target.id ? updated : p)));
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
      updateDraftPosts((prev) => prev.map((p) => (p.id === target.id ? updated : p)));
    } catch (err: any) {
      setErrorText(err?.message || 'Não foi possível gerar nova imagem IA para este slide.');
    } finally {
      setBusyPostId(null);
    }
  };

  const handleCycleLayoutVariant = (target: StudioProject) => {
    const current = resolveEditorialStyleVariant(target);
    const next = cycleEditorialStyleVariant(current);
    updateDraftPosts((prev) =>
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
    updateDraftPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, ...patch } : p))
    );
  };

  const handleRemoveDraftPost = (postId: string) => {
    updateDraftPosts(
      (prev) =>
        prev
          .filter((p) => p.id !== postId)
          .map((p, idx) => ({ ...p, campaignOrder: idx + 1 })),
      { removedId: postId }
    );
  };

  const handleClearAllDrafts = () => {
    updateDraftPosts([], { summary: null });
    setWebInfoResult(null);
    setWebImageCandidates([]);
    setGrillSummaryNote(null);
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
        updateDraftPosts((prev) => [...prev, extra]);
      }
    } catch (err: any) {
      setErrorText(err?.message || 'Falha ao adicionar post extra.');
    } finally {
      setAddingSinglePost(false);
    }
  };

  const handleAttachVideoToPost = (postId: string, slideIdx: number, video: StudioMediaAsset) => {
    updateDraftPosts((prev) =>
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
    updateDraftPosts((prev) =>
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
      updateDraftPosts([], { summary: null, skipRemoteSync: true });
      setWebInfoResult(null);
      setWebImageCandidates([]);
      setGrillSummaryNote(null);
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
        className="rounded-2xl border border-border-subtle bg-surface p-5 sm:p-6 shadow-sm space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-accent">
              <Sparkles className="w-3.5 h-3.5" />
              Diretor Criativo de Posts com IA
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-text-primary mt-0.5">
              Peça os posts da semana em um só comando
            </h2>
            <p className="text-xs sm:text-sm text-text-secondary mt-1">
              A IA combina sua identidade visual, fotos reais da clínica e casos de Antes e Depois
              para montar as artes, sugerir a melhor ordem e agendar no calendário. Digite{' '}
              <code className="px-1 py-0.5 rounded bg-surface-raised text-text-primary font-semibold">@</code>{' '}
              para acionar plugins conectados.
            </p>
          </div>

          {/* Connected Clinic Resources Pill (single Plugins button lives in Studio toolbar) */}
          <div className="self-start sm:self-center flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onGoToBrandAndMedia}
              className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-border-subtle bg-bg hover:bg-surface-raised px-3 py-2 text-xs text-text-primary transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1 font-medium">
                <Palette className="w-3.5 h-3.5 text-accent" />
                {brandKit.enabled ? 'Marca ativa' : 'Configurar marca'}
              </span>
              <span className="text-text-muted/50">·</span>
              <span>
                {clinicPhotoCount} {clinicPhotoCount === 1 ? 'foto' : 'fotos'}
              </span>
              <span className="text-text-muted/50">·</span>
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
              placeholder="Ex: Quero 5 posts para postar essa semana... (digite @ para acionar @me_pergunte, @web_info, @web_image ou @canva)"
              className="w-full rounded-xl border border-border-subtle bg-bg/70 px-4 py-3 text-sm text-text-primary placeholder:text-text-muted focus:bg-surface focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 resize-none"
            />

            {/* Antigravity/Gemini-style @ Mention Autocomplete Popover (Plugins + AI Skills) */}
            {activeMention && (
              <div className="absolute left-0 right-0 sm:right-auto sm:w-[420px] top-full mt-1.5 z-30 rounded-xl border border-border-subtle bg-surface shadow-xl overflow-hidden">
                <div className="px-3 py-1.5 bg-bg border-b border-border-subtle text-[10px] font-bold uppercase tracking-wider text-text-muted">
                  Plugins &amp; Skills da IA
                </div>
                <div className="divide-y divide-stone-100 max-h-72 overflow-y-auto">
                  {activeMention.suggestions.map((item, idx) => {
                    const isSelected = idx === mentionActiveIdx;
                    const isSkill = item.kind === 'skill';
                    const isPlugConnected =
                      item.id === 'canva'
                        ? canvaConnected
                        : item.id === 'instagram'
                          ? instagramConnected
                          : true;
                    return (
                      <button
                        key={`${item.kind}-${item.id}`}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectMentionSuggestion(item.mention);
                        }}
                        className={`w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isSelected ? 'bg-surface-raised' : 'hover:bg-bg'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: item.accentColor }}
                            />
                            <span className="text-xs font-bold text-text-primary">
                              {item.mention}
                            </span>
                            <span className="text-[11px] text-text-secondary truncate">
                              {item.name}
                            </span>
                          </div>
                          <p className="text-[11px] text-text-secondary truncate mt-0.5">
                            {item.shortDescription}
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                            isSkill
                              ? 'bg-amber-100 text-amber-800'
                              : isPlugConnected
                                ? 'bg-emerald-100 text-emerald-700 dark:text-emerald-300'
                                : 'bg-surface-raised text-text-secondary'
                          }`}
                        >
                          {isSkill ? 'Skill IA' : isPlugConnected ? 'Conectado' : 'Conectar'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Active AI Skills indicators (@me_pergunte, @web_info, @web_image) */}
          {(detectedPlugins.hasMePergunte || detectedPlugins.hasWebInfo || detectedPlugins.hasWebImage) && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border-subtle bg-bg/80 px-3 py-2 text-xs">
              {detectedPlugins.hasMePergunte && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 text-amber-900 px-2.5 py-0.5 font-semibold">
                  <MessageCircleQuestion className="w-3.5 h-3.5 text-amber-700" />
                  @me_pergunte ativo · entrevista 1-a-1 antes de criar
                </span>
              )}
              {detectedPlugins.hasWebInfo && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 text-sky-900 px-2.5 py-0.5 font-semibold">
                  <Globe className="w-3.5 h-3.5 text-sky-700 dark:text-sky-300" />
                  @web_info ativo · pesquisa na web
                </span>
              )}
              {detectedPlugins.hasWebImage && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 text-emerald-900 px-2.5 py-0.5 font-semibold">
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" />
                  @web_image ativo · fotos reais da web
                </span>
              )}
            </div>
          )}

          {/* Active @canva indicator + Optional Canva Brand Template picker when connected */}
          {detectedPlugins.hasCanva && canvaConnected && (
            <div className="rounded-xl border border-violet-200 dark:border-violet-800/60 bg-violet-50/70 dark:bg-violet-950/35 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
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
                  className="rounded-lg border border-violet-200 dark:border-violet-800/60 bg-surface px-2.5 py-1.5 text-xs font-medium text-text-primary focus:border-violet-500 focus:outline-none"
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
            <div className="rounded-2xl border border-violet-200 dark:border-violet-800/60 bg-gradient-to-r from-violet-50/90 via-white to-white p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Palette className="w-5 h-5" />
                </div>
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-text-primary">
                      Conectar plugin Canva AI &amp; Templates
                    </h3>
                    <code className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-500/20 text-violet-800 dark:text-violet-200">
                      @canva
                    </code>
                  </div>
                  <p className="text-xs text-text-secondary leading-relaxed">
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
                  className="rounded-xl border border-border-subtle bg-surface hover:bg-bg text-text-primary text-xs font-semibold px-3 py-2 cursor-pointer"
                >
                  Configurar
                </button>
                {showCanvaConnectCard && (
                  <button
                    type="button"
                    onClick={() => void runCampaignGeneration({ forceNative: true })}
                    className="rounded-xl text-text-secondary hover:text-text-primary text-xs font-medium px-2 py-2 cursor-pointer"
                  >
                    Usar Estúdio nativo
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Quick Suggestion Chips + 1-click AI Skill Toggles */}
          <div className="flex flex-wrap items-center gap-1.5">
            {STUDIO_SKILLS_CATALOG.map((skill) => {
              const active = detectedPlugins.skills.includes(skill.id);
              return (
                <button
                  key={skill.id}
                  type="button"
                  onClick={() => {
                    const rx = new RegExp(`(?:^|\\s)${skill.mention}\\b`, 'gi');
                    if (active) {
                      setPrompt((prev) => prev.replace(rx, ' ').replace(/\s+/g, ' ').trim());
                    } else {
                      setPrompt((prev) => `${skill.mention} ${prev.trim()}`.trim());
                    }
                  }}
                  title={skill.shortDescription}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'border-accent bg-accent text-white'
                      : 'border-border-subtle bg-bg text-text-primary hover:border-text-muted hover:bg-surface-raised'
                  }`}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: active ? '#fff' : skill.accentColor }}
                  />
                  {skill.mention}
                </button>
              );
            })}
            <span className="text-text-muted/50 px-0.5 hidden sm:inline">|</span>
            {QUICK_CAMPAIGN_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  const activeSkillMentions = STUDIO_SKILLS_CATALOG.filter((s) =>
                    detectedPlugins.skills.includes(s.id)
                  )
                    .map((s) => s.mention)
                    .join(' ');
                  setPrompt(
                    activeSkillMentions ? `${activeSkillMentions} ${preset.prompt}` : preset.prompt
                  );
                  setPostCount(preset.count);
                }}
                className="rounded-full border border-border-subtle bg-surface hover:border-accent/40 hover:bg-accent/5 px-3 py-1 text-xs font-medium text-text-secondary hover:text-accent transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Controls Grid: Quantity + Editorial Style + Optional Visual Reference */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
          {/* Quantity Selector (1..12) */}
          <div className="rounded-xl border border-border-subtle bg-bg/60 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-primary">Quantidade de posts</span>
              <span className="text-[11px] text-text-secondary">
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
                        ? 'bg-accent text-white'
                        : 'bg-surface border border-border-subtle text-text-secondary hover:border-border-subtle'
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
                className="w-16 rounded-lg border border-border-subtle bg-surface px-2 py-1 text-xs font-semibold text-text-primary text-center focus:border-accent focus:outline-none"
                aria-label="Quantidade personalizada de posts (1 a 12)"
              />
            </div>
          </div>

          {/* Editorial Style Variant Selector */}
          <div className="rounded-xl border border-border-subtle bg-bg/60 p-3.5 space-y-2">
            <span className="text-xs font-semibold text-text-primary block">
              Estilo gráfico das artes
            </span>
            <select
              value={styleVariant}
              onChange={(e) => setStyleVariant(e.target.value as StudioEditorialStyleVariant)}
              className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs font-medium text-text-primary focus:border-accent focus:outline-none"
            >
              {STUDIO_EDITORIAL_STYLE_VARIANTS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-[11px] text-text-secondary cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={generateAiVisuals}
                onChange={(e) => setGenerateAiVisuals(e.target.checked)}
                className="rounded border-border-subtle text-accent focus:ring-accent"
              />
              Gerar imagens editoriais IA nos posts educativos
            </label>
          </div>

          {/* Optional Visual Reference Upload (Clean Native Copy) */}
          <div className="rounded-xl border border-border-subtle bg-bg/60 p-3.5 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-primary">
                Referência visual (opcional)
              </span>
              {referenceImageDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setReferenceImageDataUrl(null);
                    setReferenceStyle(null);
                  }}
                  className="text-[11px] text-text-muted hover:text-rose-600 inline-flex items-center gap-0.5"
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
                  className="w-11 h-11 rounded-lg object-cover border border-border-subtle shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-text-primary truncate">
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
                className="w-full flex items-center justify-center gap-2 rounded-lg border border-dashed border-border-subtle bg-surface hover:border-accent hover:text-accent px-3 py-2 text-xs font-medium text-text-secondary transition-colors"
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
          <div className="text-xs text-text-secondary">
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
            disabled={generating || grillLoading || !prompt.trim()}
            className={`inline-flex items-center justify-center gap-2 rounded-xl disabled:opacity-60 text-white font-semibold text-sm px-5 py-2.5 shadow-sm transition-all cursor-pointer ${
              detectedPlugins.hasMePergunte
                ? 'bg-amber-600 hover:bg-amber-700'
                : detectedPlugins.hasCanva && canvaConnected
                  ? 'bg-violet-600 hover:bg-violet-700'
                  : 'bg-accent hover:bg-accent/90'
            }`}
          >
            {generating || grillLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {grillLoading
                  ? 'Preparando pergunta...'
                  : detectedPlugins.hasCanva && canvaConnected
                    ? 'Criando no @canva...'
                    : 'Criando posts...'}
              </>
            ) : detectedPlugins.hasMePergunte ? (
              <>
                <MessageCircleQuestion className="w-4 h-4" />
                Alinhar com @me_pergunte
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
          <div className="rounded-xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/35 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
            {errorText}
          </div>
        )}
      </form>

      {/* 1.5. ANTIGRAVITY /GRILL-ME INTERACTIVE INTERVIEW (@me_pergunte — one question at a time) */}
      {grillActive && (
        <section className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-gradient-to-br from-amber-50/70 via-white to-white p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-600 text-white px-2.5 py-0.5 text-[11px] font-bold">
                <MessageCircleQuestion className="w-3.5 h-3.5" />
                @me_pergunte
              </span>
              <span className="text-xs font-semibold text-text-primary">
                Pergunta {grillHistory.length + 1}
              </span>
              <span className="text-[11px] text-text-muted">
                · a IA avança uma por vez até fechar o direcionamento
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={grillLoading}
                onClick={() => {
                  setGrillActive(false);
                  void runCampaignGeneration({
                    skipGrillMe: true,
                    clarifyingAnswers: grillHistory,
                    cachedWebInfo: webInfoResult,
                  });
                }}
                className="text-xs font-semibold text-amber-800 hover:text-amber-950 underline cursor-pointer disabled:opacity-50"
              >
                Pular e gerar agora
              </button>
              <button
                type="button"
                onClick={() => {
                  setGrillActive(false);
                  setGrillCurrentQuestion(null);
                }}
                className="p-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-raised cursor-pointer"
                title="Fechar entrevista"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Compact trail of answered questions */}
          {grillHistory.length > 0 && (
            <div className="space-y-1.5 rounded-xl bg-bg border border-border-subtle p-3">
              {grillHistory.map((item, i) => (
                <div key={i} className="text-xs flex flex-col sm:flex-row sm:items-baseline gap-1">
                  <span className="font-semibold text-text-secondary shrink-0">P{i + 1}:</span>
                  <span className="text-text-secondary truncate sm:max-w-[55%]">{item.question}</span>
                  <span className="hidden sm:inline text-text-muted/50">→</span>
                  <span className="font-semibold text-text-primary">{item.answer}</span>
                </div>
              ))}
            </div>
          )}

          {grillLoading || !grillCurrentQuestion ? (
            <div className="py-6 flex items-center justify-center gap-2.5 text-sm font-medium text-amber-800">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Analisando sua resposta e preparando o próximo passo...</span>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-text-primary leading-snug">
                  {grillCurrentQuestion.question}
                </h3>
                {grillCurrentQuestion.helper && (
                  <p className="text-xs text-text-secondary">{grillCurrentQuestion.helper}</p>
                )}
              </div>

              {/* Selectable 1-click option cards (A / B / C / D) */}
              {grillCurrentQuestion.options.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {grillCurrentQuestion.options.map((opt, optIdx) => {
                    const letter = String.fromCharCode(65 + optIdx);
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        disabled={grillLoading}
                        onClick={() => void submitGrillMeAnswer(opt)}
                        className="group text-left rounded-xl border border-border-subtle hover:border-amber-500 bg-surface hover:bg-amber-50/60 dark:hover:bg-amber-950/35 px-3.5 py-2.5 flex items-start gap-2.5 transition-all shadow-2xs cursor-pointer disabled:opacity-50"
                      >
                        <span className="w-5 h-5 rounded-md bg-surface-raised group-hover:bg-amber-600 group-hover:text-white text-text-primary text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 transition-colors">
                          {letter}
                        </span>
                        <span className="text-xs sm:text-sm font-medium text-text-primary group-hover:text-text-primary leading-snug">
                          {opt}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Free-text write-in answer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitGrillMeAnswer(grillCustomInput);
                }}
                className="flex items-center gap-2 pt-1"
              >
                <input
                  type="text"
                  value={grillCustomInput}
                  onChange={(e) => setGrillCustomInput(e.target.value)}
                  placeholder="Ou digite sua própria resposta..."
                  className="flex-1 rounded-xl border border-border-subtle bg-surface px-3.5 py-2 text-xs sm:text-sm text-text-primary placeholder:text-text-muted focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/15"
                />
                <button
                  type="submit"
                  disabled={!grillCustomInput.trim() || grillLoading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 transition-colors cursor-pointer shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Responder
                </button>
              </form>
            </div>
          )}
        </section>
      )}

      {/* 1.8. SKILL CONTEXT BARS (@web_info sources & @web_image found photos) */}
      {(webInfoResult || webImageCandidates.length > 0 || grillSummaryNote) && (
        <div className="space-y-3">
          {grillSummaryNote && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/35 px-4 py-2.5 text-xs text-amber-950 dark:text-amber-200 flex items-center gap-2">
              <MessageCircleQuestion className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                <strong className="font-semibold">Alinhamento @me_pergunte:</strong> {grillSummaryNote}
              </span>
            </div>
          )}

          {webInfoResult && (
            <div className="rounded-xl border border-sky-200 dark:border-sky-800/60 bg-sky-50/60 dark:bg-sky-950/30 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-900">
                  <Globe className="w-3.5 h-3.5 text-sky-600" />
                  Pesquisa web aplicada (@web_info)
                </span>
                <button
                  type="button"
                  onClick={() => setWebInfoResult(null)}
                  className="text-sky-600 hover:text-sky-900 cursor-pointer"
                  title="Ocultar resumo da pesquisa"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {webInfoResult.summary && (
                <p className="text-xs text-text-primary leading-relaxed line-clamp-3">
                  {webInfoResult.summary}
                </p>
              )}
              {webInfoResult.results.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {webInfoResult.results.slice(0, 4).map((src, idx) => (
                    <a
                      key={idx}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-sky-200 dark:border-sky-800/60 bg-surface hover:bg-sky-50 dark:hover:bg-sky-950/40 px-2.5 py-0.5 text-[11px] font-medium text-sky-800 dark:text-sky-200 max-w-[240px] truncate"
                    >
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate">{src.title}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}

          {webImageCandidates.length > 0 && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/30 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-600" />
                  Fotos encontradas na web (@web_image · {webImageCandidates.length})
                </span>
                <button
                  type="button"
                  onClick={() => setWebImageCandidates([])}
                  className="text-emerald-700 dark:text-emerald-300 hover:text-emerald-950 cursor-pointer"
                  title="Ocultar tira de fotos web"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {webImageCandidates.map((img) => (
                  <a
                    key={img.id}
                    href={img.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-24 shrink-0 rounded-lg border border-emerald-200/80 dark:border-emerald-800/60 bg-surface overflow-hidden hover:border-emerald-500 transition-colors"
                    title={`${img.title} · ${img.credit}`}
                  >
                    <img
                      src={img.thumbnailUrl}
                      alt={img.title}
                      loading="lazy"
                      className="w-full h-16 object-cover"
                    />
                    <p className="px-1.5 py-1 text-[10px] text-text-secondary truncate">
                      {img.credit}
                    </p>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. GENERATED CAMPAIGN BATCH PREVIEW & APPROVAL WORKBENCH */}
      {draftPosts.length > 0 && (
        <div ref={draftSectionRef} className="space-y-4">
          {/* Batch Strategy Summary & Approval Bar */}
          <div className="rounded-2xl border border-accent/25 bg-gradient-to-r from-amber-50/70 via-surface to-surface dark:from-amber-950/25 dark:via-surface dark:to-surface p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 text-accent px-2.5 py-0.5 text-xs font-bold">
                  {draftPosts.length} {draftPosts.length === 1 ? 'post salvo' : 'posts salvos'}
                </span>
                <span className="text-xs text-text-secondary">
                  Salvo automaticamente · revise, edite ou recrie antes de agendar
                </span>
                <button
                  type="button"
                  onClick={handleClearAllDrafts}
                  className="text-[11px] font-medium text-text-muted hover:text-rose-600 underline cursor-pointer"
                >
                  Limpar rascunhos
                </button>
              </div>
              {strategySummary && (
                <p className="text-sm text-text-primary leading-relaxed">{strategySummary}</p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
              <label className="inline-flex items-center gap-2 rounded-xl border border-border-subtle bg-surface px-3 py-2 text-xs font-medium text-text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPublishEnabled}
                  onChange={(e) => setAutoPublishEnabled(e.target.checked)}
                  className="rounded border-border-subtle text-accent focus:ring-accent"
                />
                <Instagram className="w-3.5 h-3.5 text-pink-600" />
                <span>
                  Auto-postar no Instagram
                  {!instagramConnected && (
                    <span className="text-amber-600 ml-1">(conectar em Plugins)</span>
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
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/35 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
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
                  className="rounded-2xl border border-border-subtle bg-surface p-4 shadow-sm flex flex-col gap-3.5 relative"
                >
                  {/* Top Header: Order + Category + @canva / Video Badge + Remove */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-accent text-white text-xs font-bold shrink-0">
                        {idx + 1}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-accent/10 text-accent px-2.5 py-0.5 text-[11px] font-semibold truncate">
                        {catMeta.shortLabel}
                      </span>
                      {activeVideoAsset && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-accent text-white px-2 py-0.5 text-[10px] font-bold shrink-0">
                          <Film className="w-2.5 h-2.5" />
                          Vídeo
                        </span>
                      )}
                      {isCanvaPost && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 dark:bg-violet-500/20 text-violet-800 dark:text-violet-200 px-2 py-0.5 text-[10px] font-bold shrink-0">
                          <Palette className="w-2.5 h-2.5" />
                          @canva
                        </span>
                      )}
                      <span className="text-[11px] text-text-muted">
                        {totalSlides} {totalSlides === 1 ? 'slide' : 'slides'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveDraftPost(post.id)}
                      className="p-1.5 rounded-lg text-text-muted hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                      title="Remover este post do lote"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Live Rendered Preview (Video, Canva Exported PNG, or Native Editorial Canvas) + Slide Flipper */}
                  <div className="relative">
                    {activeVideoAsset ? (
                      <div className="relative w-full rounded-xl overflow-hidden border border-border-subtle bg-black aspect-[4/5] flex items-center justify-center">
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
                      <div className="w-full rounded-xl overflow-hidden border border-violet-200 dark:border-violet-800/60 bg-surface-raised aspect-[4/5] flex items-center justify-center">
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
                      <div className="absolute inset-0 rounded-xl bg-surface/85 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-xs font-semibold text-text-primary">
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
                          className="p-1 rounded-lg border border-border-subtle text-text-secondary hover:bg-bg disabled:opacity-30 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-[11px] font-medium text-text-secondary">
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
                          className="p-1 rounded-lg border border-border-subtle text-text-secondary hover:bg-bg disabled:opacity-30 cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Title & Strategic Rationale */}
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-text-primary line-clamp-2">
                      {post.title}
                    </h3>
                    {post.campaignRationale && (
                      <p className="text-xs text-text-secondary line-clamp-2">
                        {post.campaignRationale}
                      </p>
                    )}
                  </div>

                  {/* Editable Schedule Date & Time */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                        Data
                      </span>
                      <input
                        type="date"
                        value={post.scheduledDate || ''}
                        onChange={(e) =>
                          handleUpdatePostSchedule(post.id, { scheduledDate: e.target.value })
                        }
                        className="mt-0.5 w-full rounded-lg border border-border-subtle bg-bg px-2 py-1.5 text-xs font-medium text-text-primary focus:bg-surface focus:border-accent focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-text-muted flex items-center gap-1">
                        <Clock className="w-2.5 h-2.5" /> Horário
                      </span>
                      <input
                        type="time"
                        value={post.scheduledTime || '18:30'}
                        onChange={(e) =>
                          handleUpdatePostSchedule(post.id, { scheduledTime: e.target.value })
                        }
                        className="mt-0.5 w-full rounded-lg border border-border-subtle bg-bg px-2 py-1.5 text-xs font-medium text-text-primary focus:bg-surface focus:border-accent focus:outline-none"
                      />
                    </label>
                  </div>

                  {/* Inline Recreate Instruction Drawer */}
                  {recreateOpenId === post.id && (
                    <div className="rounded-xl border border-accent/30 bg-amber-50/50 dark:bg-amber-950/30 p-2.5 space-y-2">
                      <input
                        type="text"
                        value={recreateInstruction}
                        onChange={(e) => setRecreateInstruction(e.target.value)}
                        placeholder="Opcional: ex. deixe mais curto, foque em lentes..."
                        className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-text-primary focus:border-accent focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setRecreateOpenId(null);
                            setRecreateInstruction('');
                          }}
                          className="px-2.5 py-1 rounded-lg text-xs text-text-secondary hover:bg-surface-raised cursor-pointer"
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
                    <div className="rounded-xl border border-border-subtle bg-bg p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-text-primary inline-flex items-center gap-1">
                          <Film className="w-3.5 h-3.5 text-accent" />
                          Inserir vídeo neste slide
                        </span>
                        <button
                          type="button"
                          onClick={() => setVideoPickerOpenPostId(null)}
                          className="text-text-muted hover:text-text-primary cursor-pointer"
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
                                    : 'border-border-subtle bg-surface hover:border-text-muted'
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
                                <span className="text-[11px] font-medium text-text-primary truncate">
                                  {vid.name}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-text-secondary">
                          Nenhum vídeo na biblioteca ainda. Envie um vídeo abaixo (MP4, MOV ou WebM):
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-[11px] font-semibold cursor-pointer">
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
                  <div className="grid grid-cols-2 gap-1.5 pt-1 mt-auto border-t border-border-subtle">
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
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-violet-200 dark:border-violet-700/60 hover:bg-violet-50 dark:hover:bg-violet-950/40 bg-surface px-2.5 py-2 text-xs font-semibold text-violet-700 dark:text-violet-300 transition-colors cursor-pointer disabled:opacity-60"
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
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle hover:border-accent hover:text-accent bg-surface px-2.5 py-2 text-xs font-semibold text-text-primary transition-colors cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Recriar post
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            onEditPostInVisualEditor(post, (edited) => {
                              updateDraftPosts((prev) =>
                                prev.map((p) => (p.id === edited.id ? edited : p))
                              );
                            })
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle hover:bg-bg bg-surface px-2.5 py-1.5 text-[11px] font-medium text-text-secondary transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-text-secondary" />
                          Legenda / Editor
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setVideoPickerOpenPostId((cur) =>
                              cur === post.id ? null : post.id
                            )
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle hover:bg-bg bg-surface px-2.5 py-1.5 text-[11px] font-medium text-text-secondary transition-colors cursor-pointer"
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
                              updateDraftPosts((prev) =>
                                prev.map((p) => (p.id === edited.id ? edited : p))
                              );
                            })
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer"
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
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle hover:border-accent hover:text-accent bg-surface px-2.5 py-2 text-xs font-semibold text-text-primary transition-colors cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Recriar post
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCycleLayoutVariant(post)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle hover:bg-bg bg-surface px-2.5 py-1.5 text-[11px] font-medium text-text-secondary transition-colors cursor-pointer"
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
                              ? 'border-accent bg-accent/10 text-accent'
                              : 'border-border-subtle hover:bg-bg bg-surface text-text-secondary'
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
                            className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle hover:bg-bg bg-surface px-2.5 py-1.5 text-[11px] font-medium text-text-secondary transition-colors cursor-pointer"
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
                className="rounded-2xl border-2 border-dashed border-border-subtle hover:border-accent hover:bg-accent/5 p-6 flex flex-col items-center justify-center gap-2 text-text-secondary hover:text-accent transition-colors min-h-[260px]"
              >
                {addingSinglePost ? (
                  <>
                    <Loader2 className="w-6 h-6 animate-spin text-accent" />
                    <span className="text-xs font-semibold">Criando mais 1 post...</span>
                  </>
                ) : (
                  <>
                    <div className="w-11 h-11 rounded-full bg-surface-raised flex items-center justify-center">
                      <Plus className="w-5 h-5" />
                    </div>
                    <span className="text-sm font-semibold">Adicionar +1 post ao lote</span>
                    <span className="text-xs text-text-muted">
                      Até {MAX_CAMPAIGN_POSTS} posts por campanha
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* 3A. ODONTOADMIN NATIVE ARTS GALLERY (1 compact shelf + prev/next arrows + Ver tudo) */}
      {odontoArts.length > 0 && (
        <section className="rounded-2xl border border-border-subtle bg-surface p-3.5 sm:p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-accent/12 text-accent flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-text-primary truncate">
                    Artes criadas no OdontoAdmin
                  </h3>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-bg text-text-secondary border border-border-subtle tabular-nums shrink-0">
                    {odontoArts.length}
                  </span>
                </div>
                <p className="text-[11px] text-text-secondary hidden sm:block">
                  Suas artes criadas diretamente no Estúdio — navegue pelas mais antigas ou abra para editar.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {!odontoShowAll && (
                <>
                  {odontoTotalPages > 1 && (
                    <span className="text-[11px] text-text-muted tabular-nums mr-1 hidden sm:inline">
                      {odontoPage * shelfCols + 1}–{Math.min((odontoPage + 1) * shelfCols, odontoArts.length)} de {odontoArts.length}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={odontoPage <= 0}
                    onClick={() => setOdontoPage((p) => Math.max(0, p - 1))}
                    className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-border-subtle bg-bg hover:bg-surface-raised text-text-primary disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title="Voltar para artes mais recentes"
                    aria-label="Voltar para artes mais recentes"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={odontoPage >= odontoTotalPages - 1}
                    onClick={() => setOdontoPage((p) => Math.min(odontoTotalPages - 1, p + 1))}
                    className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-border-subtle bg-bg hover:bg-surface-raised text-text-primary disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title="Ver artes mais antigas"
                    aria-label="Ver artes mais antigas"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setOdontoShowAll((prev) => !prev);
                  setOdontoPage(0);
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-accent hover:bg-accent/10 transition-colors cursor-pointer whitespace-nowrap"
              >
                {odontoShowAll ? 'Mostrar 1 prateleira' : 'Ver tudo'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
            {visibleOdontoArts.map((art) => {
              const inCurrentDraft = draftPosts.some((p) => p.id === art.id);
              const exportedThumb =
                Array.isArray(art.publishedMediaUrls) && art.publishedMediaUrls.length > 0
                  ? art.publishedMediaUrls[0]
                  : null;
              const formattedDate = (() => {
                const raw = art.updatedAt || art.createdAt;
                if (!raw) return null;
                const d = new Date(raw);
                return Number.isNaN(d.getTime())
                  ? null
                  : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
              })();
              const statusLabel =
                art.publishStatus === 'published'
                  ? 'Publicado'
                  : art.publishStatus === 'scheduled'
                    ? 'Agendado'
                    : 'Rascunho';
              const statusBadgeClass =
                art.publishStatus === 'published'
                  ? 'bg-emerald-600/85 text-white'
                  : art.publishStatus === 'scheduled'
                    ? 'bg-amber-600/85 text-white'
                    : 'bg-stone-900/75 text-white';

              return (
                <div
                  key={art.id}
                  className="group rounded-xl border border-border-subtle hover:border-accent/50 bg-surface overflow-hidden flex flex-col transition-all shadow-2xs hover:shadow-sm"
                >
                  <div
                    onClick={() =>
                      onEditPostInVisualEditor(art, (edited) => {
                        updateDraftPosts((prev) =>
                          prev.some((p) => p.id === edited.id)
                            ? prev.map((p) => (p.id === edited.id ? edited : p))
                            : prev
                        );
                      })
                    }
                    className="relative aspect-[4/3] bg-bg overflow-hidden flex items-center justify-center cursor-pointer"
                  >
                    {exportedThumb ? (
                      <img
                        src={exportedThumb}
                        alt={art.title}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    ) : (
                      <CampaignPostCanvasPreview
                        project={art}
                        slideIndex={0}
                        clinicProfile={clinicProfile}
                        availableAssets={availableAssets}
                        logoImage={logoImage}
                        compact
                      />
                    )}
                    <span
                      className={`absolute top-1.5 left-1.5 rounded-full text-[9px] font-semibold px-1.5 py-0.5 backdrop-blur-xs ${statusBadgeClass}`}
                    >
                      {statusLabel}
                    </span>
                    {art.scenes.length > 1 && (
                      <span className="absolute top-1.5 right-1.5 rounded-full bg-stone-900/75 text-white text-[9px] font-semibold px-1.5 py-0.5 backdrop-blur-xs">
                        {art.scenes.length} slides
                      </span>
                    )}
                  </div>

                  <div className="p-2 flex-1 flex flex-col justify-between gap-1.5">
                    <div className="min-w-0">
                      <p
                        className="text-[11px] font-semibold text-text-primary truncate"
                        title={art.title}
                      >
                        {art.title}
                      </p>
                      {formattedDate && (
                        <p className="text-[10px] text-text-muted truncate">
                          Editado em {formattedDate}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onEditPostInVisualEditor(art, (edited) => {
                            updateDraftPosts((prev) =>
                              prev.some((p) => p.id === edited.id)
                                ? prev.map((p) => (p.id === edited.id ? edited : p))
                                : prev
                            );
                          })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-border-subtle bg-bg hover:bg-surface-raised px-2 py-1 text-[10px] font-semibold text-text-primary transition-colors cursor-pointer"
                        title="Abrir e editar esta arte no Estúdio"
                      >
                        <Pencil className="w-2.5 h-2.5" />
                        Editar
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (inCurrentDraft) {
                            draftSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            return;
                          }
                          if (draftPosts.length >= MAX_CAMPAIGN_POSTS) {
                            setErrorText(`Limite de ${MAX_CAMPAIGN_POSTS} posts por campanha atingido.`);
                            return;
                          }
                          const cloned: StudioProject = {
                            ...art,
                            id: createStudioId('camp'),
                            publishStatus: 'draft',
                            scheduledDate: undefined,
                            updatedAt: new Date().toISOString(),
                          };
                          updateDraftPosts((prev) => [...prev, cloned]);
                          draftSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className={`inline-flex items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer shrink-0 ${
                          inCurrentDraft
                            ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                            : 'bg-accent hover:bg-accent-hover text-white'
                        }`}
                        title={
                          inCurrentDraft
                            ? 'Já está no lote atual'
                            : 'Adicionar cópia desta arte ao lote atual'
                        }
                      >
                        {inCurrentDraft ? (
                          <>
                            <Check className="w-2.5 h-2.5" />
                            Lote
                          </>
                        ) : (
                          <>
                            <Plus className="w-2.5 h-2.5" />
                            Usar
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3B. EXISTING CANVA DESIGNS GALLERY (2 compact shelves + Ver tudo + Mostrar mais, Canva-style) */}
      {canvaConnected && (() => {
        const canvaDisplayLimit = canvaShowAll
          ? canvaDesigns.length
          : canvaVisibleRows * shelfCols;
        const visibleCanvaDesigns = canvaDesigns.slice(0, canvaDisplayLimit);
        const canExpandCanva =
          !canvaShowAll &&
          (canvaDesigns.length > canvaDisplayLimit ||
            (canvaDesigns.length >= canvaFetchLimit && canvaFetchLimit < 50));
        const isCanvaExpanded = canvaShowAll || canvaVisibleRows > 2;

        const handleCanvaShowMore = async () => {
          const nextRows = canvaVisibleRows + 2;
          setCanvaVisibleRows(nextRows);
          if (
            nextRows * shelfCols > canvaDesigns.length &&
            canvaDesigns.length >= canvaFetchLimit &&
            canvaFetchLimit < 50
          ) {
            await loadUserCanvaDesigns(canvaSearchQuery, 50);
          }
        };

        const handleCanvaToggleShowAll = async () => {
          if (canvaShowAll) {
            setCanvaShowAll(false);
            setCanvaVisibleRows(2);
            return;
          }
          setCanvaShowAll(true);
          if (canvaDesigns.length >= canvaFetchLimit && canvaFetchLimit < 50) {
            await loadUserCanvaDesigns(canvaSearchQuery, 50);
          }
        };

        return (
          <section className="rounded-2xl border border-border-subtle bg-surface p-3.5 sm:p-4 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Palette className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-text-primary">
                      Suas artes no Canva
                    </h3>
                    {canvaStatus?.displayName && (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-500/30 truncate max-w-[160px]">
                        {canvaStatus.displayName}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-text-secondary hidden sm:block">
                    Importe qualquer arte do Canva direto para a campanha ou abra para editar.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 w-full sm:w-auto">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setCanvaShowAll(false);
                    setCanvaVisibleRows(2);
                    void loadUserCanvaDesigns(canvaSearchQuery, 24);
                  }}
                  className="relative flex-1 sm:w-48"
                >
                  <Search className="w-3.5 h-3.5 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={canvaSearchQuery}
                    onChange={(e) => setCanvaSearchQuery(e.target.value)}
                    placeholder="Buscar no Canva..."
                    className="w-full rounded-lg border border-border-subtle bg-bg pl-8 pr-7 py-1 text-xs text-text-primary placeholder:text-text-muted focus:bg-surface focus:border-violet-400 focus:outline-none"
                  />
                  {canvaSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setCanvaSearchQuery('');
                        setCanvaShowAll(false);
                        setCanvaVisibleRows(2);
                        void loadUserCanvaDesigns('', 24);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary cursor-pointer"
                      title="Limpar busca"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </form>
                <button
                  type="button"
                  onClick={() => void loadUserCanvaDesigns(canvaSearchQuery)}
                  disabled={loadingCanvaDesigns}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-border-subtle bg-surface hover:bg-bg disabled:opacity-60 text-text-primary transition-colors shrink-0 cursor-pointer"
                  title="Atualizar lista de artes do Canva"
                  aria-label="Atualizar lista de artes do Canva"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingCanvaDesigns ? 'animate-spin' : ''}`} />
                </button>
                {canvaDesigns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleCanvaToggleShowAll()}
                    disabled={loadingCanvaDesigns}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-500/15 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {canvaShowAll ? 'Recolher' : 'Ver tudo'}
                  </button>
                )}
              </div>
            </div>

            {canvaDesignsError && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3">
                <span>{canvaDesignsError}</span>
                <button
                  type="button"
                  onClick={() => void loadUserCanvaDesigns(canvaSearchQuery)}
                  className="font-semibold underline shrink-0 cursor-pointer"
                >
                  Tentar novamente
                </button>
              </div>
            )}

            {loadingCanvaDesigns && canvaDesigns.length === 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
                {Array.from({ length: shelfCols * 2 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-border-subtle bg-bg overflow-hidden animate-pulse"
                  >
                    <div className="aspect-[4/3] bg-surface-raised/70" />
                    <div className="p-2 space-y-1.5">
                      <div className="h-3 bg-surface-raised rounded w-3/4" />
                      <div className="h-6 bg-surface-raised rounded-lg w-full" />
                    </div>
                  </div>
                ))}
              </div>
            ) : canvaDesigns.length === 0 && !canvaDesignsError ? (
              <div className="rounded-xl border border-dashed border-border-subtle bg-bg/60 px-4 py-6 text-center space-y-1">
                <p className="text-xs font-semibold text-text-primary">
                  {canvaSearchQuery.trim()
                    ? `Nenhuma arte encontrada para "${canvaSearchQuery.trim()}".`
                    : 'Nenhuma arte recente encontrada na sua conta Canva.'}
                </p>
                <p className="text-[11px] text-text-secondary">
                  Crie um post usando <code className="font-semibold text-violet-700 dark:text-violet-300">@canva</code> acima ou salve uma arte na sua conta Canva e clique em Atualizar.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
                  {visibleCanvaDesigns.map((design) => {
                    const isImporting = importingCanvaDesignId === design.id;
                    const alreadyInDraft = draftPosts.some((p) => p.canvaDesignId === design.id);
                    const formattedDate = design.updatedAt
                      ? (() => {
                          const d = new Date(design.updatedAt);
                          return Number.isNaN(d.getTime())
                            ? null
                            : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
                        })()
                      : null;
                    return (
                      <div
                        key={design.id}
                        className="group rounded-xl border border-border-subtle hover:border-violet-300 dark:hover:border-violet-500/60 bg-surface overflow-hidden flex flex-col transition-all shadow-2xs hover:shadow-sm"
                      >
                        <div className="relative aspect-[4/3] bg-bg overflow-hidden flex items-center justify-center">
                          {design.thumbnailUrl ? (
                            <img
                              src={design.thumbnailUrl}
                              alt={design.title}
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center gap-1 text-text-muted">
                              <Palette className="w-5 h-5 text-violet-400" />
                              <span className="text-[9px] font-medium">Arte Canva</span>
                            </div>
                          )}
                          {design.pageCount && design.pageCount > 1 && (
                            <span className="absolute top-1.5 right-1.5 rounded-full bg-stone-900/75 text-white text-[9px] font-semibold px-1.5 py-0.5 backdrop-blur-xs">
                              {design.pageCount} págs
                            </span>
                          )}
                        </div>

                        <div className="p-2 flex-1 flex flex-col justify-between gap-1.5">
                          <div className="min-w-0">
                            <p
                              className="text-[11px] font-semibold text-text-primary truncate"
                              title={design.title}
                            >
                              {design.title}
                            </p>
                            {formattedDate && (
                              <p className="text-[10px] text-text-muted truncate">
                                Editado em {formattedDate}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isImporting || Boolean(importingCanvaDesignId)}
                              onClick={() => void handleImportCanvaDesignToCampaign(design)}
                              className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                                alreadyInDraft
                                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-100 dark:hover:bg-emerald-500/25'
                                  : 'bg-violet-600 hover:bg-violet-700 text-white'
                              }`}
                              title="Importar esta arte do Canva para o lote da campanha"
                            >
                              {isImporting ? (
                                <>
                                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                  Importando...
                                </>
                              ) : alreadyInDraft ? (
                                <>
                                  <Check className="w-2.5 h-2.5" />
                                  Na campanha
                                </>
                              ) : (
                                <>
                                  <Plus className="w-2.5 h-2.5" />
                                  Usar
                                </>
                              )}
                            </button>
                            {design.editUrl && (
                              <a
                                href={design.editUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center w-6 h-6 rounded-lg border border-border-subtle hover:border-violet-300 hover:bg-violet-50 dark:hover:bg-violet-500/15 text-text-secondary hover:text-violet-700 dark:hover:text-violet-300 transition-colors shrink-0"
                                title="Abrir e editar no Canva"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Canva-style bottom "Mostrar mais" / "Mostrar menos" controls */}
                {(canExpandCanva || (isCanvaExpanded && canvaDesigns.length > 2 * shelfCols)) && (
                  <div className="flex items-center justify-center gap-2 pt-1">
                    {canExpandCanva && (
                      <button
                        type="button"
                        disabled={loadingCanvaDesigns}
                        onClick={() => void handleCanvaShowMore()}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface hover:bg-bg px-5 py-1.5 text-xs font-semibold text-text-primary shadow-2xs transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {loadingCanvaDesigns ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Carregando...
                          </>
                        ) : (
                          'Mostrar mais'
                        )}
                      </button>
                    )}
                    {isCanvaExpanded && canvaDesigns.length > 2 * shelfCols && (
                      <button
                        type="button"
                        onClick={() => {
                          setCanvaShowAll(false);
                          setCanvaVisibleRows(2);
                        }}
                        className="inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-bg transition-colors cursor-pointer"
                      >
                        Mostrar menos
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        );
      })()}
    </div>
  );
};
