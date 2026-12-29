import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStrategicScheduleSlots,
  interleaveCampaignCategories,
  MAX_CAMPAIGN_POSTS,
  MIN_CAMPAIGN_POSTS,
  parseCampaignRequestHint,
} from '../utils/studioCampaignPlannerUtils';

describe('studioCampaignPlannerService', () => {
  it('parses the dentist weekly prompt (5 posts: 2 educativos, 2 antes e depois, 1 clínica)', () => {
    const hint = parseCampaignRequestHint(
      'quero 5 posts para postar essa semana, 2 educativos, 2 de antes e depois e 1 mostrando a minha clínica'
    );
    assert.equal(hint.totalPosts, 5);
    assert.equal(hint.categoryCounts.educativo, 2);
    assert.equal(hint.categoryCounts.antes_depois, 2);
    assert.equal(hint.categoryCounts.clinica, 1);
    assert.equal(hint.orderedCategories.length, 5);
    // Ensure interleaving avoids clustering the two antes_depois posts back-to-back
    for (let i = 1; i < hint.orderedCategories.length; i++) {
      assert.notEqual(
        hint.orderedCategories[i],
        hint.orderedCategories[i - 1],
        'Adjacent posts should alternate categories when possible'
      );
    }
  });

  it('supports flexible counts from 1 to 12 posts and clamps out-of-range overrides', () => {
    const single = parseCampaignRequestHint('crie 1 post de antes e depois de clareamento');
    assert.equal(single.totalPosts, 1);
    assert.deepEqual(single.orderedCategories, ['antes_depois']);

    const explicitThree = parseCampaignRequestHint(
      'quero posts educativos e da clínica',
      3
    );
    assert.equal(explicitThree.totalPosts, 3);
    assert.equal(explicitThree.orderedCategories.length, 3);

    const clampedHigh = parseCampaignRequestHint('quero 25 posts para o mês', 25);
    assert.equal(clampedHigh.totalPosts, MAX_CAMPAIGN_POSTS);

    const clampedLow = parseCampaignRequestHint('post rápido', 1);
    assert.equal(clampedLow.totalPosts, MIN_CAMPAIGN_POSTS);
  });

  it('interleaves categories evenly', () => {
    const ordered = interleaveCampaignCategories({
      educativo: 3,
      antes_depois: 2,
      clinica: 1,
      bastidores: 1,
      institucional: 0,
      autoridade: 0,
    });
    assert.equal(ordered.length, 7);
    assert.equal(ordered.filter((c) => c === 'educativo').length, 3);
    assert.equal(ordered.filter((c) => c === 'antes_depois').length, 2);
  });

  it('builds strategic schedule slots with valid ISO dates and HH:MM times', () => {
    const slots = buildStrategicScheduleSlots(
      5,
      ['educativo', 'antes_depois', 'clinica', 'educativo', 'antes_depois'],
      '2026-05-04'
    );
    assert.equal(slots.length, 5);
    for (const slot of slots) {
      assert.match(slot.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.match(slot.time, /^\d{2}:\d{2}$/);
      assert.ok(slot.dayLabel.length >= 3);
    }
    // Dates should be strictly increasing
    for (let i = 1; i < slots.length; i++) {
      assert.ok(slots[i].date > slots[i - 1].date);
    }
  });
});
