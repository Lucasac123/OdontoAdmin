import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Clapperboard,
  Clock,
  Copy,
  Sparkles,
} from 'lucide-react';
import { StudioProject } from '../../types/marketingStudio';
import {
  AgendaPostMonitorSummary,
  formatPostFormatLabel,
  getPostScheduleState,
} from '../../utils/agendaPostMonitorUtils';
import { formatShortDateBr } from '../../utils/studioCalendarUtils';

interface AgendaPostMonitorCardProps {
  summary: AgendaPostMonitorSummary;
  isUpdatingPostId: string | null;
  onSelectDateKey: (dateKey: string) => void;
  onTogglePublished: (projectId: string) => void;
  onOpenStudioCalendar: () => void;
}

export const AgendaPostMonitorCard: React.FC<AgendaPostMonitorCardProps> = ({
  summary,
  isUpdatingPostId,
  onSelectDateKey,
  onTogglePublished,
  onOpenStudioCalendar,
}) => {
  const weekTotal = summary.weekScheduledCount + summary.weekPublishedCount;
  const visibleOverdue = summary.overduePosts.slice(0, 3);
  const visibleUpcoming = summary.upcomingPosts.slice(0, 4);

  return (
    <section
      aria-label="Monitoramento do calendário de posts"
      className="bg-surface rounded-2xl shadow-sm border border-zinc-200 dark:border-zinc-800 p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center shrink-0">
            <Clapperboard className="w-4 h-4 text-accent" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-text-primary leading-tight truncate">
              Calendário de Posts
            </h3>
            <p className="text-[11px] text-text-secondary truncate">
              Monitoramento do Estúdio
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenStudioCalendar}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-[11px] font-semibold text-text-primary transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Estúdio
          <ArrowUpRight className="w-3.5 h-3.5 text-accent" />
        </button>
      </div>

      {/* 3-Metric Summary Strip */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-bg border border-border-subtle px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
            Semana
          </p>
          <p className="text-base font-bold font-mono tabular-nums text-text-primary mt-0.5">
            {weekTotal}
          </p>
          <p className="text-[10px] text-text-secondary truncate">
            {summary.weekPublishedCount} pub.
          </p>
        </div>

        <div
          className={`rounded-xl border px-3 py-2 ${
            summary.overduePosts.length > 0
              ? 'bg-amber-500/10 border-amber-500/30'
              : 'bg-bg border-border-subtle'
          }`}
        >
          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
            Atrasados
          </p>
          <p
            className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
              summary.overduePosts.length > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {summary.overduePosts.length}
          </p>
          <p className="text-[10px] text-text-secondary truncate">
            {summary.overduePosts.length > 0 ? 'pendentes' : 'em dia'}
          </p>
        </div>

        <div className="rounded-xl bg-bg border border-border-subtle px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
            Mês pub.
          </p>
          <p className="text-base font-bold font-mono tabular-nums text-text-primary mt-0.5">
            {summary.monthPublishedCount}
          </p>
          <p className="text-[10px] text-text-secondary truncate">
            {summary.unscheduledDraftCount} rasc.
          </p>
        </div>
      </div>

      {/* Overdue Alert Queue */}
      {visibleOverdue.length > 0 && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {summary.overduePosts.length === 1
                ? '1 post pendente de publicação'
                : `${summary.overduePosts.length} posts pendentes de publicação`}
            </span>
          </div>

          <div className="space-y-1.5">
            {visibleOverdue.map((post) => (
              <div
                key={post.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-surface/90 border border-amber-500/20 px-2.5 py-1.5"
              >
                <button
                  type="button"
                  onClick={() => post.scheduledDate && onSelectDateKey(post.scheduledDate)}
                  className="min-w-0 flex-1 text-left cursor-pointer group"
                >
                  <p className="text-xs font-semibold text-text-primary truncate group-hover:text-accent transition-colors">
                    {post.title}
                  </p>
                  <p className="text-[10px] font-mono text-amber-700 dark:text-amber-400">
                    {post.scheduledDate ? formatShortDateBr(post.scheduledDate) : ''}
                    {post.scheduledTime ? ` · ${post.scheduledTime}` : ''} ·{' '}
                    {formatPostFormatLabel(post.format)}
                  </p>
                </button>
                <button
                  type="button"
                  disabled={isUpdatingPostId === post.id}
                  onClick={() => onTogglePublished(post.id)}
                  title="Marcar post como publicado"
                  className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Publicar
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Upcoming Scheduled Posts */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-bold uppercase tracking-wide text-text-secondary">
            Próximas postagens
          </p>
          {summary.upcomingPosts.length > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-text-muted">
              {summary.upcomingPosts.length} agendada(s)
            </span>
          )}
        </div>

        {visibleUpcoming.length === 0 ? (
          <div className="rounded-xl bg-bg border border-border-subtle p-3.5 text-center space-y-2">
            <p className="text-xs text-text-secondary">
              Nenhuma postagem agendada para os próximos dias.
            </p>
            <button
              type="button"
              onClick={onOpenStudioCalendar}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Agendar no Estúdio
            </button>
          </div>
        ) : (
          <div className="space-y-1.5">
            {visibleUpcoming.map((post) => {
              const isToday = post.scheduledDate === summary.todayKey;
              const isSelected = post.scheduledDate === summary.selectedDateKey;
              return (
                <div
                  key={post.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                    isSelected
                      ? 'bg-accent/10 border-accent/35'
                      : 'bg-bg border-border-subtle hover:border-text-muted/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => post.scheduledDate && onSelectDateKey(post.scheduledDate)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-[10px] font-mono font-bold ${
                          isToday ? 'text-accent' : 'text-text-secondary'
                        }`}
                      >
                        {isToday
                          ? 'Hoje'
                          : post.scheduledDate
                            ? formatShortDateBr(post.scheduledDate)
                            : ''}
                        {post.scheduledTime ? ` · ${post.scheduledTime}` : ''}
                      </span>
                      <span className="text-[10px] text-text-muted">•</span>
                      <span className="text-[10px] font-semibold text-text-secondary">
                        {formatPostFormatLabel(post.format)}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-text-primary truncate mt-0.5">
                      {post.title}
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={isUpdatingPostId === post.id}
                    onClick={() => onTogglePublished(post.id)}
                    aria-label={`Marcar ${post.title} como publicado`}
                    title="Marcar como publicado"
                    className="p-1.5 rounded-lg bg-surface hover:bg-emerald-500/10 border border-border-subtle text-text-muted hover:text-emerald-600 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};

interface AgendaDayPostsSectionProps {
  selectedDateKey: string;
  todayKey: string;
  dayPosts: StudioProject[];
  isUpdatingPostId: string | null;
  onTogglePublished: (projectId: string) => void;
  onOpenStudioCalendar: () => void;
  emptyStateVisible?: boolean;
}

export const AgendaDayPostsSection: React.FC<AgendaDayPostsSectionProps> = ({
  selectedDateKey,
  todayKey,
  dayPosts,
  isUpdatingPostId,
  onTogglePublished,
  onOpenStudioCalendar,
  emptyStateVisible = false,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (dayPosts.length === 0 && !emptyStateVisible) {
    return null;
  }

  const handleCopyCaption = async (post: StudioProject) => {
    const caption = [
      post.instagramCaption || '',
      post.hashtags?.length ? post.hashtags.join(' ') : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    if (!caption) return;
    try {
      await navigator.clipboard.writeText(caption);
      setCopiedId(post.id);
      setTimeout(() => setCopiedId((curr) => (curr === post.id ? null : curr)), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Clapperboard className="w-4 h-4 text-accent" />
          <h3 className="text-xs font-bold uppercase tracking-wide text-text-secondary">
            Postagens de Marketing · {formatShortDateBr(selectedDateKey)}
          </h3>
          <span className="text-xs font-mono tabular-nums text-text-muted">
            ({dayPosts.length})
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenStudioCalendar}
          className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline whitespace-nowrap cursor-pointer"
        >
          Gerenciar no Estúdio
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {dayPosts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border-subtle bg-bg/60 p-6 text-center space-y-2.5">
          <CalendarDays className="w-8 h-8 text-text-muted mx-auto opacity-70" />
          <p className="text-sm text-text-secondary">
            Nenhuma postagem programada para {formatShortDateBr(selectedDateKey)}.
          </p>
          <button
            type="button"
            onClick={onOpenStudioCalendar}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Programar post no Estúdio
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {dayPosts.map((post) => {
            const state = getPostScheduleState(post, todayKey);
            const isPublished = state === 'published';
            const isOverdue = state === 'overdue';

            return (
              <div
                key={post.id}
                className={`p-4 rounded-2xl border transition-colors flex flex-col sm:flex-row gap-3 sm:items-center justify-between ${
                  isPublished
                    ? 'bg-emerald-50/70 dark:bg-emerald-900/10 border-emerald-200 dark:border-emerald-800/30'
                    : isOverdue
                      ? 'bg-amber-50/70 dark:bg-amber-900/10 border-amber-200 dark:border-amber-800/40'
                      : 'bg-bg/70 border-border-subtle'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className={`w-14 h-14 rounded-xl flex flex-col items-center justify-center shrink-0 ${
                      isPublished
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400'
                        : isOverdue
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                          : 'bg-accent/15 text-accent'
                    }`}
                  >
                    <span className="text-xs font-bold font-mono tabular-nums">
                      {post.scheduledTime || '18:00'}
                    </span>
                    <span className="text-[10px] font-semibold opacity-85">
                      {formatPostFormatLabel(post.format)}
                    </span>
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-bold text-sm sm:text-base text-text-primary truncate">
                        {post.title}
                      </h4>
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                          isPublished
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : isOverdue
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-teal-700 dark:text-teal-400'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isPublished
                              ? 'bg-emerald-500'
                              : isOverdue
                                ? 'bg-amber-500'
                                : 'bg-teal-600'
                          }`}
                        />
                        {isPublished
                          ? 'Publicado'
                          : isOverdue
                            ? 'Atrasado'
                            : state === 'today'
                              ? 'Publicar hoje'
                              : 'Agendado'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-secondary mt-1">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3.5 h-3.5" />
                        {post.scenes.length} {post.scenes.length === 1 ? 'cena' : 'cenas'}
                      </span>
                      {post.instagramCaption && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[320px]">
                            {post.instagramCaption}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  {post.instagramCaption && (
                    <button
                      type="button"
                      onClick={() => handleCopyCaption(post)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-surface hover:bg-surface-raised border border-border-subtle text-xs font-semibold text-text-primary transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {copiedId === post.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          Copiada
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-accent" />
                          Legenda
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isUpdatingPostId === post.id}
                    onClick={() => onTogglePublished(post.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                      isPublished
                        ? 'bg-surface hover:bg-surface-raised border border-border-subtle text-text-secondary'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {isPublished ? 'Voltar p/ agendado' : 'Marcar publicado'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
