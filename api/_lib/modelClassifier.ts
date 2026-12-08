/**
 * Universal AI Model Classifier & Tier Ranker (Zero-dependency, pure logic).
 *
 * Works across ANY AI provider (Google Gemini, OpenAI, Anthropic, Groq, DeepSeek,
 * OpenRouter, Mistral, xAI/Grok, Together, Fireworks, Perplexity, Ollama, etc.)
 * and future model generations without hardcoding version numbers.
 */

export type ModelTier = 'lite' | 'balanced' | 'pro';
export type ModelModeId = 'auto' | 'tier:lite' | 'tier:balanced' | 'tier:pro';

export interface DiscoveredModel {
  id: string;
  displayName?: string;
  description?: string;
  created?: number;
  contextLength?: number;
  promptPricePerToken?: number;
  completionPricePerToken?: number;
  supportedMethods?: string[];
}

export interface RankedModelCandidate {
  id: string;
  tier: ModelTier;
  score: number;
  version: number;
}

const EXCLUDED_MODEL_PATTERNS: RegExp[] = [
  /\bembed(ding)?\b/i,
  /\btext-embedding/i,
  /\bimagen\b/i,
  /\bdall-?e\b/i,
  /\bgpt-image/i,
  /\bimage-?(gen|edit|preview)/i,
  /-image(?:$|-)/i,
  /\bnano-banana/i,
  /\bflux\b/i,
  /\bstable-diffusion/i,
  /\bsdxl\b/i,
  /\bveo\b/i,
  /\bsora\b/i,
  /\bwhisper\b/i,
  /\btts\b/i,
  /-tts(?:$|-)/i,
  /\btranscribe\b/i,
  /-transcribe(?:$|-)/i,
  /\brealtime\b/i,
  /\baudio-preview\b/i,
  /\bspeech\b/i,
  /\blyria\b/i,
  /\bmusic\b/i,
  /\bmoderation\b/i,
  /\bguard\b/i,
  /\bshield\b/i,
  /\baqa\b/i,
  /\bbabbage\b/i,
  /\bdavinci\b/i,
  /\bcurie\b/i,
  /\bada\b/i,
  /\brobotics\b/i,
  /\bcomputer-use\b/i,
  /\bsearch-api\b/i,
  /\bdeep-research/i,
  /\bantigravity/i,
  /\bomni\b/i,
  /-customtools\b/i,
  /\brarank|rerank/i,
  /\bvision-preview\b/i,
  /\bcodex-mini\b/i,
  /\bgenie\b/i,
  /\bgemini-4-(?:argon|carbon)\b/i,
];

const LITE_PATTERNS: RegExp[] = [
  /\blite\b/i,
  /flash-?lite/i,
  /\bnano\b/i,
  /\bmini\b/i,
  /\bmicro\b/i,
  /\bhaiku\b/i,
  /\bsmall\b/i,
  /\binstant\b/i,
  /\bfast\b/i,
  /\btiny\b/i,
  /\bflash-?8b\b/i,
  /\b(?:1|2|3|4|7|8|9|12|14)b\b/i,
  /\bgemma\b/i,
  /\bphi-?\d/i,
  /\bministral\b/i,
  /\bswift\b/i,
];

const PRO_PATTERNS: RegExp[] = [
  /\bpro\b/i,
  /\bopus\b/i,
  /\bultra\b/i,
  /\bmax\b/i,
  /\blarge\b/i,
  /\breasoner\b/i,
  /\breasoning\b/i,
  /\bthinking\b/i,
  /\bheavy\b/i,
  /\bflagship\b/i,
  /\bfrontier\b/i,
  /\bo[1-9](?:-(?:high|pro|preview))?\b/i,
  /\br[1-9]\b/i,
  /\b(?:70|72|120|123|235|405|671)b\b/i,
  /\bqwq\b/i,
  /\bclaude-(?:[3-9](?:[.-]\d)?-)?opus/i,
  /\bgemini-\d+(?:\.\d+)?-pro/i,
  /\bgpt-[5-9](?:\.\d+)?-pro/i,
];

const BALANCED_PATTERNS: RegExp[] = [
  /\bflash\b/i,
  /\bsonnet\b/i,
  /\bmedium\b/i,
  /\bchat\b/i,
  /\bstandard\b/i,
  /\bbase\b/i,
  /\bgpt-4o\b/i,
  /\bgpt-[4-9](?:\.\d+)?\b/i,
  /\bdeepseek-v\d/i,
  /\b(?:24|27|32|34)b\b/i,
  /\bmaverick\b/i,
  /\bscout\b/i,
  /\bgrok-\d/i,
  /\bcommand-r\b/i,
  /\bsonoma\b/i,
];

const LEGACY_PENALTY_PATTERNS: RegExp[] = [
  /\bgemini-1\.[05]\b/i,
  /\bgemini-2\.0\b/i,
  /\bgemini-pro\b/i,
  /\bgpt-3\.5\b/i,
  /\bgpt-4-0\d{3}\b/i,
  /\bgpt-4-turbo\b/i,
  /\bclaude-2\b/i,
  /\bclaude-instant\b/i,
  /\bclaude-3-(?:0|opus-2024|sonnet-2024|haiku-2024)/i,
  /\bllama-?3(?:\.0)?-/i,
  /\bmixtral-8x7b\b/i,
];

export function stripModelPrefix(rawId: string): string {
  return (rawId || '').trim().replace(/^models\//i, '');
}

const NO_THINKING_BUDGET_PATTERNS: RegExp[] = [
  /\bgemma\b/i,
  /\bgemini-1\.5/i,
  /\bgemini-2\.0/i,
  /flash-lite-latest/i,
];

/**
 * Returns true if the model supports `generationConfig.thinkingConfig`.
 * Gemma, Gemini 1.5/2.0, and flash-lite-latest aliases reject thinkingConfig with HTTP 400.
 */
export function modelSupportsThinkingBudget(modelId: string): boolean {
  const id = stripModelPrefix(modelId);
  if (!id) return false;
  return !NO_THINKING_BUDGET_PATTERNS.some((p) => p.test(id));
}

export function isTierModeId(value?: string | null): value is Exclude<ModelModeId, 'auto'> {
  return value === 'tier:lite' || value === 'tier:balanced' || value === 'tier:pro';
}

export function parseTierFromModeId(value?: string | null): ModelTier | null {
  if (value === 'tier:lite') return 'lite';
  if (value === 'tier:balanced') return 'balanced';
  if (value === 'tier:pro') return 'pro';
  return null;
}

export function modeIdFromTier(tier: ModelTier): Exclude<ModelModeId, 'auto'> {
  return `tier:${tier}`;
}

/**
 * Checks whether a discovered model from any API is suitable for general chat/text generation.
 */
export function isChatCapableModel(model: DiscoveredModel): boolean {
  const id = stripModelPrefix(model.id);
  if (!id) return false;

  if (Array.isArray(model.supportedMethods) && model.supportedMethods.length > 0) {
    const supportsGenerate = model.supportedMethods.some(
      (m) => m === 'generateContent' || m === 'streamGenerateContent'
    );
    if (!supportsGenerate) return false;
  }

  // Filter out non-chat modalities and utility models
  for (const pattern of EXCLUDED_MODEL_PATTERNS) {
    if (pattern.test(id)) return false;
  }

  // Exclude OpenRouter/meta pseudo-routers when ranking concrete models
  if (id === 'openrouter/auto' || id === 'auto') return false;

  return true;
}

/**
 * Extracts a comparable numeric generation version from a model ID.
 * Examples:
 *  - "gemini-3.1-pro-preview" -> 3.1
 *  - "gemini-2.5-flash-lite" -> 2.5
 *  - "gpt-5.2-mini" -> 5.2
 *  - "claude-sonnet-4-5-20250929" -> 4.5
 *  - "llama-3.3-70b-versatile" -> 3.3
 */
export function extractModelVersion(rawId: string): number {
  const id = stripModelPrefix(rawId).toLowerCase();
  // Remove 8-digit dates (e.g. 20250929) and parameter counts (e.g. 70b, 8b) and context sizes (e.g. 128k)
  const cleaned = id
    .replace(/\b20\d{6}\b/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d+(?:\.\d+)?[bk]\b/gi, ' ')
    .replace(/\b00\d\b/g, ' ');

  // Match decimal versions like 3.1, 2.5, 4.5
  const decimalMatch = cleaned.match(/(?:^|[-_/:v])(\d{1,2})\.(\d{1,2})(?:$|[-_/:])/);
  if (decimalMatch) {
    return parseFloat(`${decimalMatch[1]}.${decimalMatch[2]}`);
  }

  // Match hyphenated major-minor versions common in Anthropic (e.g. claude-3-7, claude-4-5)
  const claudeMatch = cleaned.match(/claude-(?:[a-z]+-)?(\d{1,2})-(\d{1,2})(?:$|[-_])/);
  if (claudeMatch) {
    return parseFloat(`${claudeMatch[1]}.${claudeMatch[2]}`);
  }

  // Match single major version like gpt-5, gemini-4, grok-3, o3, r1
  const majorMatch = cleaned.match(/(?:gemini|gpt|claude|llama|qwen|grok|mistral|deepseek|command|phi|gemma|o|r)[-_v]?(\d{1,2})(?:$|[-_/:])/);
  if (majorMatch) {
    return parseFloat(majorMatch[1]);
  }

  return 0;
}

/**
 * Infers which token-efficiency tier a discovered model belongs to.
 * Uses real API pricing when available (e.g., OpenRouter), and universal naming/parameter heuristics otherwise.
 */
export function inferModelTier(model: DiscoveredModel): ModelTier {
  const id = stripModelPrefix(model.id).toLowerCase();
  const combined = `${id} ${(model.displayName || '').toLowerCase()}`;

  // 1) Explicit Lite cues take top precedence (e.g., "flash-lite", "gpt-5-mini", "o3-mini", "claude-haiku")
  if (LITE_PATTERNS.some((p) => p.test(id))) {
    // Exception: "pro-fast" or "opus-fast" isn't lite unless explicitly mini/lite/nano/haiku
    const explicitSmall = /\b(lite|nano|mini|micro|haiku|small|instant|8b|7b|4b|3b|2b|1b|9b|12b|14b|gemma|phi)\b/i.test(id);
    if (explicitSmall || !PRO_PATTERNS.some((p) => p.test(id))) {
      return 'lite';
    }
  }

  // 2) Live API pricing signal when present (e.g. OpenRouter prompt pricing per token)
  if (
    typeof model.promptPricePerToken === 'number' &&
    Number.isFinite(model.promptPricePerToken) &&
    model.promptPricePerToken >= 0
  ) {
    const perMillion = model.promptPricePerToken * 1_000_000;
    if (perMillion > 0) {
      if (perMillion <= 0.45) return 'lite';
      if (perMillion <= 2.5) return 'balanced';
      return 'pro';
    }
  }

  // 3) Pro / deep-reasoning cues (and Gemini 4+ flagship codenames without flash/lite)
  if (
    PRO_PATTERNS.some((p) => p.test(id)) ||
    (/^gemini-(?:[4-9]|[1-9]\d)\b/i.test(id) && !/\b(flash|lite)\b/i.test(id))
  ) {
    // Distinguish "flash" vs "pro" cleanly: e.g., "gemini-2.5-flash-thinking" is balanced/pro;
    // "flash" without "pro"/"opus"/"reasoner" stays balanced.
    if (/\bflash\b/i.test(id) && !/\b(pro|thinking|reasoner)\b/i.test(id)) {
      return 'balanced';
    }
    return 'pro';
  }

  // 4) Balanced cues
  if (BALANCED_PATTERNS.some((p) => p.test(combined))) {
    return 'balanced';
  }

  // 5) Default unknown general chat models to balanced
  return 'balanced';
}

function tierDistancePenalty(modelTier: ModelTier, targetTier: ModelTier): number {
  if (modelTier === targetTier) return 0;
  if (
    (modelTier === 'balanced' && (targetTier === 'lite' || targetTier === 'pro')) ||
    (targetTier === 'balanced' && (modelTier === 'lite' || modelTier === 'pro'))
  ) {
    return -120;
  }
  return -260;
}

/**
 * Ranks all discovered models for a requested token-usage tier (`lite`, `balanced`, `pro`).
 * Always favors:
 *  1. Exact tier match (lite -> lite, balanced -> balanced, pro -> pro)
 *  2. Latest generation / version number & newest `created` timestamp
 *  3. Stable aliases over experimental/date-pinned older snapshots
 *  4. Deprioritizes legacy/retired generations (1.5, 2.0, 3.5, etc.)
 */
export function rankModelsForTier(
  models: DiscoveredModel[],
  targetTier: ModelTier,
  maxResults = 6
): RankedModelCandidate[] {
  const seen = new Set<string>();
  const candidates: RankedModelCandidate[] = [];

  for (const rawModel of models) {
    if (!rawModel || !rawModel.id) continue;
    const id = stripModelPrefix(rawModel.id);
    if (!id || seen.has(id)) continue;
    if (!isChatCapableModel({ ...rawModel, id })) continue;
    seen.add(id);

    const modelTier = inferModelTier({ ...rawModel, id });
    const version = extractModelVersion(id);
    const lower = id.toLowerCase();

    let score = 100;
    score += tierDistancePenalty(modelTier, targetTier);

    // Newer major/minor generation gets strong boost (so 3.1 > 2.5, 4.0 > 3.1, 5.2 > 4.1)
    score += Math.min(version, 20) * 18;

    // Timestamp freshness boost (when API provides `created` unix timestamp)
    if (typeof rawModel.created === 'number' && rawModel.created > 1_600_000_000) {
      // Roughly +1 point per month since Jan 2023
      const monthsSince2023 = Math.max(0, (rawModel.created - 1_672_531_200) / 2_592_000);
      score += Math.min(monthsSince2023 * 0.6, 30);
    }

    // Penalize legacy / older generations
    if (LEGACY_PENALTY_PATTERNS.some((p) => p.test(lower))) {
      score -= 80;
    }

    // Prefer native Gemini models over open-weight Gemma models when both exist on Gemini API
    if (/^gemma-/i.test(lower)) {
      score -= 28;
    }

    // Prefer clean canonical aliases over experimental or old date-pinned snapshots
    if (/\b(exp|experimental)\b/i.test(lower)) score -= 12;
    if (/\bpreview\b/i.test(lower)) score -= 3;
    if (/\blatest\b/i.test(lower)) score += 4;
    if (/(?:20\d{6}|\d{4}-\d{2}-\d{2})/.test(lower)) score -= 4;
    if (/-00\d$/.test(lower)) score -= 5;

    // For Lite tier, strongly reward lower price when known
    if (
      targetTier === 'lite' &&
      typeof rawModel.promptPricePerToken === 'number' &&
      rawModel.promptPricePerToken > 0
    ) {
      const perMillion = rawModel.promptPricePerToken * 1_000_000;
      if (perMillion <= 0.15) score += 12;
      else if (perMillion <= 0.4) score += 6;
    }

    // For Balanced tier, strongly prefer real Flash models over non-flash codenames
    if (targetTier === 'balanced' && /\bflash\b/i.test(lower) && !/\b(lite|pro)\b/i.test(lower)) {
      score += 16;
    }

    // For Pro tier, slightly reward larger context window / explicit reasoning models
    if (targetTier === 'pro') {
      if (/\b(pro|opus|reasoner|o[3-9]|r1)\b/i.test(lower)) score += 6;
      if (typeof rawModel.contextLength === 'number' && rawModel.contextLength >= 128_000) {
        score += 4;
      }
    }

    candidates.push({ id, tier: modelTier, score, version });
  }

  candidates.sort((a, b) => b.score - a.score || b.version - a.version || a.id.localeCompare(b.id));
  return candidates.slice(0, maxResults);
}

/**
 * Normalizes responses from different API `/models` schemas into `DiscoveredModel[]`.
 * Supports:
 *  - Google Gemini: `{ models: [{ name, displayName, description, supportedGenerationMethods, inputTokenLimit }] }`
 *  - OpenAI / Groq / DeepSeek / OpenRouter / Mistral / xAI / Together / Fireworks / Ollama: `{ data: [{ id, created, context_length, pricing }] }`
 *  - Anthropic: `{ data: [{ id, display_name, created_at }] }`
 *  - Raw array: `[{ id, ... }]`
 */
export function parseModelsApiPayload(payload: any): DiscoveredModel[] {
  const rawList: any[] = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.models)
      ? payload.models
      : Array.isArray(payload?.data)
        ? payload.data
        : [];

  const results: DiscoveredModel[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rawId = typeof item.id === 'string' ? item.id : typeof item.name === 'string' ? item.name : '';
    const id = stripModelPrefix(rawId);
    if (!id) continue;

    let created: number | undefined;
    if (typeof item.created === 'number' && Number.isFinite(item.created)) {
      created = item.created > 10_000_000_000 ? Math.floor(item.created / 1000) : item.created;
    } else if (typeof item.created_at === 'string') {
      const parsedMs = Date.parse(item.created_at);
      if (Number.isFinite(parsedMs)) created = Math.floor(parsedMs / 1000);
    }

    const promptPrice =
      item.pricing?.prompt !== undefined ? Number(item.pricing.prompt) : undefined;
    const completionPrice =
      item.pricing?.completion !== undefined ? Number(item.pricing.completion) : undefined;

    results.push({
      id,
      displayName: typeof item.displayName === 'string'
        ? item.displayName
        : typeof item.display_name === 'string'
          ? item.display_name
          : typeof item.name === 'string'
            ? item.name
            : undefined,
      description: typeof item.description === 'string' ? item.description : undefined,
      created,
      contextLength:
        typeof item.context_length === 'number'
          ? item.context_length
          : typeof item.inputTokenLimit === 'number'
            ? item.inputTokenLimit
            : undefined,
      promptPricePerToken: Number.isFinite(promptPrice) ? promptPrice : undefined,
      completionPricePerToken: Number.isFinite(completionPrice) ? completionPrice : undefined,
      supportedMethods: Array.isArray(item.supportedGenerationMethods)
        ? item.supportedGenerationMethods
        : undefined,
    });
  }

  return results;
}
