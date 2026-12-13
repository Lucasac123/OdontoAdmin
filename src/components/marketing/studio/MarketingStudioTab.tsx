import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Loader2, Palette, Save, X } from 'lucide-react';
import { MarketingSegmentedSwitch } from '../MarketingSegmentedSwitch';
import { auth } from '../../../firebase';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioClinicMediaItem,
  StudioFormat,
  StudioProject,
  StudioPublishStatus,
} from '../../../types/marketingStudio';
import {
  applyBrandKitToProject,
  createProjectFromPreset,
  createStudioId,
  DEFAULT_STUDIO_BRAND_KIT,
  STUDIO_PRESET_TEMPLATES,
} from '../../../utils/marketingStudioUtils';
import { formatShortDateBr } from '../../../utils/studioCalendarUtils';
import { studioClinicMediaToAsset } from '../../../utils/studioMediaUtils';
import { publishStudioProjectToInstagram } from '../../../services/studioAiMediaService';
import { StudioCalendarView } from './StudioCalendarView';
import { StudioBrandAndMediaView } from './StudioBrandAndMediaView';
import { StudioCanvaCoraView } from './StudioCanvaCoraView';

type StudioMainView = 'create' | 'calendar' | 'brand_media';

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

function getInitialStudioView(): StudioMainView {
  if (typeof window !== 'undefined') {
    const viewParam = new URLSearchParams(window.location.search).get('studioView');
    if (viewParam === 'calendar') return 'calendar';
    if (viewParam === 'media' || viewParam === 'brand' || viewParam === 'brand_media')
      return 'brand_media';
  }
  return 'create';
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
  const [studioView, setStudioView] = useState<StudioMainView>(getInitialStudioView());
  const [project, setProject] = useState<StudioProject>(() => {
    const initial = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
    return brandKit.enabled && brandKit.updatedAt
      ? applyBrandKitToProject(initial, brandKit, clinicProfile.clinicName)
      : initial;
  });
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [autosaveState, setAutosaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastAutosavedAt, setLastAutosavedAt] = useState<string | null>(null);
  const [isSavingBrandKit, setIsSavingBrandKit] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const savedProjectsRef = useRef(savedProjects);
  savedProjectsRef.current = savedProjects;
  const projectRef = useRef(project);
  projectRef.current = project;

  // Marketing integrations status (Instagram Business) — usado pelo calendário de publicação
  const [instagramConnected, setInstagramConnected] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return;
        const res = await fetch('/api/marketing-config', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!active || !data) return;
        setInstagramConnected(Boolean(data.instagramMeta?.ready || data.diagnostics?.instagramReady));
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
      // Voz clonada mantida apenas na identidade visual; sem editor de narração local.
    }
  }, [brandKit.clonedVoice?.voiceId]);

  // Quando um seed de criação chega (ex.: a partir de um atalho de marketing), abre em Criar.
  useEffect(() => {
    if (!initialStudioSeed?.prompt) return;
    setStudioView('create');
  }, [initialStudioSeed?.nonce]);

  const libraryAssets = useMemo(
    () => clinicMedia.map(studioClinicMediaToAsset),
    [clinicMedia]
  );

  const scheduledCount = useMemo(
    () => savedProjects.filter((p) => Boolean(p.scheduledDate)).length,
    [savedProjects]
  );

  const isSavingNow = isSavingProject || autosaveState === 'saving';

  const persistStudioProject = async (targetProject: StudioProject, opts?: { showSuccessBanner?: boolean }) => {
    setIsSavingProject(true);
    setAutosaveState('saving');
    try {
      const projectToSave: StudioProject = {
        ...targetProject,
        updatedAt: targetProject.updatedAt || new Date().toISOString(),
      };
      const others = savedProjectsRef.current.filter((p) => p.id !== projectToSave.id);
      await onSaveProjects([projectToSave, ...others]);
      setAutosaveState('saved');
      const nowTime = new Date();
      setLastAutosavedAt(
        `${String(nowTime.getHours()).padStart(2, '0')}:${String(nowTime.getMinutes()).padStart(2, '0')}`
      );
      if (opts?.showSuccessBanner) {
        setBanner({ type: 'success', text: `Projeto "${projectToSave.title}" salvo nos rascunhos da clínica.` });
      }
    } catch {
      setAutosaveState('error');
      if (opts?.showSuccessBanner) {
        setBanner({ type: 'error', text: 'Não foi possível salvar o projeto no momento.' });
      }
    } finally {
      setIsSavingProject(false);
    }
  };

  useEffect(() => {
    if (!project.updatedAt) return;
    const timer = setTimeout(() => {
      void persistStudioProject(projectRef.current);
    }, 1500);
    return () => clearTimeout(timer);
  }, [project.id, project.updatedAt]);

  const handleSaveCurrentProject = async () => {
    await persistStudioProject(project, { showSuccessBanner: true });
  };

  const handleDeleteSavedProject = async (id: string) => {
    const next = savedProjects.filter((p) => p.id !== id);
    await onSaveProjects(next);
    setBanner({ type: 'info', text: 'Rascunho removido.' });
  };

  const handleCreateNewProject = () => {
    const fresh = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
    const nextProj =
      brandKit.enabled && brandKit.updatedAt
        ? applyBrandKitToProject(fresh, brandKit, clinicProfile.clinicName)
        : fresh;
    setProject({ ...nextProj, mode: 'composition', customHyperframes: null });
    setBanner({ type: 'info', text: 'Novo rascunho criado para a Cora/Canva.' });
  };

  const handleSaveBrandKit = async (nextKit: StudioBrandKit, applyToCurrent = false) => {
    setIsSavingBrandKit(true);
    try {
      if (onSaveBrandKit) {
        await onSaveBrandKit(nextKit);
      }
      if (applyToCurrent && nextKit.enabled) {
        setProject((prev) => applyBrandKitToProject(prev, nextKit, clinicProfile.clinicName));
      }
      setBanner({
        type: 'success',
        text: nextKit.enabled
          ? 'Identidade visual salva na nuvem e ativada automaticamente para novos posts.'
          : 'Identidade visual atualizada.',
      });
    } catch {
      setBanner({ type: 'error', text: 'Não foi possível salvar sua identidade visual.' });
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
      const target = projectId === project.id ? project : savedProjects.find((p) => p.id === projectId);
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
      if (updated.id === project.id) setProject(updated);
      setBanner({
        type: 'success',
        text: `"${updated.title}" agendado para ${formatShortDateBr(schedule.scheduledDate)} às ${schedule.scheduledTime}.`,
      });
    } catch {
      setBanner({ type: 'error', text: 'Não foi possível salvar o agendamento no momento.' });
    } finally {
      setIsSavingProject(false);
    }
  };

  const handleUnscheduleProject = async (projectId: string) => {
    setIsSavingProject(true);
    try {
      const target = projectId === project.id ? project : savedProjects.find((p) => p.id === projectId);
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
      if (updated.id === project.id) setProject(updated);
      setBanner({ type: 'info', text: `"${updated.title}" removido do calendário e mantido nos rascunhos.` });
    } catch {
      setBanner({ type: 'error', text: 'Não foi possível atualizar o agendamento.' });
    } finally {
      setIsSavingProject(false);
    }
  };

  const handleTogglePublishStatus = async (projectId: string) => {
    setIsSavingProject(true);
    try {
      const target = projectId === project.id ? project : savedProjects.find((p) => p.id === projectId);
      if (!target) return;
      const nextStatus: StudioPublishStatus =
        target.publishStatus === 'published' ? 'scheduled' : 'published';
      const updated: StudioProject = { ...target, publishStatus: nextStatus, updatedAt: new Date().toISOString() };
      const others = savedProjects.filter((p) => p.id !== updated.id);
      await onSaveProjects([updated, ...others]);
      if (updated.id === project.id) setProject(updated);
      setBanner({
        type: 'success',
        text:
          nextStatus === 'published'
            ? `"${updated.title}" marcado como publicado.`
            : `"${updated.title}" voltou para status agendado.`,
      });
    } catch {
      setBanner({ type: 'error', text: 'Não foi possível atualizar o status da postagem.' });
    } finally {
      setIsSavingProject(false);
    }
  };

  const handlePublishProjectNowFromCalendar = async (target: StudioProject) => {
    const publicUrls =
      target.publishedMediaUrls && target.publishedMediaUrls.length > 0
        ? target.publishedMediaUrls
        : target.scenes
            .map((s) => s.videoUrl || s.generatedImageUrl)
            .filter((u): u is string => Boolean(u && u.startsWith('https://')));
    if (publicUrls.length === 0) {
      setProject(target);
      setStudioView('create');
      setBanner({
        type: 'info',
        text: `Projeto "${target.title}" aberto em Criar (Cora/Canva) para gerar a mídia final antes de publicar.`,
      });
      return;
    }
    setIsSavingProject(true);
    try {
      const caption = [target.instagramCaption?.trim(), target.hashtags?.length ? `\n\n${target.hashtags.join(' ')}` : '']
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
      const others = savedProjects.filter((p) => p.id !== updated.id);
      await onSaveProjects([updated, ...others]);
      if (updated.id === project.id) setProject(updated);
      setBanner({ type: 'success', text: `"${updated.title}" publicado no Instagram${res.username ? ` (@${res.username})` : ''}!` });
    } catch (err: any) {
      const failedProj: StudioProject = { ...target, publishStatus: 'failed', publishError: err?.message || 'Erro ao publicar no Instagram.', updatedAt: new Date().toISOString() };
      const others = savedProjects.filter((p) => p.id !== failedProj.id);
      await onSaveProjects([failedProj, ...others]).catch(() => {});
      if (failedProj.id === project.id) setProject(failedProj);
      setBanner({ type: 'error', text: err?.message || 'Falha ao publicar no Instagram.' });
    } finally {
      setIsSavingProject(false);
    }
  };

  const handleUseClinicMediaInActiveScene = (mediaId: string) => {
    const target = clinicMedia.find((m) => m.id === mediaId);
    if (!target) return;
    setStudioView('create');
    setBanner({ type: 'success', text: `Foto "${target.title}" selecionada. Crie a arte com a Cora/Canva e use esta foto de referência.` });
  };

  const openSavedProjectInEditor = (loaded: StudioProject) => {
    setProject(loaded);
    setStudioView('create');
    setBanner({ type: 'info', text: `Projeto "${loaded.title}" aberto em Criar (Cora/Canva).` });
  };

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
              { id: 'create', label: 'Criar (Cora · Canva AI)' },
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

          {studioView === 'create' && (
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
                  <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin text-accent shrink-0" strokeWidth={1.5} />
                  <span className="sm:hidden">Salvando</span>
                  <span className="hidden sm:inline">Salvando...</span>
                </>
              ) : autosaveState === 'error' ? (
                <>
                  <Save className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-red-500 shrink-0" strokeWidth={1.5} />
                  <span className="sm:hidden">Tentar</span>
                  <span className="hidden sm:inline">Tentar salvar</span>
                </>
              ) : autosaveState === 'saved' ? (
                <>
                  <Save className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={1.75} />
                  <span className="sm:hidden">Salvo</span>
                  <span className="hidden sm:inline tabular-nums">Salvo{lastAutosavedAt ? ` · ${lastAutosavedAt}` : ''}</span>
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-text-muted shrink-0" strokeWidth={1.5} />
                  <span className="sm:hidden">Salvar</span>
                  <span className="hidden sm:inline">Salvar rascunho</span>
                </>
              )}
            </button>
          )}
        </div>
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
            {banner.type === 'success' && <Save className="w-4 h-4 shrink-0" strokeWidth={1.5} />}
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
          autoUseClinicMedia={true}
          isSavingBrandKit={isSavingBrandKit}
          onToggleAutoUseClinicMedia={() => {}}
          onSaveBrandKit={handleSaveBrandKit}
          onApplyToCurrentAndEdit={async (nextKit) => {
            await handleSaveBrandKit({ ...nextKit, enabled: true }, true);
            setStudioView('create');
          }}
          onAddClinicMedia={async (item) => {
            if (onAddClinicMedia) await onAddClinicMedia(item);
            setBanner({ type: 'success', text: `Foto "${item.title}" salva na biblioteca da clínica` });
          }}
          onUpdateClinicMedia={async (id, patch) => {
            if (onUpdateClinicMedia) await onUpdateClinicMedia(id, patch);
          }}
          onDeleteClinicMedia={async (id) => {
            if (onDeleteClinicMedia) await onDeleteClinicMedia(id);
            setBanner({ type: 'info', text: 'Foto removida da biblioteca da clínica' });
          }}
          onUseMediaInActiveScene={handleUseClinicMediaInActiveScene}
          onConnectionsUpdated={() => {}}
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
          instagramConnected={instagramConnected}
          clinicProfile={clinicProfile}
          brandKit={brandKit}
          assets={libraryAssets}
          onSaveBatchProjects={async (batch) => {
            const existingIds = new Set(batch.map((b) => b.id));
            const nextList = [...batch, ...savedProjects.filter((p) => !existingIds.has(p.id))];
            await onSaveProjects(nextList);
            setBanner({ type: 'success', text: `${batch.length} rascunhos adicionados ao calendário editorial.` });
          }}
          onProjectGoogleCalendarSynced={async (projectId, payload) => {
            const updatedList = savedProjectsRef.current.map((p) =>
              p.id === projectId
                ? { ...p, googleCalendarEventId: payload.googleCalendarEventId, googleCalendarLink: payload.googleCalendarLink, updatedAt: new Date().toISOString() }
                : p
            );
            await onSaveProjects(updatedList);
            if (projectRef.current.id === projectId) {
              setProject((prev) => ({ ...prev, googleCalendarEventId: payload.googleCalendarEventId, googleCalendarLink: payload.googleCalendarLink }));
            }
          }}
          onOpenProjectInEditor={openSavedProjectInEditor}
        />
      ) : (
        <StudioCanvaCoraView
          clinicProfile={clinicProfile}
          brandKit={brandKit}
          onSaveProjectToCalendar={async (newProj, openCalendar) => {
            const others = savedProjectsRef.current.filter((p) => p.id !== newProj.id);
            await onSaveProjects([newProj, ...others]);
            setProject(newProj);
            setBanner({ type: 'success', text: `"${newProj.title}" salvo no Calendário de Posts.` });
            if (openCalendar) setStudioView('calendar');
          }}
        />
      )}

      {/* Nova arte rápida */}
      <div className="pt-2 flex justify-end">
        <button
          type="button"
          onClick={handleCreateNewProject}
          disabled={studioView !== 'create'}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border-subtle bg-surface hover:bg-surface-raised text-xs font-medium text-text-primary whitespace-nowrap cursor-pointer disabled:opacity-50"
        >
          <Save className="w-3 h-3" /> Novo rascunho Cora/Canva
        </button>
      </div>
    </div>
  );
};
