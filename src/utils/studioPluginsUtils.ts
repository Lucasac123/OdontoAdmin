export type StudioPluginId = 'canva' | 'instagram' | 'google_calendar';
export type StudioSkillId = 'me_pergunte' | 'web_info' | 'web_image';
export type StudioMentionId = StudioPluginId | StudioSkillId;

export interface StudioPluginDefinition {
  id: StudioPluginId;
  kind?: 'plugin';
  mention: string;
  name: string;
  shortDescription: string;
  longDescription: string;
  capabilities: string[];
  accentColor: string;
  supportsDirectGeneration: boolean;
}

export interface StudioSkillDefinition {
  id: StudioSkillId;
  kind: 'skill';
  mention: string;
  name: string;
  shortDescription: string;
  accentColor: string;
}

export type StudioMentionSuggestion =
  | (StudioPluginDefinition & { kind: 'plugin' })
  | StudioSkillDefinition;

export const STUDIO_PLUGINS_CATALOG: StudioPluginDefinition[] = [
  {
    id: 'canva',
    kind: 'plugin',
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
    kind: 'plugin',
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
    kind: 'plugin',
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

export const STUDIO_SKILLS_CATALOG: StudioSkillDefinition[] = [
  {
    id: 'me_pergunte',
    kind: 'skill',
    mention: '@me_pergunte',
    name: 'Alinhamento por perguntas',
    shortDescription: 'A IA faz perguntas rápidas (até ~5, expansível) antes de criar os posts.',
    accentColor: '#D97706',
  },
  {
    id: 'web_info',
    kind: 'skill',
    mention: '@web_info',
    name: 'Pesquisa na Web',
    shortDescription: 'Busca dados atualizados, tendências e referências reais na internet.',
    accentColor: '#0284C7',
  },
  {
    id: 'web_image',
    kind: 'skill',
    mention: '@web_image',
    name: 'Fotos da Web',
    shortDescription: 'Procura fotos reais na internet sobre o tema para usar nas artes dos posts.',
    accentColor: '#059669',
  },
];

export interface DetectedPluginMentions {
  mentions: StudioPluginId[];
  skills: StudioSkillId[];
  cleanedPrompt: string;
  hasCanva: boolean;
  canvaTriggerSource: 'mention' | 'natural_language' | null;
  hasInstagram: boolean;
  hasGoogleCalendar: boolean;
  hasMePergunte: boolean;
  hasWebInfo: boolean;
  hasWebImage: boolean;
}

const NATURAL_CANVA_REQUEST_PATTERNS: RegExp[] = [
  /\b(?:us(?:e|ar|ando)|fa(?:z|zer|ca|ça)|cri(?:e|ar|a)|mont(?:e|ar|a)|ger(?:e|ar|a)|edit(?:e|ar))\b[^.,;\n]{0,40}\bcanva\b/i,
  /\b(?:no|pelo|via|com\s+o|do)\s+canva\b/i,
  /\btemplates?\s+do\s+canva\b/i,
];

/**
 * Parses @plugin mentions (e.g. @canva, @instagram, @agenda),
 * built-in @skills (@me_pergunte, @web_info, @web_image),
 * AND explicit natural-language requests to use Canva.
 */
export function detectMentionedPlugins(prompt: string): DetectedPluginMentions {
  const source = String(prompt || '');
  const mentions = new Set<StudioPluginId>();
  const skills = new Set<StudioSkillId>();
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

  if (/(?:^|\s)@me_pergunte\b/i.test(source)) {
    skills.add('me_pergunte');
  }
  if (/(?:^|\s)@web_info\b/i.test(source)) {
    skills.add('web_info');
  }
  if (/(?:^|\s)@web_image\b/i.test(source)) {
    skills.add('web_image');
  }

  const cleanedPrompt = source
    .replace(
      /(?:^|\s)@(?:canva|instagram|ig|agenda|calendar|google_calendar|me_pergunte|web_info|web_image)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  return {
    mentions: Array.from(mentions),
    skills: Array.from(skills),
    cleanedPrompt,
    hasCanva: mentions.has('canva'),
    canvaTriggerSource,
    hasInstagram: mentions.has('instagram'),
    hasGoogleCalendar: mentions.has('google_calendar'),
    hasMePergunte: skills.has('me_pergunte'),
    hasWebInfo: skills.has('web_info'),
    hasWebImage: skills.has('web_image'),
  };
}

export interface MentionAutocompleteMatch {
  query: string;
  startIndex: number;
  endIndex: number;
  suggestions: StudioMentionSuggestion[];
}

/**
 * Detects an active `@...` token at the user's caret position in the prompt textarea
 * and returns matching AI skills + plugins for an Antigravity/Gemini-style mention popover.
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

  const pluginPool: StudioMentionSuggestion[] = (
    enabledPluginIds && enabledPluginIds.length > 0
      ? STUDIO_PLUGINS_CATALOG.filter((p) => enabledPluginIds.includes(p.id))
      : STUDIO_PLUGINS_CATALOG
  ).map((p) => ({ ...p, kind: 'plugin' as const }));

  const pool: StudioMentionSuggestion[] = [...pluginPool, ...STUDIO_SKILLS_CATALOG];

  const suggestions = pool.filter(
    (item) =>
      !query ||
      item.mention.slice(1).toLowerCase().startsWith(query) ||
      item.mention.slice(1).toLowerCase().includes(query) ||
      item.name.toLowerCase().includes(query)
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
 * Replaces the active `@...` token at [startIndex, endIndex] with the chosen mention.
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
