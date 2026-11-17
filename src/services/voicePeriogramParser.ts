/**
 * Voice Periogram Parser & Audio Feedback Engine
 * Handles instant 0ms local deterministic recognition of spoken dental probing commands in Brazilian Portuguese,
 * plus Web Audio API synthesized sonic feedback for hands-free clinical workflow.
 */

export interface PeriogramOperation {
  tooth: number;
  surface?: 'v' | 'p';
  index?: 0 | 1 | 2;
  field: 'mg' | 'ps' | 'pl' | 'ss' | 'mob' | 'imp' | 'furc';
  value: string | boolean;
}

export interface VoiceParseResult {
  operations: PeriogramOperation[];
  recognizedTooth?: number;
  summaryText: string;
}

// ----------------------------------------------------------------------------
// 1. Web Audio API Chimes (0 external assets, zero lag)
// ----------------------------------------------------------------------------
let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Gentle high-frequency confirmation chime (880Hz -> 1320Hz, 80ms)
 */
export function playVoiceConfirmationChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.08);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.1);
  } catch (e) {
    // Audio context not allowed or failed silently
  }
}

/**
 * Soft double-rising chime when microphone turns ON
 */
export function playVoiceStartChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, now); // C5
    osc.frequency.setValueAtTime(659.25, now + 0.08); // E5
    osc.frequency.setValueAtTime(783.99, now + 0.16); // G5

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.15, now + 0.03);
    gain.gain.setValueAtTime(0.12, now + 0.16);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.3);
  } catch (e) {}
}

/**
 * Subtle low double warning chime when input could not be understood
 */
export function playVoiceErrorChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(329.63, now); // E4
    osc.frequency.setValueAtTime(261.63, now + 0.08); // C4

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.1, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.22);
  } catch (e) {}
}

// ----------------------------------------------------------------------------
// 2. Portuguese Phonetic & Linguistic Normalizers
// ----------------------------------------------------------------------------

const WORD_TO_NUMBER: Record<string, number> = {
  'zero': 0, 'meio': 0.5,
  'um': 1, 'uma': 1, 'primeiro': 1,
  'dois': 2, 'duas': 2, 'segundo': 2,
  'três': 3, 'tres': 3, 'terceiro': 3,
  'quatro': 4,
  'cinco': 5,
  'seis': 6, 'meia': 6,
  'sete': 7,
  'oito': 8,
  'nove': 9,
  'dez': 10,
  'onze': 11, 'doze': 12, 'treze': 13, 'quatorze': 14, 'catorze': 14, 'quinze': 15,
  'dezesseis': 16, 'dezessete': 17, 'dezoito': 18,
  'vinte': 20, 'vinte e um': 21, 'vinte e dois': 22, 'vinte e três': 23, 'vinte e quatro': 24,
  'vinte e cinco': 25, 'vinte e seis': 26, 'vinte e sete': 27, 'vinte e oito': 28,
  'trinta': 30, 'trinta e um': 31, 'trinta e dois': 32, 'trinta e três': 33, 'trinta e quatro': 34,
  'trinta e cinco': 35, 'trinta e seis': 36, 'trinta e sete': 37, 'trinta e oito': 38,
  'quarenta': 40, 'quarenta e um': 41, 'quarenta e dois': 42, 'quarenta e três': 43, 'quarenta e quatro': 44,
  'quarenta e cinco': 45, 'quarenta e seis': 46, 'quarenta e sete': 47, 'quarenta e oito': 48,
};

// All valid adult FDI tooth numbers
const VALID_TEETH = new Set([
  18, 17, 16, 15, 14, 13, 12, 11,
  21, 22, 23, 24, 25, 26, 27, 28,
  48, 47, 46, 45, 44, 43, 42, 41,
  31, 32, 33, 34, 35, 36, 37, 38
]);

/**
 * Normalizes common speech recognition phonetic confusions in dentistry
 */
function normalizePhonetics(text: string): string {
  let cleaned = text.toLowerCase()
    .replace(/[,\.\-\/\\_\?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Normalize tooth verbalizations (both full words and digit-pairs):
  cleaned = cleaned
    .replace(/\b(dente\s+)?onze\b/g, '11')
    .replace(/\b(dente\s+)?doze\b/g, '12')
    .replace(/\b(dente\s+)?treze\b/g, '13')
    .replace(/\b(dente\s+)?quatorze\b/g, '14')
    .replace(/\b(dente\s+)?catorze\b/g, '14')
    .replace(/\b(dente\s+)?quinze\b/g, '15')
    .replace(/\b(dente\s+)?dezesseis\b/g, '16')
    .replace(/\b(dente\s+)?dezessete\b/g, '17')
    .replace(/\b(dente\s+)?dezoito\b/g, '18')
    .replace(/\b(dente\s+)?vinte\s+e\s+um\b/g, '21')
    .replace(/\b(dente\s+)?vinte\s+e\s+dois\b/g, '22')
    .replace(/\b(dente\s+)?vinte\s+e\s+tr[êe]s\b/g, '23')
    .replace(/\b(dente\s+)?vinte\s+e\s+quatro\b/g, '24')
    .replace(/\b(dente\s+)?vinte\s+e\s+cinco\b/g, '25')
    .replace(/\b(dente\s+)?vinte\s+e\s+seis\b/g, '26')
    .replace(/\b(dente\s+)?vinte\s+e\s+sete\b/g, '27')
    .replace(/\b(dente\s+)?vinte\s+e\s+oito\b/g, '28')
    .replace(/\b(dente\s+)?trinta\s+e\s+um\b/g, '31')
    .replace(/\b(dente\s+)?trinta\s+e\s+dois\b/g, '32')
    .replace(/\b(dente\s+)?trinta\s+e\s+tr[êe]s\b/g, '33')
    .replace(/\b(dente\s+)?trinta\s+e\s+quatro\b/g, '34')
    .replace(/\b(dente\s+)?trinta\s+e\s+cinco\b/g, '35')
    .replace(/\b(dente\s+)?trinta\s+e\s+seis\b/g, '36')
    .replace(/\b(dente\s+)?trinta\s+e\s+sete\b/g, '37')
    .replace(/\b(dente\s+)?trinta\s+e\s+oito\b/g, '38')
    .replace(/\b(dente\s+)?quarenta\s+e\s+um\b/g, '41')
    .replace(/\b(dente\s+)?quarenta\s+e\s+dois\b/g, '42')
    .replace(/\b(dente\s+)?quarenta\s+e\s+tr[êe]s\b/g, '43')
    .replace(/\b(dente\s+)?quarenta\s+e\s+quatro\b/g, '44')
    .replace(/\b(dente\s+)?quarenta\s+e\s+cinco\b/g, '45')
    .replace(/\b(dente\s+)?quarenta\s+e\s+seis\b/g, '46')
    .replace(/\b(dente\s+)?quarenta\s+e\s+sete\b/g, '47')
    .replace(/\b(dente\s+)?quarenta\s+e\s+oito\b/g, '48')
    .replace(/\bum\s+oito\b/g, '18')
    .replace(/\bum\s+sete\b/g, '17')
    .replace(/\bum\s+seis\b/g, '16')
    .replace(/\bum\s+cinco\b/g, '15')
    .replace(/\bum\s+quatro\b/g, '14')
    .replace(/\bum\s+três\b/g, '13')
    .replace(/\bum\s+tres\b/g, '13')
    .replace(/\bum\s+dois\b/g, '12')
    .replace(/\bum\s+um\b/g, '11')
    .replace(/\bdois\s+um\b/g, '21')
    .replace(/\bdois\s+dois\b/g, '22')
    .replace(/\bdois\s+três\b/g, '23')
    .replace(/\bdois\s+tres\b/g, '23')
    .replace(/\bdois\s+quatro\b/g, '24')
    .replace(/\bdois\s+cinco\b/g, '25')
    .replace(/\bdois\s+seis\b/g, '26')
    .replace(/\bdois\s+sete\b/g, '27')
    .replace(/\bdois\s+oito\b/g, '28')
    .replace(/\btrês\s+um\b/g, '31')
    .replace(/\btres\s+um\b/g, '31')
    .replace(/\btrês\s+dois\b/g, '32')
    .replace(/\btres\s+dois\b/g, '32')
    .replace(/\btrês\s+três\b/g, '33')
    .replace(/\btres\s+tres\b/g, '33')
    .replace(/\btrês\s+quatro\b/g, '34')
    .replace(/\bquatro\s+um\b/g, '41')
    .replace(/\bquatro\s+dois\b/g, '42')
    .replace(/\bquatro\s+três\b/g, '43')
    .replace(/\bquatro\s+tres\b/g, '43')
    .replace(/\bquatro\s+quatro\b/g, '44')
    .replace(/\bquatro\s+cinco\b/g, '45')
    .replace(/\bquatro\s+seis\b/g, '46')
    .replace(/\bquatro\s+sete\b/g, '47')
    .replace(/\bquatro\s+oito\b/g, '48');

  // Common dental acoustic transcript corrections:
  cleaned = cleaned
    .replace(/\bdigito vestibular\b/g, 'disto vestibular')
    .replace(/\bdisco vestibular\b/g, 'disto vestibular')
    .replace(/\bmetro vestibular\b/g, 'mesio vestibular')
    .replace(/\bmédio vestibular\b/g, 'mesio vestibular')
    .replace(/\bmeio vestibular\b/g, 'mesio vestibular')
    .replace(/\bdistal vestibular\b/g, 'disto vestibular')
    .replace(/\bmesial vestibular\b/g, 'mesio vestibular')
    .replace(/\bdistal palatina\b/g, 'disto palatina')
    .replace(/\bmesial palatina\b/g, 'mesio palatina')
    .replace(/\bdistal lingual\b/g, 'disto lingual')
    .replace(/\bmesial lingual\b/g, 'mesio lingual')
    .replace(/\bsangrou\b/g, 'sangramento')
    .replace(/\bsangrando\b/g, 'sangramento')
    .replace(/\bsangue\b/g, 'sangramento')
    .replace(/\bbiofilme\b/g, 'placa')
    .replace(/\bsem placa\b/g, 'placa não')
    .replace(/\bsem sangramento\b/g, 'sangramento não');

  return cleaned;
}

/**
 * Maps a site position (distal, centro, mesial) to visual 0..2 index depending on tooth quadrant
 * Quad 1 (18..11) & Quad 4 (48..41): [0: Distal, 1: Centro, 2: Mesial]
 * Quad 2 (21..28) & Quad 3 (31..38): [0: Mesial, 1: Centro, 2: Distal]
 */
function getVisualIndexForPosition(tooth: number, pos: 'distal' | 'centro' | 'mesial'): 0 | 1 | 2 {
  const isQuad1or4 = (tooth >= 11 && tooth <= 18) || (tooth >= 41 && tooth <= 48);
  if (pos === 'centro') return 1;
  if (pos === 'distal') {
    return isQuad1or4 ? 0 : 2;
  }
  // mesial
  return isQuad1or4 ? 2 : 0;
}

/**
 * Extracts a tooth number from text
 */
function extractToothNumber(text: string): number | null {
  // Look for "dente XX" or standalone 2-digit number (11-48)
  const denteMatch = text.match(/\bdente\s+(\d{2})\b/);
  if (denteMatch) {
    const num = parseInt(denteMatch[1], 10);
    if (VALID_TEETH.has(num)) return num;
  }

  // Look for direct digits
  const standaloneMatch = text.match(/\b([1-4][1-8])\b/);
  if (standaloneMatch) {
    const num = parseInt(standaloneMatch[1], 10);
    if (VALID_TEETH.has(num)) return num;
  }

  // Word-based numbers (e.g. "quarenta e seis", "dezesseis")
  for (const [word, val] of Object.entries(WORD_TO_NUMBER)) {
    if (VALID_TEETH.has(val) && new RegExp(`\\b${word}\\b`).test(text)) {
      return val;
    }
  }

  return null;
}

/**
 * Converts words or digits to an array of integers (e.g. "quatro três dois" -> [4, 3, 2])
 */
function extractProbingNumbers(text: string): number[] {
  const words = text.split(/\s+/);
  const numbers: number[] = [];

  for (const w of words) {
    if (/^\d+$/.test(w)) {
      const n = parseInt(w, 10);
      if (n >= 0 && n <= 15) numbers.push(n);
    } else if (WORD_TO_NUMBER[w] !== undefined && WORD_TO_NUMBER[w] <= 15) {
      numbers.push(WORD_TO_NUMBER[w]);
    }
  }

  return numbers;
}

// ----------------------------------------------------------------------------
// 3. Deterministic Local Voice Command Parser
// ----------------------------------------------------------------------------

export function parseVoiceCommandLocally(
  rawText: string,
  currentContextTooth?: number | null,
  currentContextSurface?: 'v' | 'p' | null
): VoiceParseResult | null {
  if (!rawText || !rawText.trim()) return null;

  const normalized = normalizePhonetics(rawText);
  const detectedTooth = extractToothNumber(normalized);
  const targetTooth = detectedTooth || currentContextTooth;

  if (!targetTooth) {
    // Cannot proceed without knowing which tooth we are probing
    return null;
  }

  // Remove the tooth number token from text so it doesn't get extracted as probing numbers!
  let textWithoutTooth = normalized;
  if (detectedTooth) {
    textWithoutTooth = normalized.replace(new RegExp(`\\b(dente\\s+)?${detectedTooth}\\b`, 'g'), ' ').replace(/\s+/g, ' ').trim();
  } else if (currentContextTooth) {
    textWithoutTooth = normalized.replace(new RegExp(`\\b(dente\\s+)?${currentContextTooth}\\b`, 'g'), ' ').replace(/\s+/g, ' ').trim();
  }

  const operations: PeriogramOperation[] = [];

  // Determine surface: Vestibular ('v') vs Palatina/Lingual ('p')
  let surface: 'v' | 'p' | null = null;
  if (/\b(vestibular|vest)\b/.test(normalized)) {
    surface = 'v';
  } else if (/\b(palatina|palatino|lingual|ling)\b/.test(normalized)) {
    surface = 'p';
  } else if (currentContextSurface) {
    surface = currentContextSurface;
  } else {
    surface = 'v';
  }

  // Determine specific position on the surface: mesial, distal, centro
  let pos: 'mesial' | 'distal' | 'centro' | null = null;
  if (/\b(mesio|mesial)\b/.test(normalized)) {
    pos = 'mesial';
  } else if (/\b(disto|distal)\b/.test(normalized)) {
    pos = 'distal';
  } else if (/\b(centro|central|medio|médio)\b/.test(normalized)) {
    pos = 'centro';
  }

  // 1. Probing Depth (PS)
  // Check if "profundidade" or "ps" or "sondagem" is mentioned
  const isDepthCommand = /\b(profundidade|ps|sondagem|bolsa)\b/.test(normalized);
  const isMarginCommand = /\b(margem|mg|recessao|recessão)\b/.test(normalized);

  // Extract numeric series from textWithoutTooth
  const numericValues = extractProbingNumbers(textWithoutTooth);

  if (surface && (isDepthCommand || (!isMarginCommand && numericValues.length > 0))) {
    if (numericValues.length >= 3) {
      // Direct 3-point entry: index 0, 1, 2
      operations.push({ tooth: targetTooth, surface, index: 0, field: 'ps', value: String(numericValues[0]) });
      operations.push({ tooth: targetTooth, surface, index: 1, field: 'ps', value: String(numericValues[1]) });
      operations.push({ tooth: targetTooth, surface, index: 2, field: 'ps', value: String(numericValues[2]) });
    } else if (numericValues.length === 1) {
      const idx = pos ? getVisualIndexForPosition(targetTooth, pos) : 1;
      operations.push({ tooth: targetTooth, surface, index: idx, field: 'ps', value: String(numericValues[0]) });
    }
  }

  // 2. Gingival Margin (MG)
  if (surface && isMarginCommand && numericValues.length > 0) {
    if (numericValues.length >= 3) {
      operations.push({ tooth: targetTooth, surface, index: 0, field: 'mg', value: String(numericValues[0]) });
      operations.push({ tooth: targetTooth, surface, index: 1, field: 'mg', value: String(numericValues[1]) });
      operations.push({ tooth: targetTooth, surface, index: 2, field: 'mg', value: String(numericValues[2]) });
    } else if (numericValues.length === 1) {
      const idx = pos ? getVisualIndexForPosition(targetTooth, pos) : 1;
      operations.push({ tooth: targetTooth, surface, index: idx, field: 'mg', value: String(numericValues[0]) });
    }
  }

  // 3. Bleeding on Probing (SS)
  if (/\b(sangramento|sangrou)\b/.test(normalized)) {
    const isNegative = /\b(não|sem|negativo)\s+sangramento\b/.test(normalized) || /\bsangramento\s+(não|negativo)\b/.test(normalized);
    const targetSurface = surface || 'v';
    const targetIndex = pos ? getVisualIndexForPosition(targetTooth, pos) : 1;
    operations.push({
      tooth: targetTooth,
      surface: targetSurface,
      index: targetIndex,
      field: 'ss',
      value: !isNegative
    });
  }

  // 4. Plaque (PL)
  if (/\b(placa)\b/.test(normalized)) {
    const isNegative = /\b(não|sem|negativo)\s+placa\b/.test(normalized) || /\bplaca\s+(não|negativo)\b/.test(normalized);
    const targetSurface = surface || 'v';
    const targetIndex = pos ? getVisualIndexForPosition(targetTooth, pos) : 1;
    operations.push({
      tooth: targetTooth,
      surface: targetSurface,
      index: targetIndex,
      field: 'pl',
      value: !isNegative
    });
  }

  // 5. Tooth Mobility
  if (/\b(mobilidade|mob)\b/.test(normalized)) {
    const mobMatch = normalized.match(/\b(mobilidade|mob)\s+(grau\s+)?(\d|um|dois|três|tres)\b/);
    if (mobMatch) {
      const valStr = mobMatch[3];
      const val = WORD_TO_NUMBER[valStr] !== undefined ? String(WORD_TO_NUMBER[valStr]) : valStr;
      operations.push({ tooth: targetTooth, field: 'mob', value: val });
    }
  }

  // 6. Furcation
  if (/\b(furca|furc)\b/.test(normalized)) {
    const furcMatch = normalized.match(/\b(furca|furc)\s+(grau\s+)?(\d|um|dois|três|tres)\b/);
    if (furcMatch) {
      const valStr = furcMatch[3];
      const val = WORD_TO_NUMBER[valStr] !== undefined ? String(WORD_TO_NUMBER[valStr]) : valStr;
      operations.push({ tooth: targetTooth, field: 'furc', value: val });
    }
  }

  // 7. Implant flag
  if (/\b(implante)\b/.test(normalized)) {
    const isNegative = /\b(sem|não)\s+implante\b/.test(normalized);
    operations.push({ tooth: targetTooth, field: 'imp', value: !isNegative });
  }

  if (operations.length === 0) {
    return null;
  }

  return {
    operations,
    recognizedTooth: targetTooth,
    summaryText: `Dente ${targetTooth}: ${operations.map(op => `${op.field.toUpperCase()}${op.surface ? `(${op.surface})` : ''}=${op.value}`).join(', ')}`
  };
}
