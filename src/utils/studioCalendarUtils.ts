import { StudioProject } from '../types/marketingStudio';

export type StudioCalendarMode = 'month' | 'week';

export interface StudioCalendarCell {
  dateKey: string;
  year: number;
  monthIndex: number;
  dayNumber: number;
  weekdayIndex: number; // 0 = Dom .. 6 = Sáb
  isCurrentMonth: boolean;
  isToday: boolean;
}

export const CALENDAR_WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export const CALENDAR_MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export const CALENDAR_MONTHS_SHORT_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const pad2 = (n: number) => String(n).padStart(2, '0');

export function formatDateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

export function getTodayDateKey(now: Date = new Date()): string {
  return formatDateKey(now.getFullYear(), now.getMonth(), now.getDate());
}

export function parseDateKey(
  dateKey: string
): { year: number; monthIndex: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateKey || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const probe = new Date(year, monthIndex, day);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== monthIndex ||
    probe.getDate() !== day
  ) {
    return null;
  }
  return { year, monthIndex, day };
}

export function shiftDateKeyByDays(dateKey: string, deltaDays: number): string {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return getTodayDateKey();
  const dt = new Date(parsed.year, parsed.monthIndex, parsed.day + deltaDays);
  return formatDateKey(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

export function shiftAnchorByMonth(anchorDateKey: string, deltaMonths: number): string {
  const parsed = parseDateKey(anchorDateKey);
  if (!parsed) return getTodayDateKey();
  const targetFirst = new Date(parsed.year, parsed.monthIndex + deltaMonths, 1);
  return formatDateKey(targetFirst.getFullYear(), targetFirst.getMonth(), 1);
}

/**
 * Generates a Sunday-first month calendar grid (35 or 42 cells) covering every day of the month.
 */
export function getMonthGridCells(
  anchorDateKey: string,
  todayKey: string = getTodayDateKey()
): StudioCalendarCell[] {
  const parsed = parseDateKey(anchorDateKey) || parseDateKey(todayKey)!;
  const firstOfMonth = new Date(parsed.year, parsed.monthIndex, 1);
  const startWeekday = firstOfMonth.getDay(); // 0 = Sunday
  const daysInMonth = new Date(parsed.year, parsed.monthIndex + 1, 0).getDate();

  const totalCells = startWeekday + daysInMonth <= 35 ? 35 : 42;
  const cells: StudioCalendarCell[] = [];

  for (let i = 0; i < totalCells; i++) {
    const dt = new Date(parsed.year, parsed.monthIndex, 1 - startWeekday + i);
    const key = formatDateKey(dt.getFullYear(), dt.getMonth(), dt.getDate());
    cells.push({
      dateKey: key,
      year: dt.getFullYear(),
      monthIndex: dt.getMonth(),
      dayNumber: dt.getDate(),
      weekdayIndex: dt.getDay(),
      isCurrentMonth:
        dt.getFullYear() === parsed.year && dt.getMonth() === parsed.monthIndex,
      isToday: key === todayKey,
    });
  }

  return cells;
}

/**
 * Generates the 7 cells (Sunday through Saturday) for the week containing anchorDateKey.
 */
export function getWeekGridCells(
  anchorDateKey: string,
  todayKey: string = getTodayDateKey()
): StudioCalendarCell[] {
  const parsed = parseDateKey(anchorDateKey) || parseDateKey(todayKey)!;
  const anchor = new Date(parsed.year, parsed.monthIndex, parsed.day);
  const startOfWeek = new Date(
    anchor.getFullYear(),
    anchor.getMonth(),
    anchor.getDate() - anchor.getDay()
  );

  const cells: StudioCalendarCell[] = [];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(
      startOfWeek.getFullYear(),
      startOfWeek.getMonth(),
      startOfWeek.getDate() + i
    );
    const key = formatDateKey(dt.getFullYear(), dt.getMonth(), dt.getDate());
    cells.push({
      dateKey: key,
      year: dt.getFullYear(),
      monthIndex: dt.getMonth(),
      dayNumber: dt.getDate(),
      weekdayIndex: dt.getDay(),
      isCurrentMonth: dt.getMonth() === parsed.monthIndex,
      isToday: key === todayKey,
    });
  }

  return cells;
}

export function formatCalendarHeading(
  mode: StudioCalendarMode,
  anchorDateKey: string
): string {
  const parsed = parseDateKey(anchorDateKey);
  if (!parsed) return '';

  if (mode === 'month') {
    return `${CALENDAR_MONTHS_PT[parsed.monthIndex]} ${parsed.year}`;
  }

  const weekCells = getWeekGridCells(anchorDateKey);
  const first = weekCells[0];
  const last = weekCells[6];

  if (first.monthIndex === last.monthIndex) {
    return `${pad2(first.dayNumber)} – ${pad2(last.dayNumber)} ${CALENDAR_MONTHS_SHORT_PT[first.monthIndex]} ${first.year}`;
  }

  if (first.year === last.year) {
    return `${pad2(first.dayNumber)} ${CALENDAR_MONTHS_SHORT_PT[first.monthIndex]} – ${pad2(last.dayNumber)} ${CALENDAR_MONTHS_SHORT_PT[last.monthIndex]} ${last.year}`;
  }

  return `${pad2(first.dayNumber)} ${CALENDAR_MONTHS_SHORT_PT[first.monthIndex]} ${first.year} – ${pad2(last.dayNumber)} ${CALENDAR_MONTHS_SHORT_PT[last.monthIndex]} ${last.year}`;
}

export function formatSelectedDayLabel(dateKey: string): string {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return dateKey;
  const dt = new Date(parsed.year, parsed.monthIndex, parsed.day);
  const weekdayNames = [
    'Domingo',
    'Segunda-feira',
    'Terça-feira',
    'Quarta-feira',
    'Quinta-feira',
    'Sexta-feira',
    'Sábado',
  ];
  return `${weekdayNames[dt.getDay()]}, ${pad2(parsed.day)} de ${CALENDAR_MONTHS_PT[parsed.monthIndex]}`;
}

export function formatShortDateBr(dateKey: string): string {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return dateKey;
  return `${pad2(parsed.day)}/${pad2(parsed.monthIndex + 1)}`;
}

export function groupProjectsByDate(
  projects: StudioProject[]
): Record<string, StudioProject[]> {
  const map: Record<string, StudioProject[]> = {};
  for (const proj of projects) {
    if (!proj.scheduledDate || !parseDateKey(proj.scheduledDate)) continue;
    if (!map[proj.scheduledDate]) {
      map[proj.scheduledDate] = [];
    }
    map[proj.scheduledDate].push(proj);
  }

  for (const key of Object.keys(map)) {
    map[key].sort((a, b) => {
      const timeA = a.scheduledTime || '99:99';
      const timeB = b.scheduledTime || '99:99';
      if (timeA !== timeB) return timeA.localeCompare(timeB);
      return a.title.localeCompare(b.title);
    });
  }

  return map;
}

export function getUnscheduledProjects(projects: StudioProject[]): StudioProject[] {
  return projects.filter((p) => !p.scheduledDate || !parseDateKey(p.scheduledDate));
}
