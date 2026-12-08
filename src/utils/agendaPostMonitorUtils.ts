import {
  StudioFormat,
  StudioProject,
  StudioPublishStatus,
} from '../types/marketingStudio';
import {
  getTodayDateKey,
  getUnscheduledProjects,
  getWeekGridCells,
  groupProjectsByDate,
  parseDateKey,
} from './studioCalendarUtils';

export type AgendaPostScheduleState =
  | 'published'
  | 'overdue'
  | 'today'
  | 'upcoming'
  | 'draft';

export interface AgendaPostMonitorSummary {
  todayKey: string;
  selectedDateKey: string;
  dayPosts: StudioProject[];
  weekPosts: StudioProject[];
  weekScheduledCount: number;
  weekPublishedCount: number;
  monthPublishedCount: number;
  unscheduledDraftCount: number;
  overduePosts: StudioProject[];
  upcomingPosts: StudioProject[];
  postDatesSet: Set<string>;
  overdueDatesSet: Set<string>;
}

export function formatPostFormatLabel(format: StudioFormat): string {
  switch (format) {
    case 'reels':
      return 'Reels';
    case 'carousel':
      return 'Carrossel';
    case 'story':
      return 'Story';
    case 'landscape':
      return 'Vídeo 16:9';
    case 'post':
    default:
      return 'Post';
  }
}

export function getPostScheduleState(
  post: StudioProject,
  todayKey: string = getTodayDateKey()
): AgendaPostScheduleState {
  if (!post.scheduledDate || !parseDateKey(post.scheduledDate)) {
    return 'draft';
  }
  if (post.publishStatus === 'published') {
    return 'published';
  }
  if (post.scheduledDate < todayKey) {
    return 'overdue';
  }
  if (post.scheduledDate === todayKey) {
    return 'today';
  }
  return 'upcoming';
}

function compareScheduledPostsChronologically(
  a: StudioProject,
  b: StudioProject
): number {
  const dateA = a.scheduledDate || '9999-99-99';
  const dateB = b.scheduledDate || '9999-99-99';
  if (dateA !== dateB) return dateA.localeCompare(dateB);
  const timeA = a.scheduledTime || '99:99';
  const timeB = b.scheduledTime || '99:99';
  if (timeA !== timeB) return timeA.localeCompare(timeB);
  return a.title.localeCompare(b.title);
}

/**
 * Computes complete post calendar monitoring metrics for the Agenda page:
 * selected-day posts, visible-week stats, overdue alerts, upcoming queue, and date indicators.
 */
export function computeAgendaPostMonitorSummary(
  projects: StudioProject[],
  selectedDateKey: string,
  todayKey: string = getTodayDateKey()
): AgendaPostMonitorSummary {
  const safeSelectedKey = parseDateKey(selectedDateKey) ? selectedDateKey : todayKey;
  const byDate = groupProjectsByDate(projects);
  const dayPosts = byDate[safeSelectedKey] || [];

  const weekCells = getWeekGridCells(safeSelectedKey, todayKey);
  const weekKeySet = new Set(weekCells.map((c) => c.dateKey));
  const selectedMonthPrefix = safeSelectedKey.slice(0, 7); // YYYY-MM

  const weekPosts: StudioProject[] = [];
  const overduePosts: StudioProject[] = [];
  const upcomingPosts: StudioProject[] = [];
  const postDatesSet = new Set<string>();
  const overdueDatesSet = new Set<string>();

  let weekScheduledCount = 0;
  let weekPublishedCount = 0;
  let monthPublishedCount = 0;

  for (const proj of projects) {
    if (!proj.scheduledDate || !parseDateKey(proj.scheduledDate)) continue;

    postDatesSet.add(proj.scheduledDate);
    const state = getPostScheduleState(proj, todayKey);

    if (weekKeySet.has(proj.scheduledDate)) {
      weekPosts.push(proj);
      if (state === 'published') {
        weekPublishedCount += 1;
      } else {
        weekScheduledCount += 1;
      }
    }

    if (state === 'published' && proj.scheduledDate.startsWith(selectedMonthPrefix)) {
      monthPublishedCount += 1;
    }

    if (state === 'overdue') {
      overduePosts.push(proj);
      overdueDatesSet.add(proj.scheduledDate);
    } else if (state === 'today' || state === 'upcoming') {
      upcomingPosts.push(proj);
    }
  }

  weekPosts.sort(compareScheduledPostsChronologically);
  overduePosts.sort(compareScheduledPostsChronologically);
  upcomingPosts.sort(compareScheduledPostsChronologically);

  const unscheduledDraftCount = getUnscheduledProjects(projects).length;

  return {
    todayKey,
    selectedDateKey: safeSelectedKey,
    dayPosts,
    weekPosts,
    weekScheduledCount,
    weekPublishedCount,
    monthPublishedCount,
    unscheduledDraftCount,
    overduePosts,
    upcomingPosts,
    postDatesSet,
    overdueDatesSet,
  };
}

/**
 * Pure toggle helper for marking a scheduled post as published (or reverting to scheduled)
 * directly from the Agenda monitor.
 */
export function togglePostPublishedStatus(
  projects: StudioProject[],
  projectId: string,
  nowIso: string = new Date().toISOString()
): {
  updatedProjects: StudioProject[];
  target: StudioProject | null;
  nextStatus: StudioPublishStatus | null;
} {
  let target: StudioProject | null = null;
  let nextStatus: StudioPublishStatus | null = null;

  const updatedProjects = projects.map((proj) => {
    if (proj.id !== projectId) return proj;
    nextStatus = proj.publishStatus === 'published' ? 'scheduled' : 'published';
    target = {
      ...proj,
      publishStatus: nextStatus,
      updatedAt: nowIso,
    };
    return target;
  });

  return { updatedProjects, target, nextStatus };
}
