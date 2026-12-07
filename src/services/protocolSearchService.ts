import { auth } from '../firebase';
import { ClinicalDrug, ClinicalProtocol } from '../data/clinicalProtocols';
import { Patient } from '../types';
import { generateContentStream, getApiUrl, getCustomApiKey } from './gemini';
import { generateContentRouterStream } from './aiRouter';
import { resolveStoredGeminiModel } from '../utils/aiModelOrchestrator';
import { detectProviderFromApiKey } from '../utils/universalModelCatalog';

export interface WebSource {
  title: string;
  url: string;
}

export interface ProtocolWebSearchResult {
  protocols: ClinicalProtocol[];
  sources: WebSource[];
  summary?: string;
}

export interface ConsentTermWebResult {
  id: string;
  title: string;
  category: string;
  shortDesc: string;
  content: string;
}

export interface ConsentWebSearchResult {
  terms: ConsentTermWebResult[];
  sources: WebSource[];
  summary?: string;
}

const VALID_SPECIALTIES: ReadonlySet<ClinicalProtocol['specialty']> = new Set([
  'cirurgia',
  'endodontia',
  'periodontia',
  'pediatria',
  'profilaxia',
  'dtm',
  'urgencia',
  'estomatologia',
]);

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function parseAnamnesis(patient: Patient): Record<string, any> {
  if (!patient.anamnesis) return {};
  try {
    const parsed = JSON.parse(patient.anamnesis);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function extractPatientAllergies(patient: Patient): string {
  const anamnesisData = parseAnamnesis(patient);
  const candidates = [patient.allergies, anamnesisData.allergies]
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);

  if (candidates.length === 0) return '';
  if (candidates.length === 1) return candidates[0];

  const firstNorm = normalizeText(candidates[0]);
  const secondNorm = normalizeText(candidates[1]);
  if (firstNorm === secondNorm) return candidates[0];
  if (firstNorm.includes(secondNorm)) return candidates[0];
  if (secondNorm.includes(firstNorm)) return candidates[1];

  return `${candidates[0]}, ${candidates[1]}`;
}

const ALLERGY_CLASS_RULES: Array<{ triggers: string[]; drugs: string[] }> = [
  {
    triggers: ['penicilina', 'amoxicilina', 'betalactam'],
    drugs: ['amoxicilina', 'penicilina', 'clavulanato', 'ampicilina', 'cefalexina'],
  },
  {
    triggers: ['dipirona', 'metamizol'],
    drugs: ['dipirona', 'metamizol'],
  },
  {
    triggers: ['aine', 'anti-inflam', 'antiinflam'],
    drugs: [
      'ibuprofeno',
      'nimesulida',
      'cetorolaco',
      'diclofenaco',
      'naproxeno',
      'etoricoxibe',
      'meloxicam',
      'piroxicam',
    ],
  },
  {
    triggers: ['macrolid', 'azitromicina'],
    drugs: ['azitromicina', 'claritromicina', 'eritromicina'],
  },
  {
    triggers: ['sulfa'],
    drugs: ['sulfametoxazol'],
  },
  {
    triggers: ['paracetamol', 'acetaminofeno'],
    drugs: ['paracetamol'],
  },
  {
    triggers: ['corticoide', 'dexametasona'],
    drugs: ['dexametasona', 'prednisona', 'prednisolona', 'betametasona'],
  },
];

export function checkProtocolAllergyMatch(
  protocol: ClinicalProtocol,
  rawAllergies: string
): boolean {
  const normalizedAllergies = normalizeText(rawAllergies || '').trim();
  if (!normalizedAllergies) return false;

  const allergyTokens = normalizedAllergies
    .split(/[,;/]+|\be\b/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4);

  return protocol.drugs.some((drug) => {
    const drugNameNorm = normalizeText(drug.name || '');
    if (!drugNameNorm) return false;

    const matchedRule = ALLERGY_CLASS_RULES.some(
      (rule) =>
        rule.triggers.some((trigger) => normalizedAllergies.includes(trigger)) &&
        rule.drugs.some((d) => drugNameNorm.includes(d))
    );
    if (matchedRule) return true;

    return allergyTokens.some((token) => drugNameNorm.includes(token));
  });
}

export function buildWhatsAppUrl(phone: string | undefined, message: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  const encodedText = encodeURIComponent(message);
  if (!digits) {
    return `https://wa.me/?text=${encodedText}`;
  }
  const normalized = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  return `https://wa.me/${normalized}?text=${encodedText}`;
}

function calculateAgeYears(dobString?: string): number | null {
  if (!dobString) return null;
  const dob = new Date(dobString);
  if (Number.isNaN(dob.getTime())) return null;
  const ageDt = new Date(Date.now() - dob.getTime());
  return Math.abs(ageDt.getUTCFullYear() - 1970);
}

function buildPatientClinicalContext(patient: Patient): string {
  const anamnesisData = parseAnamnesis(patient);
  const allergies = extractPatientAllergies(patient);
  const age = calculateAgeYears(patient.dob);

  const conditions: string[] = [];
  if (anamnesisData.pregnancy) conditions.push('Gestante / Lactante');
  if (anamnesisData.hypertension) {
    conditions.push(
      anamnesisData.bloodPressure
        ? `Hipertensão (PA: ${anamnesisData.bloodPressure})`
        : 'Hipertensão Arterial'
    );
  }
  if (anamnesisData.diabetes) conditions.push('Diabetes Mellitus');
  if (anamnesisData.cardiacIssues) conditions.push('Cardiopatia / Risco de Endocardite');
  if (anamnesisData.bleedingDisorders) conditions.push('Distúrbio de coagulação / Risco hemorrágico');
  if (anamnesisData.asthma) conditions.push('Asma / Doença respiratória');
  if (anamnesisData.anesthesiaReaction) conditions.push('Histórico de reação a anestésico local');
  if (patient.asaScore) conditions.push(`Classificação ${patient.asaScore}`);

  const lines = [
    age !== null ? `Idade do paciente: ${age} anos` : '',
    allergies ? `Alergias registradas: ${allergies}` : 'Alergias registradas: nenhuma informada',
    conditions.length > 0 ? `Condições sistêmicas: ${conditions.join('; ')}` : '',
    anamnesisData.medications ? `Medicações em uso contínuo: ${anamnesisData.medications}` : '',
  ].filter(Boolean);

  return lines.join('\n');
}

function extractJsonFromText(raw: string): any {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    throw new Error('A pesquisa não retornou conteúdo utilizável.');
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidates: string[] = [];
  if (fenceMatch?.[1]) {
    candidates.push(fenceMatch[1].trim());
  }
  candidates.push(trimmed);

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  const firstBracket = trimmed.indexOf('[');
  const lastBracket = trimmed.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    candidates.push(trimmed.slice(firstBracket, lastBracket + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // try next candidate
    }
  }

  throw new Error('Não foi possível estruturar os resultados retornados pela pesquisa.');
}

async function runGroundedJsonSearch(
  prompt: string,
  systemInstruction: string,
  fallbackQuery: string,
  signal?: AbortSignal
): Promise<{ text: string; sources: WebSource[] }> {
  const sources: WebSource[] = [];
  const addSource = (title: string | undefined, url: string | undefined) => {
    if (!url || !url.startsWith('http')) return;
    if (!sources.some((s) => s.url === url)) {
      sources.push({ title: (title || '').trim() || 'Fonte Web', url });
    }
  };

  const savedModel =
    typeof window !== 'undefined' ? localStorage.getItem('odontoadmin_gemini_model') : null;
  const geminiModel = resolveStoredGeminiModel(savedModel, 'protocol_search', prompt);

  let primaryError: any = null;

  try {
    let fullText = '';
    const stream = generateContentStream(
      geminiModel,
      [{ role: 'user', parts: [{ text: prompt }] }],
      {
        systemInstruction,
        tools: [{ googleSearch: {} }],
        temperature: 0.2,
      },
      signal
    );

    for await (const chunk of stream) {
      if (signal?.aborted) {
        throw new DOMException('Pesquisa cancelada', 'AbortError');
      }
      if (chunk?.groundingMetadata?.groundingChunks) {
        for (const c of chunk.groundingMetadata.groundingChunks) {
          addSource(c?.web?.title, c?.web?.uri);
        }
      }
      if (chunk?.text) {
        fullText += chunk.text;
      }
    }

    if (fullText.trim()) {
      return { text: fullText, sources };
    }
  } catch (err: any) {
    if (signal?.aborted || err?.name === 'AbortError') {
      throw err;
    }
    primaryError = err;
  }

  // Fallback path via /api/search + configured alternative providers
  const customKey = getCustomApiKey();
  const searchHeaders: Record<string, string> = {};
  if (customKey) {
    searchHeaders['x-gemini-api-key'] = customKey;
  }
  await auth.authStateReady().catch(() => {});
  const idToken = await auth.currentUser?.getIdToken().catch(() => null);
  if (idToken) {
    searchHeaders['Authorization'] = `Bearer ${idToken}`;
  }

  let webSnippets = '';
  try {
    const searchRes = await fetch(getApiUrl(`/api/search?q=${encodeURIComponent(fallbackQuery)}`), {
      signal,
      headers: searchHeaders,
    });
    if (searchRes.ok) {
      const searchData = await searchRes.json();
      const results = Array.isArray(searchData?.results) ? searchData.results : [];
      if (results.length > 0) {
        webSnippets = '\n\n[RESULTADOS DA PESQUISA WEB]:\n';
        results.forEach((item: any, idx: number) => {
          webSnippets += `${idx + 1}. ${item.title || 'Fonte'}: ${item.snippet || ''} (${item.url || ''})\n`;
          addSource(item.title, item.url);
        });
      }
    }
  } catch (searchErr: any) {
    if (signal?.aborted || searchErr?.name === 'AbortError') {
      throw searchErr;
    }
  }

  const storage = typeof window !== 'undefined' ? window.localStorage : null;
  const keyMode = storage?.getItem('odontoadmin_ai_key_mode') || 'native';
  const universalKey = (storage?.getItem('odontoadmin_universal_api_key') || '').trim();
  const customBaseUrl = (storage?.getItem('odontoadmin_universal_base_url') || '').trim();
  const savedProvider = (storage?.getItem('odontoadmin_universal_provider') || '').trim();
  const detected = detectProviderFromApiKey(universalKey, customBaseUrl);
  const customProviderId = customBaseUrl
    ? 'custom'
    : detected.confidence === 'high'
      ? detected.providerId
      : savedProvider || detected.providerId || 'gemini';

  const apiKeys: Record<string, string> = {
    geminiModel,
    ...(keyMode === 'custom' && customProviderId !== 'gemini' && universalKey
      ? { [customProviderId]: universalKey }
      : {}),
    ...(keyMode === 'custom' && customBaseUrl ? { customBaseUrl } : {}),
  };

  const altProviders =
    keyMode === 'custom' &&
    customProviderId !== 'gemini' &&
    (Boolean(universalKey) || (customProviderId === 'custom' && Boolean(customBaseUrl)))
      ? [customProviderId]
      : [];

  if (altProviders.length > 0) {
    let fallbackText = '';
    const stream = generateContentRouterStream(
      altProviders,
      apiKeys,
      [{ role: 'user', parts: [{ text: `${prompt}${webSnippets}` }] }],
      systemInstruction,
      signal,
      { temperature: 0.2 }
    );

    for await (const chunk of stream) {
      if (signal?.aborted) {
        throw new DOMException('Pesquisa cancelada', 'AbortError');
      }
      if (chunk?.text) {
        fallbackText += chunk.text;
      }
    }

    if (fallbackText.trim()) {
      return { text: fallbackText, sources };
    }
  }

  throw new Error(
    primaryError?.message ||
      'Não foi possível concluir a pesquisa na internet no momento. Verifique sua conexão e a configuração da chave nas Configurações.'
  );
}

function sanitizeDrugs(rawDrugs: any): ClinicalDrug[] {
  if (!Array.isArray(rawDrugs)) return [];
  return rawDrugs
    .filter((d) => d && typeof d === 'object' && String(d.name || '').trim())
    .map((d) => ({
      name: String(d.name).trim(),
      form: String(d.form || 'Comprimido').trim(),
      concentration: String(d.concentration || '').trim(),
      instruction: String(d.instruction || 'Conforme orientação profissional.').trim(),
      duration: String(d.duration || 'Conforme evolução clínica').trim(),
      isControlled: Boolean(d.isControlled),
    }));
}

export async function searchClinicalProtocolsOnline(
  query: string,
  patient: Patient,
  signal?: AbortSignal
): Promise<ProtocolWebSearchResult> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    throw new Error('Digite o tema ou protocolo que deseja pesquisar.');
  }

  const clinicalContext = buildPatientClinicalContext(patient);
  const systemInstruction =
    'Você é um consultor de farmacologia clínica e terapêutica odontológica no Brasil. Pesquise diretrizes atualizadas (CFO, ANVISA, AHA, SBDOF, sociedades odontológicas) em português do Brasil e responda EXCLUSIVAMENTE com um objeto JSON válido, sem texto fora do JSON.';

  const prompt = `Pesquise na internet protocolos clínicos odontológicos e posologias atualizadas para: "${cleanQuery}".

Contexto clínico do paciente:
${clinicalContext}

Regras:
1. Priorize diretrizes oficiais (CFO, ANVISA, AHA, literatura odontológica brasileira) e respeite alergias/condições sistêmicas do paciente quando aplicável.
2. Retorne de 1 a 3 protocolos objetivos no formato JSON exato abaixo:
{
  "summary": "Resumo clínico breve (1-2 frases) sobre a conduta encontrada.",
  "protocols": [
    {
      "title": "Nome claro do protocolo",
      "specialty": "cirurgia | endodontia | periodontia | pediatria | profilaxia | dtm | urgencia | estomatologia",
      "specialtyName": "Nome legível da especialidade",
      "indication": "Indicação clínica objetiva",
      "isTwoCopies": true,
      "drugs": [
        {
          "name": "Nome do fármaco",
          "form": "Forma farmacêutica (ex: Comprimido, Cápsula, Suspensão oral)",
          "concentration": "Concentração (ex: 500 mg)",
          "instruction": "Posologia completa para o receituário",
          "duration": "Duração do tratamento",
          "isControlled": false
        }
      ],
      "notes": "Observações clínicas importantes",
      "contraindications": "Contraindicações principais"
    }
  ]
}`;

  const { text, sources } = await runGroundedJsonSearch(
    prompt,
    systemInstruction,
    `protocolo odontológico prescrição posologia ${cleanQuery}`,
    signal
  );

  const parsed = extractJsonFromText(text);
  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.protocols)
      ? parsed.protocols
      : [];

  const timestamp = Date.now();
  const protocols: ClinicalProtocol[] = rawList
    .filter((p: any) => p && typeof p === 'object' && String(p.title || '').trim())
    .slice(0, 3)
    .map((p: any, idx: number) => {
      const rawSpecialty = String(p.specialty || '').toLowerCase().trim() as ClinicalProtocol['specialty'];
      const specialty = VALID_SPECIALTIES.has(rawSpecialty) ? rawSpecialty : 'urgencia';
      const drugs = sanitizeDrugs(p.drugs);

      return {
        id: `web-proto-${timestamp}-${idx}`,
        specialty,
        specialtyName: String(p.specialtyName || 'Protocolo Pesquisado').trim(),
        title: String(p.title).trim(),
        indication: String(p.indication || cleanQuery).trim(),
        isTwoCopies: Boolean(p.isTwoCopies),
        drugs,
        notes: p.notes ? String(p.notes).trim() : undefined,
        contraindications: p.contraindications ? String(p.contraindications).trim() : undefined,
      };
    })
    .filter((p: ClinicalProtocol) => p.drugs.length > 0);

  return {
    protocols,
    sources,
    summary: typeof parsed?.summary === 'string' ? parsed.summary.trim() : undefined,
  };
}

export async function searchConsentTermsOnline(
  query: string,
  context: {
    patientName: string;
    cpf?: string;
    rg?: string;
    dentistName?: string;
    clinicName?: string;
    teeth?: string;
  },
  signal?: AbortSignal
): Promise<ConsentWebSearchResult> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    throw new Error('Digite o procedimento ou termo que deseja pesquisar.');
  }

  const cpfValue = (context.cpf || '').trim() || '_________________';
  const rgValue = (context.rg || '').trim() || '_________________';
  const dentistValue = (context.dentistName || '').trim() || 'Cirurgião-Dentista Responsável';
  const clinicValue = (context.clinicName || '').trim() || 'Clínica Odontológica';
  const teethValue = (context.teeth || '').trim();

  const systemInstruction =
    'Você é um especialista em odontologia legal, ética odontológica (CFO/CRO) e LGPD no Brasil. Pesquise referências atualizadas na internet e redija termos de consentimento claros e juridicamente completos em português do Brasil. Responda EXCLUSIVAMENTE com um objeto JSON válido, sem texto fora do JSON.';

  const prompt = `Pesquise na internet referências atualizadas de Termo de Consentimento Livre e Esclarecido (TCLE) ou termo odontológico no Brasil (CFO, CRO, Código de Ética Odontológica, LGPD) para: "${cleanQuery}".

Dados para preencher diretamente no texto do termo:
- Paciente: ${context.patientName}
- CPF: ${cpfValue}
- RG: ${rgValue}
- Profissional responsável: ${dentistValue}
- Clínica: ${clinicValue}
${teethValue ? `- Dentes / Região envolvida: ${teethValue}` : ''}

Retorne de 1 a 2 modelos completos e prontos para impressão no formato JSON exato abaixo:
{
  "summary": "Resumo breve (1-2 frases) dos pontos legais/clínicos incluídos no termo.",
  "terms": [
    {
      "title": "Título claro do termo",
      "category": "Especialidade ou categoria (ex: Cirurgia, Estética, Harmonização, Geral)",
      "shortDesc": "Descrição curta do objetivo do termo",
      "content": "Texto integral do termo formatado com quebras de linha, pronto para assinatura e impressão."
    }
  ]
}`;

  const { text, sources } = await runGroundedJsonSearch(
    prompt,
    systemInstruction,
    `termo de consentimento livre e esclarecido odontologia CFO ${cleanQuery}`,
    signal
  );

  const parsed = extractJsonFromText(text);
  const rawTerms = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.terms)
      ? parsed.terms
      : [];

  const timestamp = Date.now();
  const terms: ConsentTermWebResult[] = rawTerms
    .filter(
      (t: any) =>
        t && typeof t === 'object' && String(t.title || '').trim() && String(t.content || '').trim()
    )
    .slice(0, 2)
    .map((t: any, idx: number) => ({
      id: `web-term-${timestamp}-${idx}`,
      title: String(t.title).trim(),
      category: String(t.category || 'Termo Personalizado').trim(),
      shortDesc: String(t.shortDesc || `Modelo pesquisado para ${cleanQuery}`).trim(),
      content: String(t.content).trim(),
    }));

  return {
    terms,
    sources,
    summary: typeof parsed?.summary === 'string' ? parsed.summary.trim() : undefined,
  };
}
