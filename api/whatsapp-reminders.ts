import * as crypto from 'node:crypto';
import type {
  Appointment,
  Dentist,
  MarketingContactLog,
  Patient,
  WhatsAppBotConfig,
  WhatsAppConversation,
  WhatsAppConversationMessage,
  WhatsAppProviderType,
} from '../src/types.js';
import {
  formatDateBR,
  formatWhatsAppReminderMessage,
  getAppointmentsEligibleForReminder,
  getSaoPauloNowParts,
  mergeWhatsAppBotConfig,
  normalizeDigitsPhone,
  selectAutomationCandidates,
} from '../src/utils/whatsappScheduling.js';
import {
  fsAddDoc,
  fsGetDoc,
  fsListCollection,
  fsPatchDoc,
  fsQueryByField,
  fsSetDoc,
  isFirestoreAdminConfigured,
} from './_lib/firestoreRest.js';
import {
  sendWhatsAppReminderMessage,
  sendWhatsAppReply,
} from './_lib/whatsappProvider.js';
import { sanitizeEnvValue } from './_lib/envKeys.js';
import { verifyFirebaseIdToken } from './_lib/verifyFirebaseAuth.js';
import { resolveWhatsAppCredentials } from './_lib/marketingSecrets.js';
import { handleSendReminderPost } from './_lib/sendReminder.js';

export const maxDuration = 60;

const ALLOWED_PROVIDERS: readonly WhatsAppProviderType[] = [
  'evolution',
  'meta',
  'zapi',
];

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isValidCronRequest(
  request: Request,
  url: URL,
  dentistSecret?: string
): boolean {
  const bearer = (request.headers.get('authorization') || '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  const headerSecret = (request.headers.get('x-cron-secret') || '').trim();
  const querySecret = (url.searchParams.get('secret') || '').trim();
  const supplied = [bearer, headerSecret, querySecret].filter(Boolean);
  if (supplied.length === 0) return false;

  const expectedSecrets = [
    sanitizeEnvValue(process.env.CRON_SECRET),
    sanitizeEnvValue(process.env.WHATSAPP_CRON_SECRET),
    sanitizeEnvValue(process.env.WHATSAPP_WEBHOOK_SECRET),
    (dentistSecret || '').trim(),
  ].filter(Boolean);

  for (const candidate of supplied) {
    for (const expected of expectedSecrets) {
      if (safeTimingEqual(candidate, expected)) {
        return true;
      }
    }
  }
  return false;
}

interface ReminderDispatchItem {
  appointmentId: string;
  patientName: string;
  status: 'sent' | 'skipped' | 'error';
  detail?: string;
}

async function processDentistReminders(
  dentistId: string,
  userDoc: Record<string, any>,
  forceRun = false
): Promise<{
  sentCount: number;
  skippedCount: number;
  errorCount: number;
  details: ReminderDispatchItem[];
}> {
  const botConfig: WhatsAppBotConfig = mergeWhatsAppBotConfig(
    userDoc?.whatsappBotConfig
  );
  const remindersCfg = botConfig.reminders;
  if (!forceRun && (!remindersCfg || !remindersCfg.enabled)) {
    return { sentCount: 0, skippedCount: 0, errorCount: 0, details: [] };
  }

  const [patients, appointments, dentists] = await Promise.all([
    fsQueryByField<Patient>('patients', 'dentistId', dentistId),
    fsQueryByField<Appointment>('appointments', 'dentistId', dentistId),
    fsQueryByField<Dentist>('dentists', 'dentistId', dentistId),
  ]);

  const now = new Date();
  const eligible = getAppointmentsEligibleForReminder(
    appointments,
    remindersCfg?.hoursBefore || 24,
    now
  );

  const clinicName =
    String(userDoc?.clinicName || '').trim() || 'Clínica Odontológica';
  const defaultDentistName =
    String(userDoc?.name || '').trim() || 'seu dentista';
  const resolvedCreds = await resolveWhatsAppCredentials(
    dentistId,
    botConfig.webhookSecret
  );
  const configuredProvider: WhatsAppProviderType = ALLOWED_PROVIDERS.includes(
    botConfig.provider
  )
    ? botConfig.provider
    : 'evolution';
  const isProviderReady = (p: WhatsAppProviderType) =>
    p === 'meta'
      ? resolvedCreds.meta.ready
      : p === 'zapi'
        ? resolvedCreds.zapi.ready
        : resolvedCreds.evolution.ready;
  const provider: WhatsAppProviderType = isProviderReady(configuredProvider)
    ? configuredProvider
    : resolvedCreds.meta.ready
      ? 'meta'
      : resolvedCreds.evolution.ready
        ? 'evolution'
        : resolvedCreds.zapi.ready
          ? 'zapi'
          : configuredProvider;

  let sentCount = 0;
  let skippedCount = 0;
  let errorCount = 0;
  const details: ReminderDispatchItem[] = [];

  for (const appt of eligible) {
    const patient = patients.find((p) => p.id === appt.patientId);
    const phoneDigits = normalizeDigitsPhone(patient?.phone);
    const patientName =
      patient?.name || appt.patientName || 'Paciente';

    if (!phoneDigits || phoneDigits.length < 8) {
      skippedCount++;
      details.push({
        appointmentId: appt.id,
        patientName,
        status: 'skipped',
        detail: 'Paciente sem telefone cadastrado.',
      });
      continue;
    }

    const responsibleDentist = dentists.find(
      (d) => d.id === appt.responsibleDentistId
    );
    const dentistName = responsibleDentist?.name || defaultDentistName;

    const sp = getSaoPauloNowParts(new Date(appt.date));
    const dateBR = formatDateBR(sp.dateStr);
    const timeHHMM = `${String(Math.floor(sp.minutesOfDay / 60)).padStart(
      2,
      '0'
    )}:${String(sp.minutesOfDay % 60).padStart(2, '0')}`;

    const messageText = formatWhatsAppReminderMessage(
      remindersCfg?.messageTemplate || '',
      {
        patientName,
        dateBR,
        timeHHMM,
        dentistName,
        clinicName,
      }
    );

    const sendRes = await sendWhatsAppReminderMessage(
      provider,
      phoneDigits,
      messageText,
      provider === 'meta' && remindersCfg?.metaTemplateName
        ? {
            name: remindersCfg.metaTemplateName,
            language: remindersCfg.metaTemplateLanguage || 'pt_BR',
            bodyParams: [patientName, dateBR, timeHHMM],
          }
        : undefined,
      resolvedCreds
    );

    if (!sendRes.ok) {
      errorCount++;
      details.push({
        appointmentId: appt.id,
        patientName,
        status: 'error',
        detail: sendRes.error || 'Falha ao enviar via provedor WhatsApp.',
      });
      continue;
    }

    const sentIso = new Date().toISOString();
    await fsPatchDoc('appointments', appt.id, {
      confirmationStatus: 'reminded',
      reminderSentAt: sentIso,
    });

    // Save reminder into conversation history so the AI knows which appointment
    // the patient is confirming if they reply "Sim" / "Confirmado"
    const normalizedConvPhone =
      phoneDigits.length === 10 || phoneDigits.length === 11
        ? `55${phoneDigits}`
        : phoneDigits;
    const convId = `${dentistId}_${normalizedConvPhone}`;
    const existingConv = await fsGetDoc<WhatsAppConversation>(
      'whatsapp_conversations',
      convId
    ).catch(() => null);
    const existingMessages = Array.isArray(existingConv?.messages)
      ? existingConv.messages
      : [];

    const reminderMsg: WhatsAppConversationMessage = {
      id: `msg_rem_${Date.now()}_${appt.id.slice(-4)}`,
      role: 'assistant',
      text: messageText,
      timestamp: sentIso,
      toolUsed: 'auto_reminder_24h',
    };

    await fsSetDoc('whatsapp_conversations', convId, {
      dentistId,
      phone: normalizedConvPhone,
      patientId: patient?.id || appt.patientId || '',
      patientName,
      status:
        existingConv?.status === 'human_handoff'
          ? 'human_handoff'
          : 'ai_active',
      lastAppointmentId: appt.id,
      lastMessageText: messageText,
      lastMessageAt: sentIso,
      messages: [...existingMessages, reminderMsg].slice(-40),
      updatedAt: sentIso,
    }).catch((err) => {
      console.warn('Falha ao registrar lembrete no histórico de conversa:', err);
    });

    sentCount++;
    details.push({
      appointmentId: appt.id,
      patientName,
      status: 'sent',
      detail: `${dateBR} às ${timeHHMM}`,
    });
  }

  return { sentCount, skippedCount, errorCount, details };
}

function buildAutomationMessage(
  rule: 'birthdays' | 'preventive' | 'postop' | 'cancelled',
  patientName: string,
  clinicName: string,
  dentistName: string
): string {
  const firstName = patientName.trim().split(/\s+/)[0] || patientName;
  if (rule === 'birthdays') {
    return `Olá, ${firstName}! Toda a equipe da ${clinicName} deseja um feliz aniversário com muita saúde e alegrias. Seguimos à disposição quando precisar cuidar do seu sorriso!`;
  }
  if (rule === 'postop') {
    return `Olá, ${firstName}! Aqui é da ${clinicName} (${dentistName}). Passando para saber como você está se sentindo após seu atendimento de ontem. Qualquer dúvida ou desconforto, é só responder por aqui.`;
  }
  if (rule === 'cancelled') {
    return `Olá, ${firstName}! Notamos que sua última consulta na ${clinicName} precisou ser desmarcada. Caso deseje remarcar para um novo dia e horário com ${dentistName}, me avise por aqui que já verifico a agenda.`;
  }
  return `Olá, ${firstName}! Já faz algum tempo desde sua última revisão preventiva na ${clinicName}. Manter o acompanhamento em dia ajuda na saúde bucal com tranquilidade. Gostaria que eu verificasse nossos próximos horários?`;
}

async function processDentistAutomations(
  dentistId: string,
  userDoc: Record<string, any>,
  forceRun = false
): Promise<{ sentCount: number; skippedCount: number; errorCount: number }> {
  const botConfig = mergeWhatsAppBotConfig(userDoc?.whatsappBotConfig);
  const auto = botConfig.automations;
  if (!auto) return { sentCount: 0, skippedCount: 0, errorCount: 0 };

  const anyRuleEnabled =
    auto.birthdaysEnabled ||
    auto.preventiveEnabled ||
    auto.postOpEnabled ||
    auto.rescheduleEnabled;

  if (!anyRuleEnabled || (!forceRun && auto.approvalMode !== 'auto_send')) {
    return { sentCount: 0, skippedCount: 0, errorCount: 0 };
  }

  const now = new Date();
  const spNow = getSaoPauloNowParts(now);
  if (!forceRun && auto.lastRunDate === spNow.dateStr) {
    return { sentCount: 0, skippedCount: 0, errorCount: 0 };
  }

  const [patients, appointments, recentLogs] = await Promise.all([
    fsQueryByField<Patient>('patients', 'dentistId', dentistId),
    fsQueryByField<Appointment>('appointments', 'dentistId', dentistId),
    fsQueryByField<MarketingContactLog>('marketingLogs', 'dentistId', dentistId),
  ]);

  const cooldownMs = 15 * 24 * 60 * 60 * 1000;
  const nowMs = now.getTime();
  const recentPatientIds = new Set<string>();
  for (const log of recentLogs) {
    const ms = new Date(log.sentAt).getTime();
    if (Number.isFinite(ms) && nowMs - ms <= cooldownMs && log.patientId) {
      recentPatientIds.add(log.patientId);
    }
  }

  const rules: ('birthdays' | 'postop' | 'cancelled' | 'preventive')[] = [];
  if (auto.birthdaysEnabled) rules.push('birthdays');
  if (auto.postOpEnabled) rules.push('postop');
  if (auto.rescheduleEnabled) rules.push('cancelled');
  if (auto.preventiveEnabled) rules.push('preventive');

  const candidates: ReturnType<typeof selectAutomationCandidates> = [];
  const pickedIds = new Set<string>(recentPatientIds);

  for (const rule of rules) {
    const list = selectAutomationCandidates({
      rule,
      patients,
      appointments,
      preventiveMonths: auto.preventiveMonths,
      recentlyContactedPatientIds: pickedIds,
      now,
    });
    for (const c of list) {
      if (pickedIds.has(c.patient.id)) continue;
      pickedIds.add(c.patient.id);
      candidates.push(c);
      if (candidates.length >= 15) break;
    }
    if (candidates.length >= 15) break;
  }

  if (candidates.length === 0) {
    return { sentCount: 0, skippedCount: 0, errorCount: 0 };
  }

  const clinicName =
    String(userDoc?.clinicName || '').trim() || 'Clínica Odontológica';
  const dentistName = String(userDoc?.name || '').trim() || 'nossa equipe';
  const provider: WhatsAppProviderType = ALLOWED_PROVIDERS.includes(
    botConfig.provider
  )
    ? botConfig.provider
    : 'evolution';
  const resolvedCreds = await resolveWhatsAppCredentials(
    dentistId,
    botConfig.webhookSecret
  );

  let sentCount = 0;
  let errorCount = 0;

  for (const candidate of candidates) {
    const msg = buildAutomationMessage(
      candidate.rule,
      candidate.patient.name,
      clinicName,
      dentistName
    );
    const res = await sendWhatsAppReply(
      provider,
      candidate.phoneDigits,
      msg,
      resolvedCreds
    );
    if (!res.ok) {
      errorCount++;
      continue;
    }
    sentCount++;
    await fsAddDoc('marketingLogs', {
      dentistId,
      patientId: candidate.patient.id,
      patientName: candidate.patient.name,
      templateName: `Automação · ${candidate.contextLabel}`,
      category:
        candidate.rule === 'postop'
          ? 'postop'
          : candidate.rule === 'birthdays'
            ? 'birthdays'
            : candidate.rule === 'cancelled'
              ? 'reschedule'
              : 'preventive',
      channel: 'whatsapp',
      origin: 'automation',
      messagePreview: msg.slice(0, 140),
      sentAt: new Date().toISOString(),
    }).catch(() => {});
  }

  await fsPatchDoc('users', dentistId, {
    whatsappBotConfig: {
      ...(userDoc?.whatsappBotConfig || {}),
      automations: {
        ...auto,
        lastRunDate: spNow.dateStr,
      },
    },
  }).catch(() => {});

  return { sentCount, skippedCount: 0, errorCount };
}

async function handleReminderExecution(request: Request) {
  const url = new URL(request.url);
  const body =
    request.method === 'POST'
      ? await request.json().catch(() => ({}))
      : {};

  // 1. Live Connection Test (authenticated dentist only)
  if (request.method === 'POST' && body?.action === 'test') {
    const authCheck = await verifyFirebaseIdToken(
      request.headers.get('authorization')
    );
    if (!authCheck.ok) {
      return jsonResponse({ error: authCheck.message }, authCheck.status);
    }

    const phoneDigits = normalizeDigitsPhone(String(body?.phone || ''));
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      return jsonResponse(
        {
          error:
            'Informe um número válido com DDD (ex: 11999887766) para enviar o teste.',
        },
        400
      );
    }

    const resolvedCreds = await resolveWhatsAppCredentials(authCheck.uid);
    const requestedProvider = String(body?.provider || 'evolution').trim() as WhatsAppProviderType;
    const baseProvider: WhatsAppProviderType = ALLOWED_PROVIDERS.includes(
      requestedProvider
    )
      ? requestedProvider
      : 'evolution';
    const isReady = (p: WhatsAppProviderType) =>
      p === 'meta'
        ? resolvedCreds.meta.ready
        : p === 'zapi'
          ? resolvedCreds.zapi.ready
          : resolvedCreds.evolution.ready;
    const provider: WhatsAppProviderType = isReady(baseProvider)
      ? baseProvider
      : resolvedCreds.meta.ready
        ? 'meta'
        : resolvedCreds.evolution.ready
          ? 'evolution'
          : resolvedCreds.zapi.ready
            ? 'zapi'
            : baseProvider;

    const clinicName = String(body?.clinicName || 'OdontoAdmin').trim().slice(0, 80);
    const providerLabel =
      provider === 'meta'
        ? 'Meta Cloud API'
        : provider === 'zapi'
          ? 'Z-API'
          : 'Evolution API';
    const testMessage = `✅ Teste de conexão realizado com sucesso! A Atendente IA da ${clinicName} está conectada via ${providerLabel} e pronta para atender e confirmar consultas.`;

    let sendRes: { ok: boolean; error?: string };
    if (provider === 'meta') {
      // Meta Cloud API requires an approved template (like built-in hello_world) to initiate
      // a conversation outside the 24h customer-service window.
      const targetPhone =
        phoneDigits.length === 10 || phoneDigits.length === 11
          ? `55${phoneDigits}`
          : phoneDigits;
      const tplRes = await fetch(
        `https://graph.facebook.com/v22.0/${encodeURIComponent(
          resolvedCreds.meta.phoneNumberId
        )}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resolvedCreds.meta.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: targetPhone,
            type: 'template',
            template: {
              name: 'hello_world',
              language: { code: 'en_US' },
            },
          }),
        }
      );

      if (tplRes.ok) {
        sendRes = { ok: true };
      } else {
        const errText = await tplRes.text().catch(() => '');
        if (errText.includes('131030')) {
          sendRes = {
            ok: false,
            error:
              'Número ainda não autorizado na lista de teste da Meta. No painel da Meta (WhatsApp → Etapa 1. Experimente → Destinatário), adicione esse celular na lista de teste e tente novamente.',
          };
        } else if (errText.includes('132001')) {
          // Template hello_world not present on custom WABA — fall back to free-form text
          sendRes = await sendWhatsAppReply(
            provider,
            phoneDigits,
            testMessage,
            resolvedCreds
          );
        } else {
          sendRes = {
            ok: false,
            error: `Meta Cloud API HTTP ${tplRes.status}: ${errText}`,
          };
        }
      }
    } else {
      sendRes = await sendWhatsAppReply(
        provider,
        phoneDigits,
        testMessage,
        resolvedCreds
      );
    }

    if (!sendRes.ok) {
      return jsonResponse(
        {
          ok: false,
          provider,
          error: sendRes.error || 'Falha ao enviar mensagem de teste.',
        },
        502
      );
    }

    return jsonResponse({
      ok: true,
      provider,
      message:
        provider === 'meta'
          ? 'Mensagem de teste (template oficial Meta) enviada! Confira seu WhatsApp.'
          : 'Mensagem de teste entregue com sucesso!',
    });
  }

  // 1b. Manual human reply from the OdontoAdmin Inbox (authenticated dentist only)
  if (request.method === 'POST' && body?.action === 'manual_reply') {
    const authCheck = await verifyFirebaseIdToken(
      request.headers.get('authorization')
    );
    if (!authCheck.ok) {
      return jsonResponse({ error: authCheck.message }, authCheck.status);
    }

    if (!isFirestoreAdminConfigured()) {
      return jsonResponse(
        {
          error:
            'Firestore Admin não configurado. Adicione FIREBASE_SERVICE_ACCOUNT_JSON nas variáveis de ambiente.',
        },
        503
      );
    }

    const conversationId = String(body?.conversationId || '').trim();
    const replyText = String(body?.text || '').trim();
    if (!conversationId || !replyText) {
      return jsonResponse(
        { error: 'conversationId e text são obrigatórios.' },
        400
      );
    }
    if (replyText.length > 4000) {
      return jsonResponse(
        { error: 'Mensagem muito longa (máximo de 4000 caracteres).' },
        400
      );
    }

    const conv = await fsGetDoc<WhatsAppConversation>(
      'whatsapp_conversations',
      conversationId
    );
    if (!conv || conv.dentistId !== authCheck.uid) {
      return jsonResponse(
        { error: 'Conversa não encontrada para esta clínica.' },
        404
      );
    }

    const userDoc = await fsGetDoc<Record<string, any>>('users', authCheck.uid);
    const botConfig = mergeWhatsAppBotConfig(userDoc?.whatsappBotConfig);
    const resolvedCreds = await resolveWhatsAppCredentials(
      authCheck.uid,
      botConfig.webhookSecret
    );
    const configuredProvider: WhatsAppProviderType = ALLOWED_PROVIDERS.includes(
      botConfig.provider
    )
      ? botConfig.provider
      : 'evolution';
    const isProviderReady = (p: WhatsAppProviderType) =>
      p === 'meta'
        ? resolvedCreds.meta.ready
        : p === 'zapi'
          ? resolvedCreds.zapi.ready
          : resolvedCreds.evolution.ready;
    const provider: WhatsAppProviderType = isProviderReady(configuredProvider)
      ? configuredProvider
      : resolvedCreds.meta.ready
        ? 'meta'
        : resolvedCreds.evolution.ready
          ? 'evolution'
          : resolvedCreds.zapi.ready
            ? 'zapi'
            : configuredProvider;

    let sendRes: { ok: boolean; error?: string };
    if (conv.phone.startsWith('ig_')) {
      const recipientId = conv.phone.slice(3);
      const token =
        resolvedCreds.meta.accessToken ||
        sanitizeEnvValue(process.env.META_PAGE_ACCESS_TOKEN);
      if (!token) {
        sendRes = { ok: false, error: 'Token Meta/Instagram não configurado.' };
      } else {
        try {
          const igRes = await fetch('https://graph.facebook.com/v21.0/me/messages', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              recipient: { id: recipientId },
              message: { text: replyText },
            }),
          });
          sendRes = igRes.ok
            ? { ok: true }
            : { ok: false, error: `Instagram Graph API HTTP ${igRes.status}` };
        } catch (err: any) {
          sendRes = {
            ok: false,
            error: err?.message || 'Erro ao enviar via Instagram Direct.',
          };
        }
      }
    } else {
      sendRes = await sendWhatsAppReply(
        provider,
        conv.phone,
        replyText,
        resolvedCreds
      );
    }

    if (!sendRes.ok) {
      return jsonResponse(
        {
          ok: false,
          error: sendRes.error || 'Falha ao enviar resposta pelo provedor.',
        },
        502
      );
    }

    const nowIso = new Date().toISOString();
    const humanMsg: WhatsAppConversationMessage = {
      id: `msg_${Date.now()}_human`,
      role: 'human',
      text: replyText,
      timestamp: nowIso,
      toolUsed: 'manual_human_reply',
    };
    const existingMessages = Array.isArray(conv.messages) ? conv.messages : [];
    const nextStatus =
      body?.keepAiActive === true ? conv.status || 'ai_active' : 'human_handoff';

    await fsPatchDoc('whatsapp_conversations', conversationId, {
      status: nextStatus,
      ...(nextStatus === 'human_handoff' && !conv.handoffReason
        ? { handoffReason: 'Atendimento assumido pela equipe' }
        : {}),
      lastMessageText: replyText,
      lastMessageAt: nowIso,
      messages: [...existingMessages, humanMsg].slice(-40),
      updatedAt: nowIso,
    });

    return jsonResponse({
      ok: true,
      message: humanMsg,
      status: nextStatus,
    });
  }

  // 2. Reminder Dispatch requires Firestore Admin
  if (!isFirestoreAdminConfigured()) {
    return jsonResponse(
      {
        error:
          'Firestore Admin não configurado. Adicione FIREBASE_SERVICE_ACCOUNT_JSON nas variáveis de ambiente da Vercel.',
      },
      503
    );
  }

  // 2a. Authenticated dentist manual dispatch (strictly scoped to caller's UID)
  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const authCheck = await verifyFirebaseIdToken(authHeader);
    if (authCheck.ok) {
      const dentistId = authCheck.uid;
      const userDoc = await fsGetDoc<Record<string, any>>('users', dentistId);
      if (!userDoc) {
        return jsonResponse(
          { error: 'Perfil do dentista não encontrado no Firestore.' },
          404
        );
      }

      const result = await processDentistReminders(dentistId, userDoc, true);
      const autoRes =
        body?.action === 'run_automations'
          ? await processDentistAutomations(dentistId, userDoc, true)
          : { sentCount: 0, skippedCount: 0, errorCount: 0 };
      return jsonResponse({
        ok: true,
        mode: 'manual',
        processedDentists: 1,
        ...result,
        automationsSentCount: autoRes.sentCount,
      });
    }
  }

  // 2b. Automated Cron dispatch (Vercel Cron or cron-job.org with secret)
  const targetDentistId = (
    url.searchParams.get('dentistId') ||
    (typeof body?.dentistId === 'string' ? body.dentistId : '') ||
    sanitizeEnvValue(process.env.WHATSAPP_DEFAULT_DENTIST_ID)
  ).trim();

  if (targetDentistId) {
    const userDoc = await fsGetDoc<Record<string, any>>(
      'users',
      targetDentistId
    );
    const dentistSecret = String(
      userDoc?.whatsappBotConfig?.webhookSecret || ''
    ).trim();

    if (!isValidCronRequest(request, url, dentistSecret)) {
      return jsonResponse(
        {
          error:
            'Não autorizado. Configure WHATSAPP_CRON_SECRET (ou o segredo do webhook) na requisição.',
        },
        401
      );
    }

    if (!userDoc) {
      return jsonResponse({ error: 'Dentista não encontrado.' }, 404);
    }

    const result = await processDentistReminders(
      targetDentistId,
      userDoc,
      false
    );
    const autoRes = await processDentistAutomations(
      targetDentistId,
      userDoc,
      false
    );
    return jsonResponse({
      ok: true,
      mode: 'cron_single',
      processedDentists: 1,
      ...result,
      automationsSentCount: autoRes.sentCount,
    });
  }

  // Global Cron across all dentists with reminders enabled
  if (!isValidCronRequest(request, url)) {
    return jsonResponse(
      {
        error:
          'Não autorizado. Defina CRON_SECRET ou WHATSAPP_CRON_SECRET na Vercel para acionar o cron global.',
      },
      401
    );
  }

  const users = await fsListCollection<Record<string, any>>('users', 200);
  let processedDentists = 0;
  let totalSent = 0;
  let totalSkipped = 0;
  let totalErrors = 0;
  const allDetails: ReminderDispatchItem[] = [];

  for (const userDoc of users) {
    const remEnabled = Boolean(userDoc?.whatsappBotConfig?.reminders?.enabled);
    const autoCfg = userDoc?.whatsappBotConfig?.automations;
    const autoEnabled =
      autoCfg?.approvalMode === 'auto_send' &&
      Boolean(
        autoCfg?.birthdaysEnabled ||
          autoCfg?.preventiveEnabled ||
          autoCfg?.postOpEnabled ||
          autoCfg?.rescheduleEnabled
      );

    if (!remEnabled && !autoEnabled) continue;
    processedDentists++;
    if (remEnabled) {
      const res = await processDentistReminders(userDoc.id, userDoc, false);
      totalSent += res.sentCount;
      totalSkipped += res.skippedCount;
      totalErrors += res.errorCount;
      allDetails.push(...res.details);
    }
    if (autoEnabled) {
      const autoRes = await processDentistAutomations(userDoc.id, userDoc, false);
      totalSent += autoRes.sentCount;
      totalErrors += autoRes.errorCount;
    }
  }

  return jsonResponse({
    ok: true,
    mode: 'cron_global',
    processedDentists,
    sentCount: totalSent,
    skippedCount: totalSkipped,
    errorCount: totalErrors,
    details: allDetails,
  });
}

export async function GET(request: Request) {
  try {
    return await handleReminderExecution(request);
  } catch (error: any) {
    console.error('Erro em GET /api/whatsapp-reminders:', error);
    return jsonResponse(
      { error: error?.message || 'Erro interno ao processar lembretes.' },
      500
    );
  }
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (
    url.searchParams.get('route') === 'send-reminder' ||
    url.pathname.endsWith('/send-reminder')
  ) {
    return await handleSendReminderPost(request);
  }

  try {
    return await handleReminderExecution(request);
  } catch (error: any) {
    console.error('Erro em POST /api/whatsapp-reminders:', error);
    return jsonResponse(
      { error: error?.message || 'Erro interno ao processar lembretes.' },
      500
    );
  }
}
