import {
  MarketingMessageTemplate,
  MarketingSegmentFilter,
  MarketingTemplateCategory,
} from '../types';

export interface MarketingCategoryMeta {
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotClass: string;
  filterKey?: MarketingSegmentFilter;
}

export const MARKETING_TEMPLATE_CATEGORIES: Record<
  MarketingTemplateCategory,
  MarketingCategoryMeta
> = {
  birthdays: {
    label: 'Aniversariantes',
    shortLabel: 'Aniversariantes',
    badgeClass: 'bg-pink-500/10 text-pink-600 dark:text-pink-400 border-pink-500/20',
    dotClass: 'bg-pink-500',
    filterKey: 'birthdays',
  },
  preventive: {
    label: 'Preventivo / Retorno',
    shortLabel: 'Preventivo',
    badgeClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
    dotClass: 'bg-amber-500',
    filterKey: 'preventive',
  },
  inactive: {
    label: 'Pacientes Inativos',
    shortLabel: 'Inativos',
    badgeClass: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20',
    dotClass: 'bg-red-500',
    filterKey: 'inactive',
  },
  confirmation: {
    label: 'Confirmação de Consulta',
    shortLabel: 'Confirmação',
    badgeClass:
      'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
    dotClass: 'bg-emerald-500',
  },
  reschedule: {
    label: 'Remarcação / Falta',
    shortLabel: 'Remarcação',
    badgeClass:
      'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20',
    dotClass: 'bg-orange-500',
    filterKey: 'cancelled',
  },
  postop: {
    label: 'Pós-Atendimento',
    shortLabel: 'Pós-Atendimento',
    badgeClass: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20',
    dotClass: 'bg-sky-500',
    filterKey: 'postop',
  },
  budget: {
    label: 'Acompanhamento de Orçamento',
    shortLabel: 'Orçamento',
    badgeClass:
      'bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20',
    dotClass: 'bg-violet-500',
    filterKey: 'budget',
  },
  custom: {
    label: 'Personalizado',
    shortLabel: 'Personalizado',
    badgeClass: 'bg-zinc-500/10 text-text-secondary border-border-subtle',
    dotClass: 'bg-accent',
  },
};

export interface MarketingVariable {
  key: string;
  label: string;
  sample: string;
}

export const MARKETING_VARIABLES: MarketingVariable[] = [
  { key: '{nome}', label: 'Primeiro nome', sample: 'Maria' },
  { key: '{nome_completo}', label: 'Nome completo', sample: 'Maria Silva' },
  { key: '{clinica}', label: 'Clínica', sample: 'Clínica Odontológica' },
  { key: '{dentista}', label: 'Dentista', sample: 'Dr(a). Silva' },
  { key: '{telefone_clinica}', label: 'Tel. Clínica', sample: '(11) 99999-9999' },
];

const INITIAL_TIMESTAMP = '2026-01-01T00:00:00.000Z';

export const DEFAULT_MARKETING_TEMPLATES: MarketingMessageTemplate[] = [
  {
    id: 'birthdays',
    name: 'Feliz Aniversário',
    category: 'birthdays',
    content:
      'Olá {nome}! 🎉 A equipe da {clinica} deseja um Feliz Aniversário, com muita saúde e motivos para sorrir! Que tal aproveitar este mês para fazer seu check-up preventivo conosco?',
    isSystem: true,
    updatedAt: INITIAL_TIMESTAMP,
  },
  {
    id: 'preventive',
    name: 'Retorno Preventivo (6 meses)',
    category: 'preventive',
    content:
      'Olá {nome}, tudo bem? Aqui é da {clinica}. Notamos que já faz um tempinho desde a sua última avaliação preventiva. Manter as consultas em dia garante um sorriso saudável e evita tratamentos mais longos. Podemos agendar seu retorno?',
    isSystem: true,
    updatedAt: INITIAL_TIMESTAMP,
  },
  {
    id: 'inactive',
    name: 'Reativação de Inativos',
    category: 'inactive',
    content:
      'Oi {nome}! Sentimos sua falta aqui na {clinica}. Cuidar do seu sorriso faz toda a diferença no seu bem-estar. Que tal conversarmos e agendarmos uma nova avaliação com {dentista}?',
    isSystem: true,
    updatedAt: INITIAL_TIMESTAMP,
  },
  {
    id: 'confirmation',
    name: 'Confirmação de Consulta',
    category: 'confirmation',
    content:
      'Olá {nome}! Passando para confirmar sua consulta na {clinica} com {dentista}. Caso precise reagendar, é só nos avisar por aqui ou pelo telefone {telefone_clinica}. Até breve!',
    isSystem: true,
    updatedAt: INITIAL_TIMESTAMP,
  },
  {
    id: 'reschedule',
    name: 'Remarcação de Falta / Cancelamento',
    category: 'reschedule',
    content:
      'Olá {nome}, tudo bem? Aqui é da {clinica}. Vimos que não foi possível realizarmos seu último atendimento. Quando quiser, estamos à disposição por aqui para escolher um novo horário confortável para você com {dentista}.',
    isSystem: true,
    updatedAt: INITIAL_TIMESTAMP,
  },
  {
    id: 'postop',
    name: 'Acompanhamento Pós-Atendimento',
    category: 'postop',
    content:
      'Olá {nome}, tudo bem? Aqui é da {clinica}. Passando para saber como você está se sentindo após o seu atendimento. Qualquer dúvida ou necessidade, estamos à disposição por aqui!',
    isSystem: true,
    updatedAt: INITIAL_TIMESTAMP,
  },
  {
    id: 'budget',
    name: 'Acompanhamento de Orçamento',
    category: 'budget',
    content:
      'Oi {nome}, tudo bem? Passando para saber se ficou alguma dúvida sobre o plano de tratamento que conversamos aqui na {clinica}. Se quiser revisar as opções ou agendar o início, fico à disposição!',
    isSystem: true,
    updatedAt: INITIAL_TIMESTAMP,
  },
];

export function mergeWithDefaultTemplates(
  saved?: MarketingMessageTemplate[] | null
): MarketingMessageTemplate[] {
  if (!Array.isArray(saved) || saved.length === 0) {
    return DEFAULT_MARKETING_TEMPLATES.map((item) => ({ ...item }));
  }

  const validSaved = saved.filter(
    (item): item is MarketingMessageTemplate =>
      Boolean(
        item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.content === 'string' &&
          item.category in MARKETING_TEMPLATE_CATEGORIES
      )
  );

  if (validSaved.length === 0) {
    return DEFAULT_MARKETING_TEMPLATES.map((item) => ({ ...item }));
  }

  const existingIds = new Set(validSaved.map((item) => item.id));
  const missingDefaults = DEFAULT_MARKETING_TEMPLATES.filter(
    (def) => !existingIds.has(def.id)
  ).map((def) => ({ ...def }));

  return [...validSaved.map((item) => ({ ...item })), ...missingDefaults];
}

export function renderMarketingMessage(
  template: string,
  patient: { name: string } | null,
  clinicProfile: { clinicName: string; dentistName: string; phone: string }
): string {
  const fullName = patient?.name?.trim() || 'Maria Silva';
  const firstName = fullName.split(/\s+/)[0] || fullName;
  const clinicName = clinicProfile.clinicName?.trim() || 'Clínica Odontológica';
  const dentistName = clinicProfile.dentistName?.trim() || 'Cirurgião(ã)-Dentista';
  const clinicPhone = clinicProfile.phone?.trim() || '(11) 99999-9999';

  return template
    .replace(/\{nome\}/g, firstName)
    .replace(/\{nome_completo\}/g, fullName)
    .replace(/\{clinica\}/g, clinicName)
    .replace(/\{dentista\}/g, dentistName)
    .replace(/\{telefone_clinica\}/g, clinicPhone);
}

export function normalizeWhatsAppPhone(phone?: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

export interface CfoComplianceWarning {
  rule: string;
  matched: string;
  suggestion: string;
}

const CFO_COMPLIANCE_RULES: {
  rule: string;
  pattern: RegExp;
  suggestion: string;
}[] = [
  {
    rule: 'Descontos, promoções ou gratuidade',
    pattern:
      /\b(desconto\w*|%\s*off|\d+\s*%|promoc[aã]o\w*|promocional\w*|gr[aá]tis|gratuit[oa]s?|sorteio\w*|brinde\w*|black\s*friday|oferta\s+imperd[ií]vel)\b/i,
    suggestion:
      'O Código de Ética Odontológica (CFO-118/2012) restringe anúncios de descontos, brindes e atendimentos gratuitos. Prefira convidar para avaliação preventiva ou acompanhamento clínico.',
  },
  {
    rule: 'Divulgação comercial de preços ou parcelamento',
    pattern:
      /\b(r\$\s*\d[\d.,]*|parcela\w*|a\s+partir\s+de\s+r?\$?|valor\s+promocional|pre[cç]o\s+especial)\b/i,
    suggestion:
      'Evite divulgar preços, parcelas ou condições promocionais em mensagens de captação. Apresente valores apenas após avaliação clínica individual.',
  },
  {
    rule: 'Promessa de resultado ou sensacionalismo',
    pattern:
      /\b(garantid[oa]s?|100%\s*eficaz|sem\s+dor|indolor|milagre\w*|resultado\s+imediato|cura\s+definitiva)\b/i,
    suggestion:
      'Evite prometer resultados garantidos ou ausência total de dor (CFO-118/2012). Para Antes e Depois reais, siga a CFO-196/2019 (TCLE assinado + nome e CRO).',
  },
];

export function checkCfoCompliance(text: string): CfoComplianceWarning[] {
  if (!text.trim()) return [];
  const warnings: CfoComplianceWarning[] = [];

  for (const item of CFO_COMPLIANCE_RULES) {
    const match = text.match(item.pattern);
    if (match) {
      warnings.push({
        rule: item.rule,
        matched: match[0],
        suggestion: item.suggestion,
      });
    }
  }

  return warnings;
}
