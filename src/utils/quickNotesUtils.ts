import { QuickNote } from '../types';

export const MAX_QUICK_NOTE_LENGTH = 2000;

export interface QuickNotesStats {
  total: number;
  active: number;
  completed: number;
  pinned: number;
}

/**
 * Normalizes and bounds note content so outgoing Firestore mutations always
 * respect the blueprint's volumetric limit (1..2000 chars).
 */
export function sanitizeQuickNoteContent(raw: string): string {
  return raw.trim().slice(0, MAX_QUICK_NOTE_LENGTH);
}

/**
 * Returns true only when sanitized new content is non-empty and differs from
 * the existing content, avoiding unnecessary Firestore write units.
 */
export function isQuickNoteContentChanged(previous: string, nextRaw: string): boolean {
  const sanitized = sanitizeQuickNoteContent(nextRaw);
  if (!sanitized) return false;
  return sanitized !== previous.trim();
}

function getEffectiveTimestamp(note: QuickNote): string {
  return note.updatedAt || note.createdAt || '';
}

/**
 * Deterministic ordering for internal quick notes:
 * 1. Pinned & active (most recent first)
 * 2. Regular & active (most recent first)
 * 3. Completed (most recent first)
 */
export function sortQuickNotes(notes: QuickNote[]): QuickNote[] {
  return [...notes].sort((a, b) => {
    const aCompleted = Boolean(a.completed);
    const bCompleted = Boolean(b.completed);
    if (aCompleted !== bCompleted) {
      return aCompleted ? 1 : -1;
    }

    if (!aCompleted) {
      const aPinned = Boolean(a.pinned);
      const bPinned = Boolean(b.pinned);
      if (aPinned !== bPinned) {
        return aPinned ? -1 : 1;
      }
    }

    const timeDiff = getEffectiveTimestamp(b).localeCompare(getEffectiveTimestamp(a));
    if (timeDiff !== 0) return timeDiff;

    return a.id.localeCompare(b.id);
  });
}

/**
 * Computes compact header counts for internal quick notes.
 */
export function computeQuickNotesStats(notes: QuickNote[]): QuickNotesStats {
  let active = 0;
  let completed = 0;
  let pinned = 0;

  for (const note of notes) {
    if (note.completed) {
      completed += 1;
    } else {
      active += 1;
      if (note.pinned) pinned += 1;
    }
  }

  return {
    total: notes.length,
    active,
    completed,
    pinned,
  };
}

/**
 * Formats a concise Portuguese timestamp for a quick note row.
 */
export function formatQuickNoteTimestamp(iso?: string, now: Date = new Date()): string {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';

  const diffMs = now.getTime() - parsed.getTime();
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin >= 0 && diffMin < 1) return 'Agora';
  if (diffMin >= 1 && diffMin < 60) return `Há ${diffMin} min`;

  const sameDay =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate();

  const hh = String(parsed.getHours()).padStart(2, '0');
  const mm = String(parsed.getMinutes()).padStart(2, '0');
  if (sameDay) return `Hoje, ${hh}:${mm}`;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    parsed.getFullYear() === yesterday.getFullYear() &&
    parsed.getMonth() === yesterday.getMonth() &&
    parsed.getDate() === yesterday.getDate();
  if (isYesterday) return `Ontem, ${hh}:${mm}`;

  const dd = String(parsed.getDate()).padStart(2, '0');
  const mo = String(parsed.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mo}`;
}
