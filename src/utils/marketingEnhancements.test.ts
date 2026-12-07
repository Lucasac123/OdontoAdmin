import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPatientMarketingInsights,
  buildTrackableWhatsAppUrl,
  computeMarketingFunnelByOrigin,
  computeMarketingMetrics,
  computeMarketingOpportunities,
  extractTrackingOriginFromText,
} from './marketingAnalytics';
import {
  brandKitToCustomStyle,
  createProjectFromPreset,
  parseStudioProjectFromAI,
  sanitizeStudioBrandKit,
  STUDIO_PRESET_TEMPLATES,
} from './marketingStudioUtils';
import { mergeWhatsAppBotConfig, selectAutomationCandidates } from './whatsappScheduling';
import type { Appointment, CRMDeal, MarketingContactLog, Patient, WhatsAppConversation } from '../types';

test('sanitizeStudioBrandKit preserves fontPairing, surfaceStyle, photoDirection, and verbalIdentity', () => {
  const sanitized = sanitizeStudioBrandKit({
    enabled: true,
    palette: {
      primary: '#1E40AF',
      secondary: '#DBEAFE',
      background: '#F8FAFC',
      text: '#0F172A',
      isDark: false,
    },
    fontPairing: 'boutique-classica',
    surfaceStyle: 'framed',
    photoDirection: 'Luz natural suave de clínica, lente 50mm',
    verbalIdentity: {
      instagramHandle: '@clinica.sorriso',
      neighborhoodCity: 'Jardins · São Paulo',
      signature: 'Odontologia humanizada',
      differentials: 'Escaneamento 3D',
      avoidWords: 'barato, promoção',
    },
  });

  assert.equal(sanitized.fontPairing, 'boutique-classica');
  assert.equal(sanitized.surfaceStyle, 'framed');
  assert.equal(sanitized.photoDirection, 'Luz natural suave de clínica, lente 50mm');
  assert.equal(sanitized.verbalIdentity?.instagramHandle, '@clinica.sorriso');

  const style = brandKitToCustomStyle(sanitized, 'Clínica Sorriso');
  assert.equal(style.fontPairing, 'boutique-classica');
  assert.equal(style.surfaceStyle, 'framed');
});

test('parseStudioProjectFromAI sanitizes rich dental blocks, alignment, fontScale, and focal points', () => {
  const base = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  const rawAi = JSON.stringify({
    title: 'Mitos sobre clareamento',
    format: 'carousel',
    theme: 'editorial-warm',
    scenes: [
      {
        title: 'Mito ou Verdade?',
        subtitle: '',
        caption: 'Saiba antes de decidir',
        durationSec: 4,
        layout: 'myth-truth',
        textAlign: 'center',
        fontScale: 1.15,
        mediaFocusX: 30,
        mediaFocusY: 70,
        mediaZoom: 1.25,
        blockData: {
          myth: 'Pasta com carvão clareia sem riscos.',
          truth: 'Pode causar desgaste abrasivo do esmalte.',
        },
      },
      {
        title: 'Próximo passo',
        subtitle: 'Agende sua avaliação.',
        caption: 'Atendimento ético',
        durationSec: 4,
        layout: 'checklist',
        blockData: {
          checklistItems: ['Avaliação clínica', 'Profilaxia', 'Plano seguro'],
        },
      },
    ],
  });

  const { project } = parseStudioProjectFromAI(rawAi, base, []);
  assert.equal(project.scenes.length, 2);
  assert.equal(project.scenes[0].layout, 'myth-truth');
  assert.equal(project.scenes[0].textAlign, 'center');
  assert.equal(project.scenes[0].fontScale, 1.15);
  assert.equal(project.scenes[0].mediaFocusX, 30);
  assert.equal(project.scenes[0].mediaZoom, 1.25);
  assert.equal(project.scenes[0].blockData?.myth, 'Pasta com carvão clareia sem riscos.');
  assert.deepEqual(project.scenes[1].blockData?.checklistItems, [
    'Avaliação clínica',
    'Profilaxia',
    'Plano seguro',
  ]);
});

test('tracking link extraction and closed-loop funnel attribute Studio & Campaign origins', () => {
  const url = buildTrackableWhatsAppUrl({
    phone: '11999887766',
    origin: 'studio',
    sourceId: 'studio_abc123',
    prefillMessage: 'Olá! Gostaria de agendar.',
  });
  assert.match(url, /https:\/\/wa\.me\/5511999887766\?text=/);

  const decodedText = decodeURIComponent(url.split('?text=')[1]);
  const extracted = extractTrackingOriginFromText(decodedText);
  assert.equal(extracted.origin, 'studio');
  assert.equal(extracted.sourceProjectId, 'studio_abc123');

  const now = new Date('2026-12-07T15:00:00-03:00');
  const logs: MarketingContactLog[] = [
    {
      id: 'l1',
      patientId: 'p1',
      patientName: 'Maria',
      category: 'preventive',
      channel: 'whatsapp',
      origin: 'campaign',
      messagePreview: 'Olá Maria',
      sentAt: '2026-12-01T12:00:00-03:00',
    },
  ];
  const conversations: WhatsAppConversation[] = [
    {
      id: 'c1',
      dentistId: 'd1',
      phone: '5511999887766',
      patientId: 'p2',
      patientName: 'João',
      status: 'scheduled',
      origin: 'studio',
      sourceProjectId: 'studio_abc123',
      lastMessageText: 'Quero agendar',
      lastMessageAt: '2026-12-02T10:00:00-03:00',
      messages: [],
      updatedAt: '2026-12-02T10:00:00-03:00',
    },
  ];
  const appointments: Appointment[] = [
    {
      id: 'a1',
      dentistId: 'd1',
      responsibleDentistId: 'd1',
      patientId: 'p1',
      patientName: 'Maria',
      date: '2026-12-05T14:00:00-03:00',
      createdAt: '2026-12-02T12:00:00-03:00',
      duration: 45,
      status: 'scheduled',
    },
  ];
  const deals: CRMDeal[] = [
    {
      id: 'deal1',
      dentistId: 'd1',
      patientId: 'p2',
      patientName: 'João',
      title: 'Profilaxia e revisão',
      value: 650,
      status: 'approved',
      createdAt: '2026-12-03T12:00:00-03:00',
      updatedAt: '2026-12-04T12:00:00-03:00',
    },
  ];

  const roi = computeMarketingMetrics(logs, appointments, deals, now);
  const funnel = computeMarketingFunnelByOrigin({
    logs,
    conversations,
    appointments,
    deals,
    logOutcomes: roi.logOutcomes,
    now,
  });

  const campaignRow = funnel.find((r) => r.origin === 'campaign');
  const studioRow = funnel.find((r) => r.origin === 'studio');
  assert.equal(campaignRow?.touches, 1);
  assert.equal(campaignRow?.appointments, 1);
  assert.equal(studioRow?.conversations, 1);
  assert.equal(studioRow?.appointments, 1);
  assert.equal(studioRow?.revenue, 650);
});

test('selectAutomationCandidates and computeMarketingOpportunities respect opt-out and clinic data', () => {
  const now = new Date('2026-12-07T10:00:00-03:00');
  const patients: Patient[] = [
    {
      id: 'p_bday',
      dentistId: 'd1',
      name: 'Ana Costa',
      phone: '11999112233',
      dob: '1992-12-07',
      status: 'Em Tratamento',
      createdAt: '2025-01-01T10:00:00Z',
    },
    {
      id: 'p_optout',
      dentistId: 'd1',
      name: 'CarlosOptOut',
      phone: '11999112244',
      dob: '1990-12-07',
      marketingOptOut: true,
      status: 'Em Tratamento',
      createdAt: '2025-01-01T10:00:00Z',
    },
    {
      id: 'p_prev',
      dentistId: 'd1',
      name: 'Lucas Retorno',
      phone: '11999112255',
      status: 'Controlado',
      createdAt: '2025-01-01T10:00:00Z',
      updatedAt: '2025-05-01T10:00:00Z',
    },
  ];
  const deals: CRMDeal[] = [
    {
      id: 'd_old',
      dentistId: 'd1',
      patientId: 'p_prev',
      patientName: 'Lucas Retorno',
      title: 'Avaliação estética',
      value: 1800,
      status: 'negotiation',
      createdAt: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:00:00Z',
    },
  ];

  const bdays = selectAutomationCandidates({
    rule: 'birthdays',
    patients,
    appointments: [],
    now,
  });
  assert.equal(bdays.length, 1);
  assert.equal(bdays[0].patient.id, 'p_bday');

  const botCfg = mergeWhatsAppBotConfig(null);
  const insights = buildPatientMarketingInsights(patients, [], deals, [], now);
  const opps = computeMarketingOpportunities({
    patients,
    appointments: [],
    deals,
    logs: [],
    insights,
    botConfig: botCfg,
    now,
  });

  assert.ok(opps.some((o) => o.kind === 'free_slots'));
  assert.ok(opps.some((o) => o.kind === 'preventive'));
  assert.ok(opps.some((o) => o.kind === 'budget'));
  assert.ok(opps.some((o) => o.kind === 'birthdays'));
});
