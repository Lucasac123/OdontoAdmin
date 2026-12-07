import { MarketingTemplateCategory } from '../types';
import { StudioVerbalIdentity } from '../types/marketingStudio';
import { ClinicProfile } from '../hooks/useClinicProfile';
import { MARKETING_TEMPLATE_CATEGORIES } from '../data/marketingTemplates';
import { generateContentRouterStream } from './aiRouter';
import { buildInventoryAiRouterConfig } from './inventoryAiService';

export type MarketingAiTone = 'acolhedor' | 'formal' | 'curto' | 'reativacao';

export const MARKETING_AI_TONES: {
  id: MarketingAiTone;
  label: string;
  description: string;
}[] = [
  {
    id: 'acolhedor',
    label: 'Acolhedor',
    description: 'Próximo, humano e empático',
  },
  {
    id: 'formal',
    label: 'Profissional',
    description: 'Cortês e institucional',
  },
  {
    id: 'curto',
    label: 'Curto e Direto',
    description: 'Objetivo para leitura rápida no WhatsApp',
  },
  {
    id: 'reativacao',
    label: 'Reativação Gentil',
    description: 'Focado em retomar contato sem pressão',
  },
];

const TONE_INSTRUCTIONS: Record<MarketingAiTone, string> = {
  acolhedor:
    'Use um tom caloroso, humano, gentil e próximo, sem exagerar em emojis (máximo 1 ou 2).',
  formal:
    'Use um tom respeitoso, claro, profissional e elegante, com tratamento cordial.',
  curto:
    'Seja muito objetivo: no máximo 2 ou 3 frases curtas, fáceis de ler em tela de celular.',
  reativacao:
    'Demonstre cuidado genuíno com a saúde bucal do paciente e convide de forma leve para retornar, sem soar insistente ou comercial.',
};

function parseVariationsFromResponse(rawText: string): string[] {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed?.variations)) {
      const items = parsed.variations
        .filter((v: unknown): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v: string) => v.trim());
      if (items.length > 0) return items.slice(0, 3);
    }
    if (Array.isArray(parsed)) {
      const items = parsed
        .filter((v: unknown): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v: string) => v.trim());
      if (items.length > 0) return items.slice(0, 3);
    }
  } catch {
    // Fallback to regex / paragraph parsing
  }

  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      if (Array.isArray(parsed?.variations)) {
        const items = parsed.variations
          .filter((v: unknown): v is string => typeof v === 'string' && v.trim().length > 0)
          .map((v: string) => v.trim());
        if (items.length > 0) return items.slice(0, 3);
      }
    } catch {
      // Ignore and try line fallback
    }
  }

  const fallbackLines = cleaned
    .split(/\n{2,}/)
    .map((block) => block.replace(/^\d+[.)]\s*/, '').trim())
    .filter((block) => block.length >= 20);

  return fallbackLines.slice(0, 3);
}

export async function generateMarketingVariationsWithAI({
  baseText,
  category,
  tone,
  customInstruction,
  clinicProfile,
  verbalIdentity,
  brandVoiceNotes,
  signal,
}: {
  baseText: string;
  category: MarketingTemplateCategory;
  tone: MarketingAiTone;
  customInstruction?: string;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'phone'>;
  verbalIdentity?: StudioVerbalIdentity;
  brandVoiceNotes?: string;
  signal?: AbortSignal;
}): Promise<string[]> {
  const { providersPriority, apiKeys } = buildInventoryAiRouterConfig(false);
  const categoryLabel =
    MARKETING_TEMPLATE_CATEGORIES[category]?.label || 'Relacionamento';

  const verbalParts = [
    verbalIdentity?.instagramHandle ? `Instagram: ${verbalIdentity.instagramHandle}` : '',
    verbalIdentity?.neighborhoodCity ? `Localização: ${verbalIdentity.neighborhoodCity}` : '',
    verbalIdentity?.signature ? `Assinatura: ${verbalIdentity.signature}` : '',
    verbalIdentity?.differentials ? `Diferenciais: ${verbalIdentity.differentials}` : '',
    verbalIdentity?.avoidWords ? `EVITAR expressões: ${verbalIdentity.avoidWords}` : '',
    brandVoiceNotes ? `Tom visual/marca: ${brandVoiceNotes}` : '',
  ].filter(Boolean);

  const systemInstruction = `Você é especialista em relacionamento e comunicação ética com pacientes odontológicos no Brasil.
REGRAS OBRIGATÓRIAS (Código de Ética Odontológica - Resolução CFO-118/2012):
1. É PROIBIDO incluir descontos, porcentagens promocionais, brindes, sorteios, gratuidade, preços, parcelamentos, promessas de resultado garantido, "sem dor" ou "antes e depois".
2. Preserve as variáveis dinâmicas exatamente como escritas quando fizer sentido na frase: {nome}, {clinica}, {dentista}, {telefone_clinica}.
3. Escreva em português do Brasil natural, adequado para WhatsApp, com uma chamada à ação gentil (ex: responder a mensagem ou verificar horários).
4. Retorne ESTRITAMENTE um JSON válido no formato:
{"variations": ["opção 1", "opção 2", "opção 3"]}`;

  const prompt = [
    `Categoria da campanha: ${categoryLabel}.`,
    `Tom desejado: ${TONE_INSTRUCTIONS[tone]}`,
    `Clínica de referência: ${clinicProfile.clinicName} | Dentista: ${clinicProfile.dentistName}.`,
    verbalParts.length > 0 ? `Identidade verbal da clínica:\n${verbalParts.join('\n')}` : '',
    baseText.trim()
      ? `Texto base atual (use como referência e melhore/adapte, corrigindo qualquer termo antiético se houver):\n"""\n${baseText.trim()}\n"""`
      : 'Não há texto base; crie 3 opções originais para esta categoria.',
    customInstruction?.trim()
      ? `Instrução adicional do dentista: ${customInstruction.trim()}`
      : '',
    'Gere 3 variações distintas e prontas para envio no WhatsApp.',
  ]
    .filter(Boolean)
    .join('\n\n');

  let fullText = '';
  const stream = generateContentRouterStream(
    providersPriority,
    apiKeys,
    [{ role: 'user', parts: [{ text: prompt }] }],
    systemInstruction,
    signal,
    {
      responseMimeType: 'application/json',
      temperature: 0.7,
    }
  );

  for await (const chunk of stream) {
    if (chunk.text) {
      fullText += chunk.text;
    }
  }

  const variations = parseVariationsFromResponse(fullText);
  if (variations.length === 0) {
    throw new Error(
      'A IA não retornou variações válidas. Tente novamente ou verifique sua chave de API nas configurações do Assistente IA.'
    );
  }

  return variations;
}
