import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCalendarHeading,
  formatDateKey,
  formatSelectedDayLabel,
  formatShortDateBr,
  getMonthGridCells,
  getUnscheduledProjects,
  getWeekGridCells,
  groupProjectsByDate,
  parseDateKey,
  shiftAnchorByMonth,
  shiftDateKeyByDays,
} from './studioCalendarUtils';
import { createProjectFromPreset, STUDIO_PRESET_TEMPLATES } from './marketingStudioUtils';

test('parseDateKey validates calendar dates and rejects impossible dates', () => {
  assert.deepEqual(parseDateKey('2026-12-06'), { year: 2026, monthIndex: 11, day: 6 });
  assert.equal(parseDateKey('2026-02-30'), null);
  assert.equal(parseDateKey('invalid'), null);
  assert.equal(formatDateKey(2026, 0, 5), '2026-01-05');
  assert.equal(formatShortDateBr('2026-12-06'), '06/12');
});

test('getMonthGridCells returns Sunday-first grid covering the full month with today marker', () => {
  // December 2026 starts on Tuesday (weekday 2) and has 31 days -> 2 + 31 = 33 <= 35 cells
  const cells = getMonthGridCells('2026-12-06', '2026-12-06');
  assert.equal(cells.length, 35);
  assert.equal(cells[0].weekdayIndex, 0); // Sunday
  assert.equal(cells[0].dateKey, '2026-11-29');
  assert.equal(cells[0].isCurrentMonth, false);
  assert.equal(cells[2].dateKey, '2026-12-01');
  assert.equal(cells[2].isCurrentMonth, true);
  assert.equal(cells[7].dateKey, '2026-12-06');
  assert.equal(cells[7].isToday, true);
  assert.equal(cells[32].dateKey, '2026-12-31');
  assert.equal(cells[32].isCurrentMonth, true);
});

test('getWeekGridCells returns 7 consecutive days from Sunday to Saturday', () => {
  const week = getWeekGridCells('2026-12-09', '2026-12-06');
  assert.equal(week.length, 7);
  assert.equal(week[0].dateKey, '2026-12-06');
  assert.equal(week[0].isToday, true);
  assert.equal(week[6].dateKey, '2026-12-12');
  assert.equal(formatCalendarHeading('week', '2026-12-09'), '06 – 12 Dez 2026');
  assert.equal(formatCalendarHeading('month', '2026-12-09'), 'Dezembro 2026');
  assert.equal(formatSelectedDayLabel('2026-12-06'), 'Domingo, 06 de Dezembro');
});

test('shiftDateKeyByDays and shiftAnchorByMonth cross month and year boundaries cleanly', () => {
  assert.equal(shiftDateKeyByDays('2026-12-30', 3), '2027-01-02');
  assert.equal(shiftDateKeyByDays('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftAnchorByMonth('2026-12-15', 1), '2027-01-01');
  assert.equal(shiftAnchorByMonth('2026-01-15', -1), '2025-12-01');
});

test('groupProjectsByDate sorts posts chronologically per day and separates unscheduled drafts', () => {
  const p1 = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  p1.id = 'p1';
  p1.title = 'Reels Noite';
  p1.scheduledDate = '2026-12-10';
  p1.scheduledTime = '19:30';
  p1.publishStatus = 'scheduled';

  const p2 = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[1]);
  p2.id = 'p2';
  p2.title = 'Carrossel Manhã';
  p2.scheduledDate = '2026-12-10';
  p2.scheduledTime = '09:00';
  p2.publishStatus = 'scheduled';

  const p3 = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[2]);
  p3.id = 'p3';
  p3.title = 'Rascunho sem data';
  p3.scheduledDate = null;

  const grouped = groupProjectsByDate([p1, p2, p3]);
  assert.equal(grouped['2026-12-10'].length, 2);
  assert.equal(grouped['2026-12-10'][0].id, 'p2');
  assert.equal(grouped['2026-12-10'][1].id, 'p1');

  const unscheduled = getUnscheduledProjects([p1, p2, p3]);
  assert.equal(unscheduled.length, 1);
  assert.equal(unscheduled[0].id, 'p3');
});
