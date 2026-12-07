import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Check,
  Clapperboard,
  Images,
  Palette,
  Save,
  Scissors,
  Sparkles,
  X,
} from 'lucide-react';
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
  StudioTemplateTone,
  StudioVideoEditProject,
} from '../../../types/marketingStudio';
import {
  applyBrandKitToProject,
  applyExtractedStyleToProject,
  auditStudioProjectCompliance,
  createBlankScene,
  createProjectFromPreset,
  createStudioId,
  DEFAULT_STUDIO_BRAND_KIT,
  STUDIO_PRESET_TEMPLATES,
  StudioPresetTemplate,
} from '../../../utils/marketingStudioUtils';
import { formatShortDateBr } from '../../../utils/studioCalendarUtils';
import { LoadedStudioMedia } from '../../../utils/marketingStudioRenderer';
import {
  extractMediaAssetFromFile,
  extractVisualStyleFromLinkWithAI,
  generatePostTemplateWithAI,
  runStudioDirectorWithAI,
} from '../../../services/marketingStudioAiService';
import { StudioPromptPanel } from './StudioPromptPanel';
import { StudioStagePlayer } from './StudioStagePlayer';
import { StudioInspectorPanel } from './StudioInspectorPanel';
import { StudioTimelineBar } from './StudioTimelineBar';
import { StudioCalendarView } from './StudioCalendarView';
import { StudioBrandKitView } from './StudioBrandKitView';
import { StudioMediaLibraryView } from './StudioMediaLibraryView';
import { StudioVideoEditorView } from './StudioVideoEditorView';
import { studioClinicMediaToAsset } from '../../../utils/studioMediaUtils';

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
}) => {
  const [project, setProject] = useState<StudioProject>(() => {
    if (savedProjects.length > 0) return savedProjects[0];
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
  const [templateLoading, setTemplateLoading] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [styleLoading, setStyleLoading] = useState(false);
  const [styleError, setStyleError] = useState<string | null>(null);
  const [extractedStyle, setExtractedStyle] = useState<StudioExtractedStyle | null>(
    () =>
      savedProjects.length > 0 &&
      savedProjects[0].customStyle?.sourceUrl !== 'brand-kit://clinic'
        ? savedProjects[0].customStyle ?? null
        : null
  );
  const [studioView, setStudioView] = useState<
    'editor' | 'video' | 'calendar' | 'media' | 'brand'
  >(() => {
    if (typeof window !== 'undefined') {
      const viewParam = new URLSearchParams(window.location.search).get('studioView');
      if (
        viewParam === 'calendar' ||
        viewParam === 'video' ||
        viewParam === 'media' ||
        viewParam === 'brand' ||
        viewParam === 'editor'
      ) {
        return viewParam;
      }
    }
    return 'editor';
  });
  const [applyStyleToNewTemplates, setApplyStyleToNewTemplates] = useState(true);
  const [dismissedLayoutReason, setDismissedLayoutReason] = useState(false);
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [isSavingBrandKit, setIsSavingBrandKit] = useState(false);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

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

  // Load clinic or studio-specific logo image for canvas overlay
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
      img.src = item.dataUrl;
    }

    // Prune deleted clinic media entries (preserve session assets)
    const sessionIds = new Set(sessionAssetsRef.current.map((s) => s.id));
    for (const key of Array.from(mediaMapRef.current.keys())) {
      if (!activeIds.has(key) && !sessionIds.has(key)) {
        mediaMapRef.current.delete(key);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [clinicMedia]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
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

  const handleChangeFormat = (format: StudioFormat) => {
    setProject((prev) => {
      if (prev.format === format) return prev;
      pushUndoSnapshot(prev);
      let nextScenes = [...prev.scenes];
      if (format === 'post' && nextScenes.length > 1) {
        nextScenes = [nextScenes[0]];
      } else if (format === 'carousel' && nextScenes.length === 1) {
        nextScenes = [...nextScenes, createBlankScene(1), createBlankScene(2)];
      }
      return {
        ...prev,
        format,
        scenes: nextScenes,
        updatedAt: new Date().toISOString(),
      };
    });
    setSelectedSceneIndex(0);
  };

  const registerLoadedMediaElement = (asset: StudioMediaAsset) => {
    if (asset.kind === 'image') {
      const img = new Image();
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
      registerLoadedMediaElement(asset);
      extracted.push(asset);
    }

    if (extracted.length > 0) {
      setSessionAssets((prev) => [...prev, ...extracted]);
      setBanner({
        type: 'info',
        text: `${extracted.length} ${
          extracted.length === 1 ? 'mídia adicionada' : 'mídias adicionadas'
        }. Você já pode aplicá-las às cenas ou pedir à IA para distribuir no prompt.`,
      });
    }
  };

  const handleRemoveAsset = (assetId: string) => {
    const target = sessionAssets.find((a) => a.id === assetId);
    if (!target) {
      // Clinic library photos are managed in the Mídia tab
      setStudioView('media');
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
    setProject((prev) => {
      pushUndoSnapshot(prev);
      const nextScenes = prev.scenes.map((scene, idx) => {
        if (idx !== selectedSceneIndex) return scene;
        return {
          ...scene,
          assetId,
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
    setStudioView('editor');
    setBanner({
      type: 'success',
      text: `Foto "${target.title}" aplicada à cena ${selectedSceneIndex + 1} do editor.`,
    });
  };

  const handleRunPrompt = async (mode: 'create' | 'edit', prompt: string) => {
    setAiLoading(true);
    setAiError(null);
    setBanner(null);

    try {
      const { project: generated, summary } = await runStudioDirectorWithAI({
        mode,
        prompt,
        targetFormat: project.format,
        currentProject: project,
        assets,
        autoUseClinicMedia,
        clinicProfile,
        brandKit,
      });

      pushUndoSnapshot(project);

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

      setProject({
        ...generated,
        promptHistory: [...project.promptHistory, userMsg, aiMsg].slice(-12),
      });
      setDismissedLayoutReason(false);
      setSelectedSceneIndex(0);
      setBanner({ type: 'success', text: summary });
    } catch (err: any) {
      setAiError(
        err?.message ||
          'Não foi possível processar o prompt com a IA. Verifique a conexão ou a chave de API nas configurações.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const handleGenerateTemplate = async ({
    topicLabel,
    topicBrief,
    tone,
  }: {
    topicLabel: string;
    topicBrief?: string;
    tone: StudioTemplateTone;
  }) => {
    setTemplateLoading(true);
    setTemplateError(null);
    setBanner(null);

    try {
      const styleForTemplate = applyStyleToNewTemplates
        ? extractedStyle
        : null;
      const { project: generated, summary } = await generatePostTemplateWithAI({
        topicLabel,
        topicBrief,
        format: project.format,
        tone,
        clinicProfile,
        brandKit,
        activeStyle: styleForTemplate,
        assets,
        autoUseClinicMedia,
        currentProject: {
          ...project,
          customStyle: styleForTemplate,
        },
      });

      pushUndoSnapshot(project);
      setProject(generated);
      setDismissedLayoutReason(false);
      setSelectedSceneIndex(0);
      setBanner({
        type: 'success',
        text: summary || `Template "${topicLabel}" gerado com legenda e layout sugerido.`,
      });
    } catch (err: any) {
      setTemplateError(
        err?.message ||
          'Não foi possível gerar o template com a IA. Verifique a conexão ou tente novamente.'
      );
    } finally {
      setTemplateLoading(false);
    }
  };

  const handleExtractStyleFromLink = async ({
    urls,
    extraNotes,
    manualScreenshotDataUrl,
  }: {
    urls: string[];
    extraNotes?: string;
    manualScreenshotDataUrl?: string;
  }) => {
    setStyleLoading(true);
    setStyleError(null);
    setBanner(null);

    try {
      const { style } = await extractVisualStyleFromLinkWithAI({
        urls,
        extraNotes,
        manualScreenshotDataUrl,
        clinicProfile,
      });

      setExtractedStyle(style);
      setApplyStyleToNewTemplates(true);
      pushUndoSnapshot(project);
      setProject((prev) => applyExtractedStyleToProject(prev, style));
      const countLabel =
        urls.length > 1 ? `${urls.length} links (${style.platform})` : style.platform;
      setBanner({
        type: 'success',
        text: `Diretrizes "${style.styleName}" extraídas de ${countLabel} e ativadas para os novos templates.`,
      });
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
    pushUndoSnapshot(project);
    setProject((prev) => applyExtractedStyleToProject(prev, style));
    setBanner({
      type: 'info',
      text: `Estilo "${style.styleName}" aplicado ao projeto atual.`,
    });
  };

  const handleClearCustomStyle = () => {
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
    setSelectedSceneIndex((idx) => Math.min(idx, Math.max(0, previous.scenes.length - 1)));
    setBanner({ type: 'info', text: 'Última alteração desfeita.' });
  };

  const handleSelectPreset = (preset: StudioPresetTemplate) => {
    pushUndoSnapshot(project);
    const created = createProjectFromPreset(preset, assets);
    setProject(
      brandKit.enabled && brandKit.updatedAt
        ? applyBrandKitToProject(created, brandKit, clinicProfile.clinicName)
        : created
    );
    setSelectedSceneIndex(0);
    setAiError(null);
    setBanner({
      type: 'info',
      text: `Modelo "${preset.name}" carregado. Personalize nas cenas ou ajuste por prompt.`,
    });
  };

  const handleUpdateProjectMeta = (patch: Partial<StudioProject>) => {
    setProject((prev) => ({
      ...prev,
      ...patch,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleUpdateScene = (index: number, patch: Partial<StudioScene>) => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((scene, i) =>
        i === index ? { ...scene, ...patch } : scene
      ),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleUpdateBrandOverlay = (patch: Partial<StudioBrandOverlay>) => {
    setProject((prev) => ({
      ...prev,
      brandOverlay: { ...prev.brandOverlay, ...patch },
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleAddScene = () => {
    if (project.scenes.length >= 8) return;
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
    setIsSavingProject(true);
    try {
      const updatedProject: StudioProject = {
        ...project,
        updatedAt: new Date().toISOString(),
      };
      const others = savedProjects.filter((p) => p.id !== updatedProject.id);
      await onSaveProjects([updatedProject, ...others]);
      setProject(updatedProject);
      setBanner({
        type: 'success',
        text: `Projeto "${updatedProject.title}" salvo nos rascunhos da clínica.`,
      });
    } catch {
      setBanner({
        type: 'error',
        text: 'Não foi possível salvar o projeto no momento.',
      });
    } finally {
      setIsSavingProject(false);
    }
  };

  const handleDeleteSavedProject = async (id: string) => {
    const next = savedProjects.filter((p) => p.id !== id);
    await onSaveProjects(next);
    setBanner({ type: 'info', text: 'Rascunho removido.' });
  };

  const handleCreateNewProject = () => {
    pushUndoSnapshot(project);
    const fresh = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0], assets);
    setProject(
      brandKit.enabled && brandKit.updatedAt
        ? applyBrandKitToProject(fresh, brandKit, clinicProfile.clinicName)
        : fresh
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
          : 'Identidade visual salva (aplicação automática desativada).',
      });
    } catch {
      setBanner({
        type: 'error',
        text: 'Não foi possível salvar a identidade visual no momento.',
      });
    } finally {
      setIsSavingBrandKit(false);
    }
  };

  const scheduledCount = useMemo(() => {
    const merged = savedProjects.some((p) => p.id === project.id)
      ? savedProjects.map((p) => (p.id === project.id ? project : p))
      : [project, ...savedProjects];
    return merged.filter((p) => Boolean(p.scheduledDate)).length;
  }, [savedProjects, project]);

  const handleScheduleProject = async (
    projectId: string,
    schedule: {
      scheduledDate: string;
      scheduledTime: string;
      publishStatus: StudioPublishStatus;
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

  return (
    <div className="space-y-5">
      {/* Studio Sub-Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-surface border border-border-subtle rounded-2xl px-5 py-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center shrink-0">
            <Clapperboard className="w-5 h-5 text-accent" />
          </div>
          <div>
            <h2 className="text-base font-bold text-text-primary tracking-tight">
              Estúdio
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Crie templates com IA, edite e legende vídeos curtos por prompt, gerencie fotos reais da clínica e agende postagens no calendário.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap max-w-full min-w-0">
          <div
            role="tablist"
            aria-label="Visualização do Estúdio"
            className="inline-flex max-w-full overflow-x-auto p-1 rounded-xl bg-bg border border-border-subtle"
          >
            <button
              type="button"
              role="tab"
              aria-selected={studioView === 'editor'}
              onClick={() => setStudioView('editor')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                studioView === 'editor'
                  ? 'bg-surface text-text-primary shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Clapperboard className="w-3.5 h-3.5 text-accent" />
              Editor
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={studioView === 'video'}
              onClick={() => setStudioView('video')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                studioView === 'video'
                  ? 'bg-surface text-text-primary shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Scissors className="w-3.5 h-3.5 text-accent" />
              Vídeo IA
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={studioView === 'calendar'}
              onClick={() => setStudioView('calendar')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                studioView === 'calendar'
                  ? 'bg-surface text-text-primary shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5 text-accent" />
              Calendário
              {scheduledCount > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-text-muted">
                  ({scheduledCount})
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={studioView === 'media'}
              onClick={() => setStudioView('media')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                studioView === 'media'
                  ? 'bg-surface text-text-primary shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Images className="w-3.5 h-3.5 text-accent" />
              Mídia
              {clinicMedia.length > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-text-muted">
                  ({clinicMedia.length})
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={studioView === 'brand'}
              onClick={() => setStudioView('brand')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                studioView === 'brand'
                  ? 'bg-surface text-text-primary shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Palette className="w-3.5 h-3.5 text-accent" />
              Identidade
            </button>
          </div>

          {studioView === 'editor' && (
            <button
              type="button"
              onClick={handleSaveCurrentProject}
              disabled={isSavingProject}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-semibold text-text-primary transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5 text-accent" />
              {isSavingProject ? 'Salvando...' : 'Salvar Rascunho'}
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-300'
              : banner.type === 'error'
                ? 'bg-red-500/10 border-red-500/25 text-red-700 dark:text-red-300'
                : 'bg-accent/10 border-accent/20 text-text-primary'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' && <Check className="w-4 h-4 shrink-0" />}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Fechar aviso"
            className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {studioView === 'video' ? (
        <StudioVideoEditorView
          clinicProfile={clinicProfile}
          brandKit={brandKit}
          logoImage={logoImage}
          onFeedback={setBanner}
          onSaveVideoAsDraft={async (videoProj: StudioVideoEditProject) => {
            const now = new Date().toISOString();
            const draftFromVideo: StudioProject = {
              id: createStudioId('studio'),
              title: videoProj.title || 'Vídeo Curto Editado (IA)',
              format: 'reels',
              theme: 'editorial-warm',
              fps: 30,
              scenes: videoProj.clips.map((clip, idx) => ({
                id: createStudioId('scene'),
                title: clip.label || `Corte ${idx + 1}`,
                subtitle: videoProj.subtitles[idx]?.text || videoProj.overlayTitle || '',
                caption: videoProj.subtitles[idx]?.text || '',
                durationSec: Math.max(
                  1,
                  Number(((clip.sourceEndSec - clip.sourceStartSec) / (clip.speed || 1)).toFixed(1))
                ),
                layout: idx === 0 ? 'hook' : 'educational',
                animation: 'fade-up',
                transition: clip.transition,
                overlayOpacity: 0.45,
                badgeText: `Corte ${idx + 1}`,
              })),
              brandOverlay: {
                showLogo: true,
                showClinicName: true,
                showCro: true,
                showPhone: false,
                position: brandKit.logoPosition || 'bottom',
              },
              instagramCaption: videoProj.instagramCaption,
              hashtags: videoProj.hashtags,
              promptHistory: [],
              createdAt: now,
              updatedAt: now,
            };
            const others = savedProjects.filter((p) => p.id !== draftFromVideo.id);
            await onSaveProjects([draftFromVideo, ...others]);
            setBanner({
              type: 'success',
              text: `Roteiro do vídeo "${draftFromVideo.title}" salvo! Você já pode agendá-lo na aba Calendário.`,
            });
          }}
        />
      ) : studioView === 'media' ? (
        <StudioMediaLibraryView
          clinicMedia={clinicMedia}
          autoUseClinicMedia={autoUseClinicMedia}
          onToggleAutoUseClinicMedia={setAutoUseClinicMedia}
          onAddClinicMedia={async (item) => {
            if (onAddClinicMedia) {
              await onAddClinicMedia(item);
            }
            setBanner({
              type: 'success',
              text: `Foto "${item.title}" salva na biblioteca da clínica e pronta para a IA.`,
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
              text: 'Foto removida da biblioteca da clínica.',
            });
          }}
          onUseMediaInActiveScene={handleUseClinicMediaInActiveScene}
        />
      ) : studioView === 'brand' ? (
        <StudioBrandKitView
          brandKit={brandKit}
          clinicProfile={clinicProfile}
          isSaving={isSavingBrandKit}
          onSaveBrandKit={handleSaveBrandKit}
          onApplyToCurrentAndEdit={async (nextKit) => {
            await handleSaveBrandKit({ ...nextKit, enabled: true }, true);
            setStudioView('editor');
          }}
        />
      ) : studioView === 'calendar' ? (
        <StudioCalendarView
          currentProject={project}
          savedProjects={savedProjects}
          isSaving={isSavingProject}
          onScheduleProject={handleScheduleProject}
          onUnscheduleProject={handleUnscheduleProject}
          onTogglePublishStatus={handleTogglePublishStatus}
          onOpenProjectInEditor={(loaded) => {
            pushUndoSnapshot(project);
            setProject(loaded);
            setSelectedSceneIndex(0);
            setStudioView('editor');
            setBanner({
              type: 'info',
              text: `Projeto "${loaded.title}" aberto no editor.`,
            });
          }}
        />
      ) : (
        <>
          {/* Main 3-Column Studio Workspace */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-4">
              <StudioPromptPanel
                project={project}
                clinicProfile={clinicProfile}
                brandKit={brandKit}
                assets={sessionAssets}
                clinicMediaCount={activeClinicMediaCount}
                autoUseClinicMedia={autoUseClinicMedia}
                aiLoading={aiLoading}
                aiError={aiError}
                templateLoading={templateLoading}
                templateError={templateError}
                styleLoading={styleLoading}
                styleError={styleError}
                extractedStyle={extractedStyle}
                applyStyleToNewTemplates={applyStyleToNewTemplates}
                canUndo={undoStack.length > 0}
                onOpenBrandKit={() => setStudioView('brand')}
                onOpenMediaLibrary={() => setStudioView('media')}
                onToggleAutoUseClinicMedia={setAutoUseClinicMedia}
                onChangeFormat={handleChangeFormat}
                onUploadFiles={handleUploadFiles}
                onRemoveAsset={handleRemoveAsset}
                onApplyAssetToActiveScene={handleApplyAssetToActiveScene}
                onRunPrompt={handleRunPrompt}
                onGenerateTemplate={handleGenerateTemplate}
                onExtractStyleFromLink={handleExtractStyleFromLink}
                onToggleApplyStyleToNewTemplates={setApplyStyleToNewTemplates}
                onApplyExtractedStyle={handleApplyExtractedStyle}
                onClearCustomStyle={handleClearCustomStyle}
                onUndo={handleUndo}
                onSelectPreset={handleSelectPreset}
              />
            </div>

            <div className="xl:col-span-4 xl:sticky xl:top-6 space-y-3">
              <StudioStagePlayer
                project={project}
                selectedSceneIndex={selectedSceneIndex}
                onSelectSceneIndex={setSelectedSceneIndex}
                clinicProfile={clinicProfile}
                mediaMap={mediaMapRef.current}
                mediaVersion={mediaVersion}
                logoImage={logoImage}
                onExportFeedback={setBanner}
              />

              {project.layoutSuggestionReason && !dismissedLayoutReason && (
                <div className="bg-surface border border-border-subtle rounded-2xl p-3.5 flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-text-primary">
                      Layout sugerido pela IA
                    </p>
                    <p className="text-[11px] text-text-secondary mt-0.5 leading-relaxed">
                      {project.layoutSuggestionReason}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDismissedLayoutReason(true)}
                    aria-label="Ocultar sugestão de layout"
                    className="p-0.5 text-text-muted hover:text-text-primary cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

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
                  pushUndoSnapshot(project);
                  setProject(loaded);
                  setSelectedSceneIndex(0);
                  setBanner({ type: 'info', text: `Projeto "${loaded.title}" aberto.` });
                }}
                onDeleteSavedProject={handleDeleteSavedProject}
                onCreateNewProject={handleCreateNewProject}
              />
            </div>
          </div>

          {/* Full-Width Scene Timeline */}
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
        </>
      )}
    </div>
  );
};
