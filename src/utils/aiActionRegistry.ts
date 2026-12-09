/**
 * Registro ÚNICO de ações da IA (fonte da verdade).
 *
 * WhatsApp (servidor), Atendente IA (app) e simulador consomem ESTA lista:
 * - WhatsApp/Gemini: buildGeminiFunctionDeclarations()
 * - Provedores gratuitos OpenAI-compatíveis: buildOpenAITools()
 * - Atendente IA no app: os mesmos nomes viram tags estruturadas
 *   ([SCHEDULE_APPT:{...}] etc.) resolvidas em proposedAppointmentActions.
 *
 * Permissão por risco:
 * - verde  (auto):        leitura e confirmação de presença
 * - amarelo (confirmar):  agendar/remarcar exigem confirmação do paciente/dentista
 * - vermelho (humano):    cancelar e transferir exigem confirmação explícita
 */

export type AiActionRisk = 'green' | 'yellow' | 'red';
export type AiActionChannel = 'whatsapp' | 'inapp';

export interface AiActionDefinition {
  name: string;
  description: string;
  risk: AiActionRisk;
  channels: AiActionChannel[];
  parameters: {
    type: 'OBJECT';
    properties: Record<string, { type: string; description?: string; enum?: string[] }>;
    required: string[];
  };
  /** Tag usada pelo Atendente IA no app (texto estruturado). */
  inAppTag?: string;
}

const S = (description: string) => ({ type: 'STRING', description });
const B = (description: string) => ({ type: 'BOOLEAN', description });

export const AI_ACTION_REGISTRY: AiActionDefinition[] = [
  {
    name: 'consultar_horarios_disponiveis',
    description:
      'Consulta os horários livres reais na agenda da clínica. Se uma data específica (AAAA-MM-DD) for informada, retorna os horários livres daquela data; caso contrário, retorna os próximos dias com horários disponíveis.',
    risk: 'green',
    channels: ['whatsapp', 'inapp'],
    parameters: {
      type: 'OBJECT',
      properties: { data: S('Data opcional no formato AAAA-MM-DD (ex: 2026-12-05).') },
      required: [],
    },
    inAppTag: 'CHECK_AVAILABILITY',
  },
  {
    name: 'agendar_consulta',
    description:
      'Agenda uma consulta odontológica para o paciente na data e horário escolhidos, após confirmar disponibilidade.',
    risk: 'yellow',
    channels: ['whatsapp', 'inapp'],
    parameters: {
      type: 'OBJECT',
      properties: {
        nome_paciente: S('Nome completo do paciente.'),
        data: S('Data no formato AAAA-MM-DD.'),
        horario: S('Horário no formato HH:mm (ex: 14:30).'),
        motivo: S('Motivo ou queixa breve (ex: Avaliação, Limpeza, Retorno).'),
        confirmado: B('Confirmação explícita do paciente/dentista para agendar.'),
      },
      required: ['nome_paciente', 'data', 'horario'],
    },
    inAppTag: 'SCHEDULE_APPT',
  },
  {
    name: 'listar_consultas_paciente',
    description: 'Lista as próximas consultas agendadas do paciente atual pelo telefone.',
    risk: 'green',
    channels: ['whatsapp', 'inapp'],
    parameters: { type: 'OBJECT', properties: {}, required: [] },
  },
  {
    name: 'confirmar_consulta',
    description:
      'Marca a próxima consulta futura do paciente como CONFIRMADA na agenda da clínica quando o paciente confirma presença.',
    risk: 'green',
    channels: ['whatsapp', 'inapp'],
    parameters: { type: 'OBJECT', properties: {}, required: [] },
    inAppTag: 'CONFIRM_APPT',
  },
  {
    name: 'cancelar_ou_reagendar_consulta',
    description: 'Cancela ou remarca a próxima consulta futura do paciente.',
    risk: 'red',
    channels: ['whatsapp', 'inapp'],
    parameters: {
      type: 'OBJECT',
      properties: {
        acao: { type: 'STRING', description: 'cancelar ou reagendar', enum: ['cancelar', 'reagendar'] },
        nova_data: S('Nova data AAAA-MM-DD (obrigatória se acao for reagendar).'),
        novo_horario: S('Novo horário HH:mm (obrigatório se acao for reagendar).'),
        confirmado: B('Confirmação explícita do paciente/dentista. Obrigatória para cancelar.'),
      },
      required: ['acao'],
    },
    inAppTag: 'CANCEL_OR_RESCHEDULE_APPT',
  },
  {
    name: 'transferir_para_humano',
    description:
      'Transfere a conversa para a recepção/equipe humana da clínica (urgências, dor intensa, valores/orçamento ou solicitação explícita).',
    risk: 'red',
    channels: ['whatsapp'],
    parameters: {
      type: 'OBJECT',
      properties: { motivo: S('Motivo resumido da transferência.') },
      required: ['motivo'],
    },
  },
];

export function getActionByName(name: string): AiActionDefinition | undefined {
  return AI_ACTION_REGISTRY.find((a) => a.name === name);
}

export function riskForAction(name: string): AiActionRisk {
  return getActionByName(name)?.risk ?? 'yellow';
}

/** Formato Gemini functionDeclarations (WhatsApp no servidor). */
export function buildGeminiFunctionDeclarations() {
  return [
    {
      functionDeclarations: AI_ACTION_REGISTRY.filter((a) => a.channels.includes('whatsapp')).map(
        (a) => ({ name: a.name, description: a.description, parameters: a.parameters })
      ),
    },
  ];
}

/** Formato OpenAI tools (Mistral/OpenRouter/OpenCode gratuitos no WhatsApp). */
export function buildOpenAITools() {
  return AI_ACTION_REGISTRY.filter((a) => a.channels.includes('whatsapp')).map((a) => ({
    type: 'function',
    function: { name: a.name, description: a.description, parameters: a.parameters },
  }));
}

/** Instrução de tags para o prompt do Atendente IA no app. */
export const INAPP_ACTION_TAGS_PROMPT = AI_ACTION_REGISTRY.filter((a) => a.inAppTag)
  .map((a) => {
    const keys = Object.keys(a.parameters.properties).join(', ');
    return `[${a.inAppTag}: {"${keys.split(', ').filter(Boolean).join('": "...", ')}": "..."}]`;
  })
  .join('\n');
