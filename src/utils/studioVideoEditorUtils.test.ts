import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditVideoEditCompliance,
  buildExportVideoFilename,
  createInitialVideoEditProject,
  exportSubtitlesToSrt,
  formatVideoProjectForPlatform,
  getActiveSubtitleCueAtTime,
  getEditedVideoDuration,
  getVideoPlaybackPointAtTime,
  parseVideoEditPlanFromAI,
  selectPreferredVideoExportMimeType,
  splitVideoClipAtTime,
} from './studioVideoEditorUtils';

test('video timeline math accounts for clip trims and playback speed', () => {
  const clips = [
    {
      id: 'c1',
      label: 'Corte 01',
      sourceStartSec: 2,
      sourceEndSec: 6, // 4s source at 2x = 2s edited
      speed: 2,
      zoom: 1,
      transition: 'cut' as const,
    },
    {
      id: 'c2',
      label: 'Corte 02',
      sourceStartSec: 8,
      sourceEndSec: 11, // 3s source at 1x = 3s edited
      speed: 1,
      zoom: 1.05,
      transition: 'fade' as const,
    },
  ];

  assert.equal(getEditedVideoDuration(clips), 5);

  const midFirst = getVideoPlaybackPointAtTime(clips, 1);
  assert.ok(midFirst);
  assert.equal(midFirst.clipIndex, 0);
  assert.equal(midFirst.sourceTimeSec, 4); // 2 + 1*2

  const inSecond = getVideoPlaybackPointAtTime(clips, 3.5);
  assert.ok(inSecond);
  assert.equal(inSecond.clipIndex, 1);
  assert.equal(inSecond.sourceTimeSec, 9.5); // 8 + 1.5*1
});

test('splitVideoClipAtTime splits active clip cleanly at playhead without gaps', () => {
  const base = createInitialVideoEditProject(12, 'Teste', 'Clínica');
  const beforeCount = base.clips.length;
  const beforeDur = getEditedVideoDuration(base.clips);

  const split = splitVideoClipAtTime(base.clips, 2.0);
  assert.equal(split.length, beforeCount + 1);
  assert.ok(Math.abs(getEditedVideoDuration(split) - beforeDur) < 0.05);
  assert.equal(split[0].sourceEndSec, split[1].sourceStartSec);
});

test('parseVideoEditPlanFromAI clamps timestamps, parses subtitles, and rejects invalid JSON', () => {
  const base = createInitialVideoEditProject(15, 'Check-up', 'OdontoVida');
  const aiPayload = `\`\`\`json
  {
    "title": "Reels Check-up Ágil",
    "summary": "3 cortes dinâmicos com legendas Reels.",
    "aspectRatio": "9:16",
    "captionStyle": "reels-highlight",
    "captionPosition": "bottom",
    "filter": "crisp-bright",
    "overlayTitle": "Dica de Prevenção",
    "clips": [
      { "label": "Gancho", "sourceStartSec": 0.5, "sourceEndSec": 4.5, "speed": 1.2, "zoom": 1.08, "transition": "cut" },
      { "label": "Explicação", "sourceStartSec": 6.0, "sourceEndSec": 25.0, "speed": 1.0, "zoom": 1.0, "transition": "fade" }
    ],
    "subtitles": [
      { "startSec": 0, "endSec": 2.5, "text": "Cuidar antes de doer é essencial", "highlightWord": "essencial" },
      { "startSec": 2.5, "endSec": 18, "text": "Agende sua avaliação preventiva", "highlightWord": "preventiva" }
    ],
    "instagramCaption": "Prevenção salva sorrisos.",
    "hashtags": ["saudebucal", "#prevencao"]
  }
  \`\`\``;

  const { project, summary } = parseVideoEditPlanFromAI(aiPayload, base);
  assert.equal(project.title, 'Reels Check-up Ágil');
  assert.equal(project.clips.length, 2);
  // Clamped to 15s max source duration
  assert.equal(project.clips[1].sourceEndSec, 15);
  assert.equal(project.subtitles.length, 2);
  assert.equal(project.subtitles[0].highlightWord, 'essencial');
  assert.equal(project.hashtags[0], '#saudebucal');
  assert.equal(summary, '3 cortes dinâmicos com legendas Reels.');

  const activeSub = getActiveSubtitleCueAtTime(project.subtitles, 1.2);
  assert.equal(activeSub?.text, 'Cuidar antes de doer é essencial');

  assert.throws(() => parseVideoEditPlanFromAI('invalid json', base));
});

test('exportSubtitlesToSrt formats SubRip timestamps and auditVideoEditCompliance catches CFO warnings', () => {
  const base = createInitialVideoEditProject(10, 'Teste', 'Clínica');
  base.subtitles = [
    { id: 's1', startSec: 0, endSec: 2.5, text: 'Clareamento com 50% de desconto' },
    { id: 's2', startSec: 2.5, endSec: 5.25, text: 'Agende sua avaliação clínica' },
  ];

  const srt = exportSubtitlesToSrt(base.subtitles);
  assert.match(srt, /00:00:00,000 --> 00:00:02,500/);
  assert.match(srt, /00:00:02,500 --> 00:00:05,250/);

  const issues = auditVideoEditCompliance(base);
  assert.ok(issues.length >= 1);
  assert.equal(issues[0].source, 'Legenda 1');
});

test('formatVideoProjectForPlatform converts aspect ratio, caps TikTok 60s limit, and clamps subtitles', () => {
  const base = createInitialVideoEditProject(75, 'Tour da Clínica', 'OdontoVida');
  base.aspectRatio = '1:1';
  base.captionPosition = 'top';
  base.clips = [
    {
      id: 'c1',
      label: 'Bloco 1',
      sourceStartSec: 0,
      sourceEndSec: 40,
      speed: 1,
      zoom: 1,
      transition: 'cut',
    },
    {
      id: 'c2',
      label: 'Bloco 2',
      sourceStartSec: 40,
      sourceEndSec: 75,
      speed: 1,
      zoom: 1,
      transition: 'fade',
    },
  ];
  base.subtitles = [
    { id: 's1', startSec: 0, endSec: 30, text: 'Primeira parte' },
    { id: 's2', startSec: 50, endSec: 70, text: 'Segunda parte longa' },
    { id: 's3', startSec: 65, endSec: 74, text: 'Fora do limite TikTok' },
  ];

  const { formattedProject, preset, adjustments } = formatVideoProjectForPlatform(base, 'tiktok');
  assert.equal(preset.id, 'tiktok');
  assert.equal(formattedProject.aspectRatio, '9:16');
  assert.equal(formattedProject.captionPosition, 'bottom');
  assert.ok(getEditedVideoDuration(formattedProject.clips) <= 60.01);
  assert.equal(formattedProject.subtitles.length, 2);
  assert.equal(formattedProject.subtitles[1].endSec, 60);
  assert.ok(adjustments.some((a) => a.includes('1:1') && a.includes('9:16')));
  assert.ok(adjustments.some((a) => a.includes('60s')));
  // Original project remains untouched
  assert.equal(base.aspectRatio, '1:1');
});

test('buildExportVideoFilename and selectPreferredVideoExportMimeType produce posting-ready outputs', () => {
  assert.equal(
    buildExportVideoFilename('Dica de Higiene & Saúde!', 'reels', 'mp4'),
    'dica-de-higiene-saude-reels.mp4'
  );
  assert.equal(
    buildExportVideoFilename('Clareamento Dental', 'tiktok', 'webm'),
    'clareamento-dental-tiktok.webm'
  );

  const mp4Result = selectPreferredVideoExportMimeType((mime) => mime.startsWith('video/mp4'));
  assert.equal(mp4Result.extension, 'mp4');
  assert.match(mp4Result.formatLabel, /MP4/);

  const webmResult = selectPreferredVideoExportMimeType((mime) => mime === 'video/webm;codecs=vp9');
  assert.equal(webmResult.extension, 'webm');
  assert.equal(webmResult.formatLabel, 'WebM (VP9)');
});

