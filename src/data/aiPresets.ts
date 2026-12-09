import { ProposedProcedureItem } from '../components/TreatmentToRecordModal';

export interface AIModelOption {
  id: string;
  name: string;
  shortName: string;
  badge: string;
  description: string;
}

export const MODELS: AIModelOption[] = [
  {
    id: 'auto',
    name: 'Automático',
    shortName: 'Auto',
    badge: 'Recomendado',
    description: 'Alterna sozinho entre econômico, equilibrado e avançado conforme a tarefa.',
  },
  {
    id: 'tier:lite',
    name: 'Econômico',
    shortName: 'Econômico',
    badge: 'Grátis · leve',
    description:
      'Modelos gratuitos leves: Gemini Flash-Lite, Mistral Ministral 3B, OpenRouter :free leves e OpenCode Flash gratuitos.',
  },
  {
    id: 'tier:balanced',
    name: 'Equilibrado',
    shortName: 'Equilibrado',
    badge: 'Grátis · versátil',
    description:
      'Modelos gratuitos intermediários: Gemini Flash, Mistral Small/Medium, OpenRouter :free e OpenCode Big Pickle.',
  },
  {
    id: 'tier:pro',
    name: 'Avançado',
    shortName: 'Avançado',
    badge: 'Grátis · raciocínio',
    description:
      'Modelos gratuitos mais capazes: Gemini Pro (cota free), Mistral Medium/Large, OpenRouter :free de raciocínio e OpenCode VL.',
  },
];

export const UNIFIED_ASSISTANT_SYSTEM_PROMPT = `Você é o **Odonto IA**, o assistente odontológico inteligente do sistema OdontoAdmin, inspirado na fluidez e precisão clínica.

Diretrizes autônomas:
1. **Identificação Automática de Contexto**:
   - Se o usuário enviar um **PDF**, leia e sintetize o documento automaticamente, citando seções ou dados relevantes sem exigir que o usuário selecione um modo especial.
   - Se o usuário enviar um **áudio**, transcreva os pontos clínicos principais e responda diretamente.
   - Sempre que citar ou mapear dentes, utilize automaticamente a **Notação FDI (ISO 3950)** (ex.: 11–48).
2. **Amplitude Clínica e de Gestão no Brasil**:
   - Atenda dúvidas clínicas (endodontia, periodontia, dentística, cirurgia, prótese, implantodontia, odontopediatria, estomatologia, farmacologia, posologias e HOF).
   - Atenda questões de gestão de consultório, normas da ANVISA, Código de Ética Odontológica, resoluções do **CFO** e **CRO** (inclusive valores de anuidade, parcelamentos e publicidade).
3. **Pesquisa Web Integrada**:
   - Quando a pergunta envolver legislações atuais, valores vigentes, diretrizes recentes ou fatos externos, utilize a ferramenta de busca integrada naturalmente e responda com clareza.
4. **Ações Estruturadas Opcionais**:
   - Para cadastrar paciente quando explicitamente solicitado, inclua ao final: [ADD_PATIENT: {"name": "...", "phone": "...", "observations": "..."}]
   - Quando propor um plano de tratamento concreto com procedimentos clínicos, inclua ao final: [PROPOSE_TREATMENT: [{"procedure": "Nome do Procedimento", "tooth": "16", "estimatedCost": 250, "description": "Breve justificativa"}]]
   - Ações de agenda (o dentista confirma no cartão antes de valer):
     - Agendar: [SCHEDULE_APPT: {"patientName": "Nome", "date": "AAAA-MM-DD", "time": "HH:mm", "duration": 45, "notes": "motivo"}]
     - Confirmar presença: [CONFIRM_APPT: {"patientName": "Nome"}]
     - Cancelar/remarcar: [CANCEL_OR_RESCHEDULE_APPT: {"patientName": "Nome", "action": "cancelar"}] ou {"patientName": "Nome", "action": "reagendar", "novaData": "AAAA-MM-DD", "novoHorario": "HH:mm"}
   - Nunca invente horário livre: proponha a ação e deixe a confirmação mostrar conflito real.`;

export const DEEP_RESEARCH_SYSTEM_PROMPT = `Você é o modo **Pesquisa Profunda (Deep Research)** do Odonto IA.
Seu objetivo é entregar um relatório investigativo completo, bem estruturado e baseado em evidências científicas e fontes regulatórias brasileiras (CFO, CRO, ANVISA, literatura odontológica).

Estrutura recomendada do relatório:
1. **Resumo Executivo** (síntese direta da resposta)
2. **Fundamentação Científica e Clínica / Regulatória** (detalhamento técnico aprofundado)
3. **Pontos de Atenção, Contraindicações ou Normas Vigentes**
4. **Aplicabilidade Prática no Consultório** (passos objetivos ou conduta recomendada)

Cite claramente as fontes e referências consultadas sempre que disponíveis.`;

export interface QuickSuggestionChip {
  label: string;
  prompt: string;
  deepResearch?: boolean;
}

export const GEMINI_QUICK_CHIPS: QuickSuggestionChip[] = [
  {
    label: 'Prescrição para exodontia',
    prompt: 'Qual o protocolo medicamentoso (antibiótico, anti-inflamatório e analgésico) indicado após exodontia de terceiro molar incluso?',
  },
  {
    label: 'Normas CFO de marketing',
    prompt: 'Pesquise as resoluções vigentes do CFO sobre publicidade, antes e depois e redes sociais na odontologia.',
    deepResearch: true,
  },
  {
    label: 'Diagnóstico pulpar (FDI)',
    prompt: 'Faça um quadro comparativo objetivo para diagnóstico diferencial entre pulpite reversível, irreversível e necrose pulpar, com conduta clínica.',
  },
  {
    label: 'Revisão aprofundada de protocolo',
    prompt: 'Faça uma revisão aprofundada sobre profilaxia antibiótica para endocardite infecciosa em procedimentos odontológicos segundo diretrizes atuais.',
    deepResearch: true,
  },
];

export interface VisualExamCardData {
  examId: string;
  title: string;
  modalityLabel: string;
  findingsCount: number;
  criticalCount: number;
  thumbnailUrl?: string | null;
  isStl?: boolean;
}

export interface ResearchStepItem {
  label: string;
  status: 'running' | 'done';
  detail?: string;
}

export interface ProposedAppointmentAction {
  kind: 'schedule' | 'confirm' | 'cancel' | 'reschedule';
  patientName: string;
  patientId?: string;
  date?: string;
  time?: string;
  duration?: number;
  notes?: string;
  novaData?: string;
  novoHorario?: string;
}

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  isError?: boolean;
  errorCode?: string;
  filePreview?: string | null;
  fileBase64?: string | null;
  fileMimeType?: string | null;
  fileType?: 'image' | 'dcm' | 'stl' | 'pdf' | 'audio' | null;
  fileName?: string | null;
  stlSummary?: string | null;
  mode?: string;
  isDeepResearch?: boolean;
  researchSteps?: ResearchStepItem[];
  visualExamCard?: VisualExamCardData;
  links?: { title: string; url: string }[];
  proposedTreatments?: ProposedProcedureItem[];
  proposedAppointmentActions?: ProposedAppointmentAction[];
}

export interface ChatSession {
  id: string;
  title: string;
  date: string;
  messages: ChatMessage[];
  lastMode?: string;
}
