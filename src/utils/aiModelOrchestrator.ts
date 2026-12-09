/**
 * Universal Automatic AI Model Orchestrator (zero-overhead deterministic router).
 *
 * Maps user intent to future-proof token-usage tiers (`lite` | `balanced` | `pro`)
 * instead of hardcoding model version names. Both the Gemini server proxy and all
 * external/custom API providers resolve each tier dynamically against live API `/models`
 * catalogs, so new model generations are adopted automatically.
 */

import {
  type ModelModeId,
  type ModelTier,
  isTierModeId,
  modeIdFromTier,
  parseTierFromModeId,
} from '../../api/_lib/modelClassifier';

export const AUTO_MODEL_ID = 'auto' as const;
export const TIER_MODE_IDS = {
  lite: 'tier:lite',
  balanced: 'tier:balanced',
  pro: 'tier:pro',
} as const;

// Verified live 2026-12-09: gemini-2.5-flash returns 404 "no longer available to new users"
// for current AI Studio keys; gemini-3.5-flash(-lite) answer image+JSON-schema calls.
export const GEMINI_TIER_MODELS = {
  lite: 'gemini-3.5-flash-lite',
  balanced: 'gemini-3.5-flash',
  pro: 'gemini-3.1-pro-preview',
} as const;

export type OrchestratorTier = ModelTier;
export type ThinkingLevelOption = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
export type AttachmentKind = 'image' | 'dcm' | 'stl' | 'pdf' | 'audio' | null | undefined;
export type ResponseLengthPreference = 'curta' | 'media' | 'longa';

export interface OrchestratorInput {
  requestedModel?: string | null;
  promptText: string;
  hasAttachment?: boolean;
  fileType?: AttachmentKind;
  deepResearch?: boolean;
  hasPatientContext?: boolean;
  responseLength?: ResponseLengthPreference;
  historyLength?: number;
}

export interface OrchestratorDecision {
  /** Model token sent to Gemini proxy (`tier:lite` | `tier:balanced` | `tier:pro` or explicit model ID) */
  model: string;
  /** Resolved token-efficiency tier used across Gemini AND all universal external providers */
  tier: OrchestratorTier;
  /** True when the orchestrator chose the tier dynamically (Auto mode) */
  isAuto: boolean;
  useGoogleSearch: boolean;
  thinkingLevel: ThinkingLevelOption;
  historyTurns: number;
  reason: string;
}

// Queries that genuinely benefit from live Google Search grounding
const WEB_SEARCH_PATTERNS = [
  /\b(cfo|cro(?:-[a-z]{2})?|anvisa|sus|ans|tuss|cbhpm|minist[eé]rio da sa[uú]de)\b/i,
  /\b(resolu[cç][aã]o|portaria|lei|legisla[cç][aã]o|norma|regulament|c[oó]digo de [eé]tica|anuidade|tabela)\b/i,
  /\b(202[4-9]|203[0-9]|atualmente|vigente|hoje|recente|nov[oa]s?\s+diretriz|[uú]ltim[oa]s?)\b/i,
  /\b(pesquis[ae]|busqu[ae]|procur[ae]|not[ií]cia|pre[cç]o|valor(?:es)?|mercado|fonte|refer[eê]ncia|artigo|estudo|evid[eê]ncia|pubmed|scielo|diretriz)\b/i,
  /\b(site|link|url|portal|oficial|lan[cç]amento)\b/i,
];

// High-complexity clinical reasoning / multidisciplinary planning cues
const COMPLEX_REASONING_PATTERNS = [
  /\b(diagn[oó]stico\s+diferencial|conduta\s+multidisciplinar|planejamento\s+(?:cir[uú]rgico|reabilitador|multidisciplinar|prot[eé]tico|implantod[oô]ntico))\b/i,
  /\b(reabilita[cç][aã]o\s+oral|caso\s+cl[ií]nico|quadro\s+cl[ií]nico|intercorr[eê]ncia|complica[cç][aã]o|progn[oó]stico)\b/i,
  /\b(intera[cç][aã]o\s+medicamentosa|contraindica[cç][aã]o|paciente\s+(?:sist[eê]mic|oncol[oó]gic|cardiopat|anticoagulad|gestante|imunossuprimid|bisfosfonat|diab[eé]tic))\b/i,
  /\b(osteonecrose|endocardite|celulite\s+facial|angina\s+de\s+ludwig|parestesia|sinusite\s+odontog[eê]nica|les[aã]o\s+periapical\s+extensa)\b/i,
  /\b(compare|comparativ[oa]|aprofunde|aprofundad[oa]|detalhad[oa]|revis[aã]o\s+(?:completa|sistem[aá]tica|aprofundada)|passo\s+a\s+passo\s+completo)\b/i,
  /\b(plano\s+de\s+tratamento\s+completo|protocolo\s+cir[uú]rgico|enxerto\s+[oó]sseo|levantamento\s+de\s+seio|carga\s+imediata)\b/i,
];

// Clearly lightweight intents (greetings, simple rewrites, quick single-fact lookups)
const SIMPLE_INTENT_PATTERNS = [
  /^(oi|ol[aá]|bom\s+dia|boa\s+tarde|boa\s+noite|tudo\s+bem|obrigad[oa]|valeu|ok|beleza|teste|ping)\b/i,
  /\b(reescrev|corrij|resum|traduz|melhore\s+o\s+texto|mensagem\s+(?:para|pro)\s+whatsapp|lembrete\s+de\s+consulta)\b/i,
  /\b(posologia|dose\s+(?:de|da|do)|dosagem|quantos?\s+mg|a\s+cada\s+quantas\s+horas|cid(?:-?10)?|not[aã][cç][aã]o\s+fdi|qual\s+dente\s+[eé]\s+o\s+\d{2})\b/i,
];

// Medium-complexity clinical / management cues that merit balanced tier over lite
const BALANCED_CLINICAL_PATTERNS = [
  /\b(plano\s+de\s+tratamento|or[cç]amento|protocolo|prescri[cç][aã]o|receita|anamnese|prontu[aá]rio|evolu[cç][aã]o|atestado|laudo|encaminhamento)\b/i,
  /\b(exodontia|endodontia|canal|periodontia|implante|pr[oó]tese|ortodontia|hof|toxina\s+botul[ií]nica|preenchimento|clareamento|restaura[cç][aã]o|radiografia|tomografia)\b/i,
  /\b(cadastr[ae]|paciente|estoque|fornecedor|financeiro|fluxo\s+de\s+caixa|gest[aã]o)\b/i,
];

/**
 * Normalizes legacy hardcoded Gemini model IDs stored in localStorage into universal
 * future-proof mode IDs (`auto`, `tier:lite`, `tier:balanced`, `tier:pro`).
 */
export function normalizeLegacyGeminiModel(model?: string | null): ModelModeId {
  const clean = (model || '').trim().toLowerCase().replace(/^models\//i, '');
  if (!clean || clean === AUTO_MODEL_ID) return AUTO_MODEL_ID;
  if (isTierModeId(clean)) return clean;

  if (/\b(lite|mini|haiku|nano)\b|flash-?lite/i.test(clean)) {
    return TIER_MODE_IDS.lite;
  }
  if (/\b(pro|opus|reasoner)\b/i.test(clean)) {
    return TIER_MODE_IDS.pro;
  }
  if (/\b(flash|sonnet)\b|gemini-/i.test(clean)) {
    return TIER_MODE_IDS.balanced;
  }
  return AUTO_MODEL_ID;
}

export function detectWebSearchIntent(promptText: string, deepResearch = false): boolean {
  if (deepResearch) return true;
  const text = (promptText || '').trim();
  if (!text) return false;
  return WEB_SEARCH_PATTERNS.some((pattern) => pattern.test(text));
}

function countPatternMatches(text: string, patterns: RegExp[]): number {
  let hits = 0;
  for (const p of patterns) {
    if (p.test(text)) hits++;
  }
  return hits;
}

function inferTierForManualModel(model: string): OrchestratorTier {
  const parsed = parseTierFromModeId(model);
  if (parsed) return parsed;
  const lower = model.toLowerCase();
  if (/\b(lite|mini|nano|haiku)\b|flash-?lite/i.test(lower)) {
    return 'lite';
  }
  if (/\b(pro|opus|reasoner)\b/i.test(lower)) {
    return 'pro';
  }
  return 'balanced';
}

/**
 * Main universal orchestrator decision function.
 * - When `requestedModel` is `'auto'` (or empty): dynamically chooses `lite` / `balanced` / `pro`
 *   and returns `model: 'tier:<tier>'` so the live API catalog picks the freshest available model.
 * - When `requestedModel` is a pinned tier (`'tier:lite'`, `'tier:balanced'`, `'tier:pro'`):
 *   locks that exact tier and delegates concrete model selection to the live API catalog.
 * - When a specific literal model ID is passed directly (e.g. legacy caller): respects that ID.
 */
export function selectOptimalGeminiModel(input: OrchestratorInput): OrchestratorDecision {
  const rawRequested = (input.requestedModel || '').trim().replace(/^models\//i, '');
  const lowerRequested = rawRequested.toLowerCase();
  const isAutoMode = !lowerRequested || lowerRequested === AUTO_MODEL_ID;
  const pinnedTier = parseTierFromModeId(lowerRequested);

  const text = (input.promptText || '').trim();
  const charCount = text.length;
  const deepResearch = Boolean(input.deepResearch);
  const hasAttachment = Boolean(input.hasAttachment || input.fileType);
  const hasPatientContext = Boolean(input.hasPatientContext);
  const responseLength = input.responseLength || 'media';
  const useGoogleSearch = detectWebSearchIntent(text, deepResearch);

  // Case 1: User pinned a token-usage tier (`tier:lite` | `tier:balanced` | `tier:pro`)
  if (pinnedTier) {
    return {
      model: modeIdFromTier(pinnedTier),
      tier: pinnedTier,
      isAuto: false,
      useGoogleSearch,
      thinkingLevel:
        pinnedTier === 'pro'
          ? 'HIGH'
          : pinnedTier === 'lite'
            ? 'MINIMAL'
            : hasPatientContext || responseLength === 'longa'
              ? 'MEDIUM'
              : 'LOW',
      historyTurns: pinnedTier === 'pro' ? 10 : pinnedTier === 'lite' ? 4 : 6,
      reason: `Perfil ${pinnedTier} fixado — selecionando o melhor modelo disponível na API.`,
    };
  }

  // Case 2: Caller explicitly passed a concrete literal model name
  if (!isAutoMode) {
    const manualTier = inferTierForManualModel(rawRequested);
    return {
      model: rawRequested,
      tier: manualTier,
      isAuto: false,
      useGoogleSearch,
      thinkingLevel:
        manualTier === 'pro'
          ? deepResearch
            ? 'HIGH'
            : 'MEDIUM'
          : manualTier === 'lite'
            ? 'MINIMAL'
            : 'LOW',
      historyTurns: manualTier === 'pro' ? 10 : manualTier === 'lite' ? 4 : 8,
      reason: 'Modelo específico selecionado manualmente.',
    };
  }

  // Case 3: Automático (Auto) — classify task complexity into a universal tier
  const complexHits = countPatternMatches(text, COMPLEX_REASONING_PATTERNS);
  const simpleHits = countPatternMatches(text, SIMPLE_INTENT_PATTERNS);
  const balancedHits = countPatternMatches(text, BALANCED_CLINICAL_PATTERNS);
  const hasMultipleQuestions = (text.match(/\?/g) || []).length >= 3;
  const hasStructuredList = /\n\s*[-*•\d]+[.)]?\s+/.test(text);

  if (deepResearch) {
    return {
      model: TIER_MODE_IDS.pro,
      tier: 'pro',
      isAuto: true,
      useGoogleSearch: true,
      thinkingLevel: 'HIGH',
      historyTurns: 10,
      reason: 'Pesquisa Profunda ativada — perfil Avançado com fontes web.',
    };
  }

  const isHighComplexityClinical =
    complexHits >= 2 ||
    (complexHits >= 1 &&
      (charCount >= 220 ||
        hasPatientContext ||
        hasAttachment ||
        responseLength === 'longa' ||
        hasMultipleQuestions)) ||
    (charCount >= 650 && (balancedHits >= 1 || hasPatientContext || hasStructuredList));

  if (isHighComplexityClinical) {
    return {
      model: TIER_MODE_IDS.pro,
      tier: 'pro',
      isAuto: true,
      useGoogleSearch,
      thinkingLevel: 'HIGH',
      historyTurns: 10,
      reason: 'Caso clínico complexo ou análise aprofundada — perfil Avançado selecionado.',
    };
  }

  if (hasAttachment) {
    return {
      model: TIER_MODE_IDS.balanced,
      tier: 'balanced',
      isAuto: true,
      useGoogleSearch,
      thinkingLevel: 'LOW',
      historyTurns: 6,
      reason: 'Anexo multimodal detectado — perfil Equilibrado selecionado.',
    };
  }

  if (useGoogleSearch) {
    return {
      model: TIER_MODE_IDS.balanced,
      tier: 'balanced',
      isAuto: true,
      useGoogleSearch: true,
      thinkingLevel: 'LOW',
      historyTurns: 6,
      reason: 'Consulta com normas/dados atuais — perfil Equilibrado com busca web.',
    };
  }

  const isSimpleOrShort =
    complexHits === 0 &&
    !hasPatientContext &&
    responseLength !== 'longa' &&
    ((simpleHits >= 1 && charCount <= 260) ||
      (charCount <= 140 && balancedHits === 0) ||
      (responseLength === 'curta' && charCount <= 240 && !hasMultipleQuestions));

  if (isSimpleOrShort) {
    return {
      model: TIER_MODE_IDS.lite,
      tier: 'lite',
      isAuto: true,
      useGoogleSearch: false,
      thinkingLevel: 'MINIMAL',
      historyTurns: 4,
      reason: 'Pergunta direta ou tarefa rápida — perfil Ultra-econômico selecionado.',
    };
  }

  return {
    model: TIER_MODE_IDS.balanced,
    tier: 'balanced',
    isAuto: true,
    useGoogleSearch: false,
    thinkingLevel: hasPatientContext || responseLength === 'longa' ? 'MEDIUM' : 'LOW',
    historyTurns: hasPatientContext ? 8 : 6,
    reason: 'Atendimento clínico padrão — perfil Equilibrado selecionado.',
  };
}

/**
 * Resolves a stored preference (`auto` or `tier:*`) into the right tier mode token
 * for specialized background tools (protocol search, inventory assistant, connectivity test).
 */
export function resolveStoredGeminiModel(
  storedModel: string | null | undefined,
  taskHint: 'connectivity_test' | 'protocol_search' | 'inventory' | 'visual_exam' = 'inventory',
  promptText = ''
): string {
  const normalized = normalizeLegacyGeminiModel(storedModel);
  if (normalized !== AUTO_MODEL_ID) {
    return normalized;
  }

  switch (taskHint) {
    case 'connectivity_test':
      return TIER_MODE_IDS.lite;
    case 'protocol_search':
      return TIER_MODE_IDS.balanced;
    case 'visual_exam': {
      const complexHits = countPatternMatches(promptText, COMPLEX_REASONING_PATTERNS);
      return complexHits >= 2 || promptText.length >= 450
        ? TIER_MODE_IDS.pro
        : TIER_MODE_IDS.balanced;
    }
    case 'inventory': {
      if (promptText && promptText.length <= 160 && !detectWebSearchIntent(promptText)) {
        return TIER_MODE_IDS.lite;
      }
      return TIER_MODE_IDS.balanced;
    }
  }
}

export function resolveTierForStoredMode(
  storedModel: string | null | undefined,
  fallbackTier: OrchestratorTier = 'balanced'
): OrchestratorTier {
  const normalized = normalizeLegacyGeminiModel(storedModel);
  return parseTierFromModeId(normalized) || fallbackTier;
}
