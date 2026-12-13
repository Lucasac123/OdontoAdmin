import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DENTAL_SPECIALIST_TRACKS,
  getActiveSpecialistModelForExam,
  resolveDentalSpecialistModality,
} from './specializedDentalAiRegistry';

test('resolveDentalSpecialistModality maps each exam type to its own distinct specialist track', () => {
  assert.equal(resolveDentalSpecialistModality('panoramica', false), 'panoramic');
  assert.equal(resolveDentalSpecialistModality('periapical', false), 'periapical');
  assert.equal(resolveDentalSpecialistModality('interproximal', false), 'periapical');
  assert.equal(resolveDentalSpecialistModality('tomografia', false), 'cbct');
  assert.equal(resolveDentalSpecialistModality('escaneamento', false), 'stl3d');
  assert.equal(resolveDentalSpecialistModality('panoramica', true), 'stl3d');
});

test('each of the 4 modalities has a distinct dedicated default specialist AI model', () => {
  const defaultIds = new Set([
    DENTAL_SPECIALIST_TRACKS.panoramic.defaultModelId,
    DENTAL_SPECIALIST_TRACKS.periapical.defaultModelId,
    DENTAL_SPECIALIST_TRACKS.cbct.defaultModelId,
    DENTAL_SPECIALIST_TRACKS.stl3d.defaultModelId,
  ]);
  assert.equal(defaultIds.size, 4);

  const pano = getActiveSpecialistModelForExam('panoramica');
  const peri = getActiveSpecialistModelForExam('periapical');
  const cbct = getActiveSpecialistModelForExam('tomografia');
  const stl = getActiveSpecialistModelForExam('escaneamento', true);

  assert.match(pano.model.name, /Argos-DentSight/i);
  assert.match(peri.model.name, /Periapical/i);
  assert.match(cbct.model.name, /ToothFairy/i);
  assert.match(stl.model.name, /3DTeethSeg|MeshSegNet/i);
});
