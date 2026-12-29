import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Check,
  ImagePlus,
  Loader2,
  Mic,
  Palette,
  Plug,
  Save,
  Trash2,
  Upload,
  Video,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { MarketingSegmentedSwitch } from '../MarketingSegmentedSwitch';
import { auth } from '../../../firebase';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioBrandOverlay,
  StudioChatMessage,
  StudioClinicMediaItem,
  StudioExtractedStyle,
  StudioFormat,
  StudioMediaAsset,
  StudioProject,
  StudioPublishStatus,
  StudioScene,
  StudioSubtitleStyle,
  StudioTemplateTone,
  StudioVideoEditProject,
  StudioVideoFilter,
  StudioVideoKeyframe,
  StudioVoiceoverEngine,
} from '../../../types/marketingStudio';
import {
  applyBrandKitToProject,
  applyExtractedStyleToProject,
  auditStudioProjectCompliance,
  createBlankScene,
  createProjectFromPreset,
  createStudioId,
  DEFAULT_STUDIO_BRAND_KIT,
  getFormatConfig,
  STUDIO_PRESET_TEMPLATES,
} from '../../../utils/marketingStudioUtils';
import {
  createInitialVideoEditProject,
  getClipEditedDuration,
  getEditedVideoDuration,
  splitVideoClipAtTime,
  STUDIO_SUBTITLE_STYLES,
  STUDIO_VIDEO_FILTERS,
  VIDEO_EDITOR_QUICK_PROMPTS,
} from '../../../utils/studioVideoEditorUtils';
import { downloadSrtFile } from '../../../utils/studioVideoRenderer';
import { formatShortDateBr } from '../../../utils/studioCalendarUtils';
import { LoadedStudioMedia } from '../../../utils/marketingStudioRenderer';
import {
  detectPromptRequestedFormat,
  extractMediaAssetFromFile,
  extractVisualStyleFromLinkWithAI,
  generateThreeDirectionsWithAI,
  promptRequestsVoiceover,
  runHyperframesCodeDirectorWithAI,
  runStudioDirectorWithAI,
} from '../../../services/marketingStudioAiService';
import {
  editShortVideoWithAI,
  inspectUploadedVideoFile,
} from '../../../services/studioVideoAiService';
import {
  generateStudioImageWithAI,
  generateStudioVoiceoverWithAI,
  pollStudioVideoUntilDone,
  publishStudioProjectToInstagram,
  startStudioVideoWithAI,
  transcribeVideoAudioWithAI,
  uploadFileToStudioBlob,
} from '../../../services/studioAiMediaService';
import { studioClinicMediaToAsset } from '../../../utils/studioMediaUtils';
import { StudioPromptPanel } from './StudioPromptPanel';
import { StudioInspectorPanel } from './StudioInspectorPanel';
import { StudioTimelineBar } from './StudioTimelineBar';
import { StudioCalendarView } from './StudioCalendarView';
import { StudioBrandAndMediaView } from './StudioBrandAndMediaView';
import { StudioHyperframesStage } from './hyperframes/StudioHyperframesStage';
import { StudioCampaignComposerView } from './StudioCampaignComposerView';
import { StudioPluginsModal } from './StudioPluginsModal';
import {
  exportProjectSlidesToBlobUrls,
  regenerateSinglePostWithAI,
} from '../../../services/studioCampaignPlannerService';
import {
  CanvaPluginStatus,
  getCanvaPluginStatus,
  loadEnabledStudioPlugins,
  saveEnabledStudioPlugins,
} from '../../../services/studioPluginsService';
import { StudioPluginId } from '../../../utils/studioPluginsUtils';

type StudioMainView = 'create' | 'calendar' | 'brand_media';
type StudioCreateEngine = 'campaign' | 'local_editor';
type StudioCreateMode = 'post_carousel' | 'reels_story' | 'video_edit';

const GEMINI_PRESET_VOICES = [
  { id: 'Kore', label: 'Kore (Feminina calma)' },
  { id: 'Aoede', label: 'Aoede (Feminina leve)' },
  { id: 'Leda', label: 'Leda (Feminina cordial)' },
  { id: 'Puck', label: 'Puck (Masculina dinâmica)' },
  { id: 'Charon', label: 'Charon (Masculina grave)' },
  { id: 'Orus', label: 'Orus (Masculina segura)' },
];

interface MarketingStudioTabProps {
  clinicProfile: ClinicProfile;
  savedProjects: StudioProject[];
  brandKit?: StudioBrandKit;
  clinicMedia?: StudioClinicMediaItem[];
  onSaveProjects: (projects: StudioProject[]) => Promise<void>;
  onSaveBrandKit?: (brandKit: StudioBrandKit) => Promise<void>;
  onAddClinicMedia?: (item: StudioClinicMediaItem) => Promise<void>;
  onUpdateClinicMedia?: (
    id: string,
    patch: Partial<
      Pick<
        StudioClinicMediaItem,
        'title' | 'category' | 'description' | 'tags' | 'autoUseInAI'
      >
    >
  ) => Promise<void>;
  onDeleteClinicMedia?: (id: string) => Promise<void>;
  initialStudioSeed?: { prompt: string; format?: StudioFormat; nonce: number } | null;
}

function getInitialStudioView(): {
  view: StudioMainView;
  requestedVideoEdit: boolean;
} {
  if (typeof window !== 'undefined') {
    const viewParam = new URLSearchParams(window.location.search).get('studioView');
    if (viewParam === 'calendar') {
      return { view: 'calendar', requestedVideoEdit: false };
    }
    if (viewParam === 'media' || viewParam === 'brand' || viewParam === 'brand_media') {
      return { view: 'brand_media', requestedVideoEdit: false };
    }
    if (viewParam === 'video') {
      return { view: 'create', requestedVideoEdit: true };
    }
  }
  return { view: 'create', requestedVideoEdit: false };
}

function deriveCreateModeFromProject(proj: StudioProject): StudioCreateMode {
  if (proj.mode === 'video_edit') return 'video_edit';
  if (proj.format === 'reels' || proj.format === 'story' || proj.format === 'landscape') {
    return 'reels_story';
  }
  return 'post_carousel';
}

export const MarketingStudioTab: React.FC<MarketingStudioTabProps> = ({
  clinicProfile,
  savedProjects,
  brandKit = DEFAULT_STUDIO_BRAND_KIT,
  clinicMedia = [],
  onSaveProjects,
  onSaveBrandKit,
  onAddClinicMedia,
  onUpdateClinicMedia,
  onDeleteClinicMedia,
  initialStudioSeed,
}) => {
  const initialRoute = useMemo(() => getInitialStudioView(), []);

  const [project, setProject] = useState<StudioProject>(() => {
    if (savedProjects.length > 0 && !initialRoute.requestedVideoEdit) {
      return savedProjects[0];
    }
    if (initialRoute.requestedVideoEdit) {
      const base = createProjectFromPreset(
        STUDIO_PRESET_TEMPLATES.find((p) => p.format === 'reels') || STUDIO_PRESET_TEMPLATES[0]
      );
      return {
        ...base,
        mode: 'video_edit',
        format: 'reels',
        videoEdit: createInitialVideoEditProject(12, 'Vídeo Curto da Clínica', clinicProfile.clinicName),
      };
    }
    const initial = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
    return brandKit.enabled && brandKit.updatedAt
      ? applyBrandKitToProject(initial, brandKit, clinicProfile.clinicName)
      : initial;
  });

  const [undoStack, setUndoStack] = useState<StudioProject[]>([]);
  const [selectedSceneIndex, setSelectedSceneIndex] = useState(0);
  const [sessionAssets, setSessionAssets] = useState<StudioMediaAsset[]>([]);
  const [autoUseClinicMedia, setAutoUseClinicMedia] = useState(true);
  const [mediaVersion, setMediaVersion] = useState(0);
  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [styleLoading, setStyleLoading] = useState(false);
  const [styleError, setStyleError] = useState<string | null>(null);
  const [extractedStyle, setExtractedStyle] = useState<StudioExtractedStyle | null>(
    () =>
      savedProjects.length > 0 &&
      savedProjects[0].customStyle?.sourceUrl !== 'brand-kit://clinic'
        ? savedProjects[0].customStyle ?? null
        : null
  );
  const [studioView, setStudioView] = useState<StudioMainView>(initialRoute.view);
  const [studioCreateEngine, setStudioCreateEngine] = useState<StudioCreateEngine>(() =>
    initialRoute.requestedVideoEdit ? 'local_editor' : 'campaign'
  );
  const campaignEditDoneRef = useRef<((updated: StudioProject) => void) | null>(null);
  const [editingFromCampaign, setEditingFromCampaign] = useState(false);
  const [createMode, setCreateMode] = useState<StudioCreateMode>(() =>
    initialRoute.requestedVideoEdit ? 'video_edit' : deriveCreateModeFromProject(project)
  );
  const [applyStyleToNewTemplates, setApplyStyleToNewTemplates] = useState(true);
  const [postEngineMode, setPostEngineMode] = useState<'free' | 'templates'>(() =>
    project.mode === 'hyperframes_code' ? 'free' : 'templates'
  );
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [autosaveState, setAutosaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastAutosavedAt, setLastAutosavedAt] = useState<string | null>(null);
  const [isSavingBrandKit, setIsSavingBrandKit] = useState(false);

  const hasUserMutationsRef = useRef(false);
  const lastPersistedStampRef = useRef<string>('');
  const savedProjectsRef = useRef(savedProjects);
  savedProjectsRef.current = savedProjects;
  const projectRef = useRef(project);
  projectRef.current = project;
  const [banner, setBanner] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Marketing integrations status (Instagram Business, Fish Audio & Studio Plugins)
  const [instagramConnected, setInstagramConnected] = useState(false);
  const [fishAudioReady, setFishAudioReady] = useState(false);
  const [pluginsModalOpen, setPluginsModalOpen] = useState(false);
  const [enabledPlugins, setEnabledPlugins] = useState<StudioPluginId[]>(() =>
    loadEnabledStudioPlugins()
  );
  const [canvaStatus, setCanvaStatus] = useState<CanvaPluginStatus | null>(null);

  const refreshCanvaStatus = async () => {
    try {
      const status = await getCanvaPluginStatus();
      setCanvaStatus(status);
    } catch {
      // Non-fatal in offline/dev mode
    }
  };

  const handleTogglePluginEnabled = (id: StudioPluginId) => {
    setEnabledPlugins((prev) => {
      const next = prev.includes(id)
        ? prev.filter((item) => item !== id)
        : [...prev, id];
      saveEnabledStudioPlugins(next);
      return next;
    });
  };

  // AI Media Bar state (Nano Banana 2.1, Omni 1.2 Flash, Voiceover)
  const [threeDirsLoading, setThreeDirsLoading] = useState(false);
  const [threeDirections, setThreeDirections] = useState<
    { project: StudioProject; directionLabel: string; summary: string }[]
  >([]);
  const [activeAiDrawer, setActiveAiDrawer] = useState<'none' | 'image' | 'video' | 'voice'>('none');
  const [imagePrompt, setImagePrompt] = useState('');
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);

  const [videoPrompt, setVideoPrompt] = useState('');
  const [videoTask, setVideoTask] = useState<'text_to_video' | 'image_to_video' | 'edit' | 'extend'>('text_to_video');
  const [videoDurationChoice, setVideoDurationChoice] = useState<4 | 6 | 8>(8);
  const [isGeneratingVideo, setIsGeneratingVideo] = useState(false);
  const [videoPollStatus, setVideoPollStatus] = useState<string | null>(null);
  const videoAbortRef = useRef<AbortController | null>(null);

  const [voiceEngine, setVoiceEngine] = useState<StudioVoiceoverEngine>(() =>
    brandKit.clonedVoice?.voiceId ? 'gemini_cloned' : 'gemini_preset'
  );
  const [presetVoice, setPresetVoice] = useState('Kore');
  const [voiceStyle, setVoiceStyle] = useState<'acolhedor' | 'profissional' | 'dinamico'>('acolhedor');
  const [voiceText, setVoiceText] = useState('');
  const [isGeneratingVoice, setIsGeneratingVoice] = useState(false);

  // Pre-recorded Video Editor state
  const [sourceVideoUrl, setSourceVideoUrl] = useState<string | null>(null);
  const [sourceVideoBlobUrl, setSourceVideoBlobUrl] = useState<string | null>(null);
  const [sourceVideoFile, setSourceVideoFile] = useState<File | null>(null);
  const [sourceVideoKeyframes, setSourceVideoKeyframes] = useState<StudioVideoKeyframe[]>([]);
  const [isUploadingRecordedVideo, setIsUploadingRecordedVideo] = useState(false);
  const [isTranscribingVideo, setIsTranscribingVideo] = useState(false);
  const [videoEditPrompt, setVideoEditPrompt] = useState('');
  const [isAiEditingVideo, setIsAiEditingVideo] = useState(false);
  const sourceVideoElRef = useRef<HTMLVideoElement | null>(null);
  const recordedVideoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return;
        const [configRes, canvaSt] = await Promise.all([
          fetch('/api/marketing-config', {
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => null),
          getCanvaPluginStatus().catch(() => null),
        ]);
        if (!active) return;
        if (canvaSt) {
          setCanvaStatus(canvaSt);
        }
        if (configRes && configRes.ok) {
          const data = await configRes.json().catch(() => null);
          if (active && data) {
            setInstagramConnected(Boolean(data.instagramMeta?.ready || data.diagnostics?.instagramReady));
            setFishAudioReady(Boolean(data.fishAudio?.ready || data.diagnostics?.fishAudioReady));
          }
        }
      } catch {
        // Non-fatal in offline/dev mode
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (brandKit.clonedVoice?.voiceId) {
      setVoiceEngine('gemini_cloned');
    }
  }, [brandKit.clonedVoice?.voiceId]);

  useEffect(() => {
    if (!initialStudioSeed?.prompt) return;
    setStudioView('create');
    if (initialStudioSeed.format) {
      const targetFmt = initialStudioSeed.format;
      setProject((prev) => ({
        ...prev,
        mode: 'composition',
        format: targetFmt,
      }));
      setCreateMode(
        targetFmt === 'reels' || targetFmt === 'story' || targetFmt === 'landscape'
          ? 'reels_story'
          : 'post_carousel'
      );
    }
  }, [initialStudioSeed?.nonce]);

  const libraryAssets = useMemo(
    () => clinicMedia.map(studioClinicMediaToAsset),
    [clinicMedia]
  );

  const activeClinicMediaCount = useMemo(
    () => clinicMedia.filter((item) => item.autoUseInAI).length,
    [clinicMedia]
  );

  const assets = useMemo(
    () => [...sessionAssets, ...libraryAssets],
    [sessionAssets, libraryAssets]
  );

  const mediaMapRef = useRef<Map<string, LoadedStudioMedia>>(new Map());
  const sessionAssetsRef = useRef<StudioMediaAsset[]>([]);
  sessionAssetsRef.current = sessionAssets;

  const effectiveLogoUrl = brandKit.useClinicLogo
    ? clinicProfile.logoUrl || brandKit.customLogoDataUrl
    : brandKit.customLogoDataUrl || clinicProfile.logoUrl;

  useEffect(() => {
    if (!effectiveLogoUrl) {
      setLogoImage(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setLogoImage(img);
    img.onerror = () => setLogoImage(null);
    img.src = effectiveLogoUrl;
  }, [effectiveLogoUrl]);

  // Preload persistent clinic media library photos into Canvas 2D media map
  useEffect(() => {
    let cancelled = false;
    const activeIds = new Set(clinicMedia.map((m) => m.id));

    for (const item of clinicMedia) {
      if (mediaMapRef.current.has(item.id)) continue;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled) return;
        mediaMapRef.current.set(item.id, {
          kind: 'image',
          element: img,
          width: img.naturalWidth || item.width || 960,
          height: img.naturalHeight || item.height || 720,
        });
        setMediaVersion((v) => v + 1);
      };
      img.src = item.blobUrl || item.dataUrl;
    }

    const sessionIds = new Set(sessionAssetsRef.current.map((s) => s.id));
    const sceneGeneratedIds = new Set(project.scenes.map((s) => s.id));
    for (const key of Array.from(mediaMapRef.current.keys())) {
      if (!activeIds.has(key) && !sessionIds.has(key) && !sceneGeneratedIds.has(key)) {
        mediaMapRef.current.delete(key);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [clinicMedia, project.scenes]);

  // Preload persisted scene generatedImageUrl / videoUrl when loading saved projects
  useEffect(() => {
    let cancelled = false;
    for (const scene of project.scenes) {
      if (scene.generatedImageUrl && !mediaMapRef.current.has(scene.assetId || scene.id)) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          if (cancelled) return;
          const mediaObj: LoadedStudioMedia = {
            kind: 'image',
            element: img,
            width: img.naturalWidth || 1080,
            height: img.naturalHeight || 1350,
          };
          if (scene.assetId) mediaMapRef.current.set(scene.assetId, mediaObj);
          mediaMapRef.current.set(scene.id, mediaObj);
          setMediaVersion((v) => v + 1);
        };
        img.src = scene.generatedImageUrl;
      } else if (scene.videoUrl && !mediaMapRef.current.has(scene.assetId || scene.id)) {
        const vid = document.createElement('video');
        vid.crossOrigin = 'anonymous';
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = 'auto';
        vid.onloadeddata = () => {
          if (cancelled) return;
          const mediaObj: LoadedStudioMedia = {
            kind: 'video',
            element: vid,
            width: vid.videoWidth || 1080,
            height: vid.videoHeight || 1920,
          };
          if (scene.assetId) mediaMapRef.current.set(scene.assetId, mediaObj);
          mediaMapRef.current.set(scene.id, mediaObj);
          setMediaVersion((v) => v + 1);
        };
        vid.src = scene.videoUrl;
        vid.load();
      }
    }
    return () => {
      cancelled = true;
    };
  }, [project.scenes]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      videoAbortRef.current?.abort();
      sessionAssetsRef.current.forEach((asset) => {
        if (asset.url.startsWith('blob:')) {
          URL.revokeObjectURL(asset.url);
        }
      });
    };
  }, []);

  const complianceIssues = useMemo(
    () => auditStudioProjectCompliance(project, clinicProfile),
    [project, clinicProfile]
  );

  const pushUndoSnapshot = (prev: StudioProject) => {
    setUndoStack((stack) => [...stack.slice(-9), prev]);
  };

  const registerMediaUrlInMap = (
    assetId: string,
    sceneId: string | undefined,
    url: string,
    kind: 'image' | 'video',
    name: string
  ) => {
    const newAsset: StudioMediaAsset = {
      id: assetId,
      name,
      kind,
      url,
      ...(url.startsWith('https://') ? { blobUrl: url } : {}),
      mimeType: kind === 'video' ? 'video/mp4' : 'image/png',
      source: 'session',
      aiGenerated: true,
    };
    setSessionAssets((prev) => [newAsset, ...prev.filter((a) => a.id !== assetId)]);

    if (kind === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const entry: LoadedStudioMedia = {
          kind: 'image',
          element: img,
          width: img.naturalWidth || 1080,
          height: img.naturalHeight || 1350,
        };
        mediaMapRef.current.set(assetId, entry);
        if (sceneId) mediaMapRef.current.set(sceneId, entry);
        setMediaVersion((v) => v + 1);
      };
      img.src = url;
    } else {
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.onloadeddata = () => {
        const entry: LoadedStudioMedia = {
          kind: 'video',
          element: video,
          width: video.videoWidth || 1080,
          height: video.videoHeight || 1920,
        };
        mediaMapRef.current.set(assetId, entry);
        if (sceneId) mediaMapRef.current.set(sceneId, entry);
        setMediaVersion((v) => v + 1);
      };
      video.src = url;
      video.load();
    }
  };

  const handleSwitchCreateMode = (nextMode: StudioCreateMode) => {
    setCreateMode(nextMode);
    if (nextMode === 'video_edit') {
      setProject((prev) => {
        pushUndoSnapshot(prev);
        const existingEdit =
          prev.videoEdit ||
          createInitialVideoEditProject(
            12,
            prev.title || 'Vídeo Curto da Clínica',
            clinicProfile.clinicName
          );
        return {
          ...prev,
          mode: 'video_edit',
          format:
            existingEdit.aspectRatio === '4:5'
              ? 'post'
              : existingEdit.aspectRatio === '1:1'
                ? 'post'
                : 'reels',
          videoEdit: existingEdit,
          updatedAt: new Date().toISOString(),
        };
      });
    } else if (nextMode === 'post_carousel') {
      setProject((prev) => {
        pushUndoSnapshot(prev);
        const nextFormat: StudioFormat =
          prev.format === 'carousel' || prev.format === 'post' ? prev.format : 'post';
        return {
          ...prev,
          mode: 'composition',
          format: nextFormat,
          updatedAt: new Date().toISOString(),
        };
      });
    } else {
      setProject((prev) => {
        pushUndoSnapshot(prev);
        const nextFormat: StudioFormat =
          prev.format === 'story' || prev.format === 'reels' ? prev.format : 'reels';
        return {
          ...prev,
          mode: 'composition',
          format: nextFormat,
          updatedAt: new Date().toISOString(),
        };
      });
    }
  };

  const handleChangeFormat = (format: StudioFormat) => {
    hasUserMutationsRef.current = true;
    const nextFmtCfg = getFormatConfig(format);
    setProject((prev) => {
      if (prev.format === format) return prev;
      pushUndoSnapshot(prev);
      if (prev.mode === 'hyperframes_code' && prev.customHyperframes) {
        const prevIsVideo = getFormatConfig(prev.format).isVideo;
        if (prevIsVideo === nextFmtCfg.isVideo) {
          return {
            ...prev,
            format,
            customHyperframes: {
              ...prev.customHyperframes,
              width: nextFmtCfg.width,
              height: nextFmtCfg.height,
              updatedAt: new Date().toISOString(),
            },
            updatedAt: new Date().toISOString(),
          };
        }
      }
      let nextScenes = [...prev.scenes];
      if (format === 'post' && nextScenes.length > 1) {
        nextScenes = [nextScenes[0]];
      } else if (format === 'carousel' && nextScenes.length === 1) {
        nextScenes = [...nextScenes, createBlankScene(1), createBlankScene(2)];
      }
      return {
        ...prev,
        mode: 'composition',
        format,
        scenes: nextScenes,
        updatedAt: new Date().toISOString(),
      };
    });
    setCreateMode(nextFmtCfg.isVideo ? 'reels_story' : 'post_carousel');
    setSelectedSceneIndex(0);
  };

  const registerLoadedMediaElement = (asset: StudioMediaAsset) => {
    if (asset.kind === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        mediaMapRef.current.set(asset.id, {
          kind: 'image',
          element: img,
          width: img.naturalWidth || asset.width || 1080,
          height: img.naturalHeight || asset.height || 1080,
        });
        setMediaVersion((v) => v + 1);
      };
      img.src = asset.url;
    } else {
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.onloadeddata = () => {
        mediaMapRef.current.set(asset.id, {
          kind: 'video',
          element: video,
          width: video.videoWidth || asset.width || 1080,
          height: video.videoHeight || asset.height || 1920,
        });
        setMediaVersion((v) => v + 1);
      };
      video.src = asset.url;
      video.load();
    }
  };

  const handleUploadFiles = async (fileList: FileList) => {
    const files = Array.from(fileList).slice(0, 6);
    const extracted: StudioMediaAsset[] = [];

    for (const file of files) {
      const asset = await extractMediaAssetFromFile(file);
      // Upload asynchronously to Vercel Blob if configured so scheduled/Instagram posts work across devices
      try {
        const folder = asset.kind === 'video' ? 'videos' : 'images';
        const uploaded = await uploadFileToStudioBlob(file, file.name, folder);
        if (uploaded.storage === 'blob' && uploaded.url.startsWith('https://')) {
          asset.url = uploaded.url;
          asset.blobUrl = uploaded.url;
        }
      } catch {
        // Fallback to local object URL
      }
      registerLoadedMediaElement(asset);
      extracted.push(asset);
    }

    if (extracted.length > 0) {
      setSessionAssets((prev) => [...prev, ...extracted]);
      setBanner({
        type: 'info',
        text: `${extracted.length} ${
          extracted.length === 1 ? 'mídia adicionada' : 'mídias adicionadas'
        }. Você já pode aplicá-las às cenas ou animá-las com IA.`,
      });
    }
  };

  const handleRemoveAsset = (assetId: string) => {
    const target = sessionAssets.find((a) => a.id === assetId);
    if (!target) {
      setStudioView('brand_media');
      return;
    }
    if (target.url.startsWith('blob:')) {
      URL.revokeObjectURL(target.url);
    }
    mediaMapRef.current.delete(assetId);
    setSessionAssets((prev) => prev.filter((a) => a.id !== assetId));
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.assetId === assetId ? { ...s, assetId: null } : s
      ),
    }));
    setMediaVersion((v) => v + 1);
  };

  const handleApplyAssetToActiveScene = (assetId: string) => {
    const asset = assets.find((a) => a.id === assetId);
    if (!asset) return;
    hasUserMutationsRef.current = true;
    setProject((prev) => {
      pushUndoSnapshot(prev);
      const nextScenes = prev.scenes.map((scene, idx) => {
        if (idx !== selectedSceneIndex) return scene;
        return {
          ...scene,
          assetId,
          generatedImageUrl: asset.kind === 'image' && asset.url.startsWith('https://') ? asset.url : scene.generatedImageUrl,
          videoUrl: asset.kind === 'video' && asset.url.startsWith('https://') ? asset.url : scene.videoUrl,
          layout: scene.layout === 'educational' ? 'media-focus' : scene.layout,
          mediaTrimStartSec: asset.kind === 'video' ? 0 : undefined,
          mediaTrimEndSec:
            asset.kind === 'video'
              ? Math.min(asset.durationSec || 10, scene.durationSec)
              : undefined,
        };
      });
      return { ...prev, scenes: nextScenes, updatedAt: new Date().toISOString() };
    });
  };

  const handleUseClinicMediaInActiveScene = (mediaId: string) => {
    const target = clinicMedia.find((m) => m.id === mediaId);
    if (!target) return;
    handleApplyAssetToActiveScene(mediaId);
    setStudioView('create');
    if (createMode === 'video_edit') {
      setCreateMode(
        project.format === 'reels' || project.format === 'story' || project.format === 'landscape'
          ? 'reels_story'
          : 'post_carousel'
      );
    }
    setBanner({
      type: 'success',
      text: `Foto "${target.title}" aplicada à cena ${selectedSceneIndex + 1} do editor.`,
    });
  };

  const persistStudioProject = async (
    targetProject: StudioProject,
    opts?: { showSuccessBanner?: boolean }
  ) => {
    setIsSavingProject(true);
    setAutosaveState('saving');
    try {
      let projectToSave: StudioProject = {
        ...targetProject,
        updatedAt: targetProject.updatedAt || new Date().toISOString(),
      };

      if (
        projectToSave.mode === 'hyperframes_code' &&
        projectToSave.customHyperframes?.html &&
        projectToSave.customHyperframes.html.length > 35_000 &&
        !projectToSave.customHyperframes.htmlBlobUrl
      ) {
        try {
          const htmlFile = new File(
            [projectToSave.customHyperframes.html],
            `${projectToSave.id}.html`,
            { type: 'text/html' }
          );
          const uploaded = await uploadFileToStudioBlob(
            htmlFile,
            `${projectToSave.id}.html`,
            'html'
          );
          if (uploaded.storage === 'blob' && uploaded.url.startsWith('https://')) {
            projectToSave = {
              ...projectToSave,
              customHyperframes: {
                ...projectToSave.customHyperframes,
                htmlBlobUrl: uploaded.url,
              },
            };
          }
        } catch {
          // Fallback to inline capped HTML in serializeStudioProjectsForStorage
        }
      }

      const others = savedProjectsRef.current.filter((p) => p.id !== projectToSave.id);
      await onSaveProjects([projectToSave, ...others]);
      lastPersistedStampRef.current = projectToSave.updatedAt;
      setAutosaveState('saved');
      const nowTime = new Date();
      setLastAutosavedAt(
        `${String(nowTime.getHours()).padStart(2, '0')}:${String(nowTime.getMinutes()).padStart(2, '0')}`
      );
      if (
        projectToSave.customHyperframes?.htmlBlobUrl &&
        projectRef.current.id === projectToSave.id &&
        !projectRef.current.customHyperframes?.htmlBlobUrl
      ) {
        setProject((prev) =>
          prev.id === projectToSave.id && prev.customHyperframes
            ? {
                ...prev,
                customHyperframes: {
                  ...prev.customHyperframes,
                  htmlBlobUrl: projectToSave.customHyperframes?.htmlBlobUrl || null,
                },
              }
            : prev
        );
      }
      if (opts?.showSuccessBanner) {
        setBanner({
          type: 'success',
          text: `Projeto "${projectToSave.title}" salvo nos rascunhos da clínica.`,
        });
      }
    } catch {
      setAutosaveState('error');
      if (opts?.showSuccessBanner) {
        setBanner({
          type: 'error',
          text: 'Não foi possível salvar o projeto no momento.',
        });
      }
    } finally {
      setIsSavingProject(false);
    }
  };

  useEffect(() => {
    if (!hasUserMutationsRef.current) return;
    if (!project.updatedAt || project.updatedAt === lastPersistedStampRef.current) return;
    const timer = setTimeout(() => {
      void persistStudioProject(projectRef.current);
    }, 1500);
    return () => clearTimeout(timer);
  }, [project.id, project.updatedAt]);

  const openSavedProjectInEditor = async (loaded: StudioProject) => {
    pushUndoSnapshot(project);
    hasUserMutationsRef.current = false;
    lastPersistedStampRef.current = loaded.updatedAt || '';
    let hydrated = loaded;
    if (
      loaded.mode === 'hyperframes_code' &&
      loaded.customHyperframes &&
      !loaded.customHyperframes.html?.trim() &&
      loaded.customHyperframes.htmlBlobUrl
    ) {
      try {
        const res = await fetch(loaded.customHyperframes.htmlBlobUrl);
        if (res.ok) {
          const html = await res.text();
          hydrated = {
            ...loaded,
            customHyperframes: {
              ...loaded.customHyperframes,
              html,
            },
          };
        }
      } catch {
        // Keep existing state if fetch fails
      }
    }
    setProject(hydrated);
    setCreateMode(deriveCreateModeFromProject(hydrated));
    if (hydrated.mode === 'hyperframes_code') {
      setPostEngineMode('free');
    } else if (hydrated.format === 'post' || hydrated.format === 'carousel') {
      setPostEngineMode('templates');
    }
    setSelectedSceneIndex(0);
    setStudioView('create');
    setBanner({ type: 'info', text: `Projeto "${hydrated.title}" aberto no editor.` });
  };

  const handleRunPrompt = async (
    mode: 'create' | 'edit',
    prompt: string,
    tone?: StudioTemplateTone
  ): Promise<boolean> => {
    setAiLoading(true);
    setAiError(null);
    setBanner(null);

    try {
      const effectivePrompt =
        mode === 'create' && tone ? `${prompt}\n\nTom desejado: ${tone}.` : prompt;
      const baseProject =
        applyStyleToNewTemplates && extractedStyle && mode === 'create'
          ? { ...project, customStyle: extractedStyle }
          : project;

      const targetFmt = detectPromptRequestedFormat(prompt, project.format);
      const targetFmtCfg = getFormatConfig(targetFmt);
      const shouldUseHyperframesCode =
        targetFmtCfg.isVideo ||
        postEngineMode === 'free' ||
        (mode === 'edit' && baseProject.mode === 'hyperframes_code');

      const { project: generated, summary } = shouldUseHyperframesCode
        ? await runHyperframesCodeDirectorWithAI({
            mode,
            prompt: effectivePrompt,
            targetFormat: targetFmt,
            currentProject: baseProject,
            assets,
            autoUseClinicMedia,
            clinicProfile,
            brandKit,
          })
        : await runStudioDirectorWithAI({
            mode,
            prompt: effectivePrompt,
            targetFormat: targetFmt,
            currentProject: baseProject,
            assets,
            autoUseClinicMedia,
            clinicProfile,
            brandKit,
          });

      pushUndoSnapshot(project);
      hasUserMutationsRef.current = true;

      const now = new Date().toISOString();
      const userMsg: StudioChatMessage = {
        id: createStudioId('msg'),
        role: 'user',
        text: prompt,
        timestamp: now,
      };
      const aiMsg: StudioChatMessage = {
        id: createStudioId('msg'),
        role: 'assistant',
        text: summary,
        timestamp: now,
        appliedSummary: summary,
      };

      let finalProject: StudioProject = {
        ...generated,
        mode: shouldUseHyperframesCode ? 'hyperframes_code' : 'composition',
        promptHistory: [...project.promptHistory, userMsg, aiMsg].slice(-12),
        updatedAt: now,
      };

      if (finalProject.customHyperframes?.narrationScript) {
        setVoiceText(finalProject.customHyperframes.narrationScript);
      }

      setProject(finalProject);
      setCreateMode(deriveCreateModeFromProject(finalProject));
      setSelectedSceneIndex(0);

      // Auto-TTS when video prompt asks for narration/voiceover/TTS
      let finalSummary = summary;
      const narrationScript = finalProject.customHyperframes?.narrationScript?.trim();
      if (
        shouldUseHyperframesCode &&
        getFormatConfig(finalProject.format).isVideo &&
        promptRequestsVoiceover(prompt) &&
        narrationScript
      ) {
        try {
          setBanner({
            type: 'info',
            text: `${summary} Sintetizando narração (TTS) automaticamente...`,
          });
          const useCloned =
            voiceEngine === 'gemini_cloned' && Boolean(brandKit.clonedVoice?.voiceId);
          const ttsRes = await generateStudioVoiceoverWithAI({
            text: narrationScript,
            engine: useCloned ? 'gemini_cloned' : 'gemini_preset',
            voiceId: useCloned ? brandKit.clonedVoice?.voiceId : undefined,
            presetVoice,
            style: voiceStyle,
          });
          finalProject = {
            ...finalProject,
            voiceoverUrl: ttsRes.url,
            voiceoverEngine: ttsRes.engine,
            originalAudioVolume: finalProject.originalAudioVolume ?? 0.35,
            voiceoverVolume: finalProject.voiceoverVolume ?? 1,
            updatedAt: new Date().toISOString(),
          };
          setProject(finalProject);
          finalSummary = `${summary} Narração (TTS) gerada e sincronizada automaticamente.`;
        } catch (ttsErr: any) {
          finalSummary = `${summary} (Aviso: narração automática falhou — você pode tentar em "Narração IA": ${ttsErr?.message || 'erro'}).`;
        }
      }

      setBanner({ type: 'success', text: finalSummary });
      await persistStudioProject(finalProject);
      return true;
    } catch (err: any) {
      console.warn('[Studio AI Director]', err);
      setAiError(
        err?.message ||
          'Não foi possível processar o prompt com a IA. Verifique a conexão ou a chave de API nas configurações.'
      );
      return false;
    } finally {
      setAiLoading(false);
    }
  };

  const handleRunThreeDirections = async (prompt: string, tone?: StudioTemplateTone) => {
    setThreeDirsLoading(true);
    setAiError(null);
    setBanner(null);
    try {
      const toneHint =
        tone && tone !== 'educativo'
          ? `\nTom solicitado: ${tone.toUpperCase()}.`
          : '';
      const dirs = await generateThreeDirectionsWithAI({
        prompt: `${prompt.trim()}${toneHint}`,
        targetFormat: project.format,
        currentProject: project,
        assets,
        autoUseClinicMedia,
        clinicProfile,
        brandKit,
      });
      setThreeDirections(dirs);
      if (dirs[0]) {
        pushUndoSnapshot(project);
        setProject({ ...dirs[0].project, mode: 'composition' });
        setSelectedSceneIndex(0);
      }
      setBanner({
        type: 'info',
        text: `${dirs.length} direções criativas geradas. Escolha a variação preferida acima do palco.`,
      });
    } catch (err: any) {
      setAiError(err?.message || 'Não foi possível gerar as 3 direções criativas.');
    } finally {
      setThreeDirsLoading(false);
    }
  };

  const handleExtractStyleFromLink = async ({
    urls,
    extraNotes,
    manualScreenshotDataUrl,
    manualScreenshotDataUrls,
  }: {
    urls: string[];
    extraNotes?: string;
    manualScreenshotDataUrl?: string;
    manualScreenshotDataUrls?: string[];
  }) => {
    setStyleLoading(true);
    setStyleError(null);
    setBanner(null);

    try {
      const { style } = await extractVisualStyleFromLinkWithAI({
        urls,
        extraNotes,
        manualScreenshotDataUrl,
        manualScreenshotDataUrls,
        clinicProfile,
      });

      hasUserMutationsRef.current = true;
      setExtractedStyle(style);
      setApplyStyleToNewTemplates(true);
      pushUndoSnapshot(project);
      const styledProject = applyExtractedStyleToProject(project, style);
      setProject(styledProject);
      const countLabel =
        urls.length > 1
          ? `${urls.length} links (${style.platform})`
          : urls.length === 1
            ? style.platform
            : 'vídeo enviado';
      setBanner({
        type: 'success',
        text: `Diretrizes "${style.styleName}" extraídas de ${countLabel} e ativadas para os novos conteúdos.`,
      });
      void persistStudioProject(styledProject);
    } catch (err: any) {
      setStyleError(
        err?.message ||
          'Não foi possível analisar o estilo visual desses links. Tente links públicos ou anexe um print.'
      );
    } finally {
      setStyleLoading(false);
    }
  };

  const handleApplyExtractedStyle = (style: StudioExtractedStyle) => {
    hasUserMutationsRef.current = true;
    pushUndoSnapshot(project);
    setProject((prev) => applyExtractedStyleToProject(prev, style));
    setBanner({
      type: 'info',
      text: `Estilo "${style.styleName}" aplicado ao projeto atual.`,
    });
  };

  const handleClearCustomStyle = () => {
    hasUserMutationsRef.current = true;
    pushUndoSnapshot(project);
    setExtractedStyle(null);
    setProject((prev) => ({
      ...prev,
      customStyle: null,
      updatedAt: new Date().toISOString(),
    }));
    setBanner({
      type: 'info',
      text: 'Estilo do link removido. Voltando ao tema padrão do Estúdio.',
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    setProject(previous);
    setCreateMode(deriveCreateModeFromProject(previous));
    setSelectedSceneIndex((idx) => Math.min(idx, Math.max(0, previous.scenes.length - 1)));
    setBanner({ type: 'info', text: 'Última alteração desfeita' });
  };

  const handleUpdateProjectMeta = (patch: Partial<StudioProject>) => {
    hasUserMutationsRef.current = true;
    setProject((prev) => ({
      ...prev,
      ...patch,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleUpdateScene = (index: number, patch: Partial<StudioScene>) => {
    hasUserMutationsRef.current = true;
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((scene, i) => (i === index ? { ...scene, ...patch } : scene)),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleUpdateBrandOverlay = (patch: Partial<StudioBrandOverlay>) => {
    hasUserMutationsRef.current = true;
    setProject((prev) => ({
      ...prev,
      brandOverlay: { ...prev.brandOverlay, ...patch },
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleAddScene = () => {
    if (project.scenes.length >= 8) return;
    hasUserMutationsRef.current = true;
    pushUndoSnapshot(project);
    const nextIdx = project.scenes.length;
    setProject((prev) => ({
      ...prev,
      scenes: [...prev.scenes, createBlankScene(nextIdx)],
      updatedAt: new Date().toISOString(),
    }));
    setSelectedSceneIndex(nextIdx);
  };

  const handleDuplicateScene = (index: number) => {
    if (project.scenes.length >= 8) return;
    const source = project.scenes[index];
    if (!source) return;
    hasUserMutationsRef.current = true;
    pushUndoSnapshot(project);
    const clone: StudioScene = { ...source, id: createStudioId('scene') };
    setProject((prev) => {
      const next = [...prev.scenes];
      next.splice(index + 1, 0, clone);
      return { ...prev, scenes: next, updatedAt: new Date().toISOString() };
    });
    setSelectedSceneIndex(index + 1);
  };

  const handleDeleteScene = (index: number) => {
    if (project.scenes.length <= 1) return;
    hasUserMutationsRef.current = true;
    pushUndoSnapshot(project);
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.filter((_, i) => i !== index),
      updatedAt: new Date().toISOString(),
    }));
    setSelectedSceneIndex((curr) => Math.max(0, Math.min(curr, project.scenes.length - 2)));
  };

  const handleMoveScene = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= project.scenes.length) return;
    hasUserMutationsRef.current = true;
    pushUndoSnapshot(project);
    setProject((prev) => {
      const next = [...prev.scenes];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { ...prev, scenes: next, updatedAt: new Date().toISOString() };
    });
    setSelectedSceneIndex(toIndex);
  };

  const handleSaveCurrentProject = async () => {
    hasUserMutationsRef.current = true;
    await persistStudioProject(project, { showSuccessBanner: true });
  };

  const handleDeleteSavedProject = async (id: string) => {
    const next = savedProjects.filter((p) => p.id !== id);
    await onSaveProjects(next);
    setBanner({ type: 'info', text: 'Rascunho removido.' });
  };

  const handleCreateNewProject = () => {
    pushUndoSnapshot(project);
    hasUserMutationsRef.current = false;
    lastPersistedStampRef.current = '';
    setAutosaveState('idle');
    const fresh = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0], assets);
    const nextProj =
      brandKit.enabled && brandKit.updatedAt
        ? applyBrandKitToProject(fresh, brandKit, clinicProfile.clinicName)
        : fresh;
    setProject({ ...nextProj, mode: 'composition', customHyperframes: null });
    setCreateMode(
      nextProj.format === 'reels' || nextProj.format === 'story' || nextProj.format === 'landscape'
        ? 'reels_story'
        : 'post_carousel'
    );
    setSelectedSceneIndex(0);
  };

  const handleSaveBrandKit = async (nextKit: StudioBrandKit, applyToCurrent = false) => {
    setIsSavingBrandKit(true);
    try {
      if (onSaveBrandKit) {
        await onSaveBrandKit(nextKit);
      }
      if (applyToCurrent && nextKit.enabled) {
        pushUndoSnapshot(project);
        setProject((prev) =>
          applyBrandKitToProject(prev, nextKit, clinicProfile.clinicName)
        );
      }
      setBanner({
        type: 'success',
        text: nextKit.enabled
          ? 'Identidade visual salva na nuvem e ativada automaticamente para novos posts.'
          : 'Identidade visual atualizada.',
      });
    } catch {
      setBanner({
        type: 'error',
        text: 'Não foi possível salvar sua identidade visual.',
      });
    } finally {
      setIsSavingBrandKit(false);
    }
  };

  const handleScheduleProject = async (
    projectId: string,
    schedule: {
      scheduledDate: string;
      scheduledTime: string;
      publishStatus: StudioPublishStatus;
      autoPublish?: boolean;
    }
  ) => {
    setIsSavingProject(true);
    try {
      const target =
        projectId === project.id
          ? project
          : savedProjects.find((p) => p.id === projectId);
      if (!target) return;

      const updated: StudioProject = {
        ...target,
        scheduledDate: schedule.scheduledDate,
        scheduledTime: schedule.scheduledTime,
        publishStatus: schedule.publishStatus,
        autoPublish: schedule.autoPublish ?? target.autoPublish,
        publishError: undefined,
        updatedAt: new Date().toISOString(),
      };

      const others = savedProjects.filter((p) => p.id !== updated.id);
      await onSaveProjects([updated, ...others]);

      if (updated.id === project.id) {
        setProject(updated);
      }

      setBanner({
        type: 'success',
        text: `"${updated.title}" agendado para ${formatShortDateBr(schedule.scheduledDate)} às ${schedule.scheduledTime}.`,
      });
    } catch {
      setBanner({
        type: 'error',
        text: 'Não foi possível salvar o agendamento no momento.',
      });
    } finally {
      setIsSavingProject(false);
    }
  };

  const handleUnscheduleProject = async (projectId: string) => {
    setIsSavingProject(true);
    try {
      const target =
        projectId === project.id
          ? project
          : savedProjects.find((p) => p.id === projectId);
      if (!target) return;

      const updated: StudioProject = {
        ...target,
        scheduledDate: null,
        scheduledTime: null,
        publishStatus: 'draft',
        autoPublish: false,
        updatedAt: new Date().toISOString(),
      };

      const others = savedProjects.filter((p) => p.id !== updated.id);
      await onSaveProjects([updated, ...others]);
      if (updated.id === project.id) {
        setProject(updated);
      }
      setBanner({
        type: 'info',
        text: `"${updated.title}" removido do calendário e mantido nos rascunhos.`,
      });
    } catch {
      setBanner({
        type: 'error',
        text: 'Não foi possível atualizar o agendamento.',
      });
    } finally {
      setIsSavingProject(false);
    }
  };

  const handleTogglePublishStatus = async (projectId: string) => {
    setIsSavingProject(true);
    try {
      const target =
        projectId === project.id
          ? project
          : savedProjects.find((p) => p.id === projectId);
      if (!target) return;

      const nextStatus: StudioPublishStatus =
        target.publishStatus === 'published' ? 'scheduled' : 'published';

      const updated: StudioProject = {
        ...target,
        publishStatus: nextStatus,
        updatedAt: new Date().toISOString(),
      };

      const others = savedProjects.filter((p) => p.id !== updated.id);
      await onSaveProjects([updated, ...others]);
      if (updated.id === project.id) {
        setProject(updated);
      }
      setBanner({
        type: 'success',
        text:
          nextStatus === 'published'
            ? `"${updated.title}" marcado como publicado.`
            : `"${updated.title}" voltou para status agendado.`,
      });
    } catch {
      setBanner({
        type: 'error',
        text: 'Não foi possível atualizar o status da postagem.',
      });
    } finally {
      setIsSavingProject(false);
    }
  };

  const handlePublishProjectNowFromCalendar = async (target: StudioProject) => {
    setIsSavingProject(true);
    try {
      let publicUrls =
        target.publishedMediaUrls && target.publishedMediaUrls.length > 0
          ? target.publishedMediaUrls
          : [];

      if (publicUrls.length === 0) {
        setBanner({
          type: 'info',
          text: `Renderizando slides em alta definição de "${target.title}" para publicar no Instagram...`,
        });
        publicUrls = await exportProjectSlidesToBlobUrls({
          project: target,
          clinicProfile,
          availableAssets: assets,
          logoImage,
        });
      }

      if (publicUrls.length === 0) {
        pushUndoSnapshot(project);
        setProject(target);
        setCreateMode(deriveCreateModeFromProject(target));
        setSelectedSceneIndex(0);
        setStudioCreateEngine('local_editor');
        setStudioView('create');
        setBanner({
          type: 'info',
          text: `Configure o armazenamento em nuvem (Blob) ou clique em "Publicar IG" no editor para publicar "${target.title}".`,
        });
        return;
      }

      const caption = [
        target.instagramCaption?.trim(),
        target.hashtags?.length ? `\n\n${target.hashtags.join(' ')}` : '',
      ]
        .filter(Boolean)
        .join('');

      const res = await publishStudioProjectToInstagram({
        projectId: target.id,
        format: target.format,
        mediaUrls: publicUrls,
        caption,
      });

      const updated: StudioProject = {
        ...target,
        publishStatus: 'published',
        publishedMediaUrls: publicUrls,
        instagramMediaId: res.instagramMediaId,
        publishError: undefined,
        updatedAt: new Date().toISOString(),
      };
      const others = savedProjectsRef.current.filter((p) => p.id !== updated.id);
      await onSaveProjects([updated, ...others]);
      if (updated.id === project.id) setProject(updated);

      setBanner({
        type: 'success',
        text: `"${updated.title}" publicado no Instagram${res.username ? ` (@${res.username})` : ''}!`,
      });
    } catch (err: any) {
      const failedProj: StudioProject = {
        ...target,
        publishStatus: 'failed',
        publishError: err?.message || 'Erro ao publicar no Instagram.',
        updatedAt: new Date().toISOString(),
      };
      const others = savedProjectsRef.current.filter((p) => p.id !== failedProj.id);
      await onSaveProjects([failedProj, ...others]).catch(() => {});
      if (failedProj.id === project.id) setProject(failedProj);
      setBanner({
        type: 'error',
        text: err?.message || 'Falha ao publicar no Instagram.',
      });
    } finally {
      setIsSavingProject(false);
    }
  };

  const handleRecreateSavedProject = async (target: StudioProject) => {
    setBanner({
      type: 'info',
      text: `Recriando "${target.title}" com IA mantendo data e identidade visual...`,
    });
    try {
      const refreshed = await regenerateSinglePostWithAI({
        existingProject: target,
        clinicProfile,
        brandKit,
        availableAssets: assets,
        regenerateVisual: target.postCategory !== 'antes_depois',
      });
      const uploadedUrls = await exportProjectSlidesToBlobUrls({
        project: refreshed,
        clinicProfile,
        availableAssets: assets,
        logoImage,
      }).catch(() => []);
      const finalProject: StudioProject = {
        ...refreshed,
        ...(uploadedUrls.length > 0 ? { publishedMediaUrls: uploadedUrls } : {}),
      };
      const nextList = savedProjectsRef.current.map((p) =>
        p.id === finalProject.id ? finalProject : p
      );
      await onSaveProjects(nextList);
      if (projectRef.current.id === finalProject.id) setProject(finalProject);
      setBanner({
        type: 'success',
        text: `Post "${finalProject.title}" recriado com sucesso!`,
      });
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Não foi possível recriar este post agora.',
      });
    }
  };

  const handleDuplicateSavedProject = async (target: StudioProject) => {
    const now = new Date().toISOString();
    const copy: StudioProject = {
      ...target,
      id: createStudioId('proj'),
      title: `${target.title} (Cópia)`.slice(0, 90),
      scheduledDate: null,
      scheduledTime: null,
      publishStatus: 'draft',
      instagramMediaId: undefined,
      googleCalendarEventId: undefined,
      googleCalendarLink: undefined,
      createdAt: now,
      updatedAt: now,
    };
    await onSaveProjects([copy, ...savedProjectsRef.current]);
    setBanner({
      type: 'success',
      text: `Cópia "${copy.title}" criada em Rascunhos sem data.`,
    });
  };

  // ==================== AI IMAGE GENERATION (Nano Banana 2.1) ====================
  const handleGenerateImageForScene = async (applyAll = false) => {
    const activeScene = project.scenes[selectedSceneIndex] || project.scenes[0];
    const basePrompt =
      imagePrompt.trim() ||
      `${activeScene?.title || project.title}. ${activeScene?.subtitle || ''}`.trim();

    if (!basePrompt) {
      setBanner({
        type: 'error',
        text: 'Descreva a foto ou cenário que deseja gerar com o Gemini Nano Banana 2.1.',
      });
      return;
    }

    setIsGeneratingImage(true);
    setBanner(null);

    try {
      const targetAspect: '3:4' | '1:1' | '9:16' | '4:5' | '16:9' =
        project.format === 'landscape'
          ? '16:9'
          : project.format === 'reels' || project.format === 'story'
            ? '9:16'
            : '4:5';

      const refUrls = assets
        .filter((a) => a.kind === 'image' && (a.blobUrl || a.url.startsWith('https://')))
        .slice(0, 3)
        .map((a) => a.blobUrl || a.url);

      const indices = applyAll ? project.scenes.map((_, i) => i) : [selectedSceneIndex];
      pushUndoSnapshot(project);

      const updatedScenes = [...project.scenes];
      for (const idx of indices) {
        const sc = updatedScenes[idx];
        const sceneSpecificPrompt =
          applyAll && sc
            ? `${basePrompt}. Cena ${idx + 1}: ${sc.title} — ${sc.subtitle}`
            : basePrompt;

        const res = await generateStudioImageWithAI({
          prompt: sceneSpecificPrompt,
          aspectRatio: targetAspect,
          referenceImageUrls: refUrls,
          brandContext: [brandKit.photoDirection, brandKit.brandVoiceNotes]
            .filter(Boolean)
            .join(' · '),
          clinicProfile,
        });

        const assetId = createStudioId('ai_img');
        registerMediaUrlInMap(
          assetId,
          sc.id,
          res.url,
          'image',
          `IA • ${sc.title.slice(0, 22) || `Cena ${idx + 1}`}`
        );

        updatedScenes[idx] = {
          ...sc,
          assetId,
          generatedImageUrl: res.url,
          layout: sc.layout === 'educational' ? 'media-focus' : sc.layout,
        };
      }

      hasUserMutationsRef.current = true;
      pushUndoSnapshot(project);
      const nextProjWithImage: StudioProject = {
        ...project,
        scenes: updatedScenes,
        updatedAt: new Date().toISOString(),
      };
      setProject(nextProjWithImage);
      void persistStudioProject(nextProjWithImage);

      setBanner({
        type: 'success',
        text:
          indices.length > 1
            ? `${indices.length} imagens geradas com Gemini Nano Banana 2.1 e aplicadas às cenas!`
            : `Imagem gerada com Gemini Nano Banana 2.1 e aplicada à cena ${selectedSceneIndex + 1}!`,
      });
      setActiveAiDrawer('none');
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Não foi possível gerar a imagem com IA.',
      });
    } finally {
      setIsGeneratingImage(false);
    }
  };

  // ==================== AI VIDEO GENERATION (Omni 1.2 Flash) ====================
  const handleGenerateVideoForScene = async () => {
    const activeScene = project.scenes[selectedSceneIndex] || project.scenes[0];
    const prompt =
      videoPrompt.trim() ||
      `${activeScene?.title || project.title}. ${activeScene?.subtitle || ''}`.trim();

    if (!prompt) {
      setBanner({
        type: 'error',
        text: 'Descreva o vídeo ou animação que deseja gerar com o Gemini Omni 1.2 Flash.',
      });
      return;
    }

    videoAbortRef.current?.abort();
    const controller = new AbortController();
    videoAbortRef.current = controller;

    setIsGeneratingVideo(true);
    setVideoPollStatus('Enviando para Gemini Omni 1.2 Flash...');
    setBanner(null);

    try {
      const firstFrameUrl =
        activeScene?.generatedImageUrl ||
        assets.find((a) => a.id === activeScene?.assetId && a.kind === 'image')?.blobUrl ||
        assets.find((a) => a.kind === 'image' && a.blobUrl)?.blobUrl;

      const resolvedTask =
        videoTask === 'image_to_video' && !firstFrameUrl
          ? 'text_to_video'
          : (videoTask === 'edit' || videoTask === 'extend') && !activeScene?.interactionId && !activeScene?.videoUrl
            ? 'text_to_video'
            : videoTask;

      const { interactionId } = await startStudioVideoWithAI({
        task: resolvedTask,
        prompt,
        aspectRatio: '9:16',
        resolution: '720p',
        duration: videoDurationChoice,
        firstFrameUrl: resolvedTask === 'image_to_video' ? firstFrameUrl : undefined,
        sourceVideoUrl: resolvedTask === 'edit' ? activeScene?.videoUrl : undefined,
        previousInteractionId:
          resolvedTask === 'extend' || resolvedTask === 'edit'
            ? activeScene?.interactionId
            : undefined,
      });

      const finished = await pollStudioVideoUntilDone(
        interactionId,
        (st, elapsed) => {
          setVideoPollStatus(`Renderizando vídeo IA (${st}) • ${elapsed}s...`);
        },
        controller.signal
      );

      const assetId = createStudioId('ai_vid');
      registerMediaUrlInMap(
        assetId,
        activeScene.id,
        finished.url,
        'video',
        `Vídeo IA • ${activeScene.title.slice(0, 20) || 'Cena'}`
      );

      pushUndoSnapshot(project);
      setProject((prev) => ({
        ...prev,
        scenes: prev.scenes.map((sc, i) =>
          i === selectedSceneIndex
            ? {
                ...sc,
                assetId,
                videoUrl: finished.url,
                interactionId: finished.interactionId,
                durationSec: videoDurationChoice,
                layout: sc.layout === 'educational' ? 'media-focus' : sc.layout,
              }
            : sc
        ),
        updatedAt: new Date().toISOString(),
      }));

      setBanner({
        type: 'success',
        text: `Vídeo IA (${videoDurationChoice}s) gerado com Gemini Omni 1.2 Flash e aplicado na cena ${selectedSceneIndex + 1}!`,
      });
      setActiveAiDrawer('none');
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Falha ao gerar vídeo com Gemini Omni 1.2 Flash.',
      });
    } finally {
      setIsGeneratingVideo(false);
      setVideoPollStatus(null);
    }
  };

  // ==================== VOICEOVER GENERATION (Gemini Cloned / Fish Audio / Preset) ====================
  const handleGenerateVoiceover = async () => {
    const scriptText =
      voiceText.trim() ||
      project.scenes
        .map((s) => `${s.title}. ${s.subtitle}`.trim())
        .filter(Boolean)
        .join(' ');

    if (!scriptText) {
      setBanner({
        type: 'error',
        text: 'Digite o roteiro da narração ou clique em "Usar roteiro das cenas".',
      });
      return;
    }

    if (voiceEngine === 'gemini_cloned' && !brandKit.clonedVoice?.voiceId) {
      setBanner({
        type: 'error',
        text: 'Grave sua voz primeiro na aba "Marca & Mídia" → "Minha Voz IA" para usar a voz clonada.',
      });
      return;
    }

    setIsGeneratingVoice(true);
    setBanner(null);

    try {
      const res = await generateStudioVoiceoverWithAI({
        text: scriptText,
        engine: voiceEngine,
        voiceId: voiceEngine === 'gemini_cloned' ? brandKit.clonedVoice?.voiceId : undefined,
        presetVoice: voiceEngine === 'gemini_preset' ? presetVoice : undefined,
        style: voiceStyle,
      });

      hasUserMutationsRef.current = true;
      pushUndoSnapshot(project);
      const nextProjWithVoice: StudioProject = {
        ...project,
        voiceoverUrl: res.url,
        voiceoverEngine: res.engine,
        originalAudioVolume: project.originalAudioVolume ?? 0.35,
        voiceoverVolume: project.voiceoverVolume ?? 1,
        updatedAt: new Date().toISOString(),
      };
      setProject(nextProjWithVoice);
      void persistStudioProject(nextProjWithVoice);

      setBanner({
        type: 'success',
        text: 'Narração com sua voz gerada e mixada ao projeto! Clique em Play para ouvir.',
      });
      setActiveAiDrawer('none');
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Erro ao gerar narração com IA.',
      });
    } finally {
      setIsGeneratingVoice(false);
    }
  };

  // ==================== PRE-RECORDED VIDEO EDITOR HANDLERS ====================
  const handleUploadRecordedVideo = async (file: File) => {
    setIsUploadingRecordedVideo(true);
    setBanner(null);
    try {
      const inspected = await inspectUploadedVideoFile(file, 6);
      setSourceVideoFile(file);
      setSourceVideoUrl(inspected.url);
      setSourceVideoKeyframes(inspected.keyframes);

      let blobUrl: string | null = null;
      try {
        const uploaded = await uploadFileToStudioBlob(file, file.name, 'videos');
        if (uploaded.storage === 'blob' && uploaded.url.startsWith('https://')) {
          blobUrl = uploaded.url;
        }
      } catch {
        // Keep local objectUrl fallback
      }
      setSourceVideoBlobUrl(blobUrl);

      const initialEdit = createInitialVideoEditProject(
        inspected.durationSec,
        file.name.replace(/\.[^.]+$/, '') || 'Vídeo Curto da Clínica',
        clinicProfile.clinicName
      );

      pushUndoSnapshot(project);
      setProject((prev) => ({
        ...prev,
        mode: 'video_edit',
        format: 'reels',
        title: initialEdit.title,
        videoEdit: initialEdit,
        updatedAt: new Date().toISOString(),
      }));
      setCreateMode('video_edit');

      setBanner({
        type: 'success',
        text: `Vídeo "${file.name}" (${inspected.durationSec}s) carregado no HyperFrames! Agora você pode transcrever o áudio real ou pedir cortes por prompt.`,
      });
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Não foi possível carregar este vídeo.',
      });
    } finally {
      setIsUploadingRecordedVideo(false);
    }
  };

  const handleTranscribeRecordedVideo = async () => {
    const ve = project.videoEdit;
    if (!ve) return;
    if (!sourceVideoFile && !sourceVideoBlobUrl) {
      setBanner({
        type: 'error',
        text: 'Envie um vídeo gravado primeiro para transcrever a fala real.',
      });
      return;
    }

    setIsTranscribingVideo(true);
    setBanner(null);
    try {
      const result = await transcribeVideoAudioWithAI({
        file: sourceVideoFile,
        mediaUrl: sourceVideoBlobUrl || undefined,
        durationSec: ve.sourceDurationSec,
      });

      if (result.subtitles.length === 0) {
        setBanner({
          type: 'info',
          text: 'Nenhuma fala clara detectada no áudio. Você pode ajustar as legendas manualmente abaixo.',
        });
        return;
      }

      pushUndoSnapshot(project);
      const nextEdit: StudioVideoEditProject = {
        ...ve,
        subtitles: result.subtitles,
        updatedAt: new Date().toISOString(),
      };
      setProject((prev) => ({
        ...prev,
        videoEdit: nextEdit,
        updatedAt: new Date().toISOString(),
      }));

      setBanner({
        type: 'success',
        text: `Transcrição concluída (gemini-3.5-transcribe): ${result.subtitles.length} blocos de legenda sincronizados!`,
      });
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Não foi possível transcrever o áudio do vídeo.',
      });
    } finally {
      setIsTranscribingVideo(false);
    }
  };

  const handleAiEditRecordedVideo = async (customPrompt?: string) => {
    const promptToRun = (customPrompt ?? videoEditPrompt).trim();
    const ve = project.videoEdit;
    if (!promptToRun || !ve) return;

    setIsAiEditingVideo(true);
    setBanner(null);
    try {
      const { project: editedVideoProj, summary } = await editShortVideoWithAI({
        prompt: promptToRun,
        project: ve,
        keyframes: sourceVideoKeyframes,
        clinicProfile,
        brandKit,
      });

      pushUndoSnapshot(project);
      setProject((prev) => ({
        ...prev,
        title: editedVideoProj.title || prev.title,
        instagramCaption: editedVideoProj.instagramCaption || prev.instagramCaption,
        hashtags:
          editedVideoProj.hashtags?.length > 0 ? editedVideoProj.hashtags : prev.hashtags,
        videoEdit: editedVideoProj,
        updatedAt: new Date().toISOString(),
      }));

      setBanner({
        type: 'success',
        text: summary || 'Edição aplicada ao vídeo com sucesso!',
      });
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Erro ao aplicar edição por prompt no vídeo.',
      });
    } finally {
      setIsAiEditingVideo(false);
    }
  };

  const updateVideoEdit = (updater: (prev: StudioVideoEditProject) => StudioVideoEditProject) => {
    setProject((prev) => {
      if (!prev.videoEdit) return prev;
      const nextEdit = updater(prev.videoEdit);
      return {
        ...prev,
        videoEdit: { ...nextEdit, updatedAt: new Date().toISOString() },
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const scheduledCount = useMemo(
    () => savedProjects.filter((p) => Boolean(p.scheduledDate)).length,
    [savedProjects]
  );

  const isSavingNow = isSavingProject || autosaveState === 'saving';

  return (
    <div className="space-y-5">
      {/* Unified Studio Workspace Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2.5">
        <div className="flex items-center justify-between gap-2 w-full xl:contents">
          <MarketingSegmentedSwitch
            variant="segmented"
            ariaLabel="Áreas do Estúdio"
            value={studioView}
            onChange={setStudioView}
            className="min-w-0 max-w-full xl:order-1"
            options={[
              { id: 'create', label: 'Criar' },
              {
                id: 'calendar',
                label: 'Calendário',
                icon: CalendarDays,
                badge: scheduledCount > 0 ? scheduledCount : undefined,
              },
              {
                id: 'brand_media',
                label: 'Marca e mídia',
                icon: Palette,
                badge: clinicMedia.length > 0 ? clinicMedia.length : undefined,
              },
            ]}
          />

          {studioView === 'create' && studioCreateEngine === 'local_editor' && (
            <button
              type="button"
              onClick={handleSaveCurrentProject}
              disabled={isSavingNow}
              title={
                autosaveState === 'saved' && lastAutosavedAt
                  ? `Salvo automaticamente às ${lastAutosavedAt} · Clique para salvar agora`
                  : autosaveState === 'error'
                    ? 'Falha no salvamento automático · Clique para tentar novamente'
                    : 'Salvar rascunho na nuvem'
              }
              className={`flex-1 sm:flex-none xl:order-3 h-[42px] xl:h-9 min-w-[78px] inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 rounded-xl border text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-75 shadow-xs ${
                autosaveState === 'error' && !isSavingNow
                  ? 'bg-red-500/5 hover:bg-red-500/10 border-red-500/35 text-red-600 dark:text-red-400'
                  : autosaveState === 'saved' && !isSavingNow
                    ? 'bg-surface hover:bg-surface-raised border-emerald-500/25 text-text-primary'
                    : 'bg-surface hover:bg-surface-raised border-black/10 dark:border-white/10 text-text-primary'
              }`}
            >
              {isSavingNow ? (
                <>
                  <Loader2
                    className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin text-accent shrink-0"
                    strokeWidth={1.5}
                  />
                  <span className="sm:hidden">Salvando</span>
                  <span className="hidden sm:inline">Salvando...</span>
                </>
              ) : autosaveState === 'error' ? (
                <>
                  <Save
                    className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-red-500 shrink-0"
                    strokeWidth={1.5}
                  />
                  <span className="sm:hidden">Tentar</span>
                  <span className="hidden sm:inline">Tentar salvar</span>
                </>
              ) : autosaveState === 'saved' ? (
                <>
                  <Check
                    className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                    strokeWidth={1.75}
                  />
                  <span className="sm:hidden">Salvo</span>
                  <span className="hidden sm:inline tabular-nums">
                    Salvo{lastAutosavedAt ? ` · ${lastAutosavedAt}` : ''}
                  </span>
                </>
              ) : (
                <>
                  <Save
                    className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-text-muted shrink-0"
                    strokeWidth={1.5}
                  />
                  <span className="sm:hidden">Salvar</span>
                  <span className="hidden sm:inline">Salvar rascunho</span>
                </>
              )}
            </button>
          )}
        </div>

        {studioView === 'create' && (
          <div className="flex flex-wrap items-center gap-2 xl:order-2">
            <MarketingSegmentedSwitch
              variant="compact"
              ariaLabel="Modo de criação do Estúdio"
              value={studioCreateEngine}
              onChange={(next) => {
                if (next === 'campaign' && editingFromCampaign && campaignEditDoneRef.current) {
                  campaignEditDoneRef.current(projectRef.current);
                  campaignEditDoneRef.current = null;
                  setEditingFromCampaign(false);
                }
                setStudioCreateEngine(next);
              }}
              options={[
                { id: 'campaign', label: 'Campanha IA' },
                { id: 'local_editor', label: 'Editor visual' },
              ]}
            />
            {studioCreateEngine === 'local_editor' && (
              <MarketingSegmentedSwitch
                variant="compact"
                mobileGridCols={3}
                ariaLabel="Formato do conteúdo"
                value={createMode === 'video_edit' ? 'video_edit' : project.format}
                onChange={(id) => {
                  if (id === 'video_edit') handleSwitchCreateMode('video_edit');
                  else handleChangeFormat(id);
                }}
                options={[
                  { id: 'post', label: 'Post' },
                  { id: 'carousel', label: 'Carrossel' },
                  { id: 'reels', label: 'Reels' },
                  { id: 'story', label: 'Story' },
                  { id: 'landscape', label: 'Vídeo 16:9' },
                  { id: 'video_edit', label: 'Vídeo gravado' },
                ]}
              />
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setPluginsModalOpen(true)}
          className={`xl:order-4 h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs ${
            canvaStatus?.connected && enabledPlugins.includes('canva')
              ? 'border-violet-500/35 bg-violet-500/10 text-violet-700 dark:text-violet-300 hover:bg-violet-500/15'
              : 'border-black/10 dark:border-white/10 bg-surface hover:bg-surface-raised text-text-primary'
          }`}
          title="Gerenciar plugins conectados (@canva, @instagram, @agenda)"
        >
          <Plug className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
          <span>Plugins</span>
          {canvaStatus?.connected && enabledPlugins.includes('canva') && (
            <span className="w-2 h-2 rounded-full bg-violet-600 shrink-0" />
          )}
        </button>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          role="status"
          className={`px-4 py-3 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-800 dark:text-emerald-300'
              : banner.type === 'error'
                ? 'bg-red-500/10 border-red-500/20 text-red-700 dark:text-red-300'
                : 'bg-surface border-border-subtle text-text-primary'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' && <Check className="w-4 h-4 shrink-0" strokeWidth={1.5} />}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Fechar aviso"
            className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {studioView === 'brand_media' ? (
        <StudioBrandAndMediaView
          brandKit={brandKit}
          clinicProfile={clinicProfile}
          clinicMedia={clinicMedia}
          autoUseClinicMedia={autoUseClinicMedia}
          isSavingBrandKit={isSavingBrandKit}
          onToggleAutoUseClinicMedia={setAutoUseClinicMedia}
          onSaveBrandKit={handleSaveBrandKit}
          onApplyToCurrentAndEdit={async (nextKit) => {
            await handleSaveBrandKit({ ...nextKit, enabled: true }, true);
            setStudioView('create');
          }}
          onAddClinicMedia={async (item) => {
            if (onAddClinicMedia) {
              await onAddClinicMedia(item);
            }
            setBanner({
              type: 'success',
              text: `Foto "${item.title}" salva na biblioteca da clínica`,
            });
          }}
          onUpdateClinicMedia={async (id, patch) => {
            if (onUpdateClinicMedia) {
              await onUpdateClinicMedia(id, patch);
            }
          }}
          onDeleteClinicMedia={async (id) => {
            if (onDeleteClinicMedia) {
              await onDeleteClinicMedia(id);
            }
            setProject((prev) => ({
              ...prev,
              scenes: prev.scenes.map((s) =>
                s.assetId === id ? { ...s, assetId: null } : s
              ),
            }));
            setBanner({
              type: 'info',
              text: 'Foto removida da biblioteca da clínica',
            });
          }}
          onUseMediaInActiveScene={handleUseClinicMediaInActiveScene}
          onConnectionsUpdated={({ instagramReady, fishAudioReady: fishReady }) => {
            setInstagramConnected(instagramReady);
            setFishAudioReady(fishReady);
          }}
          onFeedback={setBanner}
        />
      ) : studioView === 'calendar' ? (
        <StudioCalendarView
          currentProject={project}
          savedProjects={savedProjects}
          isSaving={isSavingProject}
          onScheduleProject={handleScheduleProject}
          onUnscheduleProject={handleUnscheduleProject}
          onTogglePublishStatus={handleTogglePublishStatus}
          onPublishProjectNow={handlePublishProjectNowFromCalendar}
          onRecreateProject={handleRecreateSavedProject}
          onDuplicateProject={handleDuplicateSavedProject}
          instagramConnected={instagramConnected}
          clinicProfile={clinicProfile}
          brandKit={brandKit}
          assets={assets}
          onSaveBatchProjects={async (batch) => {
            const existingIds = new Set(batch.map((b) => b.id));
            const nextList = [
              ...batch,
              ...savedProjectsRef.current.filter((p) => !existingIds.has(p.id)),
            ];
            await onSaveProjects(nextList);
            setBanner({
              type: 'success',
              text: `${batch.length} posts adicionados ao calendário editorial.`,
            });
          }}
          onProjectGoogleCalendarSynced={async (projectId, payload) => {
            const updatedList = savedProjectsRef.current.map((p) =>
              p.id === projectId
                ? {
                    ...p,
                    googleCalendarEventId: payload.googleCalendarEventId,
                    googleCalendarLink: payload.googleCalendarLink,
                    updatedAt: new Date().toISOString(),
                  }
                : p
            );
            await onSaveProjects(updatedList);
            if (projectRef.current.id === projectId) {
              setProject((prev) => ({
                ...prev,
                googleCalendarEventId: payload.googleCalendarEventId,
                googleCalendarLink: payload.googleCalendarLink,
              }));
            }
          }}
          onOpenProjectInEditor={(loaded) => {
            setEditingFromCampaign(false);
            campaignEditDoneRef.current = null;
            setPostEngineMode(loaded.mode === 'hyperframes_code' ? 'free' : 'templates');
            setStudioCreateEngine('local_editor');
            void openSavedProjectInEditor(loaded);
          }}
        />
      ) : studioCreateEngine === 'campaign' ? (
        <StudioCampaignComposerView
          clinicProfile={clinicProfile}
          brandKit={brandKit}
          availableAssets={assets}
          logoImage={logoImage}
          instagramConnected={instagramConnected}
          enabledPlugins={enabledPlugins}
          canvaStatus={canvaStatus}
          onRefreshCanvaStatus={refreshCanvaStatus}
          onOpenPluginsModal={() => setPluginsModalOpen(true)}
          initialPrompt={initialStudioSeed?.prompt}
          onEditPostInVisualEditor={(targetProj, onDone) => {
            pushUndoSnapshot(project);
            setProject(targetProj);
            setCreateMode(deriveCreateModeFromProject(targetProj));
            setPostEngineMode('templates');
            setSelectedSceneIndex(0);
            campaignEditDoneRef.current = onDone || null;
            setEditingFromCampaign(Boolean(onDone));
            setStudioCreateEngine('local_editor');
          }}
          onApproveAndScheduleBatch={async (batch) => {
            const existingIds = new Set(batch.map((b) => b.id));
            const nextList = [
              ...batch,
              ...savedProjectsRef.current.filter((p) => !existingIds.has(p.id)),
            ];
            await onSaveProjects(nextList);
            if (batch[0]) setProject(batch[0]);
            setBanner({
              type: 'success',
              text: `${batch.length} ${batch.length === 1 ? 'post agendado' : 'posts agendados'} no Calendário de Posts!`,
            });
            setStudioView('calendar');
          }}
          onGoToBrandAndMedia={() => setStudioView('brand_media')}
        />
      ) : (
        <>
          {editingFromCampaign && (
            <div className="rounded-xl border border-accent/30 bg-accent/5 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-text-primary">
                Editando arte do lote da campanha: <strong>{project.title}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  if (campaignEditDoneRef.current) {
                    campaignEditDoneRef.current(projectRef.current);
                    campaignEditDoneRef.current = null;
                  }
                  setEditingFromCampaign(false);
                  setStudioCreateEngine('campaign');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-semibold px-3 py-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                Aplicar e voltar para a campanha
              </button>
            </div>
          )}

          {/* Compact AI Media & Voice Triggers (on-demand drawers) */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
              <span className="text-xs font-medium text-text-secondary whitespace-nowrap shrink-0">
                Gerar mídia
              </span>
              <div
                className={
                  createMode !== 'video_edit'
                    ? 'grid grid-cols-3 gap-2 w-full sm:w-auto sm:inline-flex sm:items-center'
                    : 'inline-flex items-center'
                }
              >
                {createMode !== 'video_edit' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveAiDrawer((d) => (d === 'image' ? 'none' : 'image'))
                      }
                      className={`h-8 inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        activeAiDrawer === 'image'
                          ? 'bg-surface-raised dark:bg-surface-raised text-text-primary border-black/20 dark:border-white/25 shadow-xs'
                          : 'bg-surface hover:bg-surface-raised border-black/10 dark:border-white/10 text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      <ImagePlus
                        className={`w-4 h-4 shrink-0 ${
                          activeAiDrawer === 'image' ? 'text-text-primary' : 'text-text-muted'
                        }`}
                        strokeWidth={1.5}
                      />
                      <span>Imagem IA</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveAiDrawer((d) => (d === 'video' ? 'none' : 'video'))
                      }
                      className={`h-8 inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        activeAiDrawer === 'video'
                          ? 'bg-surface-raised dark:bg-surface-raised text-text-primary border-black/20 dark:border-white/25 shadow-xs'
                          : 'bg-surface hover:bg-surface-raised border-black/10 dark:border-white/10 text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      <Video
                        className={`w-4 h-4 shrink-0 ${
                          activeAiDrawer === 'video' ? 'text-text-primary' : 'text-text-muted'
                        }`}
                        strokeWidth={1.5}
                      />
                      <span>Vídeo IA</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setActiveAiDrawer((d) => (d === 'voice' ? 'none' : 'voice'))
                  }
                  className={`h-8 inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeAiDrawer === 'voice'
                      ? 'bg-surface-raised dark:bg-surface-raised text-text-primary border-black/20 dark:border-white/25 shadow-xs'
                      : 'bg-surface hover:bg-surface-raised border-black/10 dark:border-white/10 text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <Mic
                    className={`w-4 h-4 shrink-0 ${
                      activeAiDrawer === 'voice' ? 'text-text-primary' : 'text-text-muted'
                    }`}
                    strokeWidth={1.5}
                  />
                  <span>Narração IA</span>
                  {project.voiceoverUrl && (
                    <span
                      className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                      title="Narração ativa"
                    />
                  )}
                </button>
              </div>
            </div>

            {/* Collapsible AI Image Drawer */}
            {activeAiDrawer === 'image' && (
              <div className="p-4 rounded-xl bg-surface border border-border-subtle space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-text-primary">
                    Imagem sob medida · Cena {selectedSceneIndex + 1}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveAiDrawer('none')}
                    className="text-xs text-text-muted hover:text-text-primary cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={imagePrompt}
                  onChange={(e) => setImagePrompt(e.target.value)}
                  placeholder="Ex.: Consultório odontológico claro com iluminação natural"
                  className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                />
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={isGeneratingImage}
                    onClick={() => handleGenerateImageForScene(false)}
                    className="h-8 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium disabled:opacity-60 cursor-pointer"
                  >
                    {isGeneratingImage ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    )}
                    {isGeneratingImage ? 'Gerando imagem...' : `Gerar para cena ${selectedSceneIndex + 1}`}
                  </button>
                  {project.scenes.length > 1 && (
                    <button
                      type="button"
                      disabled={isGeneratingImage}
                      onClick={() => handleGenerateImageForScene(true)}
                      className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary disabled:opacity-60 cursor-pointer"
                    >
                      Gerar para todas ({project.scenes.length})
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Collapsible AI Video Drawer */}
            {activeAiDrawer === 'video' && (
              <div className="p-4 rounded-xl bg-surface border border-border-subtle space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs font-medium text-text-primary">
                    Gerar ou animar vídeo · Cena {selectedSceneIndex + 1}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveAiDrawer('none')}
                    className="text-xs text-text-muted hover:text-text-primary cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <select
                    value={videoTask}
                    onChange={(e) => setVideoTask(e.target.value as any)}
                    className="h-9 rounded-lg border border-border-subtle bg-bg px-2.5 text-xs text-text-primary"
                  >
                    <option value="text_to_video">Criar vídeo do zero (Texto → Vídeo)</option>
                    <option value="image_to_video">Animar foto da cena (Foto → Vídeo)</option>
                    <option value="edit">Editar vídeo da cena por prompt</option>
                    <option value="extend">Continuar/estender vídeo gerado</option>
                  </select>
                  <select
                    value={videoDurationChoice}
                    onChange={(e) => setVideoDurationChoice(Number(e.target.value) as 4 | 6 | 8)}
                    className="h-9 rounded-lg border border-border-subtle bg-bg px-2.5 text-xs text-text-primary tabular-nums"
                  >
                    <option value={4}>Duração: 4 segundos</option>
                    <option value={6}>Duração: 6 segundos</option>
                    <option value={8}>Duração: 8 segundos</option>
                  </select>
                  <div className="text-xs text-text-muted flex items-center tabular-nums">
                    9:16 vertical · 720p
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={videoPrompt}
                  onChange={(e) => setVideoPrompt(e.target.value)}
                  placeholder="Ex.: Câmera deslizando suavemente em clínica odontológica iluminada pelo sol da manhã"
                  className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                />
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={isGeneratingVideo}
                    onClick={handleGenerateVideoForScene}
                    className="h-8 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium disabled:opacity-60 cursor-pointer"
                  >
                    {isGeneratingVideo ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    )}
                    {isGeneratingVideo ? videoPollStatus || 'Gerando vídeo...' : 'Gerar vídeo com IA'}
                  </button>
                  {isGeneratingVideo && (
                    <button
                      type="button"
                      onClick={() => videoAbortRef.current?.abort()}
                      className="h-8 px-3 rounded-lg border border-border-subtle text-xs text-text-secondary hover:text-text-primary cursor-pointer"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Collapsible Voiceover Drawer */}
            {activeAiDrawer === 'voice' && (
              <div className="p-4 rounded-xl bg-surface border border-border-subtle space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs font-medium text-text-primary inline-flex items-center gap-2">
                    <Volume2 className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
                    Narração com IA
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setStudioView('brand_media')}
                      className="text-xs font-medium text-accent hover:underline cursor-pointer"
                    >
                      Configurar minha voz
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveAiDrawer('none')}
                      className="text-xs text-text-muted hover:text-text-primary cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <select
                    value={voiceEngine}
                    onChange={(e) => setVoiceEngine(e.target.value as StudioVoiceoverEngine)}
                    className="h-9 rounded-lg border border-border-subtle bg-bg px-2.5 text-xs text-text-primary"
                  >
                    <option value="gemini_cloned" disabled={!brandKit.clonedVoice?.voiceId}>
                      {brandKit.clonedVoice?.voiceId
                        ? `Minha voz clonada (${brandKit.clonedVoice.displayName})`
                        : 'Minha voz clonada (configure em Marca e mídia)'}
                    </option>
                    <option value="gemini_preset">Voz Studio PT-BR (Gemini)</option>
                    <option value="fish_audio">
                      Fish Audio {fishAudioReady ? '(Conectado)' : '(Configure em Marca e mídia)'}
                    </option>
                  </select>

                  {voiceEngine === 'gemini_preset' ? (
                    <select
                      value={presetVoice}
                      onChange={(e) => setPresetVoice(e.target.value)}
                      className="h-9 rounded-lg border border-border-subtle bg-bg px-2.5 text-xs text-text-primary"
                    >
                      {GEMINI_PRESET_VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      value={voiceStyle}
                      onChange={(e) => setVoiceStyle(e.target.value as any)}
                      className="h-9 rounded-lg border border-border-subtle bg-bg px-2.5 text-xs text-text-primary"
                    >
                      <option value="acolhedor">Tom acolhedor</option>
                      <option value="profissional">Tom profissional</option>
                      <option value="dinamico">Tom dinâmico (Reels)</option>
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const combined =
                        createMode === 'video_edit' && project.videoEdit
                          ? project.videoEdit.subtitles.map((s) => s.text).join(' ')
                          : project.mode === 'hyperframes_code' && project.customHyperframes?.narrationScript
                            ? project.customHyperframes.narrationScript
                            : project.scenes
                                .map((s) => `${s.title}. ${s.subtitle}`.trim())
                                .join(' ');
                      setVoiceText(combined);
                    }}
                    className="h-9 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary cursor-pointer"
                  >
                    Preencher com texto das cenas
                  </button>
                </div>

                <textarea
                  rows={2}
                  value={voiceText}
                  onChange={(e) => setVoiceText(e.target.value)}
                  placeholder="Digite o texto que deseja narrar neste post ou Reels"
                  className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                />

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isGeneratingVoice}
                      onClick={handleGenerateVoiceover}
                      className="h-8 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium disabled:opacity-60 cursor-pointer"
                    >
                      {isGeneratingVoice ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                      ) : (
                        <Mic className="w-3.5 h-3.5" strokeWidth={1.5} />
                      )}
                      {isGeneratingVoice ? 'Sintetizando voz...' : 'Gerar áudio e aplicar'}
                    </button>

                    {project.voiceoverUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateProjectMeta({
                            voiceoverUrl: null,
                            voiceoverEngine: undefined,
                          })
                        }
                        className="h-8 inline-flex items-center gap-1 px-3 rounded-lg border border-border-subtle text-xs text-red-600 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Remover narração
                      </button>
                    )}
                  </div>

                  {project.voiceoverUrl && (
                    <div className="flex items-center gap-3 text-xs text-text-secondary">
                      <label className="flex items-center gap-1.5">
                        <span>Original</span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={project.originalAudioVolume ?? 0.35}
                          onChange={(e) =>
                            handleUpdateProjectMeta({
                              originalAudioVolume: Number(e.target.value),
                            })
                          }
                          className="w-20 accent-accent"
                        />
                      </label>
                      <label className="flex items-center gap-1.5">
                        <span>Narração</span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={project.voiceoverVolume ?? 1}
                          onChange={(e) =>
                            handleUpdateProjectMeta({
                              voiceoverVolume: Number(e.target.value),
                            })
                          }
                          className="w-20 accent-accent"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Hidden HTMLVideoElement used to supply decoded frames & real audio when editing a recorded video */}
          {sourceVideoUrl && (
            <video
              ref={sourceVideoElRef}
              src={sourceVideoUrl}
              crossOrigin="anonymous"
              playsInline
              preload="auto"
              className="hidden"
            />
          )}

          {/* 3 Creative Directions Picker */}
          {threeDirections.length > 0 && createMode !== 'video_edit' && (
            <div className="p-3 rounded-xl bg-surface border border-border-subtle space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-text-primary">
                  3 direções criativas — clique para pré-visualizar
                </p>
                <button
                  type="button"
                  onClick={() => setThreeDirections([])}
                  className="text-[11px] text-text-muted hover:text-text-primary cursor-pointer"
                >
                  Dispensar
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {threeDirections.map((dir, idx) => {
                  const isActive = project.id === dir.project.id;
                  return (
                    <button
                      key={dir.project.id}
                      type="button"
                      onClick={() => {
                        pushUndoSnapshot(project);
                        setProject({ ...dir.project, mode: 'composition' });
                        setSelectedSceneIndex(0);
                      }}
                      className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'border-accent bg-accent/10'
                          : 'border-border-subtle bg-bg hover:bg-surface-raised'
                      }`}
                    >
                      <p className="text-xs font-medium text-text-primary truncate">
                        {idx + 1}. {dir.directionLabel}
                      </p>
                      <p className="text-[11px] text-text-muted line-clamp-2 mt-0.5">
                        {dir.project.title}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Main 3-Column Studio Workspace */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* LEFT COLUMN: Prompt OR Recorded Video Controls */}
            <div className="xl:col-span-4">
              {createMode === 'video_edit' && project.videoEdit ? (
                <div className="bg-surface border border-border-subtle rounded-xl p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-medium text-text-primary">
                        Vídeo pré-gravado
                      </h3>
                      <p className="text-xs text-text-secondary mt-0.5">
                        Envie o vídeo, transcreva o áudio e edite por prompt
                      </p>
                    </div>
                    <input
                      ref={recordedVideoInputRef}
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadRecordedVideo(f);
                      }}
                    />
                    <button
                      type="button"
                      disabled={isUploadingRecordedVideo}
                      onClick={() => recordedVideoInputRef.current?.click()}
                      className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium cursor-pointer disabled:opacity-60"
                    >
                      {isUploadingRecordedVideo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                      ) : (
                        <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                      )}
                      {sourceVideoUrl ? 'Trocar vídeo' : 'Enviar vídeo'}
                    </button>
                  </div>

                  {/* Keyframes strip + Speech-to-Subtitle Transcription */}
                  {sourceVideoKeyframes.length > 0 && (
                    <div className="grid grid-cols-6 gap-1 rounded-lg overflow-hidden border border-border-subtle">
                      {sourceVideoKeyframes.map((kf, idx) => (
                        <img
                          key={idx}
                          src={kf.dataUrl}
                          alt={`Frame ${kf.timeSec}s`}
                          className="w-full h-12 object-cover"
                        />
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={isTranscribingVideo || (!sourceVideoFile && !sourceVideoBlobUrl)}
                      onClick={handleTranscribeRecordedVideo}
                      className="flex-1 h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary disabled:opacity-50 cursor-pointer"
                    >
                      {isTranscribingVideo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" strokeWidth={1.5} />
                      ) : (
                        <Mic className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                      )}
                      {isTranscribingVideo
                        ? 'Transcrevendo...'
                        : 'Transcrever e legendar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => project.videoEdit && downloadSrtFile(project.videoEdit)}
                      className="h-8 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-mono text-text-primary cursor-pointer"
                    >
                      .SRT
                    </button>
                  </div>

                  {/* AI Prompt Editing */}
                  <div className="space-y-2 pt-2 border-t border-border-subtle">
                    <label className="text-xs font-medium text-text-primary block">
                      Editar cortes e legendas por prompt
                    </label>
                    <textarea
                      rows={2}
                      value={videoEditPrompt}
                      onChange={(e) => setVideoEditPrompt(e.target.value)}
                      placeholder="Ex.: Corte silêncios e acelere para 1.1x na explicação"
                      className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary focus:border-accent focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {VIDEO_EDITOR_QUICK_PROMPTS.slice(0, 4).map((qp) => (
                        <button
                          key={qp.label}
                          type="button"
                          onClick={() => {
                            setVideoEditPrompt(qp.prompt);
                            handleAiEditRecordedVideo(qp.prompt);
                          }}
                          className="px-2.5 py-1 rounded-md bg-bg hover:bg-surface-raised border border-border-subtle text-[11px] text-text-secondary hover:text-text-primary cursor-pointer"
                        >
                          {qp.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={isAiEditingVideo || !videoEditPrompt.trim()}
                      onClick={() => handleAiEditRecordedVideo()}
                      className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium disabled:opacity-60 cursor-pointer"
                    >
                      {isAiEditingVideo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      )}
                      {isAiEditingVideo ? 'Editando vídeo...' : 'Aplicar edição com IA'}
                    </button>
                  </div>

                  {/* Visual Filter & Subtitle Style */}
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border-subtle">
                    <div>
                      <label className="text-[11px] font-medium text-text-secondary block mb-1">
                        Estilo da legenda
                      </label>
                      <select
                        value={project.videoEdit.captionStyle}
                        onChange={(e) =>
                          updateVideoEdit((ve) => ({
                            ...ve,
                            captionStyle: e.target.value as StudioSubtitleStyle,
                          }))
                        }
                        className="w-full h-8 rounded-lg border border-border-subtle bg-bg px-2 text-xs text-text-primary"
                      >
                        {STUDIO_SUBTITLE_STYLES.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-text-secondary block mb-1">
                        Filtro de cor
                      </label>
                      <select
                        value={project.videoEdit.filter}
                        onChange={(e) =>
                          updateVideoEdit((ve) => ({
                            ...ve,
                            filter: e.target.value as StudioVideoFilter,
                          }))
                        }
                        className="w-full h-8 rounded-lg border border-border-subtle bg-bg px-2 text-xs text-text-primary"
                      >
                        {STUDIO_VIDEO_FILTERS.map((fl) => (
                          <option key={fl.id} value={fl.id}>
                            {fl.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Clips Trim & Split List */}
                  <div className="space-y-2 pt-2 border-t border-border-subtle">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-text-primary tabular-nums">
                        Cortes ({project.videoEdit.clips.length}) ·{' '}
                        {getEditedVideoDuration(project.videoEdit.clips).toFixed(1)}s
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateVideoEdit((ve) => ({
                            ...ve,
                            clips: splitVideoClipAtTime(
                              ve.clips,
                              getEditedVideoDuration(ve.clips) / 2
                            ),
                          }))
                        }
                        className="text-xs font-medium text-accent hover:underline cursor-pointer"
                      >
                        + Dividir ao meio
                      </button>
                    </div>

                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {project.videoEdit.clips.map((clip, cIdx) => (
                        <div
                          key={clip.id}
                          className="p-2.5 rounded-lg bg-bg border border-border-subtle space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-text-primary truncate tabular-nums">
                              {cIdx + 1}. {clip.label} ({getClipEditedDuration(clip).toFixed(1)}s)
                            </span>
                            {project.videoEdit!.clips.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateVideoEdit((ve) => ({
                                    ...ve,
                                    clips: ve.clips.filter((c) => c.id !== clip.id),
                                  }))
                                }
                                className="text-[11px] text-red-500 hover:underline cursor-pointer"
                              >
                                Remover
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                            <label className="text-text-secondary">
                              Início (s)
                              <input
                                type="number"
                                step={0.5}
                                min={0}
                                max={Math.max(0, clip.sourceEndSec - 0.5)}
                                value={clip.sourceStartSec}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  updateVideoEdit((ve) => ({
                                    ...ve,
                                    clips: ve.clips.map((c) =>
                                      c.id === clip.id ? { ...c, sourceStartSec: val } : c
                                    ),
                                  }));
                                }}
                                className="w-full mt-0.5 rounded border border-border-subtle bg-surface px-1.5 py-1 text-text-primary font-mono tabular-nums"
                              />
                            </label>
                            <label className="text-text-secondary">
                              Fim (s)
                              <input
                                type="number"
                                step={0.5}
                                min={clip.sourceStartSec + 0.5}
                                max={project.videoEdit!.sourceDurationSec}
                                value={clip.sourceEndSec}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  updateVideoEdit((ve) => ({
                                    ...ve,
                                    clips: ve.clips.map((c) =>
                                      c.id === clip.id ? { ...c, sourceEndSec: val } : c
                                    ),
                                  }));
                                }}
                                className="w-full mt-0.5 rounded border border-border-subtle bg-surface px-1.5 py-1 text-text-primary font-mono tabular-nums"
                              />
                            </label>
                            <label className="text-text-secondary">
                              Velocidade
                              <select
                                value={clip.speed}
                                onChange={(e) => {
                                  const spd = Number(e.target.value);
                                  updateVideoEdit((ve) => ({
                                    ...ve,
                                    clips: ve.clips.map((c) =>
                                      c.id === clip.id ? { ...c, speed: spd } : c
                                    ),
                                  }));
                                }}
                                className="w-full mt-0.5 rounded border border-border-subtle bg-surface px-1 py-1 text-text-primary font-mono tabular-nums"
                              >
                                <option value={0.75}>0.75x</option>
                                <option value={1}>1.0x</option>
                                <option value={1.25}>1.25x</option>
                                <option value={1.5}>1.5x</option>
                                <option value={2}>2.0x</option>
                              </select>
                            </label>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <StudioPromptPanel
                  project={project}
                  clinicProfile={clinicProfile}
                  brandKit={brandKit}
                  assets={sessionAssets}
                  clinicMediaCount={activeClinicMediaCount}
                  autoUseClinicMedia={autoUseClinicMedia}
                  aiLoading={aiLoading}
                  aiError={aiError}
                  styleLoading={styleLoading}
                  styleError={styleError}
                  extractedStyle={extractedStyle}
                  applyStyleToNewTemplates={applyStyleToNewTemplates}
                  canUndo={undoStack.length > 0}
                  onOpenBrandKit={() => setStudioView('brand_media')}
                  onOpenMediaLibrary={() => setStudioView('brand_media')}
                  onToggleAutoUseClinicMedia={setAutoUseClinicMedia}
                  onUploadFiles={handleUploadFiles}
                  onRemoveAsset={handleRemoveAsset}
                  onApplyAssetToActiveScene={handleApplyAssetToActiveScene}
                  onRunPrompt={handleRunPrompt}
                  onRunThreeDirections={handleRunThreeDirections}
                  threeDirsLoading={threeDirsLoading}
                  initialPromptSeed={initialStudioSeed}
                  onExtractStyleFromLink={handleExtractStyleFromLink}
                  onToggleApplyStyleToNewTemplates={setApplyStyleToNewTemplates}
                  onApplyExtractedStyle={handleApplyExtractedStyle}
                  onClearCustomStyle={handleClearCustomStyle}
                  onUndo={handleUndo}
                  postEngineMode={postEngineMode}
                  onChangePostEngineMode={setPostEngineMode}
                />
              )}
            </div>

            {/* CENTER COLUMN: HyperFrames Live Stage & Unified Exporters */}
            <div className="xl:col-span-4 xl:sticky xl:top-6 space-y-3">
              <StudioHyperframesStage
                project={project}
                selectedSceneIndex={selectedSceneIndex}
                onSelectSceneIndex={setSelectedSceneIndex}
                clinicProfile={clinicProfile}
                brandKit={brandKit}
                assets={assets}
                mediaMap={mediaMapRef.current}
                mediaVersion={mediaVersion}
                logoImage={logoImage}
                logoUrl={effectiveLogoUrl}
                sourceVideoUrl={sourceVideoUrl}
                sourceVideoEl={sourceVideoElRef.current}
                instagramConnected={instagramConnected}
                onUpdateProjectMeta={handleUpdateProjectMeta}
                onUpdateScene={handleUpdateScene}
                onExportFeedback={setBanner}
              />
            </div>

            {/* RIGHT COLUMN: Inspector (Scene, Caption & Saved Projects) */}
            <div className="xl:col-span-4">
              <StudioInspectorPanel
                project={project}
                selectedSceneIndex={selectedSceneIndex}
                assets={assets}
                clinicProfile={clinicProfile}
                complianceIssues={complianceIssues}
                savedProjects={savedProjects}
                isSavingProject={isSavingProject}
                onUpdateProjectMeta={handleUpdateProjectMeta}
                onUpdateScene={handleUpdateScene}
                onUpdateBrandOverlay={handleUpdateBrandOverlay}
                onSaveCurrentProject={handleSaveCurrentProject}
                onLoadProject={(loaded) => {
                  void openSavedProjectInEditor(loaded);
                }}
                onDeleteSavedProject={handleDeleteSavedProject}
                onCreateNewProject={handleCreateNewProject}
              />
            </div>
          </div>

          {/* Full-Width Scene Timeline (structured composition mode) */}
          {createMode !== 'video_edit' && project.mode !== 'hyperframes_code' && (
            <StudioTimelineBar
              project={project}
              assets={assets}
              selectedSceneIndex={selectedSceneIndex}
              onSelectScene={setSelectedSceneIndex}
              onAddScene={handleAddScene}
              onDuplicateScene={handleDuplicateScene}
              onDeleteScene={handleDeleteScene}
              onMoveScene={handleMoveScene}
            />
          )}
        </>
      )}

      <StudioPluginsModal
        open={pluginsModalOpen}
        onClose={() => setPluginsModalOpen(false)}
        enabledPlugins={enabledPlugins}
        onTogglePluginEnabled={handleTogglePluginEnabled}
        canvaStatus={canvaStatus}
        onRefreshCanvaStatus={refreshCanvaStatus}
        instagramConnected={instagramConnected}
        onGoToIntegrations={() => {
          setPluginsModalOpen(false);
          setStudioView('brand_media');
        }}
      />
    </div>
  );
};
