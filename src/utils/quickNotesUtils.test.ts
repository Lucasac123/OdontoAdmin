import test from 'node:test';
import assert from 'node:assert/strict';
import { QuickNote } from '../types';
import {
  MAX_QUICK_NOTE_LENGTH,
  computeQuickNotesStats,
  formatQuickNoteTimestamp,
  isQuickNoteContentChanged,
  sanitizeQuickNoteContent,
  sortQuickNotes,
} from './quickNotesUtils';

const makeNote = (overrides: Partial<QuickNote> & { id: string }): QuickNote => ({
  dentistId: 'dentist-1',
  content: 'Lembrete interno',
  createdAt: '2026-12-07T10:00:00.000Z',
  ...overrides,
});

test('sortQuickNotes orders pinned active first, then regular active, then completed by recency', () => {
  const input: QuickNote[] = [
    makeNote({
      id: 'done-recent',
      content: 'Concluída recente',
      pinned: true,
      completed: true,
      createdAt: '2026-12-07T15:00:00.000Z',
    }),
    makeNote({
      id: 'active-old',
      content: 'Ativa antiga',
      createdAt: '2026-12-07T08:00:00.000Z',
    }),
    makeNote({
      id: 'pinned-old',
      content: 'Fixada antiga',
      pinned: true,
      createdAt: '2026-12-07T07:00:00.000Z',
    }),
    makeNote({
      id: 'pinned-new',
      content: 'Fixada nova',
      pinned: true,
      createdAt: '2026-12-07T09:00:00.000Z',
      updatedAt: '2026-12-07T14:00:00.000Z',
    }),
    makeNote({
      id: 'active-new',
      content: 'Ativa recente',
      createdAt: '2026-12-07T12:00:00.000Z',
    }),
  ];

  const sorted = sortQuickNotes(input);
  assert.deepEqual(
    sorted.map((n) => n.id),
    ['pinned-new', 'pinned-old', 'active-new', 'active-old', 'done-recent']
  );
  // Original array is untouched
  assert.equal(input[0].id, 'done-recent');
});

test('computeQuickNotesStats counts total, active, completed, and active pinned notes', () => {
  const stats = computeQuickNotesStats([
    makeNote({ id: '1', pinned: true, completed: false }),
    makeNote({ id: '2', pinned: false, completed: false }),
    makeNote({ id: '3', pinned: true, completed: true }),
    makeNote({ id: '4' }), // legacy note without pinned/completed fields
  ]);

  assert.deepEqual(stats, {
    total: 4,
    active: 3,
    completed: 1,
    pinned: 1,
  });
});

test('sanitizeQuickNoteContent and isQuickNoteContentChanged enforce limits and prevent no-op saves', () => {
  assert.equal(sanitizeQuickNoteContent('  Ligar para laboratório  '), 'Ligar para laboratório');
  assert.equal(sanitizeQuickNoteContent('a'.repeat(MAX_QUICK_NOTE_LENGTH + 50)).length, MAX_QUICK_NOTE_LENGTH);

  assert.equal(isQuickNoteContentChanged('Pedir resina A2', '  Pedir resina A2  '), false);
  assert.equal(isQuickNoteContentChanged('Pedir resina A2', '   '), false);
  assert.equal(isQuickNoteContentChanged('Pedir resina A2', 'Pedir resina A2 e B1'), true);
});

test('formatQuickNoteTimestamp renders readable relative and short dates', () => {
  const now = new Date(2026, 11, 7, 14, 30, 0); // 07/12/2026 14:30 local
  const justNow = new Date(2026, 11, 7, 14, 29, 45).toISOString();
  const twelveMinAgo = new Date(2026, 11, 7, 14, 18, 0).toISOString();
  const earlierToday = new Date(2026, 11, 7, 9, 15, 0).toISOString();
  const yesterday = new Date(2026, 11, 6, 18, 5, 0).toISOString();
  const older = new Date(2026, 10, 22, 10, 0, 0).toISOString();

  assert.equal(formatQuickNoteTimestamp(justNow, now), 'Agora');
  assert.equal(formatQuickNoteTimestamp(twelveMinAgo, now), 'Há 12 min');
  assert.equal(formatQuickNoteTimestamp(earlierToday, now), 'Hoje, 09:15');
  assert.equal(formatQuickNoteTimestamp(yesterday, now), 'Ontem, 18:05');
  assert.equal(formatQuickNoteTimestamp(older, now), '22/11');
  assert.equal(formatQuickNoteTimestamp('invalid', now), '');
});
