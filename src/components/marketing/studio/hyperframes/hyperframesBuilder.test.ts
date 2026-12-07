import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHyperframesDocument,
  escapeHtml,
  sanitizeHyperframesMediaUrl,
} from './hyperframesBuilder';
import { createProjectFromPreset, STUDIO_PRESET_TEMPLATES } from '../../../../utils/marketingStudioUtils';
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
