import {
  Appointment,
  Patient,
  WhatsAppAutomationsConfig,
  WhatsAppBotConfig,
  WhatsAppDaySchedule,
} from '../types';

export type WeekdayKey = '0' | '1' | '2' | '3' | '4' | '5' | '6';

export const WEEKDAY_LABELS: Record<WeekdayKey, string> = {
  '0': 'Domingo',
  '1': 'Segunda-feira',
  '2': 'Terça-feira',
  '3': 'Quarta-feira',
  '4': 'Quinta-feira',
  '5': 'Sexta-feira',
  '6': 'Sábado',
};

const DEFAULT_WORKING_HOURS: Record<WeekdayKey, WhatsAppDaySchedule> = {
  '0': { enabled: false, start: '08:00', end: '12:00' },
  '1': {
    enabled: true,
    start: '08:00',
    end: '18:00',
    lunchStart: '12:00',
    lunchEnd: '13:30',
  },
  '2': {
    enabled: true,
    start: '08:00',
    end: '18:00',
    lunchStart: '12:00',
    lunchEnd: '13:30',
  },
  '3': {
    enabled: true,
    start: '08:00',
    end: '18:00',
    lunchStart: '12:00',
    lunchEnd: '13:30',
  },
  '4': {
    enabled: true,
    start: '08:00',
    end: '18:00',
    lunchStart: '12:00',
    lunchEnd: '13:30',
  },
  '5': {
    enabled: true,
    start: '08:00',
    end: '18:00',
    lunchStart: '12:00',
    lunchEnd: '13:30',
  },
  '6': { enabled: true, start: '08:00', end: '12:00' },
};

export const DEFAULT_WHATSAPP_REMINDERS_CONFIG = {
  enabled: true,
  hoursBefore: 24,
  messageTemplate:
    'Olá {paciente}! Passando para lembrar da sua consulta na {clinica} amanhã, {data} às {hora}, com {dentista}. Podemos confirmar sua presença? Responda SIM para confirmar ou me avise se precisar remarcar.',
  metaTemplateName: '',
  metaTemplateLanguage: 'pt_BR',
};

export const DEFAULT_WHATSAPP_AUTOMATIONS_CONFIG: WhatsAppAutomationsConfig = {
  birthdaysEnabled: false,
  preventiveEnabled: false,
  preventiveMonths: 6,
  postOpEnabled: false,
  rescheduleEnabled: false,
  approvalMode: 'review_queue',
  lastRunDate: '',
};

export const DEFAULT_WHATSAPP_BOT_CONFIG: WhatsAppBotConfig = {
  enabled: false,
  provider: 'evolution',
  bookingMode: 'auto_schedule',
  defaultDentistId: '',
  appointmentDurationMinutes: 45,
  slotIntervalMinutes: 30,
  advanceBookingDays: 14,
  timezone: 'America/Sao_Paulo',
  workingHours: DEFAULT_WORKING_HOURS,
  welcomeMessage:
    'Olá! Sou a assistente virtual da clínica. Posso ajudar a consultar horários, agendar, confirmar, remarcar ou cancelar sua consulta odontológica.',
  clinicInfo:
    'Atendimento odontológico completo mediante avaliação clínica. Consulte horários disponíveis de segunda a sábado.',
  handoffKeywords: [
    'dor',
    'urgência',
    'urgencia',
    'emergência',
    'emergencia',
    'atendente',
    'humano',
    'orçamento',
    'orcamento',
    'preço',
    'preco',
    'valor',
  ],
  webhookSecret: '',
  reminders: { ...DEFAULT_WHATSAPP_REMINDERS_CONFIG },
  automations: { ...DEFAULT_WHATSAPP_AUTOMATIONS_CONFIG },
  updatedAt: '2026-01-01T00:00:00.000Z',
};

export function mergeWhatsAppBotConfig(
  saved?: Partial<WhatsAppBotConfig> | null
): WhatsAppBotConfig {
  if (!saved || typeof saved !== 'object') {
    return {
      ...DEFAULT_WHATSAPP_BOT_CONFIG,
      workingHours: { ...DEFAULT_WORKING_HOURS },
      handoffKeywords: [...DEFAULT_WHATSAPP_BOT_CONFIG.handoffKeywords],
      reminders: { ...DEFAULT_WHATSAPP_REMINDERS_CONFIG },
      automations: { ...DEFAULT_WHATSAPP_AUTOMATIONS_CONFIG },
    };
  }

  const mergedHours: Record<WeekdayKey, WhatsAppDaySchedule> = {
    ...DEFAULT_WORKING_HOURS,
  };
  if (saved.workingHours && typeof saved.workingHours === 'object') {
    (['0', '1', '2', '3', '4', '5', '6'] as WeekdayKey[]).forEach((day) => {
      const custom = saved.workingHours?.[day];
      if (custom && typeof custom === 'object') {
        mergedHours[day] = {
          ...DEFAULT_WORKING_HOURS[day],
          ...custom,
        };
      }
    });
  }

  const savedRem = saved.reminders;
  const rawHoursBefore = Number(savedRem?.hoursBefore);
  const safeHoursBefore =
    Number.isFinite(rawHoursBefore) && rawHoursBefore >= 1 && rawHoursBefore <= 72
      ? Math.round(rawHoursBefore)
      : DEFAULT_WHATSAPP_REMINDERS_CONFIG.hoursBefore;

  return {
    ...DEFAULT_WHATSAPP_BOT_CONFIG,
    ...saved,
    appointmentDurationMinutes:
      Number(saved.appointmentDurationMinutes) > 0
        ? Number(saved.appointmentDurationMinutes)
        : DEFAULT_WHATSAPP_BOT_CONFIG.appointmentDurationMinutes,
    slotIntervalMinutes:
      Number(saved.slotIntervalMinutes) > 0
        ? Number(saved.slotIntervalMinutes)
        : DEFAULT_WHATSAPP_BOT_CONFIG.slotIntervalMinutes,
    advanceBookingDays:
      Number(saved.advanceBookingDays) > 0
        ? Number(saved.advanceBookingDays)
        : DEFAULT_WHATSAPP_BOT_CONFIG.advanceBookingDays,
    workingHours: mergedHours,
    handoffKeywords: Array.isArray(saved.handoffKeywords)
      ? saved.handoffKeywords.filter(
          (k): k is string => typeof k === 'string' && k.trim().length > 0
        )
      : [...DEFAULT_WHATSAPP_BOT_CONFIG.handoffKeywords],
    reminders: {
      enabled:
        typeof savedRem?.enabled === 'boolean'
          ? savedRem.enabled
          : DEFAULT_WHATSAPP_REMINDERS_CONFIG.enabled,
      hoursBefore: safeHoursBefore,
      messageTemplate:
        typeof savedRem?.messageTemplate === 'string' &&
        savedRem.messageTemplate.trim().length > 0
          ? savedRem.messageTemplate
          : DEFAULT_WHATSAPP_REMINDERS_CONFIG.messageTemplate,
      metaTemplateName:
        typeof savedRem?.metaTemplateName === 'string'
          ? savedRem.metaTemplateName.trim()
          : '',
      metaTemplateLanguage:
        typeof savedRem?.metaTemplateLanguage === 'string' &&
        savedRem.metaTemplateLanguage.trim().length > 0
          ? savedRem.metaTemplateLanguage.trim()
          : 'pt_BR',
    },
    automations: {
      birthdaysEnabled: Boolean(saved.automations?.birthdaysEnabled),
      preventiveEnabled: Boolean(saved.automations?.preventiveEnabled),
      preventiveMonths:
        saved.automations?.preventiveMonths === 4 || saved.automations?.preventiveMonths === 12
          ? saved.automations.preventiveMonths
          : 6,
      postOpEnabled: Boolean(saved.automations?.postOpEnabled),
      rescheduleEnabled: Boolean(saved.automations?.rescheduleEnabled),
      approvalMode:
        saved.automations?.approvalMode === 'auto_send' ? 'auto_send' : 'review_queue',
      lastRunDate:
        typeof saved.automations?.lastRunDate === 'string'
          ? saved.automations.lastRunDate
          : '',
    },
  };
}

function parseTimeToMinutes(hhmm?: string): number | null {
  if (!hhmm) return null;
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function formatMinutesToHHMM(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getSaoPauloNowParts(now: Date = new Date()): {
  dateStr: string;
  weekday: WeekdayKey;
  minutesOfDay: number;
} {
  // Always convert to America/Sao_Paulo (-03:00 standard time) cleanly via Intl
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      weekday: 'short',
    });
    const parts = formatter.formatToParts(now);
    const get = (type: string) =>
      parts.find((p) => p.type === type)?.value || '';
    const year = get('year');
    const month = get('month');
    const day = get('day');
    const hour = Number(get('hour')) % 24;
    const minute = Number(get('minute'));
    const dateStr = `${year}-${month}-${day}`;
    const weekdayDate = new Date(`${dateStr}T12:00:00-03:00`);
    const weekday = String(weekdayDate.getDay()) as WeekdayKey;
    return {
      dateStr,
      weekday,
      minutesOfDay: hour * 60 + minute,
    };
  } catch {
    const spMs = now.getTime() - 3 * 60 * 60 * 1000;
    const sp = new Date(spMs);
    const dateStr = sp.toISOString().slice(0, 10);
    const weekday = String(sp.getUTCDay()) as WeekdayKey;
    return {
      dateStr,
      weekday,
      minutesOfDay: sp.getUTCHours() * 60 + sp.getUTCMinutes(),
    };
  }
}

export function parseLocalDateTimeISO(
  dateYYYYMMDD: string,
  timeHHMM: string,
  offsetStr = '-03:00'
): Date {
  return new Date(`${dateYYYYMMDD}T${timeHHMM}:00${offsetStr}`);
}

export function addDaysToDateStr(dateYYYYMMDD: string, days: number): string {
  const base = new Date(`${dateYYYYMMDD}T12:00:00-03:00`);
  base.setUTCDate(base.getUTCDate() + days);
  return getSaoPauloNowParts(base).dateStr;
}

export function formatDateBR(dateYYYYMMDD: string): string {
  const match = dateYYYYMMDD.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateYYYYMMDD;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export interface DayAvailabilityResult {
  date: string;
  dateBR: string;
  weekdayLabel: string;
  slots: string[];
  closedReason?: string;
}

export function getAvailableSlotsForDate(
  dateYYYYMMDD: string,
  config: WhatsAppBotConfig,
  existingAppointments: Pick<Appointment, 'date' | 'duration' | 'status'>[],
  now: Date = new Date()
): DayAvailabilityResult {
  const spNow = getSaoPauloNowParts(now);
  const targetMidday = new Date(`${dateYYYYMMDD}T12:00:00-03:00`);

  if (Number.isNaN(targetMidday.getTime())) {
    return {
      date: dateYYYYMMDD,
      dateBR: dateYYYYMMDD,
      weekdayLabel: '',
      slots: [],
      closedReason: 'Data inválida. Informe no formato AAAA-MM-DD.',
    };
  }

  const weekday = String(targetMidday.getDay()) as WeekdayKey;
  const weekdayLabel = WEEKDAY_LABELS[weekday];
  const dateBR = formatDateBR(dateYYYYMMDD);

  if (dateYYYYMMDD < spNow.dateStr) {
    return {
      date: dateYYYYMMDD,
      dateBR,
      weekdayLabel,
      slots: [],
      closedReason: 'Esta data já passou.',
    };
  }

  const maxDateStr = addDaysToDateStr(
    spNow.dateStr,
    config.advanceBookingDays || 14
  );
  if (dateYYYYMMDD > maxDateStr) {
    return {
      date: dateYYYYMMDD,
      dateBR,
      weekdayLabel,
      slots: [],
      closedReason: `Agendamentos automáticos disponíveis para os próximos ${config.advanceBookingDays} dias.`,
    };
  }

  const schedule = config.workingHours[weekday];
  if (!schedule || !schedule.enabled) {
    return {
      date: dateYYYYMMDD,
      dateBR,
      weekdayLabel,
      slots: [],
      closedReason: `Não há expediente configurado para ${weekdayLabel}.`,
    };
  }

  const startMin = parseTimeToMinutes(schedule.start);
  const endMin = parseTimeToMinutes(schedule.end);
  if (startMin === null || endMin === null || startMin >= endMin) {
    return {
      date: dateYYYYMMDD,
      dateBR,
      weekdayLabel,
      slots: [],
      closedReason: 'Horário de funcionamento não configurado corretamente.',
    };
  }

  const lunchStartMin = parseTimeToMinutes(schedule.lunchStart);
  const lunchEndMin = parseTimeToMinutes(schedule.lunchEnd);
  const duration = Math.max(15, config.appointmentDurationMinutes || 45);
  const interval = Math.max(15, config.slotIntervalMinutes || 30);

  // Collect busy intervals [startMs, endMs] for the clinic
  const busyIntervals: { startMs: number; endMs: number }[] = [];
  for (const appt of existingAppointments) {
    if (!appt.date || appt.status === 'cancelled') continue;
    const apptStart = new Date(appt.date).getTime();
    if (!Number.isFinite(apptStart)) continue;
    const apptDuration = Math.max(15, Number(appt.duration) || duration);
    busyIntervals.push({
      startMs: apptStart,
      endMs: apptStart + apptDuration * 60 * 1000,
    });
  }

  const isToday = dateYYYYMMDD === spNow.dateStr;
  const minTodayMinutes = spNow.minutesOfDay + 30; // 30-min lead time

  const slots: string[] = [];
  for (let t = startMin; t + duration <= endMin; t += interval) {
    if (isToday && t < minTodayMinutes) continue;

    // Skip lunch overlap
    if (
      lunchStartMin !== null &&
      lunchEndMin !== null &&
      lunchStartMin < lunchEndMin
    ) {
      const overlapsLunch = t < lunchEndMin && t + duration > lunchStartMin;
      if (overlapsLunch) continue;
    }

    const timeStr = formatMinutesToHHMM(t);
    const slotStartMs = parseLocalDateTimeISO(dateYYYYMMDD, timeStr).getTime();
    const slotEndMs = slotStartMs + duration * 60 * 1000;

    const hasConflict = busyIntervals.some(
      (b) => slotStartMs < b.endMs && slotEndMs > b.startMs
    );
    if (!hasConflict) {
      slots.push(timeStr);
    }
  }

  return {
    date: dateYYYYMMDD,
    dateBR,
    weekdayLabel,
    slots,
  };
}

export function getUpcomingAvailabilitySummary(
  daysAhead: number,
  config: WhatsAppBotConfig,
  existingAppointments: Pick<Appointment, 'date' | 'duration' | 'status'>[],
  now: Date = new Date()
): DayAvailabilityResult[] {
  const spNow = getSaoPauloNowParts(now);
  const limit = Math.min(Math.max(1, daysAhead), config.advanceBookingDays || 14);
  const results: DayAvailabilityResult[] = [];

  for (let i = 0; i <= limit; i++) {
    const dateStr = addDaysToDateStr(spNow.dateStr, i);
    const dayRes = getAvailableSlotsForDate(
      dateStr,
      config,
      existingAppointments,
      now
    );
    if (dayRes.slots.length > 0) {
      results.push(dayRes);
      if (results.length >= 5) break;
    }
  }

  return results;
}

export function isSlotAvailable(
  dateYYYYMMDD: string,
  timeHHMM: string,
  config: WhatsAppBotConfig,
  existingAppointments: Pick<Appointment, 'date' | 'duration' | 'status'>[],
  now: Date = new Date()
): boolean {
  const res = getAvailableSlotsForDate(
    dateYYYYMMDD,
    config,
    existingAppointments,
    now
  );
  return res.slots.includes(timeHHMM);
}

export function matchesHandoffKeyword(
  text: string,
  keywords: string[]
): string | null {
  if (!text.trim() || !Array.isArray(keywords) || keywords.length === 0) {
    return null;
  }
  const normalized = text.toLowerCase();
  for (const kw of keywords) {
    const clean = kw.trim().toLowerCase();
    if (clean && normalized.includes(clean)) {
      return kw.trim();
    }
  }
  return null;
}

export function normalizeDigitsPhone(phone?: string): string {
  return (phone || '').replace(/\D/g, '');
}

export function phonesMatch(a?: string, b?: string): boolean {
  const da = normalizeDigitsPhone(a);
  const db = normalizeDigitsPhone(b);
  if (da.length < 8 || db.length < 8) return false;
  return da.slice(-8) === db.slice(-8);
}

export function formatWhatsAppReminderMessage(
  template: string,
  params: {
    patientName: string;
    dateBR: string;
    timeHHMM: string;
    dentistName: string;
    clinicName: string;
  }
): string {
  const base =
    (template || '').trim() || DEFAULT_WHATSAPP_REMINDERS_CONFIG.messageTemplate;
  return base
    .replace(/\{paciente\}/gi, params.patientName || 'Paciente')
    .replace(/\{data\}/gi, params.dateBR)
    .replace(/\{hora\}/gi, params.timeHHMM)
    .replace(/\{dentista\}/gi, params.dentistName || 'seu dentista')
    .replace(/\{clinica\}/gi, params.clinicName || 'nossa clínica');
}

export function getAppointmentsEligibleForReminder<
  T extends Pick<
    Appointment,
    'id' | 'date' | 'status' | 'confirmationStatus' | 'reminderSentAt'
  >,
>(appointments: T[], hoursBefore = 24, now: Date = new Date()): T[] {
  const safeHours = Math.min(Math.max(Number(hoursBefore) || 24, 1), 72);
  const nowMs = now.getTime();
  // Minimum 30 minutes ahead so we don't remind someone already sitting in the chair
  const minMs = nowMs + 30 * 60 * 1000;
  const maxMs = nowMs + safeHours * 60 * 60 * 1000;

  return appointments
    .filter((appt) => {
      if (appt.status !== 'scheduled') return false;
      if (appt.confirmationStatus === 'confirmed') return false;
      if (appt.reminderSentAt && String(appt.reminderSentAt).trim().length > 0) {
        return false;
      }
      const apptMs = new Date(appt.date).getTime();
      if (!Number.isFinite(apptMs)) return false;
      return apptMs >= minMs && apptMs <= maxMs;
    })
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

export interface AutomationCandidate {
  rule: 'birthdays' | 'preventive' | 'postop' | 'cancelled';
  patient: Patient;
  phoneDigits: string;
  contextLabel: string;
}

/**
 * Pure helper shared between the client Daily Review Queue and Vercel Cron automations.
 * Respects `marketingOptOut` and a 15-day global cooldown against recent completed/reminder contacts.
 */
export function selectAutomationCandidates(params: {
  rule: 'birthdays' | 'preventive' | 'postop' | 'cancelled';
  patients: Patient[];
  appointments: Appointment[];
  preventiveMonths?: 4 | 6 | 12;
  recentlyContactedPatientIds?: Set<string>;
  now?: Date;
}): AutomationCandidate[] {
  const now = params.now || new Date();
  const nowMs = now.getTime();
  const spNow = getSaoPauloNowParts(now);
  const [, nowMonthStr, nowDayStr] = spNow.dateStr.split('-');
  const todayMonth = Number(nowMonthStr);
  const todayDay = Number(nowDayStr);

  const apptsByPatient = new Map<string, Appointment[]>();
  for (const a of params.appointments) {
    if (!a.patientId) continue;
    const list = apptsByPatient.get(a.patientId) || [];
    list.push(a);
    apptsByPatient.set(a.patientId, list);
  }

  const results: AutomationCandidate[] = [];
  const prevMonths = params.preventiveMonths || 6;

  for (const patient of params.patients) {
    if ((patient as { marketingOptOut?: boolean }).marketingOptOut) continue;
    if (params.recentlyContactedPatientIds?.has(patient.id)) continue;

    const digits = normalizeDigitsPhone(patient.phone);
    if (digits.length < 10) continue;

    const pAppts = apptsByPatient.get(patient.id) || [];
    const hasFutureScheduled = pAppts.some(
      (a) => a.status === 'scheduled' && new Date(a.date).getTime() > nowMs
    );

    if (params.rule === 'birthdays') {
      const m = patient.dob?.trim().match(/^\d{4}-(\d{1,2})-(\d{1,2})/);
      if (m && Number(m[1]) === todayMonth && Number(m[2]) === todayDay) {
        results.push({
          rule: 'birthdays',
          patient,
          phoneDigits: digits,
          contextLabel: 'Aniversário hoje',
        });
      }
      continue;
    }

    if (params.rule === 'postop') {
      const recentCompleted = pAppts.find((a) => {
        if (a.status !== 'completed') return false;
        const ms = new Date(a.date).getTime();
        const deltaH = (nowMs - ms) / (60 * 60 * 1000);
        if (deltaH < 12 || deltaH > 48) return false;
        const notes = `${a.notes || ''} ${(a as { type?: string }).type || ''}`.toLowerCase();
        return /extra|siso|implante|cirurg|canal|endo|enxerto|sutura/.test(notes) || deltaH <= 36;
      });
      if (recentCompleted) {
        results.push({
          rule: 'postop',
          patient,
          phoneDigits: digits,
          contextLabel: 'Pós-atendimento 24h',
        });
      }
      continue;
    }

    if (params.rule === 'cancelled') {
      if (hasFutureScheduled) continue;
      const thirtyDaysAgo = nowMs - 30 * 24 * 60 * 60 * 1000;
      const recentCancelled = pAppts.find((a) => {
        if (a.status !== 'cancelled') return false;
        const ms = new Date(a.date).getTime();
        return ms <= nowMs && ms >= thirtyDaysAgo;
      });
      if (recentCancelled) {
        results.push({
          rule: 'cancelled',
          patient,
          phoneDigits: digits,
          contextLabel: 'Reagendamento pendente',
        });
      }
      continue;
    }

    if (params.rule === 'preventive') {
      if (patient.status === 'Inativo' || hasFutureScheduled) continue;
      const completed = pAppts
        .filter((a) => a.status === 'completed' && new Date(a.date).getTime() <= nowMs)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      const refStr = completed[0]?.date || patient.updatedAt || patient.createdAt;
      if (!refStr) continue;
      const refMs = new Date(refStr).getTime();
      if (!Number.isFinite(refMs)) continue;
      const cutoff = new Date(now);
      cutoff.setMonth(cutoff.getMonth() - prevMonths);
      if (refMs < cutoff.getTime()) {
        results.push({
          rule: 'preventive',
          patient,
          phoneDigits: digits,
          contextLabel: `Retorno ${prevMonths}+ meses`,
        });
      }
    }
  }

  return results;
}

