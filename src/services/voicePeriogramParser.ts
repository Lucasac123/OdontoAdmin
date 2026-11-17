/**
 * Voice Periogram Parser & Audio Feedback Engine
 * Local, deterministic, zero-latency clinical voice parser in Brazilian Portuguese.
 * Provides instant recognition of dental probing commands and Web Audio API synthesized feedback.
 */

export type VoiceActionType =
  | 'apply_data'
  | 'set_tooth'
  | 'set_surface'
  | 'toggle_surface'
  | 'next_tooth'
  | 'prev_tooth'
  | 'clear_tooth'
  | 'save_periogram';

export interface PeriogramOperation {
  tooth: number;
  surface?: 'v' | 'p';
  index?: 0 | 1 | 2;
  field: 'mg' | 'ps' | 'pl' | 'ss' | 'mob' | 'imp' | 'furc';
  value: string | boolean;
}

export interface VoiceParseResult {
  actionType: VoiceActionType;
  operations: PeriogramOperation[];
  recognizedTooth?: number;
  targetSurface?: 'v' | 'p';
  summaryText: string;
  autoAdvance?: boolean;
}

// ----------------------------------------------------------------------------
// 1. Audio Feedback (Web Audio API & SpeechSynthesis)
// ----------------------------------------------------------------------------
let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  } catch (e) {
    // AudioContext blocked or unsupported
  }
  return audioCtx;
}

/**
 * High-pitch double affirmative chime (880Hz -> 1320Hz)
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
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.07);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.1);
  } catch (e) {}
}

/**
 * Soft rising triad chime when microphone turns ON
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
    osc.frequency.setValueAtTime(659.25, now + 0.07); // E5
    osc.frequency.setValueAtTime(783.99, now + 0.14); // G5

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.02);
    gain.gain.setValueAtTime(0.12, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.25);
  } catch (e) {}
}

/**
 * Subtle low double tone when a command could not be parsed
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
    gain.gain.linearRampToValueAtTime(0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.2);
  } catch (e) {}
}

/**
 * Gentle soft tone when navigating to next or previous tooth
 */
export function playVoiceNavChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(659.25, now); // E5
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.06); // A5

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.08);
  } catch (e) {}
}

/**
 * Synthesizes short spoken confirmation in Brazilian Portuguese
 */
export function speakVoiceFeedback(text: string): void {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pt-BR';
    utterance.rate = 1.25;
    utterance.pitch = 1.0;
    utterance.volume = 0.85;
    window.speechSynthesis.speak(utterance);
  } catch (e) {}
}

// ----------------------------------------------------------------------------
// 2. Dental Tooth Constants & Clinical Sequence Navigation
// ----------------------------------------------------------------------------

export const UPPER_TEETH = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
export const LOWER_TEETH = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

export const VALID_TEETH = new Set([...UPPER_TEETH, ...LOWER_TEETH]);

// Standard clinical probing paths:
// 1. Arcada Superior Vestibular: 18 -> 28
export const PERIO_SEQUENCE_UPPER_V = UPPER_TEETH;
// 2. Arcada Superior Palatina: 28 -> 18
export const PERIO_SEQUENCE_UPPER_P = [...UPPER_TEETH].reverse();
// 3. Arcada Inferior Vestibular: 48 -> 38
export const PERIO_SEQUENCE_LOWER_V = LOWER_TEETH;
// 4. Arcada Inferior Lingual: 38 -> 48
export const PERIO_SEQUENCE_LOWER_P = [...LOWER_TEETH].reverse();

/**
 * Returns the next tooth in clinical examination order, skipping missing teeth
 */
export function getNextClinicalTooth(
  currentTooth: number,
  currentSurface: 'v' | 'p',
  missingTeeth?: Set<number>
): { nextTooth: number; nextSurface: 'v' | 'p' } {
  const isUpper = (currentTooth >= 11 && currentTooth <= 28);
  const seq = isUpper
    ? (currentSurface === 'v' ? PERIO_SEQUENCE_UPPER_V : PERIO_SEQUENCE_UPPER_P)
    : (currentSurface === 'v' ? PERIO_SEQUENCE_LOWER_V : PERIO_SEQUENCE_LOWER_P);

  const currIdx = seq.indexOf(currentTooth);
  if (currIdx !== -1) {
    for (let i = currIdx + 1; i < seq.length; i++) {
      const candidate = seq[i];
      if (!missingTeeth || !missingTeeth.has(candidate)) {
        return { nextTooth: candidate, nextSurface: currentSurface };
      }
    }
  }

  // If at the end of the current arch/surface sequence:
  if (isUpper && currentSurface === 'v') {
    const nextSeq = PERIO_SEQUENCE_UPPER_P;
    for (const cand of nextSeq) {
      if (!missingTeeth || !missingTeeth.has(cand)) {
        return { nextTooth: cand, nextSurface: 'p' };
      }
    }
  } else if (isUpper && currentSurface === 'p') {
    const nextSeq = PERIO_SEQUENCE_LOWER_V;
    for (const cand of nextSeq) {
      if (!missingTeeth || !missingTeeth.has(cand)) {
        return { nextTooth: cand, nextSurface: 'v' };
      }
    }
  } else if (!isUpper && currentSurface === 'v') {
    const nextSeq = PERIO_SEQUENCE_LOWER_P;
    for (const cand of nextSeq) {
      if (!missingTeeth || !missingTeeth.has(cand)) {
        return { nextTooth: cand, nextSurface: 'p' };
      }
    }
  }

  return { nextTooth: currentTooth, nextSurface: currentSurface };
}

/**
 * Returns the previous tooth in clinical examination order, skipping missing teeth
 */
export function getPrevClinicalTooth(
  currentTooth: number,
  currentSurface: 'v' | 'p',
  missingTeeth?: Set<number>
): { prevTooth: number; prevSurface: 'v' | 'p' } {
  const isUpper = (currentTooth >= 11 && currentTooth <= 28);
  const seq = isUpper
    ? (currentSurface === 'v' ? PERIO_SEQUENCE_UPPER_V : PERIO_SEQUENCE_UPPER_P)
    : (currentSurface === 'v' ? PERIO_SEQUENCE_LOWER_V : PERIO_SEQUENCE_LOWER_P);

  const currIdx = seq.indexOf(currentTooth);
  if (currIdx > 0) {
    for (let i = currIdx - 1; i >= 0; i--) {
      const candidate = seq[i];
      if (!missingTeeth || !missingTeeth.has(candidate)) {
        return { prevTooth: candidate, prevSurface: currentSurface };
      }
    }
  }

  return { prevTooth: currentTooth, prevSurface: currentSurface };
}

/**
 * Maps site position (distal, centro, mesial) to visual table index 0..2
 * Quad 1 (18..11) & Quad 4 (48..41): [0: Distal, 1: Centro, 2: Mesial]
 * Quad 2 (21..28) & Quad 3 (31..38): [0: Mesial, 1: Centro, 2: Distal]
 */
export function getVisualIndexForPosition(tooth: number, pos: 'distal' | 'centro' | 'mesial'): 0 | 1 | 2 {
  const isQuad1or4 = (tooth >= 11 && tooth <= 18) || (tooth >= 41 && tooth <= 48);
  if (pos === 'centro') return 1;
  if (pos === 'distal') {
    return isQuad1or4 ? 0 : 2;
  }
  return isQuad1or4 ? 2 : 0;
}

// ----------------------------------------------------------------------------
// 3. Portuguese Spoken Number Dictionary & Phonetic Normalizer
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
  'vinte': 20, 'vinte e um': 21, 'vinte e dois': 22, 'vinte e três': 23, 'vinte e tres': 23, 'vinte e quatro': 24,
  'vinte e cinco': 25, 'vinte e seis': 26, 'vinte e sete': 27, 'vinte e oito': 28,
  'trinta': 30, 'trinta e um': 31, 'trinta e dois': 32, 'trinta e três': 33, 'trinta e tres': 33, 'trinta e quatro': 34,
  'trinta e cinco': 35, 'trinta e seis': 36, 'trinta e sete': 37, 'trinta e oito': 38,
  'quarenta': 40, 'quarenta e um': 41, 'quarenta e dois': 42, 'quarenta e três': 43, 'quarenta e tres': 43, 'quarenta e quatro': 44,
  'quarenta e cinco': 45, 'quarenta e seis': 46, 'quarenta e sete': 47, 'quarenta e oito': 48,
};

/**
 * Normalizes speech recognition output in Brazilian Portuguese
 */
export function normalizePhonetics(text: string): string {
  let cleaned = text.toLowerCase()
    .replace(/[,\.\-\/\\_\?\!\;\:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Normalize hundred spoken sequences that speech-to-text might output:
  cleaned = cleaned
    .replace(/\bcento e vinte e tr[êe]s\b/g, '1 2 3')
    .replace(/\bcento e vinte e dois\b/g, '1 2 2')
    .replace(/\bcento e vinte e um\b/g, '1 2 1')
    .replace(/\bcento e doze\b/g, '1 1 2')
    .replace(/\bcento e onze\b/g, '1 1 1')
    .replace(/\bcento e um\b/g, '1 0 1')
    .replace(/\bduzentos e vinte e tr[êe]s\b/g, '2 2 3')
    .replace(/\bduzentos e doze\b/g, '2 1 2')
    .replace(/\btrezentos e vinte e tr[êe]s\b/g, '3 2 3')
    .replace(/\btrezentos e trinta e tr[êe]s\b/g, '3 3 3')
    .replace(/\bquatrocentos e trinta e quatro\b/g, '4 3 4');

  // Tooth number verbalizations:
  cleaned = cleaned
    .replace(/\b(dente\s+)?onze\b/g, 'dente 11')
    .replace(/\b(dente\s+)?doze\b/g, 'dente 12')
    .replace(/\b(dente\s+)?treze\b/g, 'dente 13')
    .replace(/\b(dente\s+)?quatorze\b/g, 'dente 14')
    .replace(/\b(dente\s+)?catorze\b/g, 'dente 14')
    .replace(/\b(dente\s+)?quinze\b/g, 'dente 15')
    .replace(/\b(dente\s+)?dezesseis\b/g, 'dente 16')
    .replace(/\b(dente\s+)?dezessete\b/g, 'dente 17')
    .replace(/\b(dente\s+)?dezoito\b/g, 'dente 18')
    .replace(/\b(dente\s+)?vinte\s+e\s+um\b/g, 'dente 21')
    .replace(/\b(dente\s+)?vinte\s+e\s+dois\b/g, 'dente 22')
    .replace(/\b(dente\s+)?vinte\s+e\s+tr[êe]s\b/g, 'dente 23')
    .replace(/\b(dente\s+)?vinte\s+e\s+quatro\b/g, 'dente 24')
    .replace(/\b(dente\s+)?vinte\s+e\s+cinco\b/g, 'dente 25')
    .replace(/\b(dente\s+)?vinte\s+e\s+seis\b/g, 'dente 26')
    .replace(/\b(dente\s+)?vinte\s+e\s+sete\b/g, 'dente 27')
    .replace(/\b(dente\s+)?vinte\s+e\s+oito\b/g, 'dente 28')
    .replace(/\b(dente\s+)?trinta\s+e\s+um\b/g, 'dente 31')
    .replace(/\b(dente\s+)?trinta\s+e\s+dois\b/g, 'dente 32')
    .replace(/\b(dente\s+)?trinta\s+e\s+tr[êe]s\b/g, 'dente 33')
    .replace(/\b(dente\s+)?trinta\s+e\s+quatro\b/g, 'dente 34')
    .replace(/\b(dente\s+)?trinta\s+e\s+cinco\b/g, 'dente 35')
    .replace(/\b(dente\s+)?trinta\s+e\s+seis\b/g, 'dente 36')
    .replace(/\b(dente\s+)?trinta\s+e\s+sete\b/g, 'dente 37')
    .replace(/\b(dente\s+)?trinta\s+e\s+oito\b/g, 'dente 38')
    .replace(/\b(dente\s+)?quarenta\s+e\s+um\b/g, 'dente 41')
    .replace(/\b(dente\s+)?quarenta\s+e\s+dois\b/g, 'dente 42')
    .replace(/\b(dente\s+)?quarenta\s+e\s+tr[êe]s\b/g, 'dente 43')
    .replace(/\b(dente\s+)?quarenta\s+e\s+quatro\b/g, 'dente 44')
    .replace(/\b(dente\s+)?quarenta\s+e\s+cinco\b/g, 'dente 45')
    .replace(/\b(dente\s+)?quarenta\s+e\s+seis\b/g, 'dente 46')
    .replace(/\b(dente\s+)?quarenta\s+e\s+sete\b/g, 'dente 47')
    .replace(/\b(dente\s+)?quarenta\s+e\s+oito\b/g, 'dente 48');

  // Spoken digit-pairs (e.g. "dente um seis", "dente dois um", "um oito"):
  cleaned = cleaned
    .replace(/\bdente\s+um\s+oito\b/g, 'dente 18')
    .replace(/\bdente\s+um\s+sete\b/g, 'dente 17')
    .replace(/\bdente\s+um\s+seis\b/g, 'dente 16')
    .replace(/\bdente\s+um\s+cinco\b/g, 'dente 15')
    .replace(/\bdente\s+um\s+quatro\b/g, 'dente 14')
    .replace(/\bdente\s+um\s+tr[êe]s\b/g, 'dente 13')
    .replace(/\bdente\s+um\s+dois\b/g, 'dente 12')
    .replace(/\bdente\s+um\s+um\b/g, 'dente 11')
    .replace(/\bdente\s+dois\s+um\b/g, 'dente 21')
    .replace(/\bdente\s+dois\s+dois\b/g, 'dente 22')
    .replace(/\bdente\s+dois\s+tr[êe]s\b/g, 'dente 23')
    .replace(/\bdente\s+dois\s+quatro\b/g, 'dente 24')
    .replace(/\bdente\s+dois\s+cinco\b/g, 'dente 25')
    .replace(/\bdente\s+dois\s+seis\b/g, 'dente 26')
    .replace(/\bdente\s+dois\s+sete\b/g, 'dente 27')
    .replace(/\bdente\s+dois\s+oito\b/g, 'dente 28')
    .replace(/\bdente\s+tr[êe]s\s+um\b/g, 'dente 31')
    .replace(/\bdente\s+tr[êe]s\s+dois\b/g, 'dente 32')
    .replace(/\bdente\s+tr[êe]s\s+tr[êe]s\b/g, 'dente 33')
    .replace(/\bdente\s+tr[êe]s\s+quatro\b/g, 'dente 34')
    .replace(/\bdente\s+tr[êe]s\s+cinco\b/g, 'dente 35')
    .replace(/\bdente\s+tr[êe]s\s+seis\b/g, 'dente 36')
    .replace(/\bdente\s+tr[êe]s\s+sete\b/g, 'dente 37')
    .replace(/\bdente\s+tr[êe]s\s+oito\b/g, 'dente 38')
    .replace(/\bdente\s+quatro\s+um\b/g, 'dente 41')
    .replace(/\bdente\s+quatro\s+dois\b/g, 'dente 42')
    .replace(/\bdente\s+quatro\s+tr[êe]s\b/g, 'dente 43')
    .replace(/\bdente\s+quatro\s+quatro\b/g, 'dente 44')
    .replace(/\bdente\s+quatro\s+cinco\b/g, 'dente 45')
    .replace(/\bdente\s+quatro\s+seis\b/g, 'dente 46')
    .replace(/\bdente\s+quatro\s+sete\b/g, 'dente 47')
    .replace(/\bdente\s+quatro\s+oito\b/g, 'dente 48');

  // Separated digits when preceded by "dente" (e.g. "dente 1 6" -> "dente 16"):
  cleaned = cleaned.replace(/\bdente\s+([1-4])\s+([1-8])\b/g, 'dente $1$2');

  // Dental acoustic transcript corrections:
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
    .replace(/\bbiofilme\b/g, 'placa');

  return cleaned.replace(/\s+/g, ' ').trim();
}

/**
 * Extracts a tooth number from text
 */
export function extractToothNumber(text: string): number | null {
  // 1. Explicit "dente XX"
  const denteMatch = text.match(/\bdente\s+(\d{2})\b/);
  if (denteMatch) {
    const num = parseInt(denteMatch[1], 10);
    if (VALID_TEETH.has(num)) return num;
  }

  // 2. Explicit "dente X X"
  const denteSplitMatch = text.match(/\bdente\s+([1-4])\s*([1-8])\b/);
  if (denteSplitMatch) {
    const num = parseInt(`${denteSplitMatch[1]}${denteSplitMatch[2]}`, 10);
    if (VALID_TEETH.has(num)) return num;
  }

  // 3. Standalone two-digit number at the beginning or end of text (e.g. "16 vestibular", "dente 16")
  const startMatch = text.match(/^([1-4][1-8])\b/);
  if (startMatch) {
    const num = parseInt(startMatch[1], 10);
    if (VALID_TEETH.has(num)) return num;
  }

  const endMatch = text.match(/\b([1-4][1-8])$/);
  if (endMatch) {
    const num = parseInt(endMatch[1], 10);
    if (VALID_TEETH.has(num)) return num;
  }

  return null;
}

/**
 * Extracts probing / margin numbers from a text segment.
 * Handles joined 3-digit sequences ("323" -> [3, 2, 3]), words ("três dois três"), and decimals ("0.5").
 */
export function extractNumbersFromSegment(text: string): number[] {
  if (!text || !text.trim()) return [];

  // Expand joined 3-digit numbers (e.g. "323" -> "3 2 3", "434" -> "4 3 4", "000" -> "0 0 0")
  let expanded = text.replace(/\b([0-9])([0-9])([0-9])\b/g, '$1 $2 $3');

  const tokens = expanded.split(/\s+/);
  const result: number[] = [];

  for (const token of tokens) {
    if (!token) continue;

    // Check direct numeric value (including decimals like 0.5)
    if (/^\d+(\.\d+)?$/.test(token)) {
      const val = parseFloat(token);
      if (val >= 0 && val <= 15) {
        result.push(val);
      }
    } else if (WORD_TO_NUMBER[token] !== undefined && WORD_TO_NUMBER[token] <= 15) {
      result.push(WORD_TO_NUMBER[token]);
    }
  }

  return result;
}

// ----------------------------------------------------------------------------
// 4. Deterministic Clinical Voice Command Parser
// ----------------------------------------------------------------------------

export function parseVoiceCommandLocally(
  rawText: string,
  currentContextTooth?: number | null,
  currentContextSurface?: 'v' | 'p' | null
): VoiceParseResult | null {
  if (!rawText || !rawText.trim()) return null;

  const normalized = normalizePhonetics(rawText);

  // --------------------------------------------------------------------------
  // A. System & Navigation Commands
  // --------------------------------------------------------------------------

  // 1. Next Tooth ("próximo", "avançar", "próximo dente", "seguinte")
  if (/\b(pr[oó]ximo|pr[oó]ximo\s+dente|avan[cç]ar|avan[cç]a|seguinte|frente)\b/i.test(normalized)) {
    return {
      actionType: 'next_tooth',
      operations: [],
      summaryText: 'Próximo dente'
    };
  }

  // 2. Previous Tooth ("anterior", "voltar", "dente anterior")
  if (/\b(anterior|dente\s+anterior|voltar|volta|retornar|atr[aá]s)\b/i.test(normalized)) {
    return {
      actionType: 'prev_tooth',
      operations: [],
      summaryText: 'Dente anterior'
    };
  }

  // 3. Toggle Surface ("trocar face", "outra face", "virar face")
  if (/\b(trocar\s+face|virar\s+face|outra\s+face|mudar\s+face)\b/i.test(normalized)) {
    const newSurface = currentContextSurface === 'p' ? 'v' : 'p';
    return {
      actionType: 'toggle_surface',
      operations: [],
      targetSurface: newSurface,
      summaryText: `Face alternada para ${newSurface === 'v' ? 'Vestibular' : 'Palatina/Lingual'}`
    };
  }

  // 4. Clear Tooth ("limpar dente", "zerar dente", "limpar medidas")
  if (/\b(limpar\s+dente|zerar\s+dente|apagar\s+dente|limpar\s+medidas|zerar\s+medidas|limpar|zerar)\b/i.test(normalized)) {
    return {
      actionType: 'clear_tooth',
      operations: [],
      recognizedTooth: currentContextTooth || undefined,
      summaryText: `Medidas do dente ${currentContextTooth || ''} limpas`
    };
  }

  // 5. Save Periogram ("salvar", "salvar periograma")
  if (/\b(salvar|salvar\s+periograma|gravar)\b/i.test(normalized)) {
    return {
      actionType: 'save_periogram',
      operations: [],
      summaryText: 'Salvando periograma...'
    };
  }

  // --------------------------------------------------------------------------
  // B. Tooth Identification & Surface Detection
  // --------------------------------------------------------------------------

  const detectedTooth = extractToothNumber(normalized);
  const targetTooth = detectedTooth || currentContextTooth || null;

  // Determine surface: Vestibular ('v') vs Palatina/Lingual ('p')
  let detectedSurface: 'v' | 'p' | null = null;
  if (/\b(vestibular|vest|bucal)\b/i.test(normalized)) {
    detectedSurface = 'v';
  } else if (/\b(palatina|palatino|lingual|ling)\b/i.test(normalized)) {
    detectedSurface = 'p';
  }

  const activeSurface: 'v' | 'p' = detectedSurface || currentContextSurface || 'v';

  // Determine specific position if spoken: mesial, distal, centro
  let pos: 'mesial' | 'distal' | 'centro' | null = null;
  if (/\b(mesio|mesial)\b/i.test(normalized)) {
    pos = 'mesial';
  } else if (/\b(disto|distal)\b/i.test(normalized)) {
    pos = 'distal';
  } else if (/\b(centro|central|medio|médio)\b/i.test(normalized)) {
    pos = 'centro';
  }

  // --------------------------------------------------------------------------
  // C. Tooth Selection Only (e.g. "Dente 16", "Dente dezesseis")
  // --------------------------------------------------------------------------
  const isToothOnlyCommand = detectedTooth && (
    normalized === `dente ${detectedTooth}` ||
    normalized === `${detectedTooth}` ||
    normalized === `dente ${detectedTooth} vestibular` ||
    normalized === `dente ${detectedTooth} palatina` ||
    normalized === `dente ${detectedTooth} lingual` ||
    normalized === `ir para dente ${detectedTooth}` ||
    normalized === `selecionar dente ${detectedTooth}`
  );

  if (isToothOnlyCommand) {
    return {
      actionType: 'set_tooth',
      operations: [],
      recognizedTooth: detectedTooth,
      targetSurface: detectedSurface || currentContextSurface || 'v',
      summaryText: `Dente ${detectedTooth} selecionado (${detectedSurface === 'p' ? 'Palatina/Lingual' : 'Vestibular'})`
    };
  }

  // Surface switch only (e.g. "Vestibular", "Face palatina")
  const isSurfaceOnlyCommand = detectedSurface && (
    normalized === 'vestibular' ||
    normalized === 'face vestibular' ||
    normalized === 'palatina' ||
    normalized === 'face palatina' ||
    normalized === 'lingual' ||
    normalized === 'face lingual'
  );

  if (isSurfaceOnlyCommand) {
    return {
      actionType: 'set_surface',
      operations: [],
      recognizedTooth: currentContextTooth || undefined,
      targetSurface: detectedSurface,
      summaryText: `Face ${detectedSurface === 'v' ? 'Vestibular' : 'Palatina/Lingual'} selecionada`
    };
  }

  if (!targetTooth) {
    // Cannot apply measurements without a target tooth
    return null;
  }

  // --------------------------------------------------------------------------
  // D. Data Operations Extraction (PS, MG, SS, PL, MOB, IMP, FURC)
  // --------------------------------------------------------------------------

  // Strip tooth tokens from text so they don't get confused with probing numbers!
  let remainingText = normalized
    .replace(new RegExp(`\\bdente\\s+${targetTooth}\\b`, 'g'), ' ')
    .replace(new RegExp(`\\b${targetTooth}\\b`, 'g'), ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const operations: PeriogramOperation[] = [];

  // 1. Mobility (mob)
  const mobMatch = remainingText.match(/\b(mobilidade|mob)\s+(grau\s+)?(\d|zero|um|dois|tr[êe]s)\b/i);
  if (mobMatch) {
    const valStr = mobMatch[3];
    const val = WORD_TO_NUMBER[valStr] !== undefined ? String(WORD_TO_NUMBER[valStr]) : valStr;
    operations.push({ tooth: targetTooth, field: 'mob', value: val });
    remainingText = remainingText.replace(mobMatch[0], ' ');
  } else if (/\b(sem\s+mobilidade|mobilidade\s+zero)\b/i.test(remainingText)) {
    operations.push({ tooth: targetTooth, field: 'mob', value: '' });
    remainingText = remainingText.replace(/\b(sem\s+mobilidade|mobilidade\s+zero)\b/i, ' ');
  }

  // 2. Furcation (furc)
  const furcMatch = remainingText.match(/\b(furca|furc)\s+(grau\s+|classe\s+)?(\d|zero|um|dois|tr[êe]s)\b/i);
  if (furcMatch) {
    const valStr = furcMatch[3];
    const val = WORD_TO_NUMBER[valStr] !== undefined ? String(WORD_TO_NUMBER[valStr]) : valStr;
    operations.push({ tooth: targetTooth, field: 'furc', value: val });
    remainingText = remainingText.replace(furcMatch[0], ' ');
  } else if (/\b(sem\s+furca|furca\s+zero)\b/i.test(remainingText)) {
    operations.push({ tooth: targetTooth, field: 'furc', value: '' });
    remainingText = remainingText.replace(/\b(sem\s+furca|furca\s+zero)\b/i, ' ');
  }

  // 3. Implant (imp)
  if (/\b(implante)\b/i.test(remainingText)) {
    const isNegative = /\b(sem|n[aã]o\s+[eé])\s+implante\b/i.test(remainingText);
    operations.push({ tooth: targetTooth, field: 'imp', value: !isNegative });
    remainingText = remainingText.replace(/\b(sem\s+implante|n[aã]o\s+[eé]\s+implante|implante)\b/i, ' ');
  }

  // 4. Bleeding on Probing (ss)
  if (/\b(sangramento|sangrou)\b/i.test(remainingText)) {
    const isNegative = /\b(n[aã]o|sem|negativo)\s+sangramento\b/i.test(remainingText) || /\bsangramento\s+(n[aã]o|negativo)\b/i.test(remainingText);
    const isAllSites = /\b(sangramento|sangrou)\s+(em\s+todos|geral|completo)\b/i.test(remainingText);

    if (isAllSites) {
      [0, 1, 2].forEach(idx => {
        operations.push({ tooth: targetTooth, surface: activeSurface, index: idx as 0 | 1 | 2, field: 'ss', value: !isNegative });
      });
    } else {
      const targetIndex = pos ? getVisualIndexForPosition(targetTooth, pos) : 1;
      operations.push({ tooth: targetTooth, surface: activeSurface, index: targetIndex, field: 'ss', value: !isNegative });
    }
    remainingText = remainingText.replace(/\b(sem\s+sangramento|n[aã]o\s+sangrou|sangramento\s+n[aã]o|sangramento|sangrou)\b/i, ' ');
  }

  // 5. Plaque (pl)
  if (/\b(placa)\b/i.test(remainingText)) {
    const isNegative = /\b(n[aã]o|sem|negativo)\s+placa\b/i.test(remainingText) || /\bplaca\s+(n[aã]o|negativo)\b/i.test(remainingText);
    const isAllSites = /\bplaca\s+(em\s+todos|geral|completo)\b/i.test(remainingText);

    if (isAllSites) {
      [0, 1, 2].forEach(idx => {
        operations.push({ tooth: targetTooth, surface: activeSurface, index: idx as 0 | 1 | 2, field: 'pl', value: !isNegative });
      });
    } else {
      const targetIndex = pos ? getVisualIndexForPosition(targetTooth, pos) : 1;
      operations.push({ tooth: targetTooth, surface: activeSurface, index: targetIndex, field: 'pl', value: !isNegative });
    }
    remainingText = remainingText.replace(/\b(sem\s+placa|placa\s+n[aã]o|placa)\b/i, ' ');
  }

  // 6. Probing Depth (PS) & Gingival Margin (MG)
  // Check if both margin and probing depth are explicitly mentioned
  const marginKeywordRegex = /\b(margem|mg|recess[aã]o)\b/i;
  const depthKeywordRegex = /\b(profundidade|ps|sondagem|bolsa)\b/i;

  const hasMarginKeyword = marginKeywordRegex.test(remainingText);
  const hasDepthKeyword = depthKeywordRegex.test(remainingText);

  let autoAdvanceCandidate = false;

  if (hasMarginKeyword && hasDepthKeyword) {
    // Both are present in one phrase: e.g. "margem 1 0 1 profundidade 3 2 3"
    const marginIndex = remainingText.search(marginKeywordRegex);
    const depthIndex = remainingText.search(depthKeywordRegex);

    let marginSubtext = '';
    let depthSubtext = '';

    if (marginIndex < depthIndex) {
      marginSubtext = remainingText.slice(marginIndex, depthIndex);
      depthSubtext = remainingText.slice(depthIndex);
    } else {
      depthSubtext = remainingText.slice(depthIndex, marginIndex);
      marginSubtext = remainingText.slice(marginIndex);
    }

    const marginNums = extractNumbersFromSegment(marginSubtext);
    const depthNums = extractNumbersFromSegment(depthSubtext);

    if (marginNums.length >= 3) {
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 0, field: 'mg', value: String(marginNums[0]) });
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 1, field: 'mg', value: String(marginNums[1]) });
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 2, field: 'mg', value: String(marginNums[2]) });
    } else if (marginNums.length === 1) {
      const idx = pos ? getVisualIndexForPosition(targetTooth, pos) : 1;
      operations.push({ tooth: targetTooth, surface: activeSurface, index: idx, field: 'mg', value: String(marginNums[0]) });
    }

    if (depthNums.length >= 3) {
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 0, field: 'ps', value: String(depthNums[0]) });
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 1, field: 'ps', value: String(depthNums[1]) });
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 2, field: 'ps', value: String(depthNums[2]) });
      autoAdvanceCandidate = true;
    } else if (depthNums.length === 1) {
      const idx = pos ? getVisualIndexForPosition(targetTooth, pos) : 1;
      operations.push({ tooth: targetTooth, surface: activeSurface, index: idx, field: 'ps', value: String(depthNums[0]) });
    }

  } else if (hasMarginKeyword) {
    // Only margin specified
    const marginNums = extractNumbersFromSegment(remainingText);
    if (marginNums.length >= 3) {
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 0, field: 'mg', value: String(marginNums[0]) });
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 1, field: 'mg', value: String(marginNums[1]) });
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 2, field: 'mg', value: String(marginNums[2]) });
    } else if (marginNums.length === 1) {
      const idx = pos ? getVisualIndexForPosition(targetTooth, pos) : 1;
      operations.push({ tooth: targetTooth, surface: activeSurface, index: idx, field: 'mg', value: String(marginNums[0]) });
    }

  } else {
    // Probing depth (PS) - Default when numbers are provided
    const depthNums = extractNumbersFromSegment(remainingText);
    if (depthNums.length >= 3) {
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 0, field: 'ps', value: String(depthNums[0]) });
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 1, field: 'ps', value: String(depthNums[1]) });
      operations.push({ tooth: targetTooth, surface: activeSurface, index: 2, field: 'ps', value: String(depthNums[2]) });
      autoAdvanceCandidate = true;
    } else if (depthNums.length === 1) {
      const idx = pos ? getVisualIndexForPosition(targetTooth, pos) : 1;
      operations.push({ tooth: targetTooth, surface: activeSurface, index: idx, field: 'ps', value: String(depthNums[0]) });
    }
  }

  if (operations.length === 0) {
    return null;
  }

  const surfaceLabel = activeSurface === 'v' ? 'Vestibular' : 'Palatina/Lingual';
  const summary = `Dente ${targetTooth} (${surfaceLabel}): ${operations.map(op => `${op.field.toUpperCase()}=${op.value}`).join(', ')}`;

  return {
    actionType: 'apply_data',
    operations,
    recognizedTooth: targetTooth,
    targetSurface: activeSurface,
    autoAdvance: autoAdvanceCandidate,
    summaryText: summary
  };
}
