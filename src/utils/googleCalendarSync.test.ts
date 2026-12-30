import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClinicalEventPayload,
  buildMarketingPostEventPayload,
  findMatchingCalendarId,
  ODONTO_GOOGLE_CALENDARS,
  parseLocalDateAndTime,
} from './googleCalendarSync';

test('ODONTO_GOOGLE_CALENDARS defines two distinct secondary calendars', () => {
  assert.notEqual(
    ODONTO_GOOGLE_CALENDARS.clinical.summary,
    ODONTO_GOOGLE_CALENDARS.marketing_posts.summary
  );
  assert.match(ODONTO_GOOGLE_CALENDARS.clinical.summary, /Agenda Clínica/i);
  assert.match(ODONTO_GOOGLE_CALENDARS.marketing_posts.summary, /Calendário de Posts/i);
});

test('findMatchingCalendarId matches existing calendars without creating duplicates', () => {
  const list = [
    { id: 'primary-email@gmail.com', summary: 'Dr. Lucas', primary: true },
    { id: 'cal-clinical-1', summary: 'Agenda Clínica — OdontoAdmin' },
    { id: 'cal-posts-2', summary: 'Calendario de Posts - OdontoAdmin' },
  ];

  const clinical = findMatchingCalendarId(list, 'clinical');
  const posts = findMatchingCalendarId(list, 'marketing_posts');

  assert.equal(clinical?.id, 'cal-clinical-1');
  assert.equal(posts?.id, 'cal-posts-2');
});

test('parseLocalDateAndTime preserves local calendar day and time without UTC day shift', () => {
  const parsed = parseLocalDateAndTime('2026-08-10', '09:30');
  assert.equal(parsed.getFullYear(), 2026);
  assert.equal(parsed.getMonth(), 7); // August (0-indexed)
  assert.equal(parsed.getDate(), 10);
  assert.equal(parsed.getHours(), 9);
  assert.equal(parsed.getMinutes(), 30);

  const evening = parseLocalDateAndTime('2026-12-31', '23:45');
  assert.equal(evening.getFullYear(), 2026);
  assert.equal(evening.getMonth(), 11);
  assert.equal(evening.getDate(), 31);
  assert.equal(evening.getHours(), 23);
  assert.equal(evening.getMinutes(), 45);
});

test('buildClinicalEventPayload produces valid ISO start/end and duration', () => {
  const payload = buildClinicalEventPayload({
    title: 'Consulta: Maria Silva',
    dateIso: '2026-08-10T14:00:00.000Z',
    durationMin: 45,
    notes: 'Avaliação de clareamento',
    timeZone: 'America/Sao_Paulo',
  });

  assert.equal(payload.summary, 'Consulta: Maria Silva');
  assert.equal(payload.start.dateTime, '2026-08-10T14:00:00.000Z');
  assert.equal(payload.end.dateTime, '2026-08-10T14:45:00.000Z');
  assert.equal(payload.start.timeZone, 'America/Sao_Paulo');
});

test('buildMarketingPostEventPayload includes format tag, Canva link, and hashtags', () => {
  const payload = buildMarketingPostEventPayload({
    title: 'Profilaxia semestral',
    format: 'reels',
    scheduledDate: '2026-08-15',
    scheduledTime: '19:30',
    instagramCaption: 'Cuide do seu sorriso preventivamente.',
    hashtags: ['#odontologia', '#prevencao'],
    canvaDesignUrl: 'https://www.canva.com/design/DA123/edit',
    timeZone: 'America/Sao_Paulo',
  });

  assert.equal(payload.summary, '[Reels / Vídeo] Profilaxia semestral');
  assert.match(payload.description, /https:\/\/www\.canva\.com\/design\/DA123\/edit/);
  assert.match(payload.description, /#odontologia #prevencao/);
  assert.equal(payload.colorId, ODONTO_GOOGLE_CALENDARS.marketing_posts.colorId);
});
