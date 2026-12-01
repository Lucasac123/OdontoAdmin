import {
  Appointment,
  CRMDeal,
  MarketingContactLog,
  MarketingSegmentFilter,
  MarketingTemplateCategory,
  Patient,
} from '../types';
import { normalizeWhatsAppPhone } from '../data/marketingTemplates';

export type BirthdayScope = 'today' | 'week' | 'month';
export type PreventiveMonths = 4 | 6 | 12;

export interface BirthdayInfo {
  day: number;
  month: number;
  isToday: boolean;
  isThisWeek: boolean;
  isThisMonth: boolean;
}

export interface PatientMarketingInsight {
  patient: Patient;
  hasValidPhone: boolean;
  lastCompletedAppointment: Appointment | null;
  nextScheduledAppointment: Appointment | null;
  recentCancelledAppointment: Appointment | null;
  recentPostOpAppointment: Appointment | null;
  openDeals: CRMDeal[];
  openDealsTotalValue: number;
  birthdayInfo: BirthdayInfo | null;
  lastContactLog: MarketingContactLog | null;
  daysSinceLastContact: number | null;
}

export interface MarketingLogOutcome {
  bookedAppointmentAt?: string;
  approvedDealValue?: number;
  approvedDealTitle?: string;
}

export interface MarketingCategoryPerformance {
  category: MarketingTemplateCategory;
  sends: number;
  conversions: number;
}

export interface MarketingRoiMetrics {
  contactsLast30Days: number;
  uniquePatientsContacted30Days: number;
  appointmentsConverted: number;
  conversionRatePercent: number;
  approvedDealsCount: number;
  recoveredRevenue: number;
  byCategory: MarketingCategoryPerformance[];
  logOutcomes: Record<string, MarketingLogOutcome>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function safeTime(value?: string): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function parsePatientDobMonthDay(
  dob?: string,
  now: Date = new Date()
): BirthdayInfo | null {
  if (!dob) return null;
  const match = dob.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) return null;

  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const currentMonth = startOfToday.getMonth() + 1;
  const currentDay = startOfToday.getDate();

  const isToday = month === currentMonth && day === currentDay;
  const isThisMonth = month === currentMonth;

  // Check if birthday falls within [today, today + 6 days], accounting for year rollover
  let candidate = new Date(now.getFullYear(), month - 1, day);
  if (candidate.getTime() < startOfToday.getTime()) {
    candidate = new Date(now.getFullYear() + 1, month - 1, day);
  }
  const diffDays = Math.round(
    (candidate.getTime() - startOfToday.getTime()) / DAY_MS
  );
  const isThisWeek = diffDays >= 0 && diffDays <= 6;

  return {
    day,
    month,
    isToday,
    isThisWeek,
    isThisMonth,
  };
}

export function buildPatientMarketingInsights(
  patients: Patient[],
  appointments: Appointment[],
  deals: CRMDeal[],
  logs: MarketingContactLog[],
  now: Date = new Date()
): Map<string, PatientMarketingInsight> {
  const nowMs = now.getTime();
  const thirtyDaysAgoMs = nowMs - 30 * DAY_MS;
  const fortyEightHoursAgoMs = nowMs - 48 * 60 * 60 * 1000;

  const apptsByPatient = new Map<string, Appointment[]>();
  for (const appt of appointments) {
    if (!appt.patientId) continue;
    const list = apptsByPatient.get(appt.patientId) || [];
    list.push(appt);
    apptsByPatient.set(appt.patientId, list);
  }

  const dealsByPatient = new Map<string, CRMDeal[]>();
  for (const deal of deals) {
    if (!deal.patientId || deal.status !== 'negotiation') continue;
    const list = dealsByPatient.get(deal.patientId) || [];
    list.push(deal);
    dealsByPatient.set(deal.patientId, list);
  }

  const lastLogByPatient = new Map<string, MarketingContactLog>();
  for (const log of logs) {
    if (!log.patientId) continue;
    const existing = lastLogByPatient.get(log.patientId);
    const logMs = safeTime(log.sentAt) ?? 0;
    const existingMs = existing ? safeTime(existing.sentAt) ?? 0 : -1;
    if (!existing || logMs > existingMs) {
      lastLogByPatient.set(log.patientId, log);
    }
  }

  const insights = new Map<string, PatientMarketingInsight>();

  for (const patient of patients) {
    const patientAppts = apptsByPatient.get(patient.id) || [];

    let lastCompletedAppointment: Appointment | null = null;
    let lastCompletedMs = -1;

    let nextScheduledAppointment: Appointment | null = null;
    let nextScheduledMs = Infinity;

    let recentCancelledAppointment: Appointment | null = null;
    let recentCancelledMs = -1;

    let recentPostOpAppointment: Appointment | null = null;
    let recentPostOpMs = -1;

    for (const appt of patientAppts) {
      const apptMs = safeTime(appt.date);
      if (apptMs === null) continue;

      if (appt.status === 'completed') {
        if (apptMs <= nowMs && apptMs > lastCompletedMs) {
          lastCompletedMs = apptMs;
          lastCompletedAppointment = appt;
        }
        if (
          apptMs <= nowMs &&
          apptMs >= fortyEightHoursAgoMs &&
          apptMs > recentPostOpMs
        ) {
          recentPostOpMs = apptMs;
          recentPostOpAppointment = appt;
        }
      } else if (appt.status === 'scheduled') {
        if (apptMs >= nowMs && apptMs < nextScheduledMs) {
          nextScheduledMs = apptMs;
          nextScheduledAppointment = appt;
        }
      } else if (appt.status === 'cancelled') {
        if (
          apptMs <= nowMs &&
          apptMs >= thirtyDaysAgoMs &&
          apptMs > recentCancelledMs
        ) {
          recentCancelledMs = apptMs;
          recentCancelledAppointment = appt;
        }
      }
    }

    const openDeals = dealsByPatient.get(patient.id) || [];
    const openDealsTotalValue = openDeals.reduce(
      (sum, d) => sum + (Number(d.value) || 0),
      0
    );

    const lastContactLog = lastLogByPatient.get(patient.id) || null;
    const lastContactMs = lastContactLog
      ? safeTime(lastContactLog.sentAt)
      : null;
    const daysSinceLastContact =
      lastContactMs !== null
        ? Math.max(0, Math.floor((nowMs - lastContactMs) / DAY_MS))
        : null;

    insights.set(patient.id, {
      patient,
      hasValidPhone: Boolean(normalizeWhatsAppPhone(patient.phone)),
      lastCompletedAppointment,
      nextScheduledAppointment,
      recentCancelledAppointment: nextScheduledAppointment
        ? null
        : recentCancelledAppointment,
      recentPostOpAppointment,
      openDeals,
      openDealsTotalValue,
      birthdayInfo: parsePatientDobMonthDay(patient.dob, now),
      lastContactLog,
      daysSinceLastContact,
    });
  }

  return insights;
}

export function matchesSmartSegment(
  insight: PatientMarketingInsight,
  filter: MarketingSegmentFilter,
  options: { birthdayScope: BirthdayScope; preventiveMonths: PreventiveMonths },
  now: Date = new Date()
): boolean {
  const { patient } = insight;

  if (filter === 'birthdays') {
    if (!insight.birthdayInfo) return false;
    if (options.birthdayScope === 'today') return insight.birthdayInfo.isToday;
    if (options.birthdayScope === 'week') return insight.birthdayInfo.isThisWeek;
    return insight.birthdayInfo.isThisMonth;
  }

  if (filter === 'preventive') {
    if (patient.status === 'Inativo') return false;
    if (insight.nextScheduledAppointment) return false;

    const refDate =
      insight.lastCompletedAppointment?.date ||
      patient.updatedAt ||
      patient.createdAt;
    const refMs = safeTime(refDate);
    if (refMs === null) return false;

    const cutoff = new Date(now);
    cutoff.setMonth(cutoff.getMonth() - options.preventiveMonths);
    return refMs < cutoff.getTime();
  }

  if (filter === 'inactive') {
    return patient.status === 'Inativo';
  }

  if (filter === 'budget') {
    return insight.openDeals.length > 0;
  }

  if (filter === 'cancelled') {
    return Boolean(insight.recentCancelledAppointment);
  }

  if (filter === 'postop') {
    return Boolean(insight.recentPostOpAppointment);
  }

  return false;
}

export function computeMarketingMetrics(
  logs: MarketingContactLog[],
  appointments: Appointment[],
  deals: CRMDeal[],
  now: Date = new Date()
): MarketingRoiMetrics {
  const nowMs = now.getTime();
  const thirtyDaysAgoMs = nowMs - 30 * DAY_MS;

  const sortedLogsAsc = [...logs].sort(
    (a, b) => (safeTime(a.sentAt) ?? 0) - (safeTime(b.sentAt) ?? 0)
  );

  const logsLast30 = sortedLogsAsc.filter((log) => {
    const ms = safeTime(log.sentAt);
    return ms !== null && ms >= thirtyDaysAgoMs;
  });

  const uniquePatientsSet = new Set(logsLast30.map((l) => l.patientId));
  const logOutcomes: Record<string, MarketingLogOutcome> = {};

  // Index logs per patient sorted ascending for attribution
  const logsByPatient = new Map<string, MarketingContactLog[]>();
  for (const log of sortedLogsAsc) {
    const list = logsByPatient.get(log.patientId) || [];
    list.push(log);
    logsByPatient.set(log.patientId, list);
  }

  const convertedLogIdsForAppts = new Set<string>();
  for (const appt of appointments) {
    if (!appt.patientId || appt.status === 'cancelled') continue;
    const apptRefMs = safeTime(appt.createdAt) ?? safeTime(appt.date);
    if (apptRefMs === null) continue;

    const pLogs = logsByPatient.get(appt.patientId);
    if (!pLogs || pLogs.length === 0) continue;

    // Attribute to the most recent contact sent before the appointment (within 30d)
    let matchedLog: MarketingContactLog | null = null;
    for (let i = pLogs.length - 1; i >= 0; i--) {
      const sentMs = safeTime(pLogs[i].sentAt);
      if (sentMs === null) continue;
      const delta = apptRefMs - sentMs;
      if (delta > 0 && delta <= 30 * DAY_MS) {
        matchedLog = pLogs[i];
        break;
      }
    }

    if (matchedLog) {
      convertedLogIdsForAppts.add(matchedLog.id);
      const existing = logOutcomes[matchedLog.id] || {};
      if (!existing.bookedAppointmentAt) {
        logOutcomes[matchedLog.id] = {
          ...existing,
          bookedAppointmentAt: appt.date,
        };
      }
    }
  }

  let approvedDealsCount = 0;
  let recoveredRevenue = 0;
  const convertedLogIdsForDeals = new Set<string>();

  for (const deal of deals) {
    if (!deal.patientId || deal.status !== 'approved') continue;
    const dealMs = safeTime(deal.updatedAt) ?? safeTime(deal.createdAt);
    if (dealMs === null) continue;

    const pLogs = logsByPatient.get(deal.patientId);
    if (!pLogs || pLogs.length === 0) continue;

    let matchedLog: MarketingContactLog | null = null;
    for (let i = pLogs.length - 1; i >= 0; i--) {
      const sentMs = safeTime(pLogs[i].sentAt);
      if (sentMs === null) continue;
      const delta = dealMs - sentMs;
      if (delta > 0 && delta <= 30 * DAY_MS) {
        matchedLog = pLogs[i];
        break;
      }
    }

    if (matchedLog) {
      approvedDealsCount += 1;
      const val = Number(deal.value) || 0;
      recoveredRevenue += val;
      convertedLogIdsForDeals.add(matchedLog.id);

      const existing = logOutcomes[matchedLog.id] || {};
      logOutcomes[matchedLog.id] = {
        ...existing,
        approvedDealValue: (existing.approvedDealValue || 0) + val,
        approvedDealTitle: existing.approvedDealTitle || deal.title,
      };
    }
  }

  let appointmentsConverted30d = 0;
  const categoryMap = new Map<
    MarketingTemplateCategory,
    { sends: number; conversions: number }
  >();

  for (const log of logsLast30) {
    const isConverted =
      convertedLogIdsForAppts.has(log.id) ||
      convertedLogIdsForDeals.has(log.id);
    if (convertedLogIdsForAppts.has(log.id)) {
      appointmentsConverted30d += 1;
    }

    const curr = categoryMap.get(log.category) || { sends: 0, conversions: 0 };
    curr.sends += 1;
    if (isConverted) curr.conversions += 1;
    categoryMap.set(log.category, curr);
  }

  const byCategory: MarketingCategoryPerformance[] = Array.from(
    categoryMap.entries()
  )
    .map(([category, stats]) => ({
      category,
      sends: stats.sends,
      conversions: stats.conversions,
    }))
    .sort((a, b) => b.sends - a.sends);

  const conversionRatePercent =
    logsLast30.length > 0
      ? Math.round((appointmentsConverted30d / logsLast30.length) * 100)
      : 0;

  return {
    contactsLast30Days: logsLast30.length,
    uniquePatientsContacted30Days: uniquePatientsSet.size,
    appointmentsConverted: appointmentsConverted30d,
    conversionRatePercent,
    approvedDealsCount,
    recoveredRevenue,
    byCategory,
    logOutcomes,
  };
}
