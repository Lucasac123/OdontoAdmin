import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBeforeAfterFrameRects,
  cycleEditorialStyleVariant,
  hexToRgba,
  resolveEditorialStyleVariant,
  STUDIO_EDITORIAL_STYLE_VARIANTS,
} from './studioEditorialLayouts';
import { pairBeforeAfterMedia } from './studioMediaUtils';
import { auditStudioProjectCompliance, createProjectFromPreset, STUDIO_PRESET_TEMPLATES } from './marketingStudioUtils';
import { StudioMediaAsset } from '../types/marketingStudio';

describe('studioEditorialLayouts & Before/After pairing', () => {
  it('cycles through all 4 editorial style variants deterministically', () => {
    assert.equal(STUDIO_EDITORIAL_STYLE_VARIANTS.length, 4);
    let current = resolveEditorialStyleVariant({ theme: 'editorial-warm' });
    assert.equal(current, 'magazine');
    current = cycleEditorialStyleVariant(current);
    assert.equal(current, 'minimal-card');
    current = cycleEditorialStyleVariant(current);
    assert.equal(current, 'bold-editorial');
    current = cycleEditorialStyleVariant(current);
    assert.equal(current, 'organic-curves');
    current = cycleEditorialStyleVariant(current);
    assert.equal(current, 'magazine');
  });

  it('computes non-overlapping side-by-side Before/After frames for 4:5 posts and stacked frames for 9:16 stories', () => {
    const feed = computeBeforeAfterFrameRects(1080, 1350, 280, 1130);
    assert.equal(feed.orientation, 'horizontal');
    assert.ok(feed.beforeRect.w > 400);
    assert.ok(feed.afterRect.x > feed.beforeRect.x + feed.beforeRect.w);
    assert.equal(feed.beforeRect.y, feed.afterRect.y);

    const vertical = computeBeforeAfterFrameRects(1080, 1920, 380, 1470);
    assert.equal(vertical.orientation, 'vertical');
    assert.ok(vertical.afterRect.y > vertical.beforeRect.y + vertical.beforeRect.h);
    assert.equal(vertical.beforeRect.x, vertical.afterRect.x);
  });

  it('converts 3-char and 6-char hex colors to rgba safely', () => {
    assert.equal(hexToRgba('#9A4A17', 0.5), 'rgba(154, 74, 23, 0.5)');
    assert.equal(hexToRgba('#fff', 0.25), 'rgba(255, 255, 255, 0.25)');
  });

  it('pairs real clinical Before/After photos by caseGroup and ignores AI-generated images', () => {
    const assets: StudioMediaAsset[] = [
      {
        id: 'ba_1_b',
        name: 'Clareamento Caso 1 — Antes',
        kind: 'image',
        url: 'https://example.com/before1.jpg',
        mimeType: 'image/jpeg',
        category: 'before_after',
        beforeAfterRole: 'before',
        caseGroup: 'Clareamento Caso 1',
        tcleAuthorized: true,
        source: 'library',
        autoUseInAI: true,
      },
      {
        id: 'ba_1_a',
        name: 'Clareamento Caso 1 — Depois',
        kind: 'image',
        url: 'https://example.com/after1.jpg',
        mimeType: 'image/jpeg',
        category: 'before_after',
        beforeAfterRole: 'after',
        caseGroup: 'Clareamento Caso 1',
        tcleAuthorized: true,
        source: 'library',
        autoUseInAI: true,
      },
      {
        id: 'ai_fake_b',
        name: 'IA Antes',
        kind: 'image',
        url: 'https://example.com/ai-before.jpg',
        mimeType: 'image/png',
        category: 'before_after',
        beforeAfterRole: 'before',
        aiGenerated: true,
      },
    ];

    const pairs = pairBeforeAfterMedia(assets);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].beforeAsset.id, 'ba_1_b');
    assert.equal(pairs[0].afterAsset.id, 'ba_1_a');
    assert.equal(pairs[0].tcleAuthorized, true);
  });

  it('allows real Before & After under CFO-196/2019 without warning, while still blocking prices/discounts', () => {
    const base = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
    const baProject = {
      ...base,
      postCategory: 'antes_depois' as const,
      instagramCaption:
        'Veja este caso clínico de antes e depois autorizado pelo paciente com TCLE. Cada caso requer avaliação individual.',
      scenes: [
        {
          ...base.scenes[0],
          title: 'Antes e Depois: Reabilitação Estética',
          subtitle: 'Naturalidade preservando a estrutura dental.',
          layout: 'before-after' as const,
          blockData: {
            tcleNote: 'Imagens reais autorizadas pelo paciente (TCLE · CFO-196/2019).',
          },
        },
      ],
    };

    const issues = auditStudioProjectCompliance(baProject, { cro: 'CRO-SP 12345' });
    const warnings = issues.filter((i) => i.severity === 'warning');
    assert.equal(warnings.length, 0, 'Real before/after with TCLE + CRO should have zero CFO warnings');

    const promoProject = {
      ...baProject,
      instagramCaption: 'Super promoção com 50% de desconto no clareamento!',
    };
    const promoIssues = auditStudioProjectCompliance(promoProject, { cro: 'CRO-SP 12345' });
    const promoWarnings = promoIssues.filter((i) => i.severity === 'warning');
    assert.ok(promoWarnings.length >= 1, 'Prices/discounts/promotions must still trigger CFO warning');
  });
});
