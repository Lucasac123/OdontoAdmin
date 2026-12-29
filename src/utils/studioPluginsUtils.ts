export type StudioPluginId = 'canva' | 'instagram' | 'google_calendar';

export interface StudioPluginDefinition {
  id: StudioPluginId;
  mention: string;
  name: string;
  shortDescription: string;
  longDescription: string;
  capabilities: string[];
  accentColor: string;
  supportsDirectGeneration: boolean;
}

export const STUDIO_PLUGINS_CATALOG: StudioPluginDefinition[] = [
  {
    id: 'canva',
    mention: '@canva',
    name: 'Canva AI & Templates',
    shortDescription: 'Cria posts, carrosséis e stories no Canva com seus templates.',
    longDescription:
      'Conecta sua conta Canva via MCP oficial para gerar artes editáveis com Canva AI, preencher seus Brand Templates (Pro+) e exportar em PNG/MP4 direto para o calendário.',
    capabilities: [
      'Criar posts, carrosséis e stories editáveis via @canva',
      'Usar Brand Templates e Kit de Marca (Canva Pro+)',
      'Exportar PNG/MP4 e sincronizar edições feitas no Canva',
      'Agendar e publicar automaticamente no Instagram',
    ],
    accentColor: '#7D2AE8',
    supportsDirectGeneration: true,
  },
  {
    id: 'instagram',
    mention: '@instagram',
    name: 'Instagram Auto-Post',
    shortDescription: 'Publicação automática nos dias e horários agendados.',
    longDescription:
      'Publica posts, carrosséis e vídeos automaticamente na sua conta Instagram Business conforme o calendário editorial da clínica.',
    capabilities: [
      'Publicação automática programada',
      'Publicação imediata em 1 clique',
      'Suporte a post único, carrossel e Reels',
    ],
    accentColor: '#E1306C',
    supportsDirectGeneration: false,
  },
  {
    id: 'google_calendar',
    mention: '@agenda',
    name: 'Google Agenda de Posts',
    shortDescription: 'Sincroniza lembretes e datas das publicações no Google Calendar.',
    longDescription:
      'Cria eventos dedicados no calendário separado "Calendário de Posts — OdontoAdmin" com legenda, hashtags e horário de cada publicação.',
    capabilities: [
      'Calendário editorial separado da agenda de pacientes',
      'Lembretes automáticos com legenda e link do design',
    ],
    accentColor: '#2563EB',
    supportsDirectGeneration: false,
  },
];

export interface DetectedPluginMentions {
  mentions: StudioPluginId[];
  cleanedPrompt: string;
  hasCanva: boolean;
  canvaTriggerSource: 'mention' | 'natural_language' | null;
  hasInstagram: boolean;
  hasGoogleCalendar: boolean;
}

const NATURAL_CANVA_REQUEST_PATTERNS: RegExp[] = [
  /\b(?:us(?:e|ar|ando)|fa(?:z|zer|ca|ça)|cri(?:e|ar|a)|mont(?:e|ar|a)|ger(?:e|ar|a)|edit(?:e|ar))\b[^.,;\n]{0,40}\bcanva\b/i,
  /\b(?:no|pelo|via|com\s+o|do)\s+canva\b/i,
  /\btemplates?\s+do\s+canva\b/i,
];

/**
 * Parses @plugin mentions (e.g. @canva, @instagram, @agenda) AND explicit
 * natural-language requests to use Canva (e.g. "faça no canva", "usar templates do canva").
 */
export function detectMentionedPlugins(prompt: string): DetectedPluginMentions {
  const source = String(prompt || '');
  const mentions = new Set<StudioPluginId>();
  let canvaTriggerSource: 'mention' | 'natural_language' | null = null;

  if (/(?:^|\s)@canva\b/i.test(source)) {
    mentions.add('canva');
    canvaTriggerSource = 'mention';
  } else if (NATURAL_CANVA_REQUEST_PATTERNS.some((rx) => rx.test(source))) {
    mentions.add('canva');
    canvaTriggerSource = 'natural_language';
  }

  if (/(?:^|\s)@(?:instagram|ig)\b/i.test(source)) {
    mentions.add('instagram');
  }
  if (/(?:^|\s)@(?:agenda|calendar|google_calendar)\b/i.test(source)) {
    mentions.add('google_calendar');
  }

  const cleanedPrompt = source
    .replace(/(?:^|\s)@(?:canva|instagram|ig|agenda|calendar|google_calendar)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    mentions: Array.from(mentions),
    cleanedPrompt,
    hasCanva: mentions.has('canva'),
    canvaTriggerSource,
    hasInstagram: mentions.has('instagram'),
    hasGoogleCalendar: mentions.has('google_calendar'),
  };
}

export interface MentionAutocompleteMatch {
  query: string;
  startIndex: number;
  endIndex: number;
  suggestions: StudioPluginDefinition[];
}

/**
 * Detects an active `@...` token at the user's caret position in the prompt textarea
 * and returns matching plugins for an Antigravity/Gemini-style mention popover.
 */
export function getActiveMentionAutocomplete(
  text: string,
  cursorPos: number,
  enabledPluginIds?: StudioPluginId[]
): MentionAutocompleteMatch | null {
  const safeCursor = Math.max(0, Math.min(cursorPos, text.length));
  const beforeCursor = text.slice(0, safeCursor);
  const match = beforeCursor.match(/(?:^|\s)(@[a-zA-Z0-9_-]*)$/);
  if (!match) return null;

  const token = match[1];
  const query = token.slice(1).toLowerCase();
  const startIndex = safeCursor - token.length;

  const pool =
    enabledPluginIds && enabledPluginIds.length > 0
      ? STUDIO_PLUGINS_CATALOG.filter((p) => enabledPluginIds.includes(p.id))
      : STUDIO_PLUGINS_CATALOG;

  const suggestions = pool.filter(
    (p) =>
      !query ||
      p.mention.slice(1).toLowerCase().startsWith(query) ||
      p.name.toLowerCase().includes(query)
  );

  if (suggestions.length === 0) return null;

  return {
    query,
    startIndex,
    endIndex: safeCursor,
    suggestions,
  };
}

/**
 * Replaces the active `@...` token at [startIndex, endIndex] with the chosen plugin mention.
 */
export function insertPluginMentionAtRange(
  text: string,
  startIndex: number,
  endIndex: number,
  mention: string
): { nextText: string; nextCursor: number } {
  const before = text.slice(0, startIndex);
  const after = text.slice(endIndex);
  const needsTrailingSpace = !after.startsWith(' ');
  const inserted = needsTrailingSpace ? `${mention} ` : mention;
  const nextText = `${before}${inserted}${after}`;
  return {
    nextText,
    nextCursor: before.length + inserted.length,
  };
}
