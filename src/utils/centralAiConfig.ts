/**
 * Configuração CENTRAL da IA: fonte única dos dados da clínica para
 * WhatsApp, Atendente IA e lembretes. A tela do WhatsApp e o perfil da
 * clínica leem daqui em vez de redigitar horário, duração e textos.
 */
import type { WhatsAppBotConfig } from '../types.js';
import { DEFAULT_WHATSAPP_BOT_CONFIG } from './whatsappScheduling.js';
import type { ClinicProfile } from '../hooks/useClinicProfile.js';

export interface CentralAiConfig {
  clinicName: string;
  dentistName: string;
  timezone: string;
  clinicInfo: string;
  welcomeMessage: string;
  appointmentDurationMinutes: number;
  slotIntervalMinutes: number;
  advanceBookingDays: number;
  workingHours: WhatsAppBotConfig['workingHours'];
  bookingMode: WhatsAppBotConfig['bookingMode'];
  /** Grátis do servidor (cascata gratuita) ou chave própria do dentista. */
  whatsappAiMode: 'free_server' | 'custom_key';
  thinkingLevel: 'auto' | 'lite' | 'balanced' | 'pro';
}

export function buildCentralAiConfig(params: {
  clinicProfile?: Partial<ClinicProfile> | null;
  whatsAppConfig?: Partial<WhatsAppBotConfig> | null;
  whatsappAiMode?: CentralAiConfig['whatsappAiMode'];
  thinkingLevel?: CentralAiConfig['thinkingLevel'];
}): CentralAiConfig {
  const profile = params.clinicProfile || {};
  const whats = (params.whatsAppConfig || {}) as Partial<WhatsAppBotConfig>;
  const clinicName = (profile.clinicName || '').trim();
  const dentistName = (profile.dentistName || '').trim();
  const address = [profile.address, profile.city].filter(Boolean).join(' - ').trim();

  const defaultClinicInfo = [
    clinicName ? `${clinicName} — atendimento odontológico completo mediante avaliação clínica.` : '',
    address ? `Endereço: ${address}.` : '',
    profile.phone ? `Telefone: ${profile.phone}.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    clinicName,
    dentistName,
    timezone: whats.timezone || DEFAULT_WHATSAPP_BOT_CONFIG.timezone,
    // Texto salvo no WhatsApp vence; vazio ou ainda no padrão antigo cai para o perfil da clínica.
    clinicInfo:
      (whats.clinicInfo || '').trim() &&
      (whats.clinicInfo || '').trim() !== DEFAULT_WHATSAPP_BOT_CONFIG.clinicInfo.trim()
        ? (whats.clinicInfo || '').trim()
        : defaultClinicInfo || (whats.clinicInfo || '').trim() || DEFAULT_WHATSAPP_BOT_CONFIG.clinicInfo,
    welcomeMessage: (whats.welcomeMessage || '').trim() || DEFAULT_WHATSAPP_BOT_CONFIG.welcomeMessage,
    appointmentDurationMinutes:
      whats.appointmentDurationMinutes || DEFAULT_WHATSAPP_BOT_CONFIG.appointmentDurationMinutes,
    slotIntervalMinutes: whats.slotIntervalMinutes || DEFAULT_WHATSAPP_BOT_CONFIG.slotIntervalMinutes,
    advanceBookingDays: whats.advanceBookingDays || DEFAULT_WHATSAPP_BOT_CONFIG.advanceBookingDays,
    workingHours: whats.workingHours || DEFAULT_WHATSAPP_BOT_CONFIG.workingHours,
    bookingMode: whats.bookingMode || DEFAULT_WHATSAPP_BOT_CONFIG.bookingMode,
    whatsappAiMode: params.whatsappAiMode || 'free_server',
    thinkingLevel: params.thinkingLevel || 'auto',
  };
}

/** Aplica a config central sobre a config do bot sem apagar segredos nem provedor. */
export function applyCentralAiConfigToWhatsApp(
  botConfig: WhatsAppBotConfig,
  central: CentralAiConfig
): WhatsAppBotConfig {
  return {
    ...botConfig,
    timezone: central.timezone,
    clinicInfo: central.clinicInfo,
    welcomeMessage: central.welcomeMessage,
    appointmentDurationMinutes: central.appointmentDurationMinutes,
    slotIntervalMinutes: central.slotIntervalMinutes,
    advanceBookingDays: central.advanceBookingDays,
    workingHours: central.workingHours,
    bookingMode: central.bookingMode,
  };
}
