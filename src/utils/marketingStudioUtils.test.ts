import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBrandKitToProject,
  applyExtractedStyleToProject,
  auditStudioProjectCompliance,
  brandKitToCustomStyle,
  computeContrastTextColor,
  createProjectFromPreset,
  estimateSceneCutsFromSignatures,
  formatTimecode,
  getSceneAtTime,
  getSceneStartTime,
  getTotalDurationSeconds,
  getTotalFrames,
  hydrateStoredStudioProjects,
  parseExtractedStyleFromAI,
  parseReferenceLinkList,
  parseStudioProjectFromAI,
  quantizePixelsToPalette,
  resolveEffectivePalette,
  sanitizeStudioBrandKit,
  serializeStudioProjectsForStorage,
  STUDIO_FPS,
  STUDIO_PRESET_TEMPLATES,
} from './marketingStudioUtils';
import {
  detectPlatformFromUrl,
  isBlockedIpAddress,
  validateExternalReferenceUrl,
} from '../../api/_lib/urlSafety';
import type { ReferenceLinkMetadata, StudioMediaAsset } from '../types/marketingStudio';

test('timeline math computes total duration, frames, and active scene lookup accurately', () => {
  const project = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  assert.equal(getTotalDurationSeconds(project.scenes), 14);
  assert.equal(getTotalFrames(project.scenes), 14 * STUDIO_FPS);

  const atStart = getSceneAtTime(project.scenes, 0);
  assert.ok(atStart);
  assert.equal(atStart.sceneIndex, 0);
  assert.equal(atStart.localTimeSec, 0);
  assert.equal(atStart.progress, 0);

  const inSecond = getSceneAtTime(project.scenes, 5.5);
  assert.ok(inSecond);
  assert.equal(inSecond.sceneIndex, 1);
  assert.equal(inSecond.localTimeSec, 2);
  assert.equal(inSecond.progress, 0.5);

  const pastEnd = getSceneAtTime(project.scenes, 999);
  assert.ok(pastEnd);
  assert.equal(pastEnd.sceneIndex, 3);
  assert.equal(getSceneStartTime(project.scenes, 2), 7.5);
});

test('formatTimecode formats seconds into MM:SS.t deterministically', () => {
  assert.equal(formatTimecode(0), '00:00.0');
  assert.equal(formatTimecode(4.26), '00:04.2');
  assert.equal(formatTimecode(65.8), '01:05.8');
  assert.equal(formatTimecode(-5), '00:00.0');
});

test('parseStudioProjectFromAI sanitizes markdown-fenced JSON, validates assets, and preserves layoutSuggestionReason', () => {
  const base = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  const assets: StudioMediaAsset[] = [
    {
      id: 'asset_vid_1',
      name: 'consultorio.mp4',
      kind: 'video',
      url: 'blob:demo',
      mimeType: 'video/mp4',
      durationSec: 12,
    },
  ];

  const aiResponse = `\`\`\`json
  {
    "title": "Reels Clareamento Seguro",
    "format": "reels",
    "theme": "emerald-care",
    "summary": "Ajustei o roteiro para 2 cenas usando seu vídeo.",
    "layoutSuggestionReason": "Layout focado em mídia com legenda clara destaca o consultório.",
    "instagramCaption": "Cuidar do sorriso com acompanhamento clínico faz toda diferença.",
    "hashtags": ["odontologia", "#saudebucal"],
    "scenes": [
      {
        "title": "Clareamento com acompanhamento",
        "subtitle": "Segurança para o esmalte e conforto gengival.",
        "caption": "Avaliação prévia é essencial.",
        "durationSec": 99,
        "layout": "media-focus",
        "animation": "kinetic-pop",
        "transition": "zoom",
        "assetId": "asset_vid_1",
        "mediaTrimStartSec": 2,
        "mediaTrimEndSec": 8,
        "overlayOpacity": 2.5
      },
      {
        "title": "Agende sua consulta",
        "subtitle": "Fale com nossa equipe.",
        "caption": "WhatsApp na bio.",
        "durationSec": 0.2,
        "layout": "invalid-layout",
        "assetId": "non_existent_asset"
      }
    ]
  }
  \`\`\``;

  const { project, summary } = parseStudioProjectFromAI(aiResponse, base, assets);
  assert.equal(project.title, 'Reels Clareamento Seguro');
  assert.equal(project.theme, 'emerald-care');
  assert.equal(
    project.layoutSuggestionReason,
    'Layout focado em mídia com legenda clara destaca o consultório.'
  );
  assert.equal(project.scenes.length, 2);
  assert.equal(project.scenes[0].durationSec, 15);
  assert.equal(project.scenes[0].overlayOpacity, 0.85);
  assert.equal(project.scenes[0].assetId, 'asset_vid_1');
  assert.equal(project.scenes[0].mediaTrimStartSec, 2);
  assert.equal(project.scenes[0].mediaTrimEndSec, 8);
  assert.equal(project.scenes[1].durationSec, 1.5);
  assert.equal(project.scenes[1].layout, 'educational');
  assert.equal(project.scenes[1].assetId, null);
  assert.deepEqual(project.hashtags, ['#odontologia', '#saudebucal']);
  assert.match(summary, /2 cenas/);
});

test('parseReferenceLinkList extracts, deduplicates, and caps up to 3 reference links', () => {
  const parsed = parseReferenceLinkList(
    'https://www.instagram.com/reel/abc123/ instagram.com/p/def456/\nhttps://www.instagram.com/reel/abc123/, https://youtube.com/shorts/xyz789 https://tiktok.com/@clinic/video/123'
  );
  assert.deepEqual(parsed, [
    'https://www.instagram.com/reel/abc123/',
    'https://instagram.com/p/def456/',
    'https://youtube.com/shorts/xyz789',
  ]);
  assert.deepEqual(parseReferenceLinkList('not a link'), []);
});

test('parseExtractedStyleFromAI sanitizes colors, typography, image style, and applies custom style to project', () => {
  const meta: ReferenceLinkMetadata = {
    url: 'https://www.instagram.com/reel/abc123/',
    platform: 'Instagram Reels',
    formatHint: 'reels',
    title: 'Referência Editorial',
    description: 'Reels minimalista',
    metadataRestricted: false,
  };

  const style = parseExtractedStyleFromAI(
    JSON.stringify({
      styleName: 'Editorial Areia & Grafite',
      styleNotes: 'Ritmo ágil com serifa editorial elegante.',
      typographyNotes: 'Serifa editorial de alto contraste nos títulos e sans limpa nas legendas.',
      imageStyle: 'Fotografia clínica natural com luz difusa, tons quentes e foco no sorriso.',
      motionNotes: 'Zoom lento contínuo com corte seco entre cenas.',
      captionNotes: 'Legenda cinética com palavra destacada em laranja.',
      recommendedFormat: 'reels',
      recommendedLayout: 'quote',
      recommendedAnimation: 'kinetic-pop',
      recommendedTransition: 'slide-up',
      recommendedPaceSec: 2.5,
      fontStyle: 'editorial-serif',
      palette: {
        bgPrimary: '#f4efe6',
        bgSecondary: '#e5ddd0',
        textPrimary: '#1a1816',
        textSecondary: '#55504a',
        accent: '#a44c1c',
        accentText: 'not-a-hex',
        isDark: false,
      },
    }),
    meta,
    [
      'https://www.instagram.com/reel/abc123/',
      'https://www.instagram.com/p/def456/',
    ]
  );

  assert.equal(style.palette.bgPrimary, '#F4EFE6');
  assert.equal(style.palette.accentText, '#FFFFFF');
  assert.equal(style.fontStyle, 'editorial-serif');
  assert.equal(style.recommendedPaceSec, 2.5);
  assert.match(style.typographyNotes, /Serifa editorial/);
  assert.match(style.imageStyle, /Fotografia clínica/);
  assert.match(style.motionNotes || '', /Zoom lento/);
  assert.match(style.captionNotes || '', /cinética/);
  assert.equal(style.sourceUrls?.length, 2);

  const base = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  const styled = applyExtractedStyleToProject(base, style);
  assert.equal(styled.customStyle?.styleName, 'Editorial Areia & Grafite');
  // Ritmo aplicado com variação: hook mais curto, miolo no ritmo, encerramento mais longo
  assert.equal(styled.scenes[0].durationSec, 2);
  if (styled.scenes.length >= 3) {
    assert.equal(styled.scenes[1].durationSec, 2.5);
    assert.equal(styled.scenes[styled.scenes.length - 1].durationSec, 3.1);
  }
  assert.equal(styled.scenes[0].animation, 'kinetic-pop');
  assert.match(styled.layoutSuggestionReason || '', /2 links de referência/);

  const resolvedPalette = resolveEffectivePalette(styled);
  assert.equal(resolvedPalette.bgPrimary, '#F4EFE6');
  assert.equal(resolvedPalette.accent, '#A44C1C');
});

test('quantizePixelsToPalette measures dominant dark palette and saturated accent from pixels', () => {
  const samples: Array<{ r: number; g: number; b: number }> = [];
  const push = (r: number, g: number, b: number, n: number) => {
    for (let i = 0; i < n; i++) samples.push({ r, g, b });
  };
  push(18, 20, 26, 600); // fundo escuro dominante
  push(240, 242, 245, 260); // texto claro
  push(212, 120, 40, 140); // destaque saturado
  push(90, 95, 110, 80); // secundário
  const palette = quantizePixelsToPalette(samples);
  assert.ok(palette);
  assert.equal(palette.isDark, true);
  assert.match(palette.bgPrimary, /^#[0-9A-F]{6}$/);
  assert.ok(palette.accentText === '#FFFFFF' || palette.accentText === '#141210');
  // Amostra insignificante nao gera paleta
  assert.equal(quantizePixelsToPalette([{ r: 1, g: 2, b: 3 }]), null);
});

test('estimateSceneCutsFromSignatures counts only large frame changes as cuts', () => {
  const dark = [0.1, 0.1, 0.1, 0.1];
  const dark2 = [0.12, 0.11, 0.1, 0.12];
  const bright = [0.9, 0.9, 0.85, 0.9];
  const bright2 = [0.88, 0.9, 0.9, 0.87];
  assert.equal(estimateSceneCutsFromSignatures([dark, dark2, bright, bright2]), 1);
  assert.equal(estimateSceneCutsFromSignatures([dark, dark2]), 0);
});

test('urlSafety blocks private/loopback/metadata IPs and non-allowlisted hosts while accepting social links', () => {
  assert.equal(isBlockedIpAddress('127.0.0.1'), true);
  assert.equal(isBlockedIpAddress('169.254.169.254'), true);
  assert.equal(isBlockedIpAddress('10.0.0.5'), true);
  assert.equal(isBlockedIpAddress('192.168.1.10'), true);
  assert.equal(isBlockedIpAddress('172.16.0.1'), true);
  assert.equal(isBlockedIpAddress('::1'), true);
  assert.equal(isBlockedIpAddress('::ffff:127.0.0.1'), true);
  assert.equal(isBlockedIpAddress('8.8.8.8'), false);

  assert.equal(validateExternalReferenceUrl('http://localhost:3000/admin').ok, false);
  assert.equal(validateExternalReferenceUrl('http://169.254.169.254/latest').ok, false);
  assert.equal(validateExternalReferenceUrl('javascript:alert(1)').ok, false);
  assert.equal(validateExternalReferenceUrl('https://evil-internal.example.com').ok, false);

  const igReel = validateExternalReferenceUrl('https://www.instagram.com/reel/C9xyz123/');
  assert.equal(igReel.ok, true);
  if (igReel.ok) {
    assert.deepEqual(detectPlatformFromUrl(igReel.url), {
      platform: 'Instagram Reels',
      formatHint: 'reels',
    });
  }

  const igStory = validateExternalReferenceUrl('https://www.instagram.com/stories/clinica/12345/');
  assert.equal(igStory.ok, true);
  if (igStory.ok) {
    assert.deepEqual(detectPlatformFromUrl(igStory.url), {
      platform: 'Instagram Story',
      formatHint: 'story',
    });
  }

  const ytShort = validateExternalReferenceUrl('https://www.youtube.com/shorts/abcd1234');
  assert.equal(ytShort.ok, true);
  if (ytShort.ok) {
    assert.deepEqual(detectPlatformFromUrl(ytShort.url), {
      platform: 'YouTube Shorts',
      formatHint: 'reels',
    });
  }
});

test('auditStudioProjectCompliance catches forbidden CFO terms and missing CRO', () => {
  const project = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  project.scenes[0].title = 'Antes e depois com 50% off garantido!';
  project.instagramCaption = 'Tratamento 100% indolor por R$ 299.';

  const issuesNoCro = auditStudioProjectCompliance(project, { cro: '' });
  assert.ok(issuesNoCro.some((i) => i.source === 'Cena 1' && i.severity === 'warning'));
  assert.ok(
    issuesNoCro.some((i) => i.source === 'Legenda Instagram' && i.severity === 'warning')
  );
  assert.ok(issuesNoCro.some((i) => i.source === 'Identificação CFO' && i.severity === 'info'));

  const cleanProject = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  const cleanIssues = auditStudioProjectCompliance(cleanProject, { cro: 'CRO-SP 12345' });
  assert.equal(cleanIssues.length, 0);
});

test('serialize and hydrate preserve valid studio projects, scheduling metadata, strip thumbnails, and cap counts', () => {
  const many = Array.from({ length: 30 }, (_, idx) => {
    const p = createProjectFromPreset(
      STUDIO_PRESET_TEMPLATES[idx % STUDIO_PRESET_TEMPLATES.length]
    );
    p.title = `Projeto ${idx + 1}`;
    if (idx === 0) {
      p.scheduledDate = '2026-12-10';
      p.scheduledTime = '18:30';
      p.publishStatus = 'scheduled';
    }
    return p;
  });

  const serialized = serializeStudioProjectsForStorage(many);
  assert.equal(serialized.length, 24);

  const hydrated = hydrateStoredStudioProjects([...serialized, { broken: true }]);
  assert.equal(hydrated.length, 24);
  assert.equal(hydrated[0].title, 'Projeto 1');
  assert.equal(hydrated[0].scheduledDate, '2026-12-10');
  assert.equal(hydrated[0].scheduledTime, '18:30');
  assert.equal(hydrated[0].publishStatus, 'scheduled');
});

test('sanitizeStudioBrandKit validates colors, rejects unsafe logos, and applies identity to projects', () => {
  const sanitized = sanitizeStudioBrandKit({
    enabled: true,
    palette: {
      primary: '#0369a1',
      secondary: 'invalid',
      background: '#0f172a',
      text: '#f8fafc',
      isDark: true,
    },
    headingFont: 'editorial-serif',
    bodyFont: 'outfit',
    useClinicLogo: false,
    customLogoDataUrl: 'javascript:alert(1)',
    logoPosition: 'top',
    brandVoiceNotes: '  Visual elegante e humano  ',
  });

  assert.equal(sanitized.palette.primary, '#0369A1');
  assert.equal(sanitized.palette.secondary, '#1C1F26');
  assert.equal(sanitized.headingFont, 'editorial-serif');
  assert.equal(sanitized.bodyFont, 'outfit');
  assert.equal(sanitized.customLogoDataUrl, null);
  assert.equal(sanitized.logoPosition, 'top');
  assert.equal(sanitized.brandVoiceNotes, 'Visual elegante e humano');

  assert.equal(computeContrastTextColor('#0F172A'), '#FFFFFF');
  assert.equal(computeContrastTextColor('#F8FAFC'), '#141210');

  const style = brandKitToCustomStyle(sanitized, 'Clínica OdontoVida');
  assert.equal(style.palette.accent, '#0369A1');
  assert.equal(style.fontStyle, 'editorial-serif');
  assert.equal(style.bodyFont, 'outfit');

  const base = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);
  const branded = applyBrandKitToProject(base, sanitized, 'Clínica OdontoVida');
  assert.equal(branded.brandOverlay.showLogo, true);
  assert.equal(branded.brandOverlay.position, 'top');
  assert.equal(resolveEffectivePalette(branded).accent, '#0369A1');
});

test('parseStudioProjectFromAI handles wrapped project objects, prose fences, and trailing commas', () => {
  const base = createProjectFromPreset(STUDIO_PRESET_TEMPLATES[0]);

  const wrappedWithNoise = `Aqui está a proposta:\n\`\`\`json
  {
    "summary": "Projeto com wrapper",
    "project": {
      "title": "Higiene Bucal Diária",
      "format": "post",
      "theme": "editorial-warm",
      "scenes": [
        {
          "title": "Fio dental todos os dias",
          "subtitle": "Previna inflamações gengivais com rotina simples.",
          "caption": "Avaliação periódica.",
          "durationSec": 4,
          "layout": "educational",
        },
      ],
    },
  }
  \`\`\`\nNota: formato válido {post}.`;

  const parsedWrapped = parseStudioProjectFromAI(wrappedWithNoise, base, []);
  assert.equal(parsedWrapped.project.title, 'Higiene Bucal Diária');
  assert.equal(parsedWrapped.project.scenes.length, 1);
  assert.equal(parsedWrapped.summary, 'Projeto com wrapper');

  const scenesArrayOnly = JSON.stringify([
    {
      title: 'Retorno preventivo',
      subtitle: 'Cuidado contínuo para saúde bucal.',
      durationSec: 3.5,
    },
  ]);
  const parsedArray = parseStudioProjectFromAI(scenesArrayOnly, base, []);
  assert.equal(parsedArray.project.scenes[0].title, 'Retorno preventivo');
});
