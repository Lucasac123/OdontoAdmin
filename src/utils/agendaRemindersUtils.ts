import { NotificationSettings, WhatsAppBotConfig } from '../types';
import {
  DEFAULT_WHATSAPP_REMINDERS_CONFIG,
  formatWhatsAppReminderMessage,
  mergeWhatsAppBotConfig,
} from './whatsappScheduling';

export const REMINDER_TEMPLATE_VARIABLES = [
  '{paciente}',
  '{data}',
  '{hora}',
  '{dentista}',
  '{clinica}',
] as const;

export const LEGACY_AGENDA_DEFAULT_TEMPLATE =
  'Olá {paciente}, confirmamos sua consulta com o(a) Dr(a) {dentista} para {data} às {hora}.';

export interface AutoReminderStatusSummary {
  remindersEnabled: boolean;
  botEnabled: boolean;
  hoursBefore: number;
  providerLabel: string;
  badgeText: string;
  description: string;
}

function parseIsoTimestamp(value?: string): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Resolves the single shared reminder message template between the
 * IA Atendente (`whatsappBotConfig.reminders`) and Agenda (`notificationSettings`).
 *
 * When both exist, prefers whichever configuration was saved more recently,
 * while ignoring unmodified legacy defaults when a custom template exists.
 */
export function resolveUnifiedReminderTemplate(
  botConfig?: Partial<WhatsAppBotConfig> | null,
  notifSettings?: Partial<NotificationSettings> | null
): string {
  const botTemplate = (botConfig?.reminders?.messageTemplate || '').trim();
  const agendaTemplate = (notifSettings?.messageTemplate || '').trim();

  const botHasCustom =
    botTemplate.length > 0 &&
    botTemplate !== DEFAULT_WHATSAPP_REMINDERS_CONFIG.messageTemplate;
  const agendaHasCustom =
    agendaTemplate.length > 0 &&
    agendaTemplate !== LEGACY_AGENDA_DEFAULT_TEMPLATE &&
    agendaTemplate !== DEFAULT_WHATSAPP_REMINDERS_CONFIG.messageTemplate;

  const botTs = parseIsoTimestamp(botConfig?.updatedAt);
  const agendaTs = parseIsoTimestamp(notifSettings?.updatedAt);

  if (botHasCustom && agendaHasCustom) {
    return agendaTs > botTs ? agendaTemplate : botTemplate;
  }
  if (botHasCustom) return botTemplate;
  if (agendaHasCustom) return agendaTemplate;

  if (botTemplate) return botTemplate;
  if (agendaTemplate) return agendaTemplate;

  return DEFAULT_WHATSAPP_REMINDERS_CONFIG.messageTemplate;
}

export function renderAgendaReminderMessage(
  template: string,
  params: {
    patientName: string;
    dateBR: string;
    timeHHMM: string;
    dentistName: string;
    clinicName: string;
  }
): string {
  return formatWhatsAppReminderMessage(template, params);
}

export function getAutoReminderStatusSummary(
  botConfig?: Partial<WhatsAppBotConfig> | null
): AutoReminderStatusSummary {
  const merged = mergeWhatsAppBotConfig(botConfig);
  const remindersEnabled = Boolean(merged.reminders?.enabled);
  const botEnabled = Boolean(merged.enabled);
  const hoursBefore = merged.reminders?.hoursBefore || 24;
  const providerLabel =
    merged.provider === 'meta' ? 'Meta Cloud API' : 'Evolution API (QR Code)';

  if (remindersEnabled && botEnabled) {
    return {
      remindersEnabled,
      botEnabled,
      hoursBefore,
      providerLabel,
      badgeText: `Ativo · ${hoursBefore}h antes`,
      description: `Disparo automático via ${providerLabel}. Respostas dos pacientes ("Sim", remarcar ou cancelar) atualizam a Agenda automaticamente.`,
    };
  }

  if (remindersEnabled && !botEnabled) {
    return {
      remindersEnabled,
      botEnabled,
      hoursBefore,
      providerLabel,
      badgeText: `Lembretes ${hoursBefore}h · Atendente pausado`,
      description: `O envio automático (${providerLabel}) está ativado, mas o atendimento IA está pausado para responder confirmações automaticamente.`,
    };
  }

  return {
    remindersEnabled,
    botEnabled,
    hoursBefore,
    providerLabel,
    badgeText: 'Pausado',
    description:
      'Ative na IA Atendente para disparar confirmações automáticas no WhatsApp e atualizar o status das consultas sozinho.',
  };
}

export function mergeReminderTemplateUpdate(
  currentBotConfig: Partial<WhatsAppBotConfig> | null | undefined,
  nextTemplate: string,
  nowIso: string = new Date().toISOString()
): WhatsAppBotConfig {
  const merged = mergeWhatsAppBotConfig(currentBotConfig);
  const cleanTemplate =
    nextTemplate.trim() || DEFAULT_WHATSAPP_REMINDERS_CONFIG.messageTemplate;

  return {
    ...merged,
    reminders: {
      ...(merged.reminders || DEFAULT_WHATSAPP_REMINDERS_CONFIG),
      messageTemplate: cleanTemplate,
    },
    updatedAt: nowIso,
  };
}

export function getManualDispatchButtonLabel(
  channel: NotificationSettings['type']
): string {
  if (channel === 'email') return 'Enviar E-mails (Gmail)';
  if (channel === 'all') return 'Enviar WhatsApp + E-mail';
  return 'Enviar WhatsApp (Manual)';
}

export function channelUsesEmail(
  channel: NotificationSettings['type']
): boolean {
  return channel === 'email' || channel === 'all';
}

export function insertReminderVariable(
  currentText: string,
  variable: string,
  selectionStart?: number | null,
  selectionEnd?: number | null
): string {
  if (
    typeof selectionStart === 'number' &&
    typeof selectionEnd === 'number' &&
    selectionStart >= 0 &&
    selectionEnd >= selectionStart &&
    selectionEnd <= currentText.length
  ) {
    return (
      currentText.slice(0, selectionStart) +
      variable +
      currentText.slice(selectionEnd)
    );
  }

  const trimmedEnd = currentText.trimEnd();
  if (!trimmedEnd) return variable;
  const separator = /\s$/.test(currentText) ? '' : ' ';
  return `${currentText}${separator}${variable}`;
}
