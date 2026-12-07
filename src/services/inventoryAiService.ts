import { InventoryItem } from '../types';
import {
  INVENTORY_CATEGORY_IDS,
  INVENTORY_UNIT_VALUES,
  InventoryCategoryId,
} from '../data/inventoryCatalog';
import { generateContentRouterStream } from './aiRouter';
import { resolveStoredGeminiModel } from '../utils/aiModelOrchestrator';
import { detectProviderFromApiKey } from '../utils/universalModelCatalog';

export type AiKitScope = 'consumables' | 'consumables_and_instruments' | 'complete';
export type AiBrandProfile = 'economy' | 'clinical' | 'premium';
export type DuplicateAction = 'skip' | 'restock' | 'create_new';

export interface AiGroundingSource {
  title: string;
  url: string;
}

export interface AiDraftItem {
  id: string;
  selected: boolean;
  name: string;
  brand: string;
  category: InventoryCategoryId;
  unit: string;
  price: number;
  quantity: number;
  minQuantity: number;
  isReusable: boolean;
  notes: string;
  implantSpec?: InventoryItem['implantSpec'];
  resinSpec?: InventoryItem['resinSpec'];
  endoSpec?: InventoryItem['endoSpec'];
  surgicalSpec?: InventoryItem['surgicalSpec'];
  perioSpec?: InventoryItem['perioSpec'];
  prostheticsSpec?: InventoryItem['prostheticsSpec'];
  matchedItemId?: string;
  matchedItemName?: string;
  matchedItemQuantity?: number;
  duplicateAction: DuplicateAction;
}

export interface AiGeneratedKitResult {
  kitName: string;
  icon: string;
  description: string;
  items: AiDraftItem[];
  usedWebSearch: boolean;
  sources: AiGroundingSource[];
  providerUsed?: string;
  modelUsed?: string;
}

export interface GenerateProcedureKitParams {
  procedure: string;
  scope: AiKitScope;
  brandProfile: AiBrandProfile;
  useWebSearch: boolean;
  existingItems: InventoryItem[];
  signal?: AbortSignal;
}

const STOP_WORDS = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'com',
  'para',
  'em',
  'e',
  'a',
  'o',
  'as',
  'os',
  'c',
  'un',
  'kit',
  'tipo',
]);

export function normalizeText(str: string): string {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const CATEGORY_BY_NORMALIZED = new Map<string, InventoryCategoryId>(
  INVENTORY_CATEGORY_IDS.map((cat) => [normalizeText(cat), cat])
);

const CATEGORY_RULES: Array<{ category: InventoryCategoryId; pattern: RegExp }> = [
  {
    category: 'Maquinário',
    pattern:
      /\b(patrimon\w*|equipamento\w*|aparelho\w*|motor\w*|autoclave\w*|fotopolimerizador\w*|compressor\w*|contra angulo\w*|ultrassom\w*|bomba a vacuo|peca de mao|micromotor\w*)\b/,
  },
  {
    category: 'EPI',
    pattern:
      /\b(epi|luva\w*|mascara\w*|touca\w*|avental\w*|oculos|campo cirurgico|barreira\w*|gorro\w*|prope\w*|sobreluva\w*)\b/,
  },
  {
    category: 'Medicamentos',
    pattern:
      /\b(medicament\w*|antibiotic\w*|anti inflamator\w*|analgesic\w*|amoxicilina|ibuprofeno|dipirona|dexametasona|pomada\w*|anestesico topico)\b/,
  },
  {
    category: 'Cirurgia',
    pattern:
      /\b(sutura\w*|nylon|vicryl|seda|catgut|lamina de bisturi|gaze\w*|soro fisiologico|anestesic\w*|lidocaina|mepivacaina|articaina|agulha gengival|seringa carpule|cirurg\w*|esponja hemostatica|sugador cirurgico)\b/,
  },
  {
    category: 'Instrumental',
    pattern:
      /\b(instrumental\w*|forceps|alavanca\w*|pinca\w*|tesoura\w*|cabo de bisturi|descolador\w*|sindesmotomo\w*|cureta\w*|espelho clinico|sonda\w*|calcador\w*|espatula\w*|chave protetica|broca cirurgica|bandeja\w*|cuba\w*)\b/,
  },
  {
    category: 'Implantodontia',
    pattern:
      /\b(implante\w*|implantodont\w*|cicatrizador\w*|pilar\w*|mini pilar|transfer\w*|analogo\w*|parafuso de cobertura|tapa implante)\b/,
  },
  {
    category: 'Dentística',
    pattern:
      /\b(resina\w*|adesivo\w*|acido fosforico|matriz\w*|cunha\w*|microbrush\w*|tira de lixa|disco de polimento|borracha de polimento|ionomero\w*|dentistica)\b/,
  },
  {
    category: 'Endodontia',
    pattern:
      /\b(lima\w*|guta\w*|hipoclorito|edta|cone de papel|cimento endodontico|endodont\w*|lentulo|irrigacao)\b/,
  },
  {
    category: 'Periodontia',
    pattern:
      /\b(enxerto\w*|membrana\w*|periodont\w*|fio retrator|clorexidina|hemostatico gengival)\b/,
  },
  {
    category: 'Prótese',
    pattern:
      /\b(moldeira\w*|silicone\w*|alginato\w*|gesso\w*|provisorio\w*|cimento resinoso|protese\w*|zirconia|dissilicato|bisacrilica)\b/,
  },
  {
    category: 'Ortodontia',
    pattern:
      /\b(ortodont\w*|braquete\w*|bracket\w*|arco niti|fio ortodontico|elastico\w*|ligadura\w*|banda ortodontica|tubo ortodontico|alinhador\w*|contencao)\b/,
  },
];

export function normalizeCategory(
  raw: unknown,
  itemName?: string,
  _isReusable?: boolean
): InventoryCategoryId {
  const rawNorm = normalizeText(typeof raw === 'string' ? raw : '');
  const exact = CATEGORY_BY_NORMALIZED.get(rawNorm);
  if (exact) return exact;

  const combined = `${rawNorm} ${normalizeText(itemName || '')}`.trim();
  if (combined) {
    for (const rule of CATEGORY_RULES) {
      if (rule.pattern.test(combined)) {
        return rule.category;
      }
    }
  }

  return 'Outros';
}

export function normalizeUnit(raw: unknown): string {
  const norm = normalizeText(typeof raw === 'string' ? raw : '');
  if (!norm) return 'unidade';

  if ((INVENTORY_UNIT_VALUES as readonly string[]).includes(norm)) {
    return norm;
  }

  if (/^(un|und|unid|unidade|unidades|pc|pcs|peca|pecas)$/.test(norm)) return 'unidade';
  if (/^(cx|cxs|caixa|caixas)$/.test(norm)) return 'caixa';
  if (/^(pct|pcts|pacote|pacotes)\b/.test(norm)) return 'pacote';
  if (/^(seringa|seringas)$/.test(norm)) return 'seringa';
  if (/^(tubete|tubetes|carpule|ampola|ampolas)$/.test(norm)) return 'tubete';
  if (/^(frasco|frascos|vidro|vidros)$/.test(norm)) return 'frasco';
  if (/^(par|pares)$/.test(norm)) return 'par';
  if (/^(rolo|rolos)$/.test(norm)) return 'rolo';
  if (/^(envelope|envelopes)$/.test(norm)) return 'envelope';
  if (/^(kit|kits|jogo|jogos)$/.test(norm)) return 'kit';
  if (/^(pote|potes|bisnaga|bisnagas|tubo|tubos)$/.test(norm)) return 'pote';

  if (norm.includes('caixa')) return 'caixa';
  if (norm.includes('pacote')) return 'pacote';
  if (norm.includes('seringa')) return 'seringa';
  if (norm.includes('tubete')) return 'tubete';
  if (norm.includes('frasco')) return 'frasco';
  if (norm.includes('envelope')) return 'envelope';
  if (norm.includes('rolo')) return 'rolo';
  if (norm.includes('pote')) return 'pote';
  if (norm.includes('kit')) return 'kit';
  if (norm.includes('par')) return 'par';

  return 'unidade';
}

export function sanitizeNumber(raw: unknown, fallback: number, min = 0): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return Math.max(min, fallback);
    return Math.max(min, raw);
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return Math.max(min, fallback);

    let cleaned = trimmed.replace(/[^\d.,-]/g, '');
    if (!cleaned || cleaned === '-') return Math.max(min, fallback);

    const hasComma = cleaned.includes(',');
    const hasDot = cleaned.includes('.');

    if (hasComma && hasDot) {
      if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
        cleaned = cleaned.replace(/\./g, '').replace(',', '.');
      } else {
        cleaned = cleaned.replace(/,/g, '');
      }
    } else if (hasComma) {
      cleaned = cleaned.replace(',', '.');
    }

    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) return Math.max(min, fallback);
    return Math.max(min, parsed);
  }

  return Math.max(min, fallback);
}

export function extractJsonObject(rawText: string): any {
  const source = String(rawText || '').trim();
  if (!source) {
    throw new Error('A IA retornou uma resposta vazia.');
  }

  const attempts: string[] = [];
  const fenceMatch = source.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    attempts.push(fenceMatch[1].trim());
  }

  const unfenced = source.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  attempts.push(unfenced);

  const firstBrace = unfenced.indexOf('{');
  const lastBrace = unfenced.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    attempts.push(unfenced.slice(firstBrace, lastBrace + 1));
  }

  let parsed: any = null;
  for (const candidate of attempts) {
    for (const variant of [candidate, candidate.replace(/,\s*([}\]])/g, '$1')]) {
      try {
        parsed = JSON.parse(variant);
        break;
      } catch {
        // try next candidate
      }
    }
    if (parsed !== null) break;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Não foi possível interpretar o JSON retornado pela IA.');
  }

  if (!Array.isArray(parsed.items)) {
    throw new Error('A resposta da IA não continha a lista de itens do kit.');
  }

  return parsed;
}

function tokenizeSignificant(str: string): string[] {
  return normalizeText(str)
    .split(' ')
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

export function matchExistingInventoryItem(
  candidate: { name: string; brand?: string },
  existingItems: InventoryItem[]
): InventoryItem | null {
  const candNorm = normalizeText(candidate.name);
  if (!candNorm || existingItems.length === 0) return null;

  const candTokens = tokenizeSignificant(candidate.name);
  const candBrandNorm = normalizeText(candidate.brand || '');

  let bestItem: InventoryItem | null = null;
  let bestScore = 0;

  for (const existing of existingItems) {
    const exNorm = normalizeText(existing.name);
    if (!exNorm) continue;

    if (exNorm === candNorm) {
      return existing;
    }

    const shorterLen = Math.min(exNorm.length, candNorm.length);
    if (shorterLen >= 6 && (exNorm.includes(candNorm) || candNorm.includes(exNorm))) {
      const lenRatio = shorterLen / Math.max(exNorm.length, candNorm.length);
      if (lenRatio >= 0.72 && lenRatio > bestScore) {
        bestScore = lenRatio;
        bestItem = existing;
        continue;
      }
    }

    const exTokens = tokenizeSignificant(existing.name);
    if (candTokens.length === 0 || exTokens.length === 0) continue;

    const exTokenSet = new Set(exTokens);
    let overlap = 0;
    for (const token of candTokens) {
      if (exTokenSet.has(token)) overlap++;
    }

    if (overlap === 0) continue;

    const unionSize = new Set([...candTokens, ...exTokens]).size;
    const jaccard = overlap / unionSize;
    const containment = overlap / Math.min(candTokens.length, exTokens.length);
    const similarity = Math.max(jaccard, containment * 0.85);

    const exBrandNorm = normalizeText(existing.brand || '');
    const sameBrand =
      Boolean(candBrandNorm) &&
      Boolean(exBrandNorm) &&
      (candBrandNorm === exBrandNorm ||
        candBrandNorm.includes(exBrandNorm) ||
        exBrandNorm.includes(candBrandNorm));

    const threshold = sameBrand ? 0.55 : 0.65;
    if (similarity >= threshold && similarity > bestScore) {
      bestScore = similarity;
      bestItem = existing;
    }
  }

  return bestItem;
}

export function buildInventoryAiRouterConfig(preferGeminiForSearch = false): {
  providersPriority: string[];
  apiKeys: Record<string, string>;
} {
  const readStorage = (key: string) =>
    typeof window !== 'undefined' ? (localStorage.getItem(key) || '').trim() : '';

  const keyMode = readStorage('odontoadmin_ai_key_mode') || 'native';
  const universalKey = readStorage('odontoadmin_universal_api_key');
  const customBaseUrl = readStorage('odontoadmin_universal_base_url');
  const savedProvider = readStorage('odontoadmin_universal_provider');
  const detected = detectProviderFromApiKey(universalKey, customBaseUrl);
  const customProviderId = customBaseUrl
    ? 'custom'
    : detected.confidence === 'high'
      ? detected.providerId
      : savedProvider || detected.providerId || 'gemini';

  const geminiModel = resolveStoredGeminiModel(
    readStorage('odontoadmin_gemini_model'),
    'inventory'
  );

  const apiKeys: Record<string, string> = {
    gemini:
      keyMode === 'custom' && customProviderId === 'gemini' && universalKey
        ? universalKey
        : 'default',
    geminiModel,
    ...(keyMode === 'custom' && customProviderId !== 'gemini' && universalKey
      ? { [customProviderId]: universalKey }
      : {}),
    ...(keyMode === 'custom' && customBaseUrl ? { customBaseUrl } : {}),
  };

  const ordered: string[] = [];
  const pushUnique = (id: string) => {
    if (!ordered.includes(id)) ordered.push(id);
  };

  if (preferGeminiForSearch) {
    pushUnique('gemini');
  } else if (
    keyMode === 'custom' &&
    customProviderId !== 'gemini' &&
    (universalKey || (customProviderId === 'custom' && customBaseUrl))
  ) {
    pushUnique(customProviderId);
  }

  pushUnique('gemini');

  return {
    providersPriority: ordered,
    apiKeys,
  };
}

export function formatFriendlyAiError(err: any): string {
  if (err?.name === 'AbortError' || err?.code === 'ABORTED') {
    return 'Geração cancelada.';
  }

  const msg = String(err?.message || err || '').trim();
  const lower = msg.toLowerCase();
  const code = String(err?.code || '').toUpperCase();
  const status = Number(err?.status || 0);

  if (code === 'OFFLINE' || lower.includes('offline')) {
    return 'Você está offline. Conecte-se à internet para gerar o kit com IA.';
  }

  if (
    status === 429 ||
    code === 'RATE_LIMIT' ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('resource_exhausted')
  ) {
    return 'Limite de requisições da IA atingido no momento. Aguarde alguns instantes, desative a pesquisa web ou configure outra chave/provedor nos Ajustes da IA.';
  }

  if (
    status === 401 ||
    status === 403 ||
    code === 'INVALID_API_KEY' ||
    code === 'MISSING_API_KEY' ||
    lower.includes('api key') ||
    lower.includes('chave')
  ) {
    return 'Chave de API ausente ou inválida. Verifique sua configuração em Ajustes da IA.';
  }

  if (status === 504 || code === 'TIMEOUT_ERROR' || lower.includes('expir') || lower.includes('timeout')) {
    return 'A IA demorou mais do que o esperado para responder. Tente novamente ou use "Somente Consumíveis" para uma resposta mais rápida.';
  }

  if (lower.includes('json') || lower.includes('lista de itens') || lower.includes('vazia')) {
    return 'A IA retornou um formato inesperado. Tente gerar novamente.';
  }

  return msg || 'Não foi possível gerar o kit neste momento. Tente novamente.';
}

function cleanSpecObject<T extends Record<string, any>>(raw: unknown, allowedKeys: string[]): T | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const cleaned: Record<string, string> = {};
  for (const key of allowedKeys) {
    const val = (raw as Record<string, unknown>)[key];
    if (typeof val === 'string' && val.trim()) {
      cleaned[key] = val.trim();
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      cleaned[key] = String(val);
    }
  }
  return Object.keys(cleaned).length > 0 ? (cleaned as T) : undefined;
}

function buildKitPrompt(
  procedure: string,
  scope: AiKitScope,
  brandProfile: AiBrandProfile,
  useWebSearch: boolean
): string {
  const scopeInstructions: Record<AiKitScope, string> = {
    consumables:
      'Inclua APENAS materiais consumíveis e descartáveis gastos durante o procedimento (8 a 15 itens). PROIBIDO incluir equipamentos, motores, peças de mão ou instrumentais reutilizáveis. Todos os itens devem ter "isReusable": false.',
    consumables_and_instruments:
      'Inclua consumíveis descartáveis e os instrumentais/brocas reutilizáveis essenciais (12 a 20 itens). Para instrumentais reutilizáveis, use "category": "Instrumental" e "isReusable": true. PROIBIDO incluir equipamentos grandes ou de alto custo (Maquinário).',
    complete:
      'Inclua consumíveis descartáveis, instrumentais reutilizáveis ("category": "Instrumental", "isReusable": true) e equipamentos essenciais ("category": "Maquinário", "isReusable": true), totalizando 14 a 24 itens.',
  };

  const brandInstructions: Record<AiBrandProfile, string> = {
    economy:
      'Priorize marcas de ótimo custo-benefício vendidas no Brasil (ex: Maquira, FGM, DFL, Supermax, Biodinâmica, SSPlus, Golgran).',
    clinical:
      'Priorize marcas de padrão clínico consolidado no Brasil (ex: 3M ESPE, Neodent, Dentsply Sirona, Ultradent, Ethicon, Kulzer, Kerr, FGM).',
    premium:
      'Priorize marcas premium de alto padrão (ex: Straumann, Ivoclar Vivadent, Geistlich, Nobel Biocare, Hu-Friedy, Tokuyama Dental).',
  };

  const searchInstruction = useWebSearch
    ? 'Pesquise os preços médios atuais em reais (BRL) nas principais dentais do Brasil (Dental Cremer, Dental Speed, Surya Dental).'
    : 'Estime preços médios realistas em reais (BRL) praticados nas principais dentais do Brasil (Dental Cremer, Dental Speed, Surya Dental).';

  return `Atue como um especialista em compras e gestão de estoque odontológico no Brasil.
Para o procedimento "${procedure}", monte uma lista estruturada de materiais.

REGRAS OBRIGATÓRIAS:
1. Escopo: ${scopeInstructions[scope]}
2. Perfil de marcas: ${brandInstructions[brandProfile]}
3. Preços e unidades: ${searchInstruction} O "price" deve corresponder exatamente à "unit" informada (ex: preço da caixa se "unit" for "caixa", preço da seringa se "unit" for "seringa").
4. "category" DEVE ser EXATAMENTE uma destas: ${INVENTORY_CATEGORY_IDS.join(', ')}.
5. "unit" DEVE ser EXATAMENTE uma destas: ${INVENTORY_UNIT_VALUES.join(', ')}.
6. Inclua "brand" realista, "minQuantity" sugerido para reposição (inteiro >= 1), "isReusable" booleano e "notes" curta (apresentação, ex: "Caixa c/ 100" ou "Seringa 4g").
7. Quando pertinente à categoria, preencha o objeto técnico correspondente:
   - Implantodontia: "implantSpec": { "manufacturer", "diameter", "length", "platform", "connection" }
   - Dentística: "resinSpec": { "shade", "opacity", "system", "colorSystem" }
   - Endodontia: "endoSpec": { "fileType", "fileSystem", "caliber", "length", "taper", "manufacturer" }
   - Cirurgia: "surgicalSpec": { "sutureType", "sutureSize", "anestheticType", "anestheticConc" }
   - Periodontia: "perioSpec": { "materialType", "graftOrigin" }
   - Prótese: "prostheticsSpec": { "type", "material", "cementType" }

Responda ESTRITAMENTE com um objeto JSON válido (sem comentários, sem texto fora do JSON) seguindo este modelo:
{
  "kitName": "Nome curto do Kit",
  "icon": "🦷",
  "description": "Resumo breve da finalidade clínica do kit",
  "items": [
    {
      "name": "Nome do Material",
      "brand": "Marca",
      "category": "Dentística",
      "unit": "seringa",
      "price": 129.9,
      "quantity": 1,
      "minQuantity": 1,
      "isReusable": false,
      "notes": "Seringa 4g"
    }
  ]
}`;
}

export async function generateProcedureKitWithAI({
  procedure,
  scope,
  brandProfile,
  useWebSearch,
  existingItems,
  signal,
}: GenerateProcedureKitParams): Promise<AiGeneratedKitResult> {
  const cleanProcedure = procedure.trim();
  if (!cleanProcedure) {
    throw new Error('Informe o nome do procedimento para gerar o kit.');
  }

  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(useWebSearch);
  const prompt = buildKitPrompt(cleanProcedure, scope, brandProfile, useWebSearch);
  const messages = [{ role: 'user', parts: [{ text: prompt }] }];

  const extraConfig = useWebSearch
    ? {
        tools: [{ googleSearch: {} }],
        temperature: 0.2,
      }
    : {
        responseMimeType: 'application/json',
        temperature: 0.2,
        thinkingConfig: { thinkingBudget: 0 },
      };

  const stream = generateContentRouterStream(
    providersPriority,
    apiKeys,
    messages,
    'Você é um especialista em gestão de estoque odontológico. Retorne apenas JSON válido em português do Brasil.',
    signal,
    extraConfig
  );

  let fullText = '';
  let providerUsed: string | undefined;
  let modelUsed: string | undefined;
  const sourceMap = new Map<string, AiGroundingSource>();

  for await (const chunk of stream) {
    if (chunk.meta) {
      if (chunk.meta.provider) providerUsed = chunk.meta.provider;
      if (chunk.meta.modelUsed) modelUsed = chunk.meta.modelUsed;
    }
    if (chunk.text) {
      fullText += chunk.text;
    }
    const groundingChunks = chunk.groundingMetadata?.groundingChunks;
    if (Array.isArray(groundingChunks)) {
      for (const gc of groundingChunks) {
        const uri = gc?.web?.uri;
        if (typeof uri === 'string' && uri.startsWith('http') && !sourceMap.has(uri)) {
          sourceMap.set(uri, {
            title: gc.web.title || uri,
            url: uri,
          });
        }
      }
    }
  }

  const parsed = extractJsonObject(fullText);
  const ts = Date.now();

  const normalizedItems: AiDraftItem[] = (parsed.items as any[])
    .filter((raw) => raw && typeof raw === 'object' && String(raw.name || '').trim())
    .map((raw, idx) => {
      const name = String(raw.name).trim();
      const rawReusable = Boolean(raw.isReusable);
      const category = normalizeCategory(raw.category, name, rawReusable);
      const isReusable =
        category === 'Instrumental' || category === 'Maquinário'
          ? true
          : scope === 'consumables'
            ? false
            : rawReusable;

      const brand = typeof raw.brand === 'string' ? raw.brand.trim() : '';
      const unit = normalizeUnit(raw.unit);
      const price = Number(sanitizeNumber(raw.price, 0, 0).toFixed(2));
      const quantity = Math.round(sanitizeNumber(raw.quantity, 1, 1));
      const minQuantity = Math.round(sanitizeNumber(raw.minQuantity, 1, 0));
      const notes = typeof raw.notes === 'string' ? raw.notes.trim() : '';

      const matched = matchExistingInventoryItem({ name, brand }, existingItems);

      return {
        id: `ai-item-${ts}-${idx}`,
        selected: true,
        name,
        brand,
        category,
        unit,
        price,
        quantity,
        minQuantity,
        isReusable,
        notes,
        implantSpec: cleanSpecObject(raw.implantSpec, [
          'manufacturer',
          'diameter',
          'length',
          'platform',
          'connection',
        ]),
        resinSpec: cleanSpecObject(raw.resinSpec, [
          'shade',
          'opacity',
          'system',
          'colorSystem',
        ]),
        endoSpec: cleanSpecObject(raw.endoSpec, [
          'fileType',
          'fileSystem',
          'caliber',
          'length',
          'taper',
          'manufacturer',
        ]),
        surgicalSpec: cleanSpecObject(raw.surgicalSpec, [
          'sutureType',
          'sutureSize',
          'anestheticType',
          'anestheticConc',
        ]),
        perioSpec: cleanSpecObject(raw.perioSpec, ['materialType', 'graftOrigin']),
        prostheticsSpec: cleanSpecObject(raw.prostheticsSpec, [
          'type',
          'material',
          'cementType',
        ]),
        matchedItemId: matched?.id,
        matchedItemName: matched?.name,
        matchedItemQuantity: matched?.quantity,
        duplicateAction: matched ? 'skip' : 'create_new',
      };
    });

  if (normalizedItems.length === 0) {
    throw new Error('A IA não retornou itens válidos para este procedimento.');
  }

  return {
    kitName:
      typeof parsed.kitName === 'string' && parsed.kitName.trim()
        ? parsed.kitName.trim()
        : `Kit ${cleanProcedure}`,
    icon:
      typeof parsed.icon === 'string' && parsed.icon.trim() && parsed.icon.trim().length <= 4
        ? parsed.icon.trim()
        : '✨',
    description:
      typeof parsed.description === 'string' ? parsed.description.trim() : '',
    items: normalizedItems,
    usedWebSearch: useWebSearch && providerUsed === 'gemini',
    sources: Array.from(sourceMap.values()),
    providerUsed,
    modelUsed,
  };
}
