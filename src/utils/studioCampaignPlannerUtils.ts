import {
  StudioFormat,
  StudioPostCategory,
} from '../types/marketingStudio';

export const MIN_CAMPAIGN_POSTS = 1;
export const MAX_CAMPAIGN_POSTS = 12;

export interface CampaignRequestHint {
  totalPosts: number;
  categoryCounts: Record<StudioPostCategory, number>;
  orderedCategories: StudioPostCategory[];
}

export const POST_CATEGORY_META: Record<
  StudioPostCategory,
  { label: string; shortLabel: string; badge: string; defaultFormat: StudioFormat }
> = {
  educativo: {
    label: 'Educativo / Autoridade',
    shortLabel: 'Educativo',
    badge: 'DICA CLÍNICA',
    defaultFormat: 'carousel',
  },
  antes_depois: {
    label: 'Antes e Depois (Caso Real)',
    shortLabel: 'Antes & Depois',
    badge: 'CASO CLÍNICO',
    defaultFormat: 'post',
  },
  clinica: {
    label: 'Mostrando a Clínica',
    shortLabel: 'Clínica',
    badge: 'NOSSA CLÍNICA',
    defaultFormat: 'post',
  },
  bastidores: {
    label: 'Bastidores & Equipe',
    shortLabel: 'Bastidores',
    badge: 'BASTIDORES',
    defaultFormat: 'post',
  },
  institucional: {
    label: 'Institucional / Convite',
    shortLabel: 'Institucional',
    badge: 'ODONTOLOGIA',
    defaultFormat: 'post',
  },
  autoridade: {
    label: 'Autoridade & Diferenciais',
    shortLabel: 'Autoridade',
    badge: 'ESPECIALISTA',
    defaultFormat: 'carousel',
  },
};

function normalizePtText(input: string): string {
  return (input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function clampPostCount(n: number): number {
  if (!Number.isFinite(n)) return 5;
  return Math.max(MIN_CAMPAIGN_POSTS, Math.min(MAX_CAMPAIGN_POSTS, Math.round(n)));
}

/**
 * Interleaves categories so a weekly feed alternates naturally between
 * Educational, Before/After, and Clinic/Behind-the-scenes posts rather than
 * clustering identical categories back-to-back.
 */
export function interleaveCampaignCategories(
  counts: Record<StudioPostCategory, number>
): StudioPostCategory[] {
  const remaining: Record<StudioPostCategory, number> = { ...counts };
  const priorityOrder: StudioPostCategory[] = [
    'educativo',
    'antes_depois',
    'clinica',
    'autoridade',
    'bastidores',
    'institucional',
  ];
  const total = priorityOrder.reduce((acc, k) => acc + Math.max(0, remaining[k] || 0), 0);
  const result: StudioPostCategory[] = [];
  let lastCategory: StudioPostCategory | null = null;

  for (let i = 0; i < total; i++) {
    const candidates = priorityOrder
      .filter((k) => (remaining[k] || 0) > 0)
      .sort((a, b) => (remaining[b] || 0) - (remaining[a] || 0));
    if (candidates.length === 0) break;
    const chosen = candidates.find((c) => c !== lastCategory) || candidates[0];
    result.push(chosen);
    remaining[chosen] -= 1;
    lastCategory = chosen;
  }

  return result;
}

/**
 * Parses a natural-language Portuguese campaign request into a concrete count (1..12)
 * and strategic ordered list of categories.
 */
export function parseCampaignRequestHint(
  prompt: string,
  explicitCount?: number | null
): CampaignRequestHint {
  const norm = normalizePtText(prompt);

  const categoryCounts: Record<StudioPostCategory, number> = {
    educativo: 0,
    antes_depois: 0,
    clinica: 0,
    bastidores: 0,
    institucional: 0,
    autoridade: 0,
  };

  const matchCategoryNumber = (patterns: RegExp[]): number => {
    let sum = 0;
    for (const rx of patterns) {
      const matches = Array.from(norm.matchAll(rx));
      for (const m of matches) {
        const val = parseInt(m[1], 10);
        if (Number.isFinite(val) && val > 0 && val <= MAX_CAMPAIGN_POSTS) {
          sum += val;
        }
      }
    }
    return sum;
  };

  categoryCounts.educativo = matchCategoryNumber([
    /(\d+)\s*(?:posts?\s*)?(?:de\s*)?educativ[oa]s?/g,
    /(\d+)\s*(?:posts?\s*)?(?:de\s*)?(?:dicas?|conteudo\s*educativo|mitos?)/g,
  ]);

  categoryCounts.antes_depois = matchCategoryNumber([
    /(\d+)\s*(?:posts?\s*)?(?:de\s*)?(?:antes\s*(?:e|&|\/)\s*depois|casos?\s*clinicos?|resultados?)/g,
  ]);

  categoryCounts.clinica = matchCategoryNumber([
    /(\d+)\s*(?:posts?\s*)?(?:de\s*|mostrando\s*(?:a\s*)?(?:minha\s*)?)?(?:clinica|consultorio|estrutura|espaco)/g,
  ]);

  categoryCounts.bastidores = matchCategoryNumber([
    /(\d+)\s*(?:posts?\s*)?(?:de\s*)?(?:bastidores|equipe|rotina|dia\s*a\s*dia)/g,
  ]);

  categoryCounts.institucional = matchCategoryNumber([
    /(\d+)\s*(?:posts?\s*)?(?:de\s*)?(?:institucional|convite|avaliacao|depoimento)/g,
  ]);

  categoryCounts.autoridade = matchCategoryNumber([
    /(\d+)\s*(?:posts?\s*)?(?:de\s*)?(?:autoridade|diferenciais?|especialista)/g,
  ]);

  const parsedCategorySum = Object.values(categoryCounts).reduce((a, b) => a + b, 0);

  let promptTotal: number | null = null;
  const totalMatch = norm.match(
    /(?:quero|crie|cria|gere|gera|faca|monte|monta|planeje|fazer)?\s*(\d{1,2})\s*(?:posts?|publicacoes?|conteudos?|artes?)/
  );
  if (totalMatch?.[1]) {
    promptTotal = parseInt(totalMatch[1], 10);
  }

  let totalPosts = clampPostCount(
    typeof explicitCount === 'number' && explicitCount > 0
      ? explicitCount
      : promptTotal && promptTotal >= parsedCategorySum
        ? promptTotal
        : parsedCategorySum > 0
          ? parsedCategorySum
          : 5
  );

  if (parsedCategorySum > totalPosts) {
    const ordered = interleaveCampaignCategories(categoryCounts).slice(0, totalPosts);
    const trimmedCounts: Record<StudioPostCategory, number> = {
      educativo: 0,
      antes_depois: 0,
      clinica: 0,
      bastidores: 0,
      institucional: 0,
      autoridade: 0,
    };
    ordered.forEach((c) => {
      trimmedCounts[c] += 1;
    });
    return {
      totalPosts,
      categoryCounts: trimmedCounts,
      orderedCategories: ordered,
    };
  }

  let remainder = totalPosts - parsedCategorySum;
  if (remainder > 0) {
    if (parsedCategorySum === 0) {
      if (/antes\s*(?:e|&|\/)\s*depois|caso\s*clinico/.test(norm) && totalPosts === 1) {
        categoryCounts.antes_depois = 1;
        remainder = 0;
      } else if (/clinica|consultorio|estrutura/.test(norm) && totalPosts === 1) {
        categoryCounts.clinica = 1;
        remainder = 0;
      } else if (/bastidores|equipe/.test(norm) && totalPosts === 1) {
        categoryCounts.bastidores = 1;
        remainder = 0;
      }
    }

    const defaultCycle: StudioPostCategory[] =
      totalPosts === 1
        ? ['educativo']
        : ['educativo', 'antes_depois', 'clinica', 'educativo', 'bastidores'];

    let idx = 0;
    while (remainder > 0) {
      const cat = defaultCycle[idx % defaultCycle.length];
      categoryCounts[cat] += 1;
      remainder -= 1;
      idx += 1;
    }
  }

  const orderedCategories = interleaveCampaignCategories(categoryCounts);
  totalPosts = orderedCategories.length;

  return {
    totalPosts,
    categoryCounts,
    orderedCategories,
  };
}

export interface ScheduledSlot {
  date: string;
  time: string;
  dayLabel: string;
}

const WEEKDAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function toIsoDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Generates optimal posting dates & peak dental Instagram hours starting from tomorrow
 * (or startDateIso), spreading posts smoothly across weekdays/Saturday.
 */
export function buildStrategicScheduleSlots(
  count: number,
  categories: StudioPostCategory[],
  startDateIso?: string
): ScheduledSlot[] {
  const base = startDateIso ? new Date(`${startDateIso}T12:00:00`) : new Date();
  if (!startDateIso) {
    base.setDate(base.getDate() + 1);
  }

  const stepDays = count <= 3 ? 2 : 1;
  const slots: ScheduledSlot[] = [];
  const cursor = new Date(base.getTime());

  const bestTimeByCategory: Record<StudioPostCategory, string[]> = {
    educativo: ['18:30', '12:00', '19:00'],
    antes_depois: ['19:00', '18:00', '12:30'],
    clinica: ['11:30', '17:30', '09:30'],
    bastidores: ['12:00', '17:00', '10:00'],
    institucional: ['10:00', '18:00', '12:00'],
    autoridade: ['18:30', '12:30', '19:00'],
  };

  for (let i = 0; i < count; i++) {
    if (count <= 6 && cursor.getDay() === 0) {
      cursor.setDate(cursor.getDate() + 1);
    }
    const cat = categories[i] || 'educativo';
    const times = bestTimeByCategory[cat];
    const time = times[i % times.length];
    slots.push({
      date: toIsoDateKey(cursor),
      time,
      dayLabel: WEEKDAY_LABELS[cursor.getDay()],
    });
    cursor.setDate(cursor.getDate() + stepDays);
  }

  return slots;
}
