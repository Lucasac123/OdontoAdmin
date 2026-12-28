import {
  addDays,
  endOfDay,
  format,
  isBefore,
  isSameDay,
  startOfDay,
  subMonths,
} from 'date-fns';
import { ptBR } from 'date-fns/locale/pt-BR';
import {
  Appointment,
  CRMDeal,
  Finance,
  InventoryItem,
  LabJob,
  Patient,
} from '../types';
import {
  buildPatientMarketingInsights,
  matchesSmartSegment,
  parsePatientDobMonthDay,
} from './marketingAnalytics';
import {
  DEFAULT_MARKETING_TEMPLATES,
  normalizeWhatsAppPhone,
  renderMarketingMessage,
} from '../data/marketingTemplates';

export type AgendaScope = 'today' | 'tomorrow' | 'week';

export interface DashboardKpis {
  todayTotal: number;
  todayCompleted: number;
  todayScheduled: number;
  todayCancelled: number;
  todayProgressPercent: number;
  next7DaysCount: number;
  monthlyIncome: number;
  prevMonthlyIncome: number;
  incomeDeltaPercent: number | null;
  monthlyExpense: number;
  prevMonthlyExpense: number;
  monthlyBalance: number;
  prevMonthlyBalance: number;
  balanceDeltaPercent: number | null;
  profitMarginPercent: number;
  pendingReceivablesTotal: number;
  pendingReceivablesCount: number;
  totalPatients: number;
  inTreatmentPatients: number;
  controlledPatients: number;
  inactivePatients: number;
  newPatientsThisMonth: number;
}

export interface MonthlyTrendPoint {
  key: string;
  label: string;
  income: number;
  expense: number;
  balance: number;
}

export interface OperationalAlerts {
  lowStockItems: InventoryItem[];
  overdueLabJobs: LabJob[];
  dueTodayLabJobs: LabJob[];
  readyLabJobs: LabJob[];
  pendingFinancesCount: number;
  pendingFinancesTotal: number;
  todayBirthdays: Patient[];
}

export interface BudgetFunnelSummary {
  negotiation: CRMDeal[];
  approved: CRMDeal[];
  rejected: CRMDeal[];
  negotiationValue: number;
  approvedValue: number;
  rejectedValue: number;
  conversionRatePercent: number;
}

export interface BirthdayEntry {
  patient: Patient;
  day: number;
  month: number;
  isToday: boolean;
  daysUntil: number;
}

export interface PreventiveReturnEntry {
  patient: Patient;
  referenceDate: Date;
  monthsSince: number;
}

export interface RetentionData {
  upcomingBirthdays: BirthdayEntry[];
  preventiveReturns: PreventiveReturnEntry[];
  totalPreventivePending: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function getGreetingByHour(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function formatCurrency(
  value: number,
  hideValues: boolean,
  compact = false
): string {
  if (hideValues) return 'R$ ••••';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    notation: compact ? 'compact' : 'standard',
    maximumFractionDigits: compact ? 1 : 0,
  }).format(value);
}

export function computeDeltaPercent(
  current: number,
  previous: number
): number | null {
  if (!Number.isFinite(previous) || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}

export function parseSafeDate(value?: string): Date | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Date-only strings (YYYY-MM-DD) parsed as local midnight to avoid UTC day-shift
  const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const localDate = new Date(year, month - 1, day);
    return Number.isFinite(localDate.getTime()) ? localDate : null;
  }

  const parsed = new Date(trimmed);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export function getYearMonthKey(value?: string): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  const ymMatch = trimmed.match(/^(\d{4}-\d{2})/);
  if (ymMatch && trimmed.length === 10) {
    return ymMatch[1];
  }
  const parsed = parseSafeDate(trimmed);
  if (!parsed) return null;
  return format(parsed, 'yyyy-MM');
}

export function computeDashboardKpis({
  appointments,
  finances,
  patients,
  now = new Date(),
}: {
  appointments: Appointment[];
  finances: Finance[];
  patients: Patient[];
  now?: Date;
}): DashboardKpis {
  const todayAppts = getAppointmentsByScope(appointments, 'today', now);
  const todayTotal = todayAppts.length;
  const todayCompleted = todayAppts.filter((a) => a.status === 'completed').length;
  const todayScheduled = todayAppts.filter((a) => a.status === 'scheduled').length;
  const todayCancelled = todayAppts.filter((a) => a.status === 'cancelled').length;

  const activeTodayTotal = todayTotal - todayCancelled;
  const todayProgressPercent =
    activeTodayTotal > 0
      ? Math.round((todayCompleted / activeTodayTotal) * 100)
      : 0;

  const weekStart = startOfDay(now);
  const weekEnd = endOfDay(addDays(now, 6));
  const next7DaysCount = appointments.filter((a) => {
    if (a.status !== 'scheduled') return false;
    const d = parseSafeDate(a.date);
    return d !== null && d >= weekStart && d <= weekEnd;
  }).length;

  const currentMonthKey = format(now, 'yyyy-MM');
  const prevMonthKey = format(subMonths(now, 1), 'yyyy-MM');

  let monthlyIncome = 0;
  let prevMonthlyIncome = 0;
  let monthlyCardFees = 0;
  let prevMonthlyCardFees = 0;
  let monthlyExpense = 0;
  let prevMonthlyExpense = 0;
  let pendingReceivablesTotal = 0;
  let pendingReceivablesCount = 0;

  for (const f of finances) {
    const amount = Number(f.amount) || 0;
    const isPaid = f.paymentStatus !== 'pendente';
    if (f.type === 'income' && !isPaid) {
      pendingReceivablesTotal += amount;
      pendingReceivablesCount += 1;
    }

    if (!isPaid) continue;

    const ym = getYearMonthKey(f.paidAt || f.date);
    if (!ym) continue;

    if (f.type === 'income') {
      const fee = Math.max(0, Number(f.feeAmount) || 0);
      if (ym === currentMonthKey) {
        monthlyIncome += amount;
        monthlyCardFees += fee;
      } else if (ym === prevMonthKey) {
        prevMonthlyIncome += amount;
        prevMonthlyCardFees += fee;
      }
    } else if (f.type === 'expense') {
      if (ym === currentMonthKey) monthlyExpense += amount;
      else if (ym === prevMonthKey) prevMonthlyExpense += amount;
    }
  }

  const netMonthlyIncome = monthlyIncome - monthlyCardFees;
  const prevNetMonthlyIncome = prevMonthlyIncome - prevMonthlyCardFees;
  const monthlyBalance = netMonthlyIncome - monthlyExpense;
  const prevMonthlyBalance = prevNetMonthlyIncome - prevMonthlyExpense;
  const profitMarginPercent =
    netMonthlyIncome > 0 ? Math.round((monthlyBalance / netMonthlyIncome) * 100) : 0;

  let inTreatmentPatients = 0;
  let controlledPatients = 0;
  let inactivePatients = 0;
  let newPatientsThisMonth = 0;

  for (const p of patients) {
    if (p.status === 'Em Tratamento') inTreatmentPatients += 1;
    else if (p.status === 'Controlado') controlledPatients += 1;
    else if (p.status === 'Inativo') inactivePatients += 1;

    if (getYearMonthKey(p.createdAt) === currentMonthKey) {
      newPatientsThisMonth += 1;
    }
  }

  return {
    todayTotal,
    todayCompleted,
    todayScheduled,
    todayCancelled,
    todayProgressPercent,
    next7DaysCount,
    monthlyIncome,
    prevMonthlyIncome,
    incomeDeltaPercent: computeDeltaPercent(monthlyIncome, prevMonthlyIncome),
    monthlyExpense,
    prevMonthlyExpense,
    monthlyBalance,
    prevMonthlyBalance,
    balanceDeltaPercent: computeDeltaPercent(monthlyBalance, prevMonthlyBalance),
    profitMarginPercent,
    pendingReceivablesTotal,
    pendingReceivablesCount,
    totalPatients: patients.length,
    inTreatmentPatients,
    controlledPatients,
    inactivePatients,
    newPatientsThisMonth,
  };
}

export function getAppointmentsByScope(
  appointments: Appointment[],
  scope: AgendaScope,
  now: Date = new Date()
): Appointment[] {
  const todayStart = startOfDay(now);
  const tomorrow = addDays(todayStart, 1);
  const weekEnd = endOfDay(addDays(todayStart, 6));

  return appointments
    .filter((appt) => {
      const d = parseSafeDate(appt.date);
      if (!d) return false;
      if (scope === 'today') return isSameDay(d, todayStart);
      if (scope === 'tomorrow') return isSameDay(d, tomorrow);
      return d >= todayStart && d <= weekEnd;
    })
    .sort((a, b) => {
      const timeA = parseSafeDate(a.date)?.getTime() ?? 0;
      const timeB = parseSafeDate(b.date)?.getTime() ?? 0;
      return timeA - timeB;
    });
}

export function findNextImmediateAppointment(
  todayAppointments: Appointment[],
  now: Date = new Date()
): Appointment | null {
  const scheduled = todayAppointments.filter((a) => a.status === 'scheduled');
  if (scheduled.length === 0) return null;

  const nowMs = now.getTime();
  const upcoming = scheduled.find((a) => {
    const d = parseSafeDate(a.date);
    return d !== null && d.getTime() >= nowMs - 15 * 60 * 1000;
  });

  return upcoming || scheduled[0];
}

export function computeFinancialTrend6Months(
  finances: Finance[],
  now: Date = new Date()
): MonthlyTrendPoint[] {
  const points: MonthlyTrendPoint[] = [];
  const map = new Map<string, MonthlyTrendPoint>();

  for (let i = 5; i >= 0; i--) {
    const monthDate = subMonths(now, i);
    const key = format(monthDate, 'yyyy-MM');
    const rawLabel = format(monthDate, 'MMM', { locale: ptBR }).replace('.', '');
    const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
    const point: MonthlyTrendPoint = {
      key,
      label,
      income: 0,
      expense: 0,
      balance: 0,
    };
    points.push(point);
    map.set(key, point);
  }

  const feesByKey = new Map<string, number>();

  for (const f of finances) {
    if (f.paymentStatus === 'pendente') continue;
    const ym = getYearMonthKey(f.paidAt || f.date);
    if (!ym) continue;
    const bucket = map.get(ym);
    if (!bucket) continue;

    const amount = Number(f.amount) || 0;
    if (f.type === 'income') {
      bucket.income += amount;
      const fee = Math.max(0, Number(f.feeAmount) || 0);
      feesByKey.set(ym, (feesByKey.get(ym) || 0) + fee);
    } else if (f.type === 'expense') {
      bucket.expense += amount;
    }
  }

  for (const p of points) {
    const fees = feesByKey.get(p.key) || 0;
    p.balance = p.income - fees - p.expense;
  }

  return points;
}

export function computeOperationalAlerts({
  inventory,
  labJobs,
  finances,
  patients,
  now = new Date(),
}: {
  inventory: InventoryItem[];
  labJobs: LabJob[];
  finances: Finance[];
  patients: Patient[];
  now?: Date;
}): OperationalAlerts {
  const lowStockItems = inventory
    .filter(
      (item) =>
        !item.isReusable &&
        (item.quantity <= 0 ||
          (item.minQuantity > 0 && item.quantity <= item.minQuantity))
    )
    .sort(
      (a, b) =>
        a.quantity - a.minQuantity - (b.quantity - b.minQuantity)
    );

  const todayStart = startOfDay(now);
  const overdueLabJobs: LabJob[] = [];
  const dueTodayLabJobs: LabJob[] = [];

  for (const job of labJobs) {
    if (job.status === 'Recebido' || job.status === 'Instalado') {
      continue;
    }
    const expected = parseSafeDate(job.expectedDate);
    if (!expected) continue;
    const expectedStart = startOfDay(expected);
    if (isBefore(expectedStart, todayStart)) {
      overdueLabJobs.push(job);
    } else if (isSameDay(expectedStart, todayStart)) {
      dueTodayLabJobs.push(job);
    }
  }

  const readyLabJobs = labJobs.filter((job) => job.status === 'Recebido');

  let pendingFinancesCount = 0;
  let pendingFinancesTotal = 0;
  for (const f of finances) {
    if (f.type === 'income' && f.paymentStatus === 'pendente') {
      pendingFinancesCount += 1;
      pendingFinancesTotal += Number(f.amount) || 0;
    }
  }

  const todayBirthdays = patients.filter(
    (p) => parsePatientDobMonthDay(p.dob, now)?.isToday === true
  );

  return {
    lowStockItems,
    overdueLabJobs,
    dueTodayLabJobs,
    readyLabJobs,
    pendingFinancesCount,
    pendingFinancesTotal,
    todayBirthdays,
  };
}

export function computeBudgetFunnelSummary(deals: CRMDeal[]): BudgetFunnelSummary {
  const sortDesc = (a: CRMDeal, b: CRMDeal) => {
    const timeA = parseSafeDate(a.updatedAt || a.createdAt)?.getTime() ?? 0;
    const timeB = parseSafeDate(b.updatedAt || b.createdAt)?.getTime() ?? 0;
    return timeB - timeA;
  };

  const negotiation = deals.filter((d) => d.status === 'negotiation').sort(sortDesc);
  const approved = deals.filter((d) => d.status === 'approved').sort(sortDesc);
  const rejected = deals.filter((d) => d.status === 'rejected').sort(sortDesc);

  const sumValues = (list: CRMDeal[]) =>
    list.reduce((acc, item) => acc + (Number(item.value) || 0), 0);

  const decidedCount = approved.length + rejected.length;
  const conversionRatePercent =
    decidedCount > 0 ? Math.round((approved.length / decidedCount) * 100) : 0;

  return {
    negotiation,
    approved,
    rejected,
    negotiationValue: sumValues(negotiation),
    approvedValue: sumValues(approved),
    rejectedValue: sumValues(rejected),
    conversionRatePercent,
  };
}

export function computeRetentionData({
  patients,
  appointments,
  deals,
  now = new Date(),
}: {
  patients: Patient[];
  appointments: Appointment[];
  deals: CRMDeal[];
  now?: Date;
}): RetentionData {
  const insights = buildPatientMarketingInsights(
    patients,
    appointments,
    deals,
    [],
    now
  );

  const startToday = startOfDay(now);
  const upcomingBirthdays: BirthdayEntry[] = [];
  const allPreventive: PreventiveReturnEntry[] = [];

  for (const insight of insights.values()) {
    const bInfo = insight.birthdayInfo;
    if (bInfo?.isThisWeek) {
      let candidate = new Date(
        startToday.getFullYear(),
        bInfo.month - 1,
        bInfo.day
      );
      if (candidate.getTime() < startToday.getTime()) {
        candidate = new Date(
          startToday.getFullYear() + 1,
          bInfo.month - 1,
          bInfo.day
        );
      }
      const daysUntil = Math.max(
        0,
        Math.round((candidate.getTime() - startToday.getTime()) / DAY_MS)
      );
      upcomingBirthdays.push({
        patient: insight.patient,
        day: bInfo.day,
        month: bInfo.month,
        isToday: bInfo.isToday,
        daysUntil,
      });
    }

    if (
      matchesSmartSegment(
        insight,
        'preventive',
        { birthdayScope: 'week', preventiveMonths: 6 },
        now
      )
    ) {
      const refStr =
        insight.lastCompletedAppointment?.date ||
        insight.patient.updatedAt ||
        insight.patient.createdAt;
      const refDate = parseSafeDate(refStr);
      if (refDate) {
        const monthsSince = Math.max(
          6,
          Math.floor((now.getTime() - refDate.getTime()) / (30 * DAY_MS))
        );
        allPreventive.push({
          patient: insight.patient,
          referenceDate: refDate,
          monthsSince,
        });
      }
    }
  }

  upcomingBirthdays.sort((a, b) => {
    if (a.isToday !== b.isToday) return a.isToday ? -1 : 1;
    if (a.daysUntil !== b.daysUntil) return a.daysUntil - b.daysUntil;
    return a.patient.name.localeCompare(b.patient.name);
  });

  allPreventive.sort(
    (a, b) => a.referenceDate.getTime() - b.referenceDate.getTime()
  );

  return {
    upcomingBirthdays,
    preventiveReturns: allPreventive.slice(0, 8),
    totalPreventivePending: allPreventive.length,
  };
}

export function buildWhatsAppUrl(
  phone: string | undefined,
  message: string
): string | null {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) return null;
  return `https://api.whatsapp.com/send?phone=${normalized}&text=${encodeURIComponent(
    message
  )}`;
}

export function buildTemplateMessage(
  templateId: 'birthdays' | 'preventive' | 'confirmation' | 'budget',
  patient: { name: string },
  clinicProfile: { clinicName: string; dentistName: string; phone: string }
): string {
  const tpl = DEFAULT_MARKETING_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) return `Olá ${patient.name}!`;
  return renderMarketingMessage(tpl.content, patient, clinicProfile);
}
