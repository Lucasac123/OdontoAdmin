import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectMentionedPlugins,
  getActiveMentionAutocomplete,
  insertPluginMentionAtRange,
  STUDIO_PLUGINS_CATALOG,
} from './studioPluginsUtils';

test('STUDIO_PLUGINS_CATALOG exposes @canva, @instagram and @agenda plugins', () => {
  const ids = STUDIO_PLUGINS_CATALOG.map((p) => p.id);
  assert.deepEqual(ids, ['canva', 'instagram', 'google_calendar']);
});

test('detectMentionedPlugins detects explicit @canva mention and strips token from cleanedPrompt', () => {
  const result = detectMentionedPlugins(
    '@canva Quero 5 posts para esta semana sobre clareamento e lentes'
  );
  assert.equal(result.hasCanva, true);
  assert.equal(result.canvaTriggerSource, 'mention');
  assert.equal(result.hasInstagram, false);
  assert.equal(result.hasGoogleCalendar, false);
  assert.equal(
    result.cleanedPrompt,
    'Quero 5 posts para esta semana sobre clareamento e lentes'
  );
});

test('detectMentionedPlugins detects natural-language Canva requests without @canva', () => {
  const cases = [
    'Quero 5 posts para esta semana, faça no Canva usando meus templates',
    'Crie 3 carrosséis pelo Canva para a clínica',
    'Quero usar o Canva para montar 2 posts educativos',
    'Monte os posts com templates do Canva',
  ];

  for (const prompt of cases) {
    const result = detectMentionedPlugins(prompt);
    assert.equal(result.hasCanva, true, `Expected Canva trigger for: ${prompt}`);
    assert.equal(result.canvaTriggerSource, 'natural_language');
  }
});

test('detectMentionedPlugins does NOT trigger Canva for standard native Studio prompts', () => {
  const result = detectMentionedPlugins(
    'Quero 5 posts para postar essa semana: 2 educativos, 2 de antes e depois e 1 mostrando a clínica'
  );
  assert.equal(result.hasCanva, false);
  assert.equal(result.canvaTriggerSource, null);
  assert.deepEqual(result.mentions, []);
});

test('detectMentionedPlugins detects multiple plugins in a single prompt', () => {
  const result = detectMentionedPlugins(
    'Crie 3 posts com @canva, agende no @agenda e publique via @instagram'
  );
  assert.equal(result.hasCanva, true);
  assert.equal(result.hasInstagram, true);
  assert.equal(result.hasGoogleCalendar, true);
  assert.equal(result.canvaTriggerSource, 'mention');
  assert.equal(result.cleanedPrompt, 'Crie 3 posts com , agende no e publique via');
});

test('getActiveMentionAutocomplete opens on bare @ and filters by prefix', () => {
  const all = getActiveMentionAutocomplete('Quero usar @', 12);
  assert.ok(all);
  assert.equal(all.query, '');
  assert.equal(all.startIndex, 11);
  assert.equal(all.endIndex, 12);
  assert.equal(all.suggestions.length, 6);

  const canvaOnly = getActiveMentionAutocomplete('Quero usar @ca', 14);
  assert.ok(canvaOnly);
  assert.equal(canvaOnly.query, 'ca');
  assert.deepEqual(
    canvaOnly.suggestions.map((s) => s.id),
    ['canva']
  );

  const webSkills = getActiveMentionAutocomplete('Usar @web', 9);
  assert.ok(webSkills);
  assert.deepEqual(
    webSkills.suggestions.map((s) => s.id),
    ['web_info', 'web_image']
  );

  const grillSkill = getActiveMentionAutocomplete('@me_p', 5);
  assert.ok(grillSkill);
  assert.deepEqual(
    grillSkill.suggestions.map((s) => s.id),
    ['me_pergunte']
  );

  // Respects enabled plugin filter
  const disabledCanva = getActiveMentionAutocomplete('Quero usar @ca', 14, [
    'instagram',
    'google_calendar',
  ]);
  assert.equal(disabledCanva, null);
});

test('detectMentionedPlugins detects @me_pergunte, @web_info and @web_image skills and strips them cleanly', () => {
  const res = detectMentionedPlugins(
    '@me_pergunte @web_info @web_image Quero 4 posts sobre alinhadores invisíveis'
  );
  assert.equal(res.hasMePergunte, true);
  assert.equal(res.hasWebInfo, true);
  assert.equal(res.hasWebImage, true);
  assert.deepEqual(res.skills, ['me_pergunte', 'web_info', 'web_image']);
  assert.equal(res.cleanedPrompt, 'Quero 4 posts sobre alinhadores invisíveis');
});

test('getActiveMentionAutocomplete ignores email addresses', () => {
  const res = getActiveMentionAutocomplete('Contato dr@clinica', 18);
  assert.equal(res, null);
});

test('insertPluginMentionAtRange replaces active @query and adds trailing space', () => {
  const { nextText, nextCursor } = insertPluginMentionAtRange(
    'Crie 5 posts com @ca para essa semana',
    17,
    20,
    '@canva'
  );
  assert.equal(nextText, 'Crie 5 posts com @canva para essa semana');
  assert.equal(nextCursor, 23);

  const endInsert = insertPluginMentionAtRange('Quero @c', 6, 8, '@canva');
  assert.equal(endInsert.nextText, 'Quero @canva ');
  assert.equal(endInsert.nextCursor, 13);
});
