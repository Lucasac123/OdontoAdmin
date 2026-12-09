import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHyperframesDocument,
  escapeHtml,
  lintHyperframesHtml,
  sanitizeCustomHyperframesHtml,
  sanitizeHyperframesMediaUrl,
} from './hyperframesBuilder';
import {
  createProjectFromPreset,
  getFormatConfig,
  serializeStudioProjectsForStorage,
  STUDIO_PRESET_TEMPLATES,
} from '../../../../utils/marketingStudioUtils';
import { createInitialVideoEditProject } from '../../../../utils/studioVideoEditorUtils';

const TEST_CLINIC = {
  clinicName: 'Clínica Sorriso Real',
  dentistName: 'Dra. Camila Costa',
  cro: 'CRO-SP 12345',
  phone: '(11) 99999-8888',
};

test('escapeHtml escapes XSS characters cleanly', () => {
  assert.equal(
    escapeHtml(`<script>alert("x")</script> & 'ok'`),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;ok&#39;'
  );
});

test('sanitizeHyperframesMediaUrl allows safe URLs and rejects javascript:', () => {
  assert.equal(
    sanitizeHyperframesMediaUrl('https://example.com/photo.jpg'),
    'https://example.com/photo.jpg'
  );
  assert.equal(
    sanitizeHyperframesMediaUrl('blob:https://app.test/123'),
    'blob:https://app.test/123'
  );
  assert.equal(
    sanitizeHyperframesMediaUrl('data:image/png;base64,AAAA'),
    'data:image/png;base64,AAAA'
  );
  assert.equal(sanitizeHyperframesMediaUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeHyperframesMediaUrl('data:text/html,<script>'), '');
});

test('buildHyperframesDocument generates valid HyperFrames composition HTML with scenes & __hfSeek', () => {
  const project = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  project.scenes[0].title = 'Cuidados <script>alert(1)</script> Pós-Clareamento';
  project.voiceoverUrl = 'https://blob.vercel-storage.com/voice.wav';

  const result = buildHyperframesDocument({
    project,
    clinicProfile: TEST_CLINIC,
    assets: [],
    showSafeZones: true,
  });

  assert.ok(result.durationSec > 0);
  assert.ok(result.html.includes(`data-composition-id="${project.id}"`));
  assert.ok(result.html.includes('data-start='));
  assert.ok(result.html.includes('data-duration='));
  assert.ok(result.html.includes('window.__hfSeek'));
  assert.ok(result.html.includes('id="hf-voiceover"'));
  assert.ok(result.html.includes('hf-safezone'));
  // Ensure XSS script tag was escaped
  assert.ok(!result.html.includes('<script>alert(1)</script>'));
  assert.ok(result.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('buildHyperframesDocument builds video_edit HyperFrames HTML with clips, subtitles, and filter', () => {
  const base = createProjectFromPreset(
    STUDIO_PRESET_TEMPLATES.find((t) => t.format === 'reels') || STUDIO_PRESET_TEMPLATES[0]
  );
  const videoEdit = createInitialVideoEditProject(14, 'Dicas de Higiene', TEST_CLINIC.clinicName);
  videoEdit.filter = 'warm-clinic';
  videoEdit.captionStyle = 'reels-highlight';

  const result = buildHyperframesDocument({
    project: {
      ...base,
      mode: 'video_edit',
      videoEdit,
    },
    clinicProfile: TEST_CLINIC,
    assets: [],
    sourceVideoUrl: 'https://blob.vercel-storage.com/sample.mp4',
  });

  assert.equal(result.width, 1080);
  assert.equal(result.height, 1920);
  assert.ok(result.durationSec > 0);
  assert.ok(result.html.includes('id="hf-main-video"'));
  assert.ok(result.html.includes('https://blob.vercel-storage.com/sample.mp4'));
  assert.ok(result.html.includes('hf-sub-cue'));
  assert.ok(result.html.includes('window.__hfSeek'));
  assert.ok(result.html.includes('data-track-index="2"'));
});

test('landscape format returns 1920x1080 widescreen video dimensions', () => {
  const cfg = getFormatConfig('landscape');
  assert.equal(cfg.width, 1920);
  assert.equal(cfg.height, 1080);
  assert.equal(cfg.ratioLabel, '16:9');
  assert.equal(cfg.isVideo, true);
});

test('structured mode keeps t=0 paused frame visible and stacks myth-truth on 9:16', () => {
  const base = createProjectFromPreset(
    STUDIO_PRESET_TEMPLATES.find((t) => t.format === 'reels') || STUDIO_PRESET_TEMPLATES[0]
  );
  base.scenes[0].layout = 'myth-truth';
  base.scenes[0].subtitle = 'FGM Whiteness, Opalescence e Philips Zoom';
  base.scenes[0].blockData = {
    myth: 'Receitas caseiras funcionam',
    truth: 'Avaliação clínica garante segurança',
  };

  const result = buildHyperframesDocument({
    project: base,
    clinicProfile: TEST_CLINIC,
    assets: [],
  });

  assert.ok(result.html.includes('var settled = (!isPlaying && local <= 0.05);'));
  assert.ok(result.html.includes('grid-template-columns: 1fr;'));
  assert.ok(result.html.includes('FGM Whiteness, Opalescence e Philips Zoom'));
  // Rodapé da marca fora da zona protegida inferior do Reels (250px) em vídeo vertical
  assert.ok(result.html.includes('bottom: 264px; top: auto;'));
  // Entrada por elemento com stagger + easeOutCubic (determinístico no seek)
  assert.ok(result.html.includes('1 - Math.pow(1 - childRaw, 3)'));
  assert.ok(result.html.includes('var delay = ci * 0.09;'));
  // Ken Burns contínuo na mídia da cena
  assert.ok(result.html.includes('m.photoHero ? 0.12 : 0.07'));
  // Timeline registrada para o player/render oficial do HyperFrames
  assert.ok(result.html.includes('window.__timelines'));
  // Sem backdrop blur pesado sobre vídeo/cards
  assert.ok(!result.html.includes('backdrop-filter'));
  // Safe zone única: inferior de vídeo vertical em 260px em todos os builders
  assert.ok(result.html.includes('260px solid rgba(245,158,11,0.16)'));
});

test('buildHyperframesDocument compiles hyperframes_code GSAP/SVG 16:9 and strips unsafe scripts', () => {
  const base = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  const sanitized = sanitizeCustomHyperframesHtml(
    `<script src="https://evil.example/xss.js"></script><script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js"></script><svg><circle r="10"/></svg><script>top.location="https://evil.example";</script>`
  );
  assert.ok(!sanitized.includes('evil.example/xss.js'));
  assert.ok(!sanitized.includes('top.location'));
  assert.ok(sanitized.includes('cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js'));

  const result = buildHyperframesDocument({
    project: {
      ...base,
      format: 'landscape',
      mode: 'hyperframes_code',
      voiceoverUrl: 'https://blob.vercel-storage.com/narracao.wav',
      customHyperframes: {
        html: '<div id="scene"><svg width="100" height="100"><circle cx="50" cy="50" r="40"/></svg></div><script>window.__hfTimeline = gsap.timeline({paused:true});</script>',
        durationSec: 65,
        width: 1920,
        height: 1080,
        engine: 'gsap-svg',
      },
    },
    clinicProfile: TEST_CLINIC,
    assets: [],
    showSafeZones: true,
  });

  assert.equal(result.width, 1920);
  assert.equal(result.height, 1080);
  assert.equal(result.durationSec, 65);
  assert.ok(result.html.includes('gsap.min.js'));
  assert.ok(result.html.includes('window.__hfSeek'));
  assert.ok(result.html.includes('id="hf-voiceover"'));
  assert.ok(result.html.includes('hf-safezone'));
});

test('buildHyperframesDocument compiles hyperframes_code html-slides with pinned slide navigation', () => {
  const base = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  const result = buildHyperframesDocument({
    project: {
      ...base,
      format: 'carousel',
      mode: 'hyperframes_code',
      customHyperframes: {
        html: '<section class="hf-slide" data-slide-index="0">Slide 1</section><section class="hf-slide" data-slide-index="1">Slide 2</section>',
        durationSec: 2,
        slideCount: 2,
        width: 1080,
        height: 1350,
        engine: 'html-slides',
      },
    },
    clinicProfile: TEST_CLINIC,
    assets: [],
    pinnedSceneIndex: 1,
  });

  assert.equal(result.width, 1080);
  assert.equal(result.height, 1350);
  assert.ok(result.html.includes('var pinnedSlide = 1;'));
  assert.ok(result.html.includes('hf:slide'));
});

test('serializeStudioProjectsForStorage preserves customHyperframes and strips heavy inline HTML when htmlBlobUrl exists', () => {
  const base = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  const bigHtml = '<div>' + 'a'.repeat(40_000) + '</div>';
  const stored = serializeStudioProjectsForStorage([
    {
      ...base,
      mode: 'hyperframes_code',
      customHyperframes: {
        html: bigHtml,
        htmlBlobUrl: 'https://blob.vercel-storage.com/comp.html',
        durationSec: 65,
        width: 1920,
        height: 1080,
        narrationScript: 'Roteiro completo',
        chapters: [{ label: 'Cena 1', startSec: 0 }],
        engine: 'gsap-svg',
      },
    },
  ]);

  assert.equal(stored[0].mode, 'hyperframes_code');
  assert.equal(stored[0].customHyperframes?.html, '');
  assert.equal(
    stored[0].customHyperframes?.htmlBlobUrl,
    'https://blob.vercel-storage.com/comp.html'
  );
  assert.equal(stored[0].customHyperframes?.durationSec, 65);
});

test('cinema preset builds photo-hero, animated counter, and before-after scenes', () => {
  const preset = STUDIO_PRESET_TEMPLATES.find((t) => t.id === 'reels-hyperframes-cinema');
  assert.ok(preset, 'preset cinema deve existir');
  const project = createProjectFromPreset(preset);
  const photo = 'https://images.unsplash.com/photo-clinic.jpg';
  project.scenes[0].generatedImageUrl = photo;
  project.scenes[3].blockData = {
    ...(project.scenes[3].blockData || {}),
    beforeImageUrl: 'https://images.unsplash.com/photo-before.jpg',
    afterImageUrl: 'https://images.unsplash.com/photo-after.jpg',
  };

  const result = buildHyperframesDocument({
    project,
    clinicProfile: TEST_CLINIC,
    assets: [],
    showSafeZones: false,
  });

  // Foto em tela cheia com degradê próprio e Ken Burns maior no media-focus
  assert.ok(result.html.includes('hf-photo-scrim'));
  assert.ok(result.html.includes('"photoHero":true'));
  assert.ok(result.html.includes('0.12'));

  // Número gigante com contador animado (6 meses)
  assert.ok(result.html.includes('data-count-target="6"'));
  assert.ok(result.html.includes('data-count-suffix="meses"'));
  assert.ok(result.html.includes('font-size:176px'));

  // Antes/depois com dois painéis e rótulos
  assert.ok(result.html.includes('hf-ba'));
  assert.ok(result.html.includes('photo-before.jpg'));
  assert.ok(result.html.includes('photo-after.jpg'));
  assert.ok(result.html.includes('Antes'));
  // Timeline GSAP real registrada: o renderizador oficial dirige o seek por ela
  assert.ok(result.html.includes('gsap.timeline({ paused: true })'));
  assert.ok(result.html.includes('cdnjs.cloudflare.com/ajax/libs/gsap/'));

  // A composição nova passa no lint sem erros
  const issues = lintHyperframesHtml(result.html);
  assert.equal(issues.filter((i) => i.level === 'error').length, 0);
});

test('lintHyperframesHtml flags missing timeline registration and composition id', () => {
  const bad = lintHyperframesHtml('<html><body><div>sem contrato</div></body></html>');
  assert.ok(bad.some((i) => i.level === 'error' && i.message.includes('__timelines')));
  assert.ok(bad.some((i) => i.level === 'error' && i.message.includes('data-composition-id')));
  assert.ok(bad.some((i) => i.level === 'warning' && i.message.includes('viewport')));
  assert.equal(lintHyperframesHtml('').length, 1);
});
