import test from 'node:test';
import assert from 'node:assert/strict';
import {
  channelUsesEmail,
  getAutoReminderStatusSummary,
  getManualDispatchButtonLabel,
  insertReminderVariable,
  LEGACY_AGENDA_DEFAULT_TEMPLATE,
  mergeReminderTemplateUpdate,
  renderAgendaReminderMessage,
  resolveUnifiedReminderTemplate,
} from './agendaRemindersUtils';
import {
  DEFAULT_WHATSAPP_BOT_CONFIG,
  DEFAULT_WHATSAPP_REMINDERS_CONFIG,
} from './whatsappScheduling';

test('resolveUnifiedReminderTemplate prefers custom bot template over legacy Agenda default', () => {
  const result = resolveUnifiedReminderTemplate(
    {
      reminders: {
        ...DEFAULT_WHATSAPP_REMINDERS_CONFIG,
        messageTemplate: 'Oi {paciente}, te esperamos na {clinica} às {hora}!',
      },
      updatedAt: '2026-05-10T10:00:00.000Z',
    },
    {
      messageTemplate: LEGACY_AGENDA_DEFAULT_TEMPLATE,
      updatedAt: '2026-05-12T10:00:00.000Z',
    }
  );

  assert.equal(result, 'Oi {paciente}, te esperamos na {clinica} às {hora}!');
});

test('resolveUnifiedReminderTemplate picks the most recently updated custom template', () => {
  const agendaNewer = resolveUnifiedReminderTemplate(
    {
      reminders: {
        ...DEFAULT_WHATSAPP_REMINDERS_CONFIG,
        messageTemplate: 'Template antigo do bot {paciente}',
      },
      updatedAt: '2026-05-10T10:00:00.000Z',
    },
    {
      messageTemplate: 'Template mais novo da Agenda {paciente}',
      updatedAt: '2026-05-11T10:00:00.000Z',
    }
  );

  assert.equal(agendaNewer, 'Template mais novo da Agenda {paciente}');

  const botNewer = resolveUnifiedReminderTemplate(
    {
      reminders: {
        ...DEFAULT_WHATSAPP_REMINDERS_CONFIG,
        messageTemplate: 'Template mais novo do bot {paciente}',
      },
      updatedAt: '2026-05-12T10:00:00.000Z',
    },
    {
      messageTemplate: 'Template antigo da Agenda {paciente}',
      updatedAt: '2026-05-11T10:00:00.000Z',
    }
  );

  assert.equal(botNewer, 'Template mais novo do bot {paciente}');
});

test('resolveUnifiedReminderTemplate falls back to unified default when both are empty', () => {
  assert.equal(
    resolveUnifiedReminderTemplate(null, null),
    DEFAULT_WHATSAPP_REMINDERS_CONFIG.messageTemplate
  );
});

test('renderAgendaReminderMessage replaces all variables including clinica', () => {
  const rendered = renderAgendaReminderMessage(
    'Olá {paciente}, sua consulta na {clinica} é dia {data} às {hora} com {dentista}.',
    {
      patientName: 'Mariana Oliveira',
      dateBR: '07/12/2026',
      timeHHMM: '09:30',
      dentistName: 'Dra. Camila',
      clinicName: 'Clínica OdontoVida',
    }
  );

  assert.equal(
    rendered,
    'Olá Mariana Oliveira, sua consulta na Clínica OdontoVida é dia 07/12/2026 às 09:30 com Dra. Camila.'
  );
});

test('getAutoReminderStatusSummary classifies active, partial, and paused states accurately', () => {
  const active = getAutoReminderStatusSummary({
    enabled: true,
    provider: 'evolution',
    reminders: { ...DEFAULT_WHATSAPP_REMINDERS_CONFIG, enabled: true, hoursBefore: 24 },
  });
  assert.equal(active.remindersEnabled, true);
  assert.equal(active.botEnabled, true);
  assert.equal(active.badgeText, 'Ativo · 24h antes');
  assert.equal(active.providerLabel, 'Evolution API (QR Code)');

  const partial = getAutoReminderStatusSummary({
    enabled: false,
    provider: 'meta',
    reminders: { ...DEFAULT_WHATSAPP_REMINDERS_CONFIG, enabled: true, hoursBefore: 48 },
  });
  assert.equal(partial.remindersEnabled, true);
  assert.equal(partial.botEnabled, false);
  assert.equal(partial.badgeText, 'Lembretes 48h · Atendente pausado');
  assert.equal(partial.providerLabel, 'Meta Cloud API');

  const paused = getAutoReminderStatusSummary({
    enabled: true,
    provider: 'evolution',
    reminders: { ...DEFAULT_WHATSAPP_REMINDERS_CONFIG, enabled: false, hoursBefore: 12 },
  });
  assert.equal(paused.remindersEnabled, false);
  assert.equal(paused.badgeText, 'Pausado');
});

test('mergeReminderTemplateUpdate updates template without clobbering existing bot settings', () => {
  const original = {
    ...DEFAULT_WHATSAPP_BOT_CONFIG,
    enabled: true,
    provider: 'meta' as const,
    reminders: {
      ...DEFAULT_WHATSAPP_REMINDERS_CONFIG,
      enabled: true,
      hoursBefore: 48,
      metaTemplateName: 'lembrete_24h',
    },
  };

  const updated = mergeReminderTemplateUpdate(
    original,
    'Novo texto {paciente} em {data} às {hora}',
    '2026-12-07T12:00:00.000Z'
  );

  assert.equal(updated.enabled, true);
  assert.equal(updated.provider, 'meta');
  assert.equal(updated.reminders?.hoursBefore, 48);
  assert.equal(updated.reminders?.metaTemplateName, 'lembrete_24h');
  assert.equal(
    updated.reminders?.messageTemplate,
    'Novo texto {paciente} em {data} às {hora}'
  );
  assert.equal(updated.updatedAt, '2026-12-07T12:00:00.000Z');
});

test('channel helpers return expected labels and email flags', () => {
  assert.equal(getManualDispatchButtonLabel('whatsapp'), 'Enviar WhatsApp (Manual)');
  assert.equal(getManualDispatchButtonLabel('email'), 'Enviar E-mails (Gmail)');
  assert.equal(getManualDispatchButtonLabel('all'), 'Enviar WhatsApp + E-mail');

  assert.equal(channelUsesEmail('whatsapp'), false);
  assert.equal(channelUsesEmail('email'), true);
  assert.equal(channelUsesEmail('all'), true);
});

test('insertReminderVariable inserts at cursor selection or appends cleanly', () => {
  assert.equal(
    insertReminderVariable('Olá , tudo bem?', '{paciente}', 4, 4),
    'Olá {paciente}, tudo bem?'
  );
  assert.equal(
    insertReminderVariable('Olá', '{paciente}'),
    'Olá {paciente}'
  );
  assert.equal(
    insertReminderVariable('', '{clinica}'),
    '{clinica}'
  );
});
