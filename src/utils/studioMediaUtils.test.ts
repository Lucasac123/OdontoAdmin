import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSampleDevClinicMedia,
  ensureClinicMediaIntegratedInProject,
  parseMediaTagsInput,
  sanitizeStudioClinicMediaItem,
  selectRelevantClinicMediaForTopic,
  studioClinicMediaToAsset,
} from './studioMediaUtils';
import {
  createProjectFromPreset,
  STUDIO_PRESET_TEMPLATES,
} from './marketingStudioUtils';

test('sanitizeStudioClinicMediaItem validates safe image data URLs and rejects invalid payloads', () => {
  const validImg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
  const clean = sanitizeStudioClinicMediaItem({
    id: 'med_clinic_01',
    title: '  Recepção da Clínica  ',
    category: 'clinic',
    description: 'Ambiente acolhedor com luz natural',
    tags: ['recepção', 'consultório', 'recepção', 'a'],
    dataUrl: validImg,
    thumbnailDataUrl: validImg,
    mimeType: 'image/jpeg',
    width: 960,
    height: 720,
    autoUseInAI: true,
  });

  assert.ok(clean);
  assert.equal(clean.title, 'Recepção da Clínica');
  assert.equal(clean.category, 'clinic');
  assert.deepEqual(clean.tags, ['recepção', 'consultório']);
  assert.equal(clean.autoUseInAI, true);

  // Reject unsafe URL protocol or malformed id
  assert.equal(
    sanitizeStudioClinicMediaItem({
      id: 'med_bad',
      title: 'Test',
      dataUrl: 'javascript:alert(1)',
    }),
    null
  );
  assert.equal(
    sanitizeStudioClinicMediaItem({
      id: '../etc/passwd',
      title: 'Test',
      dataUrl: validImg,
    }),
    null
  );
});

test('parseMediaTagsInput splits, deduplicates, and caps tags cleanly', () => {
  assert.deepEqual(
    parseMediaTagsInput('equipe, dentista; #bastidores, equipe, x, atendimento'),
    ['equipe', 'dentista', 'bastidores', 'atendimento']
  );
});

test('selectRelevantClinicMediaForTopic prioritizes matching clinic category/tags and skips paused photos', () => {
  const samples = buildSampleDevClinicMedia();
  const pausedTeam = { ...samples[1], id: 'med_paused', autoUseInAI: false };
  const assets = [
    studioClinicMediaToAsset(samples[0]), // clinic
    studioClinicMediaToAsset(samples[1]), // team (active)
    studioClinicMediaToAsset(pausedTeam), // team (paused)
  ];

  const teamRanked = selectRelevantClinicMediaForTopic(
    'Bastidores da equipe e atendimento humanizado',
    assets,
    3
  );
  assert.equal(teamRanked.length, 2);
  assert.equal(teamRanked[0].id, samples[1].id);
  assert.ok(teamRanked.every((a) => a.id !== 'med_paused'));

  const clinicRanked = selectRelevantClinicMediaForTopic(
    'Conheça nosso consultório moderno e recepção acolhedora',
    assets,
    3
  );
  assert.equal(clinicRanked[0].id, samples[0].id);
});

test('ensureClinicMediaIntegratedInProject injects clinic photos when AI omits assetIds and respects explicit AI choices', () => {
  const samples = buildSampleDevClinicMedia().map(studioClinicMediaToAsset);
  const baseProject = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[1]); // carousel, 4 scenes, no assets

  const integrated = ensureClinicMediaIntegratedInProject(baseProject, samples);
  assert.equal(integrated.scenes[0].assetId, samples[0].id);
  assert.ok(integrated.scenes.filter((s) => Boolean(s.assetId)).length >= 2);

  // When AI already assigned an explicit assetId, preserve exact AI assignments
  const explicitProject = {
    ...baseProject,
    scenes: baseProject.scenes.map((s, idx) =>
      idx === 1 ? { ...s, assetId: samples[1].id } : { ...s, assetId: null }
    ),
  };
  const preserved = ensureClinicMediaIntegratedInProject(explicitProject, samples);
  assert.equal(preserved.scenes[0].assetId, null);
  assert.equal(preserved.scenes[1].assetId, samples[1].id);
});
