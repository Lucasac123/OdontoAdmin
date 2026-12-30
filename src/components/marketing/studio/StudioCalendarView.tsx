import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CalendarPlus,
  CalendarX2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Instagram,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { MarketingSegmentedSwitch } from '../MarketingSegmentedSwitch';
import { GoogleDualCalendarBar } from '../../GoogleDualCalendarBar';
import { googleCalendarService } from '../../../services/googleCalendarService';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioFormat,
  StudioMediaAsset,
  StudioProject,
  StudioPublishStatus,
} from '../../../types/marketingStudio';
import { generateBatchEditorialCalendarWithAI } from '../../../services/marketingStudioAiService';
import {
  CALENDAR_WEEKDAYS_SHORT,
  formatCalendarHeading,
  formatSelectedDayLabel,
  formatShortDateBr,
  getMonthGridCells,
  getTodayDateKey,
  getUnscheduledProjects,
  getWeekGridCells,
  groupProjectsByDate,
  shiftAnchorByMonth,
  shiftDateKeyByDays,
  StudioCalendarMode,
} from '../../../utils/studioCalendarUtils';

interface StudioCalendarViewProps {
  currentProject: StudioProject;
  savedProjects: StudioProject[];
  isSaving: boolean;
  onScheduleProject: (
    projectId: string,
    schedule: {
      scheduledDate: string;
      scheduledTime: string;
      publishStatus: StudioPublishStatus;
      autoPublish?: boolean;
    }
  ) => Promise<void>;
  onUnscheduleProject: (projectId: string) => Promise<void>;
  onTogglePublishStatus: (projectId: string) => Promise<void>;
  onPublishProjectNow?: (proj: StudioProject) => Promise<void>;
  onRecreateProject?: (proj: StudioProject) => Promise<void>;
  onDuplicateProject?: (proj: StudioProject) => Promise<void>;
  instagramConnected?: boolean;
  onOpenProjectInEditor: (proj: StudioProject) => void;
  clinicProfile?: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'specialty' | 'phone'>;
  brandKit?: StudioBrandKit;
  assets?: StudioMediaAsset[];
  onSaveBatchProjects?: (batch: StudioProject[]) => Promise<void>;
  onProjectGoogleCalendarSynced?: (
    projectId: string,
    payload: { googleCalendarEventId: string; googleCalendarLink: string }
  ) => Promise<void>;
}

const FORMAT_META: Record<
  StudioFormat,
  { label: string; dotClass: string }
> = {
  reels: { label: 'Reels', dotClass: 'bg-accent' },
  carousel: { label: 'Carrossel', dotClass: 'bg-sky-600' },
  post: { label: 'Post', dotClass: 'bg-emerald-600' },
  story: { label: 'Story', dotClass: 'bg-amber-500' },
  landscape: { label: 'Vídeo 16:9', dotClass: 'bg-indigo-600' },
};

export const StudioCalendarView: React.FC<StudioCalendarViewProps> = ({
  currentProject,
  savedProjects,
  isSaving,
  onScheduleProject,
  onUnscheduleProject,
  onTogglePublishStatus,
  onPublishProjectNow,
  onRecreateProject,
  onDuplicateProject,
  instagramConnected,
  onOpenProjectInEditor,
  clinicProfile,
  brandKit,
  assets = [],
  onSaveBatchProjects,
  onProjectGoogleCalendarSynced,
}) => {
  const todayKey = useMemo(() => getTodayDateKey(), []);
  const [recreatingPostId, setRecreatingPostId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<StudioCalendarMode>('month');
  const [anchorDateKey, setAnchorDateKey] = useState<string>(todayKey);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(
    currentProject.scheduledDate || todayKey
  );

  // Merge currently open editor project with savedProjects so the dentist can schedule right away
  const allProjects = useMemo(() => {
    const existsInSaved = savedProjects.some((p) => p.id === currentProject.id);
    return existsInSaved
      ? savedProjects.map((p) => (p.id === currentProject.id ? currentProject : p))
      : [currentProject, ...savedProjects];
  }, [currentProject, savedProjects]);

  const [selectedProjectId, setSelectedProjectId] = useState<string>(currentProject.id);
  const [scheduleTime, setScheduleTime] = useState<string>(
    currentProject.scheduledTime || '18:00'
  );
  const [scheduleStatus, setScheduleStatus] = useState<StudioPublishStatus>('scheduled');
  const [autoPublish, setAutoPublish] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [copiedPostId, setCopiedPostId] = useState<string | null>(null);
  const [showBatchDrawer, setShowBatchDrawer] = useState(false);
  const [batchHorizon, setBatchHorizon] = useState<'week' | 'month'>('week');
  const [batchPostsPerWeek, setBatchPostsPerWeek] = useState<2 | 3 | 5>(3);
  const [batchFocus, setBatchFocus] = useState('');
  const [generatingBatch, setGeneratingBatch] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [syncingGooglePostId, setSyncingGooglePostId] = useState<string | null>(null);
  const [googleSyncBanner, setGoogleSyncBanner] = useState<string | null>(null);

  const handleSyncPostToGoogleCalendar = async (post: StudioProject) => {
    if (!post.scheduledDate) return;
    const isUpdate = Boolean(post.googleCalendarEventId);

    setSyncingGooglePostId(post.id);
    setGoogleSyncBanner(null);
    try {
      const payload = {
        title: post.title,
        format: post.format,
        scheduledDate: post.scheduledDate,
        scheduledTime: post.scheduledTime || '18:00',
        instagramCaption: post.instagramCaption,
        hashtags: post.hashtags,
        canvaDesignUrl: post.canvaDesignUrl,
      };
      const synced = isUpdate
        ? await googleCalendarService.updateMarketingPostEvent(
            post.googleCalendarEventId!,
            payload
          )
        : await googleCalendarService.createMarketingPostEvent(payload);

      if (!synced) {
        setGoogleSyncBanner(
          googleCalendarService.getLastError() ||
            'Não foi possível sincronizar com o Google Agenda.'
        );
        return;
      }
      if (onProjectGoogleCalendarSynced) {
        await onProjectGoogleCalendarSynced(post.id, {
          googleCalendarEventId: synced.id,
          googleCalendarLink: synced.htmlLink,
        });
      }
      setGoogleSyncBanner(
        isUpdate
          ? `Evento de "${post.title}" atualizado no Calendário de Posts do Google Agenda.`
          : `Post "${post.title}" sincronizado no Calendário de Posts do Google Agenda.`
      );
    } finally {
      setSyncingGooglePostId(null);
    }
  };

  const handleGenerateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinicProfile || !onSaveBatchProjects) return;
    setGeneratingBatch(true);
    setBatchError(null);
    try {
      const drafts = await generateBatchEditorialCalendarWithAI({
        horizon: batchHorizon,
        postsPerWeek: batchPostsPerWeek,
        focusThemes: batchFocus,
        startDate: selectedDateKey || todayKey,
        clinicProfile,
        brandKit,
        assets,
        autoUseClinicMedia: true,
      });
      await onSaveBatchProjects(drafts);
      setShowBatchDrawer(false);
      setBatchFocus('');
    } catch (err: any) {
      setBatchError(err?.message || 'Não foi possível gerar a pauta em lote.');
    } finally {
      setGeneratingBatch(false);
    }
  };

  // Keep selectedProjectId valid if projects change
  useEffect(() => {
    if (!allProjects.some((p) => p.id === selectedProjectId)) {
      setSelectedProjectId(currentProject.id);
    }
  }, [allProjects, selectedProjectId, currentProject.id]);

  const projectsByDate = useMemo(
    () => groupProjectsByDate(allProjects),
    [allProjects]
  );

  const unscheduledProjects = useMemo(
    () => getUnscheduledProjects(allProjects),
    [allProjects]
  );

  const visibleCells = useMemo(
    () =>
      viewMode === 'month'
        ? getMonthGridCells(anchorDateKey, todayKey)
        : getWeekGridCells(anchorDateKey, todayKey),
    [viewMode, anchorDateKey, todayKey]
  );

  const periodStats = useMemo(() => {
    const visibleKeys = new Set(
      visibleCells
        .filter((c) => (viewMode === 'month' ? c.isCurrentMonth : true))
        .map((c) => c.dateKey)
    );
    let scheduled = 0;
    let published = 0;
    for (const proj of allProjects) {
      if (!proj.scheduledDate || !visibleKeys.has(proj.scheduledDate)) continue;
      if (proj.publishStatus === 'published') published += 1;
      else scheduled += 1;
    }
    return { scheduled, published };
  }, [visibleCells, viewMode, allProjects]);

  const postsOnSelectedDay = projectsByDate[selectedDateKey] || [];

  const handlePrevPeriod = () => {
    setAnchorDateKey((prev) =>
      viewMode === 'month' ? shiftAnchorByMonth(prev, -1) : shiftDateKeyByDays(prev, -7)
    );
  };

  const handleNextPeriod = () => {
    setAnchorDateKey((prev) =>
      viewMode === 'month' ? shiftAnchorByMonth(prev, 1) : shiftDateKeyByDays(prev, 7)
    );
  };

  const handleGoToday = () => {
    setAnchorDateKey(todayKey);
    setSelectedDateKey(todayKey);
  };

  const handleSelectDay = (dateKey: string) => {
    setSelectedDateKey(dateKey);
    if (viewMode === 'week') {
      setAnchorDateKey(dateKey);
    }
  };

  const handleScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProjectId || !selectedDateKey || isSaving) return;
    await onScheduleProject(selectedProjectId, {
      scheduledDate: selectedDateKey,
      scheduledTime: scheduleTime || '18:00',
      publishStatus: scheduleStatus,
      autoPublish: scheduleStatus === 'scheduled' ? autoPublish : false,
    });
  };

  const handleQuickScheduleDraft = async (proj: StudioProject) => {
    if (isSaving) return;
    await onScheduleProject(proj.id, {
      scheduledDate: selectedDateKey,
      scheduledTime: proj.scheduledTime || '18:00',
      publishStatus: 'scheduled',
    });
  };

  const inputClass =
    'w-full h-9 rounded-lg border border-border-subtle bg-bg px-3 text-xs text-text-primary focus:border-accent focus:outline-none';

  return (
    <div className="space-y-4">
      <GoogleDualCalendarBar activeKind="marketing_posts" />

      {googleSyncBanner && (
        <div className="px-3.5 py-2.5 rounded-lg border border-border-subtle bg-surface text-xs text-text-primary flex items-center justify-between gap-2">
          <span>{googleSyncBanner}</span>
          <button
            type="button"
            onClick={() => setGoogleSyncBanner(null)}
            className="text-[11px] text-text-muted hover:text-text-primary cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Calendar Controls Bar */}
      <div className="bg-surface border border-border-subtle rounded-xl px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center rounded-lg border border-border-subtle bg-bg p-0.5">
            <button
              type="button"
              onClick={handlePrevPeriod}
              aria-label={viewMode === 'month' ? 'Mês anterior' : 'Semana anterior'}
              className="p-1.5 rounded-md text-text-secondary hover:text-text-primary hover:bg-surface transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={handleGoToday}
              className="px-2.5 py-1 rounded-md text-xs font-medium text-text-primary hover:bg-surface transition-colors whitespace-nowrap cursor-pointer"
            >
              Hoje
            </button>
            <button
              type="button"
              onClick={handleNextPeriod}
              aria-label={viewMode === 'month' ? 'Próximo mês' : 'Próxima semana'}
              className="p-1.5 rounded-md text-text-secondary hover:text-text-primary hover:bg-surface transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>

          <h3 className="text-sm font-medium text-text-primary tracking-tight tabular-nums ml-1">
            {formatCalendarHeading(viewMode, anchorDateKey)}
          </h3>
        </div>

        <div className="flex items-center justify-between md:justify-end gap-4 flex-wrap">
          <p className="text-xs text-text-secondary tabular-nums">
            <span className="font-mono font-medium text-text-primary">{periodStats.scheduled}</span>{' '}
            {periodStats.scheduled === 1 ? 'agendado' : 'agendados'} ·{' '}
            <span className="font-mono font-medium text-text-primary">{periodStats.published}</span>{' '}
            {periodStats.published === 1 ? 'publicado' : 'publicados'} ·{' '}
            <span className="font-mono font-medium text-text-primary">{unscheduledProjects.length}</span>{' '}
            sem data
          </p>

          <MarketingSegmentedSwitch
            variant="compact"
            ariaLabel="Modo de visualização do calendário"
            value={viewMode}
            onChange={(mode) => {
              setViewMode(mode);
              setAnchorDateKey(selectedDateKey);
            }}
            options={[
              { id: 'week', label: 'Semana' },
              { id: 'month', label: 'Mês' },
            ]}
          />

          {onSaveBatchProjects && clinicProfile && (
            <button
              type="button"
              onClick={() => setShowBatchDrawer((v) => !v)}
              className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                showBatchDrawer
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-border-subtle bg-bg hover:bg-surface-raised text-text-primary'
              }`}
            >
              <CalendarPlus className="w-3.5 h-3.5 text-accent" strokeWidth={1.5} />
              Gerar pauta em lote
            </button>
          )}
        </div>
      </div>

      {/* Batch Editorial Calendar Planner Drawer */}
      {showBatchDrawer && onSaveBatchProjects && (
        <form
          onSubmit={handleGenerateBatch}
          className="bg-surface border border-border-subtle rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-medium text-text-primary">
                Planejador automático de pauta (CFO-118/2012)
              </h4>
              <p className="text-xs text-text-secondary mt-0.5">
                Gera rascunhos prontos já distribuídos a partir de {formatShortDateBr(selectedDateKey)} usando sua identidade visual e fotos reais
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowBatchDrawer(false)}
              className="text-xs text-text-muted hover:text-text-primary cursor-pointer"
            >
              Fechar
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-text-secondary mb-1">
                Período
              </label>
              <select
                value={batchHorizon}
                onChange={(e) => setBatchHorizon(e.target.value as 'week' | 'month')}
                className={inputClass}
              >
                <option value="week">1 semana</option>
                <option value="month">1 mês (4 semanas)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-text-secondary mb-1">
                Frequência
              </label>
              <select
                value={batchPostsPerWeek}
                onChange={(e) => setBatchPostsPerWeek(Number(e.target.value) as 2 | 3 | 5)}
                className={inputClass}
              >
                <option value={2}>2 posts / semana</option>
                <option value={3}>3 posts / semana</option>
                <option value={5}>5 posts / semana</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-text-secondary mb-1">
                Foco clínico (opcional)
              </label>
              <input
                type="text"
                value={batchFocus}
                onChange={(e) => setBatchFocus(e.target.value)}
                placeholder="Ex: Clareamento, rotina de prevenção e bastidores da equipe"
                className={inputClass}
              />
            </div>
          </div>

          {batchError && (
            <p className="text-xs text-red-600 dark:text-red-400">{batchError}</p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={generatingBatch}
              className="h-9 inline-flex items-center gap-2 px-4 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              {generatingBatch ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  Montando pauta no calendário...
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Criar rascunhos no calendário
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Main Split: Calendar Grid (8 cols) + Day & Scheduling Sidebar (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Calendar Grid */}
        <section
          aria-label="Calendário de publicações do Estúdio"
          className="xl:col-span-8 bg-surface border border-border-subtle rounded-2xl p-4 space-y-3"
        >
          {/* Format Legend */}
          <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-text-secondary">
            <span>Clique em qualquer dia para agendar ou organizar suas postagens.</span>
            <div className="flex items-center gap-3 flex-wrap">
              {(Object.keys(FORMAT_META) as StudioFormat[]).map((fmt) => (
                <span key={fmt} className="inline-flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${FORMAT_META[fmt].dotClass}`} />
                  {FORMAT_META[fmt].label}
                </span>
              ))}
            </div>
          </div>

          {viewMode === 'month' ? (
            <div className="space-y-1.5">
              {/* Weekday Headers */}
              <div className="grid grid-cols-7 gap-1.5">
                {CALENDAR_WEEKDAYS_SHORT.map((day) => (
                  <div
                    key={day}
                    className="text-center text-[11px] font-semibold text-text-muted py-1"
                  >
                    {day}
                  </div>
                ))}
              </div>

              {/* Month Day Cells */}
              <div className="grid grid-cols-7 gap-1.5">
                {visibleCells.map((cell) => {
                  const dayPosts = projectsByDate[cell.dateKey] || [];
                  const isSelected = cell.dateKey === selectedDateKey;
                  return (
                    <div
                      key={cell.dateKey}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectDay(cell.dateKey)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectDay(cell.dateKey);
                        }
                      }}
                      className={`min-h-[96px] sm:min-h-[108px] rounded-xl border p-1.5 sm:p-2 transition-colors text-left flex flex-col gap-1 cursor-pointer ${
                        isSelected
                          ? 'border-accent bg-accent/5 ring-1 ring-accent'
                          : cell.isCurrentMonth
                            ? 'border-border-subtle bg-bg hover:bg-surface-raised'
                            : 'border-border-subtle/60 bg-bg/40 opacity-55 hover:opacity-80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`text-xs font-semibold tabular-nums leading-none w-6 h-6 rounded-full inline-flex items-center justify-center ${
                            cell.isToday
                              ? 'bg-accent text-white'
                              : isSelected
                                ? 'text-accent'
                                : 'text-text-primary'
                          }`}
                        >
                          {cell.dayNumber}
                        </span>
                        {dayPosts.length > 0 && (
                          <span className="text-[10px] font-mono tabular-nums text-text-muted">
                            {dayPosts.length}
                          </span>
                        )}
                      </div>

                      <div className="space-y-1 flex-1 min-w-0">
                        {dayPosts.slice(0, 2).map((post) => {
                          const fmt = FORMAT_META[post.format] || FORMAT_META.post;
                          const isPub = post.publishStatus === 'published';
                          return (
                            <div
                              key={post.id}
                              title={`${post.scheduledTime || ''} ${post.title}`}
                              className={`px-1.5 py-1 rounded-md border text-[10px] leading-tight flex items-center gap-1 min-w-0 ${
                                isPub
                                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-900 dark:text-emerald-200'
                                  : 'bg-surface border-border-subtle text-text-primary'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${fmt.dotClass}`}
                              />
                              <span className="truncate font-medium">
                                {post.scheduledTime ? `${post.scheduledTime} ` : ''}
                                {post.title}
                              </span>
                            </div>
                          );
                        })}
                        {dayPosts.length > 2 && (
                          <p className="text-[10px] text-text-muted pl-1 font-medium">
                            +{dayPosts.length - 2} mais
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Week View (7 Day Columns) */
            <div className="grid grid-cols-1 md:grid-cols-7 gap-2">
              {visibleCells.map((cell) => {
                const dayPosts = projectsByDate[cell.dateKey] || [];
                const isSelected = cell.dateKey === selectedDateKey;
                return (
                  <div
                    key={cell.dateKey}
                    onClick={() => handleSelectDay(cell.dateKey)}
                    className={`rounded-xl border p-2.5 flex flex-col gap-2 min-h-[120px] md:min-h-[340px] transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-accent bg-accent/5 ring-1 ring-accent'
                        : 'border-border-subtle bg-bg hover:bg-surface-raised/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 pb-1.5 border-b border-border-subtle">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-text-secondary">
                          {CALENDAR_WEEKDAYS_SHORT[cell.weekdayIndex]}
                        </span>
                        <span
                          className={`text-xs font-bold tabular-nums w-6 h-6 rounded-full inline-flex items-center justify-center ${
                            cell.isToday
                              ? 'bg-accent text-white'
                              : 'text-text-primary'
                          }`}
                        >
                          {cell.dayNumber}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectDay(cell.dateKey);
                        }}
                        aria-label={`Selecionar dia ${cell.dayNumber}`}
                        className="p-1 rounded-md text-text-muted hover:text-accent hover:bg-surface cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {dayPosts.length === 0 ? (
                      <p className="text-[11px] text-text-muted py-2">
                        Livre
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {dayPosts.map((post) => {
                          const fmt = FORMAT_META[post.format] || FORMAT_META.post;
                          const isPub = post.publishStatus === 'published';
                          return (
                            <div
                              key={post.id}
                              className={`p-2 rounded-lg border space-y-1 ${
                                isPub
                                  ? 'bg-emerald-500/10 border-emerald-500/25'
                                  : 'bg-surface border-border-subtle'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1 text-[10px]">
                                <span className="inline-flex items-center gap-1 font-semibold text-text-secondary">
                                  <span className={`w-1.5 h-1.5 rounded-full ${fmt.dotClass}`} />
                                  {fmt.label}
                                </span>
                                {post.scheduledTime && (
                                  <span className="font-mono tabular-nums text-text-muted">
                                    {post.scheduledTime}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-semibold text-text-primary leading-snug line-clamp-2">
                                {post.title}
                              </p>
                              <div className="flex items-center justify-between pt-0.5">
                                <span
                                  className={`text-[10px] font-medium ${
                                    isPub
                                      ? 'text-emerald-700 dark:text-emerald-300'
                                      : 'text-text-muted'
                                  }`}
                                >
                                  {isPub ? 'Publicado' : 'Agendado'}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenProjectInEditor(post);
                                  }}
                                  className="text-[10px] font-semibold text-accent hover:underline cursor-pointer"
                                >
                                  Editar
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: Selected Day Scheduling & Unscheduled Drafts */}
        <aside
          aria-label="Agendamento do dia e rascunhos"
          className="xl:col-span-4 space-y-4"
        >
          {/* Schedule Form Card */}
          <form
            onSubmit={handleScheduleSubmit}
            className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-3"
          >
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-accent">
                <CalendarIcon className="w-3.5 h-3.5" />
                <span>Dia selecionado</span>
              </div>
              <h4 className="text-sm font-bold text-text-primary mt-0.5">
                {formatSelectedDayLabel(selectedDateKey)}
              </h4>
            </div>

            <div>
              <label
                htmlFor="calendar-project-select"
                className="block text-[11px] font-semibold text-text-secondary mb-1"
              >
                Postagem para agendar
              </label>
              <select
                id="calendar-project-select"
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className={inputClass}
              >
                {allProjects.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {proj.id === currentProject.id ? '[Editor atual] ' : ''}
                    {proj.title} ({FORMAT_META[proj.format]?.label || proj.format})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="calendar-date-input"
                  className="block text-[11px] font-semibold text-text-secondary mb-1"
                >
                  Data
                </label>
                <input
                  id="calendar-date-input"
                  type="date"
                  value={selectedDateKey}
                  onChange={(e) => {
                    if (e.target.value) {
                      setSelectedDateKey(e.target.value);
                      setAnchorDateKey(e.target.value);
                    }
                  }}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>

              <div>
                <label
                  htmlFor="calendar-time-input"
                  className="block text-[11px] font-semibold text-text-secondary mb-1"
                >
                  Horário
                </label>
                <input
                  id="calendar-time-input"
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-text-secondary font-medium">Status</span>
              <div className="inline-flex p-0.5 rounded-lg bg-bg border border-border-subtle">
                <button
                  type="button"
                  onClick={() => setScheduleStatus('scheduled')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    scheduleStatus === 'scheduled'
                      ? 'bg-surface text-text-primary shadow-xs'
                      : 'text-text-secondary'
                  }`}
                >
                  Agendado
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleStatus('published')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    scheduleStatus === 'published'
                      ? 'bg-surface text-text-primary shadow-xs'
                      : 'text-text-secondary'
                  }`}
                >
                  Publicado
                </button>
              </div>
            </div>

            {scheduleStatus === 'scheduled' && (
              <label className="flex items-start gap-2 p-2.5 rounded-xl bg-bg border border-border-subtle cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPublish}
                  disabled={!instagramConnected}
                  onChange={(e) => setAutoPublish(e.target.checked)}
                  className="mt-0.5 w-3.5 h-3.5 rounded text-accent"
                />
                <span className="text-[11px] text-text-secondary leading-snug">
                  <strong className="text-text-primary block">
                    Publicação automática no Instagram
                  </strong>
                  {instagramConnected
                    ? 'Publica no horário agendado quando o post já tiver mídia exportada na nuvem.'
                    : 'Conecte o Instagram Business em Plugins para ativar.'}
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={isSaving || !selectedProjectId}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <CalendarPlus className="w-4 h-4" />
              {isSaving ? 'Salvando agenda...' : `Agendar em ${formatShortDateBr(selectedDateKey)}`}
            </button>
          </form>

          {/* Posts Scheduled on Selected Day */}
          <div className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-text-primary">
                Postagens de {formatShortDateBr(selectedDateKey)}
              </h4>
              <span className="text-[11px] font-mono tabular-nums text-text-muted">
                {postsOnSelectedDay.length}
              </span>
            </div>

            {postsOnSelectedDay.length === 0 ? (
              <p className="text-xs text-text-secondary py-3 text-center bg-bg rounded-xl border border-border-subtle">
                Nenhuma postagem agendada para este dia.
              </p>
            ) : (
              <div className="space-y-2">
                {postsOnSelectedDay.map((post) => {
                  const fmt = FORMAT_META[post.format] || FORMAT_META.post;
                  const isPub = post.publishStatus === 'published';
                  return (
                    <div
                      key={post.id}
                      className="p-3 rounded-xl border border-border-subtle bg-bg space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] text-text-muted">
                            <span className={`w-2 h-2 rounded-full ${fmt.dotClass}`} />
                            <span className="font-semibold text-text-secondary">{fmt.label}</span>
                            {post.scheduledTime && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                                  <Clock className="w-3 h-3" />
                                  {post.scheduledTime}
                                </span>
                              </>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-text-primary mt-1 leading-snug">
                            {post.title}
                          </p>
                        </div>
                      </div>

                      {post.publishStatus === 'failed' && post.publishError && (
                        <p className="text-[11px] text-red-600 dark:text-red-400 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          {post.publishError}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border-subtle">
                        <button
                          type="button"
                          onClick={() => onTogglePublishStatus(post.id)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            isPub
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-border-subtle bg-surface text-text-secondary hover:text-text-primary'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          {isPub ? 'Publicado' : 'Marcar publicado'}
                        </button>

                        {onPublishProjectNow &&
                          !isPub &&
                          Array.isArray(post.publishedMediaUrls) &&
                          post.publishedMediaUrls.length > 0 && (
                            <button
                              type="button"
                              disabled={publishingId === post.id}
                              onClick={async () => {
                                setPublishingId(post.id);
                                try {
                                  await onPublishProjectNow(post);
                                } finally {
                                  setPublishingId(null);
                                }
                              }}
                              className="h-7 inline-flex items-center gap-1 px-2 rounded-md border border-border-subtle bg-surface hover:bg-surface-raised text-[11px] font-medium text-text-primary whitespace-nowrap cursor-pointer"
                            >
                              {publishingId === post.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.5} />
                              ) : (
                                <Instagram className="w-3 h-3 text-text-muted" strokeWidth={1.5} />
                              )}
                              Postar agora
                            </button>
                          )}

                        <button
                          type="button"
                          onClick={() => {
                            const fullCaption = [
                              post.instagramCaption,
                              post.hashtags.length > 0
                                ? `\n\n${post.hashtags.join(' ')}`
                                : '',
                            ]
                              .filter(Boolean)
                              .join('');
                            void navigator.clipboard
                              .writeText(fullCaption)
                              .then(() => {
                                setCopiedPostId(post.id);
                                setTimeout(() => setCopiedPostId(null), 1800);
                              })
                              .catch(() => {});
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-border-subtle bg-surface hover:bg-surface-raised text-[11px] font-semibold text-text-secondary whitespace-nowrap cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          {copiedPostId === post.id ? 'Copiada' : 'Legenda'}
                        </button>

                        {post.googleCalendarLink ? (
                          <div className="inline-flex items-center gap-1">
                            <a
                              href={post.googleCalendarLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap"
                            >
                              <CalendarIcon className="w-3 h-3" />
                              No Google Agenda
                            </a>
                            <button
                              type="button"
                              disabled={syncingGooglePostId === post.id}
                              onClick={() => void handleSyncPostToGoogleCalendar(post)}
                              className="inline-flex items-center justify-center w-6 h-6 rounded-lg border border-border-subtle bg-surface hover:bg-surface-raised text-text-secondary hover:text-text-primary cursor-pointer disabled:opacity-50"
                              title="Atualizar data/horário deste post no Google Agenda"
                              aria-label="Atualizar post no Google Agenda"
                            >
                              {syncingGooglePostId === post.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={syncingGooglePostId === post.id}
                            onClick={() => void handleSyncPostToGoogleCalendar(post)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-border-subtle bg-surface hover:bg-surface-raised text-[11px] font-semibold text-text-primary whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            {syncingGooglePostId === post.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <CalendarPlus className="w-3 h-3 text-accent" />
                            )}
                            Google Agenda
                          </button>
                        )}

                        {post.canvaDesignUrl && (
                          <a
                            href={post.canvaDesignUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-violet-500/30 bg-violet-500/10 hover:bg-violet-500/15 text-[11px] font-semibold text-violet-700 dark:text-violet-300 whitespace-nowrap"
                          >
                            <ExternalLink className="w-3 h-3" />
                            Abrir no Canva
                          </a>
                        )}

                        {onRecreateProject && (
                          <button
                            type="button"
                            disabled={recreatingPostId === post.id}
                            onClick={async () => {
                              setRecreatingPostId(post.id);
                              try {
                                await onRecreateProject(post);
                              } finally {
                                setRecreatingPostId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-border-subtle bg-surface hover:bg-surface-raised text-[11px] font-semibold text-text-primary whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            {recreatingPostId === post.id ? (
                              <Loader2 className="w-3 h-3 animate-spin text-accent" />
                            ) : (
                              <RefreshCw className="w-3 h-3 text-accent" />
                            )}
                            Recriar IA
                          </button>
                        )}

                        {onDuplicateProject && (
                          <button
                            type="button"
                            onClick={() => void onDuplicateProject(post)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-border-subtle bg-surface hover:bg-surface-raised text-[11px] font-semibold text-text-primary whitespace-nowrap cursor-pointer"
                          >
                            <Copy className="w-3 h-3 text-text-secondary" />
                            Duplicar
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onOpenProjectInEditor(post)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-border-subtle bg-surface hover:bg-surface-raised text-[11px] font-semibold text-text-primary whitespace-nowrap cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3 text-accent" />
                          Editor
                        </button>

                        <button
                          type="button"
                          onClick={() => onUnscheduleProject(post.id)}
                          title="Remover do calendário (mantém como rascunho)"
                          aria-label={`Desagendar ${post.title}`}
                          className="ml-auto p-1.5 rounded-lg text-text-muted hover:text-red-600 transition-colors cursor-pointer"
                        >
                          <CalendarX2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Unscheduled Drafts Quick-Assign */}
          {unscheduledProjects.length > 0 && (
            <div className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-text-primary">
                  Rascunhos sem data
                </h4>
                <span className="text-[11px] font-mono tabular-nums text-text-muted">
                  {unscheduledProjects.length}
                </span>
              </div>

              <div className="space-y-1.5 max-h-[200px] overflow-y-auto pr-0.5">
                {unscheduledProjects.map((draft) => {
                  const fmt = FORMAT_META[draft.format] || FORMAT_META.post;
                  return (
                    <div
                      key={draft.id}
                      className="p-2.5 rounded-xl border border-border-subtle bg-bg flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-text-primary truncate">
                          {draft.title}
                        </p>
                        <p className="text-[10px] text-text-muted mt-0.5 flex items-center gap-1">
                          <span className={`w-1.5 h-1.5 rounded-full ${fmt.dotClass}`} />
                          {fmt.label} · {draft.scenes.length}{' '}
                          {draft.scenes.length === 1 ? 'cena' : 'cenas'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleQuickScheduleDraft(draft)}
                        disabled={isSaving}
                        className="px-2.5 py-1 rounded-lg bg-surface hover:bg-surface-raised border border-border-subtle text-[11px] font-semibold text-accent whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        + {formatShortDateBr(selectedDateKey)}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
