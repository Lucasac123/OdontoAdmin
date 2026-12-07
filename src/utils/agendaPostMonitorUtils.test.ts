import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAgendaPostMonitorSummary,
  formatPostFormatLabel,
  getPostScheduleState,
  togglePostPublishedStatus,
} from './agendaPostMonitorUtils';
import { createProjectFromPreset, STUDIO_PRESET_TEMPLATES } from './marketingStudioUtils';

function makeScheduledPost(
  id: string,
  title: string,
  format: 'reels' | 'post' | 'carousel' | 'story',
  scheduledDate: string | null,
  scheduledTime: string | null,
  publishStatus: 'draft' | 'scheduled' | 'published'
) {
  const base = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  return {
    ...base,
    id,
    title,
    format,
    scheduledDate,
    scheduledTime,
    publishStatus,
  };
}

test('computeAgendaPostMonitorSummary classifies day posts, week stats, overdue alerts, and upcoming queue', () => {
  const today = '2026-12-07'; // Monday
  const projects = [
    makeScheduledPost('p1', 'Post Atrasado', 'post', '2026-12-05', '18:00', 'scheduled'),
    makeScheduledPost('p2', 'Reels Hoje Tarde', 'reels', '2026-12-07', '18:30', 'scheduled'),
    makeScheduledPost('p3', 'Story Hoje Manhã', 'story', '2026-12-07', '09:00', 'published'),
    makeScheduledPost('p4', 'Carrossel Quarta', 'carousel', '2026-12-09', '12:00', 'scheduled'),
    makeScheduledPost('p5', 'Rascunho sem data', 'post', null, null, 'draft'),
  ];

  const summary = computeAgendaPostMonitorSummary(projects, '2026-12-07', today);

  assert.equal(summary.dayPosts.length, 2);
  // Sorted chronologically by scheduledTime
  assert.equal(summary.dayPosts[0].id, 'p3');
  assert.equal(summary.dayPosts[1].id, 'p2');

  assert.equal(summary.overduePosts.length, 1);
  assert.equal(summary.overduePosts[0].id, 'p1');
  assert.equal(summary.overdueDatesSet.has('2026-12-05'), true);

  assert.equal(summary.upcomingPosts.length, 2);
  assert.equal(summary.upcomingPosts[0].id, 'p2');
  assert.equal(summary.upcomingPosts[1].id, 'p4');

  // Week of Dec 6 (Sun) .. Dec 12 (Sat) contains p2, p3, p4
  assert.equal(summary.weekScheduledCount, 2);
  assert.equal(summary.weekPublishedCount, 1);
  assert.equal(summary.monthPublishedCount, 1);
  assert.equal(summary.unscheduledDraftCount, 1);
  assert.equal(summary.postDatesSet.has('2026-12-09'), true);
});

test('getPostScheduleState and formatPostFormatLabel return accurate labels and statuses', () => {
  const today = '2026-12-07';
  assert.equal(
    getPostScheduleState(makeScheduledPost('a', 'A', 'reels', '2026-12-06', '10:00', 'scheduled'), today),
    'overdue'
  );
  assert.equal(
    getPostScheduleState(makeScheduledPost('b', 'B', 'post', '2026-12-07', '10:00', 'scheduled'), today),
    'today'
  );
  assert.equal(
    getPostScheduleState(makeScheduledPost('c', 'C', 'carousel', '2026-12-10', '10:00', 'scheduled'), today),
    'upcoming'
  );
  assert.equal(
    getPostScheduleState(makeScheduledPost('d', 'D', 'story', '2026-12-05', '10:00', 'published'), today),
    'published'
  );
  assert.equal(
    getPostScheduleState(makeScheduledPost('e', 'E', 'post', null, null, 'draft'), today),
    'draft'
  );

  assert.equal(formatPostFormatLabel('reels'), 'Reels');
  assert.equal(formatPostFormatLabel('carousel'), 'Carrossel');
  assert.equal(formatPostFormatLabel('story'), 'Story');
  assert.equal(formatPostFormatLabel('post'), 'Post');
});

test('togglePostPublishedStatus flips scheduled <-> published without mutating original array', () => {
  const projects = [
    makeScheduledPost('p1', 'Post 1', 'reels', '2026-12-07', '18:00', 'scheduled'),
    makeScheduledPost('p2', 'Post 2', 'post', '2026-12-08', '12:00', 'published'),
  ];

  const first = togglePostPublishedStatus(projects, 'p1', '2026-12-07T12:00:00.000Z');
  assert.equal(first.nextStatus, 'published');
  assert.equal(first.updatedProjects[0].publishStatus, 'published');
  assert.equal(projects[0].publishStatus, 'scheduled'); // immutable

  const second = togglePostPublishedStatus(first.updatedProjects, 'p1', '2026-12-07T12:05:00.000Z');
  assert.equal(second.nextStatus, 'scheduled');
  assert.equal(second.updatedProjects[0].publishStatus, 'scheduled');
});
