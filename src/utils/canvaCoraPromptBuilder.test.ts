import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCoraCanvaPrompt,
  getCanvaFormatDimensions,
  isTrustedCanvaUrl,
} from './canvaCoraPromptBuilder';

test('getCanvaFormatDimensions returns exact social pixel dimensions', () => {
  assert.deepEqual(getCanvaFormatDimensions('post'), { width: 1080, height: 1080 });
  assert.deepEqual(getCanvaFormatDimensions('carousel'), { width: 1080, height: 1350 });
  assert.deepEqual(getCanvaFormatDimensions('reels'), { width: 1080, height: 1920 });
  assert.deepEqual(getCanvaFormatDimensions('landscape'), { width: 1920, height: 1080 });
});

test('buildCoraCanvaPrompt includes clinic signature, brand palette, format and CFO compliance', () => {
  const prompt = buildCoraCanvaPrompt({
    format: 'carousel',
    topic: 'Importância da profilaxia semestral',
    objective: 'preventivo',
    clinicName: 'Clínica OdontoVida',
    dentistName: 'Dra. Camila',
    cro: 'CRO-SP 112450',
    brandKit: {
      palette: {
        primary: '#1E3A8A',
        secondary: '#0EA5E9',
        background: '#F8FAFC',
        text: '#0F172A',
        isDark: false,
      },
    },
    slideCount: 5,
  });

  assert.match(prompt, /5 páginas/);
  assert.match(prompt, /1080x1350px/);
  assert.match(prompt, /Clínica OdontoVida · Dra\. Camila · CRO-SP 112450/);
  assert.match(prompt, /#1E3A8A/);
  assert.match(prompt, /CFO/);
});

test('isTrustedCanvaUrl accepts only HTTPS canva.com URLs', () => {
  assert.equal(isTrustedCanvaUrl('https://www.canva.com/design/DAG123/edit'), true);
  assert.equal(isTrustedCanvaUrl('https://canva.com/ai'), true);
  assert.equal(isTrustedCanvaUrl('http://canva.com/design/123'), false);
  assert.equal(isTrustedCanvaUrl('https://evil-canva.com/design/123'), false);
  assert.equal(isTrustedCanvaUrl('javascript:alert(1)'), false);
});
