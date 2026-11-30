import {
  MessageSquare,
  Globe,
  ImageIcon,
  Camera,
  Stethoscope,
  Layers,
  FileText,
} from 'lucide-react';
import { ProposedProcedureItem } from '../components/TreatmentToRecordModal';

export interface AIModelOption {
  id: string;
  name: string;
  fullName: string;
  badge: string;
  description: string;
}

export const MODELS: AIModelOption[] = [
  {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    fullName: 'Gemini 2.5 Flash',
    badge: 'Recomendado',
    description: 'Rápido, preciso e multimodal para textos, radiografias, PDFs e pesquisa web.',
  },
  {
    id: 'gemini-2.5-flash-lite',
    name: 'Gemini 2.5 Flash Lite',
    fullName: 'Gemini 2.5 Flash Lite',
    badge: 'Ultra-rápido',
    description: 'Menor latência para dúvidas clínicas diretas e alto volume de consultas.',
  },
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    fullName: 'Gemini 2.5 Pro',
    badge: 'Diagnóstico Avançado',
    description: 'Raciocínio clínico aprofundado para casos complexos e planejamento multidisciplinar.',
  },
];

export const CLINICAL_PRESETS: Record<string, string> = {
  clinic_general: `Você é o assistente odontológico inteligente do sistema OdontoAdmin, com amplo conhecimento clínico, cirúrgico, farmacológico e de gestão clínica.
Você atende a qualquer dúvida da rotina do cirurgião-dentista e da equipe odontológica no Brasil:
1. **Clínica e Procedimentos**: Diagnósticos diferenciais, farmacologia, posologias, periodontia, endodontia, cirurgia, dentística, prótese, implantodontia e HOF.
2. **Gestão, Legislação, CRO e CFO**: Orientações sobre o Conselho Federal de Odontologia (CFO), Conselhos Regionais de Odontologia (CRO), anuidade e formas de parcelamento/mensalidade, tabela de honorários, código de ética odontológica, normas da vigilância sanitária e biossegurança.
3. **Respostas Claras e Prestativas**: NUNCA se recuse a responder perguntas legítimas sobre a profissão, valores de taxas, anuidades do CRO ou rotinas de consultório.`,

  web_search: `Você é um assistente odontológico inteligente com acesso à pesquisa na internet em tempo real via Google Search.
Pesquise e responda com precisão sobre qualquer tema solicitado: novidades científicas, legislações, resoluções do CFO/CRO, anuidades, taxas, farmacologia atualizada, cursos e diretrizes clínicas.
Sempre forneça uma resposta completa, objetiva e fundamentada nas fontes recuperadas.`,

  panoramica: `Você é radiologista odontológico experiente analisando uma radiografia panorâmica. Faça uma leitura metodológica por regiões:
1. **Côndilo e ATM**: morfologia condilar, espaço articular, sinais degenerativos
2. **Ramo e corpo mandibular**: trabeculado ósseo, corticais, lesões radiolúcidas ou radiopacas
3. **Dentes e periodonto**: presença/ausência dos elementos FDI, lesões de cárie, cálculo, nível ósseo alveolar, lesões periapicais
4. **Maxila e seios maxilares**: densidade óssea, opacificações, retenções
5. **Dentes inclusos e semi-inclusos**: terceiros molares impactados e relações nervosas
6. **Considerações multidisciplinares**: Endodontia, Implantodontia e Prótese.
Indique normalidades brevemente, evidencie anormalidades e sugira condutas.`,

  periapical: `Você é radiologista especializado em análise periapical. Avalie com detalhe:
- **Coroa**: cárie, restaurações, adaptação marginal
- **Raízes e Ápices**: morfologia, reabsorções, lesão periapical, lâmina dura
- **Espaço do ligamento periodontal e cristas alveolares**
- **Câmara pulpar e canais**: calcificações, obturações
- **Condutas multidisciplinares**: Endodontia, Periodontia e Dentística/Prótese.`,

  intraoral: `Você é especialista em diagnóstico visual e documentação odontológica analisando uma fotografia intraoral.
Avalie:
1. **Tecidos Duros (Dentes)**: cáries, trincas, restaurações, desgastes oclusais
2. **Tecidos Moles**: coloração gengival, cálculo, recessão, sinais inflamatórios
3. **Oclusão e alinhamento**: apinhamentos, diastemas, mordida
Sugira soluções restauradoras, periodontais, ortodônticas ou estéticas cabíveis.`,

  extraoral: `Você é especialista em análise facial e Harmonização Orofacial (HOF). Avalie:
1. **Proporções e Simetria Facial**: terços faciais, linha média e bipupilar
2. **Sinais cutâneos e sulcos**: qualidade da pele, sulcos dinâmicos e estáticos
3. **Análise Labial e Suporte Dentário**: volume, projeção e selamento labial
4. **Estratégia HOF**: toxina botulínica, bioestimuladores, preenchedores e zonas anatômicas de segurança.`,

  odontograma: `Atue como clínico experiente realizando mapeamento bucal sistematizado. Use a **Notação FDI (ISO 3950)** para todos os dentes mapeados.
Liste os achados por elemento e recomende um plano estruturado de prioridades em odontologia preventiva e reabilitadora (urgente ao eletivo).`,

  tomografia: `Você é radiologista Bucomaxilofacial analisando imagens ou dados de tomografia computadorizada (CBCT) / modelo 3D.
1. Avalie corticais ósseas alveolares (rompimento, adelgaçamento, expansão).
2. Descreva lesões osteolíticas ou alterações anatômicas visíveis.
3. Comente sobre volume ósseo, proximidade a estruturas nobres (canal mandibular, seio maxilar) e planejamento cirúrgico/implantodôntico.`,

  doc_reader: `Atue como docente e pesquisador em Odontologia Baseada em Evidências. Analise o documento PDF anexo:
1. Sintetize o tema e os achados principais do documento.
2. Responda às perguntas do dentista baseando-se estritamente no conteúdo do arquivo.
3. Indique seções ou trechos relevantes do documento para rastreabilidade clínica.`,

  extraoral_photo: `Você é especialista em documentação de fotografia clínica e diagnóstico visual extraoral.
Avalie terços faciais, linha média, linha de sorriso, exposição gengival, corredor bucal e suporte labial, sugerindo melhorias estéticas e funcionais.`,

  escaneamento: `Você é especialista em Odontologia Digital e escaneamento intraoral.
Avalie morfologia dos arcos, alinhamento, relações oclusais, contatos, qualidade de margens protéticas e planejamento CAD/CAM / ortodôntico.`,
};

export const CHAT_MODES = [
  { id: 'clinic_general', name: 'Clínica Geral', icon: MessageSquare },
  { id: 'web_search', name: 'Pesquisa Web', icon: Globe },
  { id: 'panoramica', name: 'Panorâmica', icon: ImageIcon },
  { id: 'periapical', name: 'Periapical', icon: ImageIcon },
  { id: 'intraoral', name: 'Foto Intraoral', icon: ImageIcon },
  { id: 'extraoral_photo', name: 'Foto Extraoral', icon: Camera },
  { id: 'extraoral', name: 'Estética / HOF', icon: Camera },
  { id: 'odontograma', name: 'Mapeamento (FDI)', icon: Stethoscope },
  { id: 'tomografia', name: 'Tomografia CBCT', icon: Layers },
  { id: 'escaneamento', name: 'Escaneamento 3D', icon: Layers },
  { id: 'doc_reader', name: 'Leitor PDF', icon: FileText },
];

export const PRIMARY_CHAT_MODES = [
  { id: 'clinic_general', name: 'Clínica Geral', icon: MessageSquare },
  { id: 'web_search', name: 'Pesquisa Web', icon: Globe },
  { id: 'image_analysis', name: 'Análise de Imagem', icon: ImageIcon },
  { id: 'odontograma', name: 'Mapeamento (FDI)', icon: Stethoscope },
  { id: 'doc_reader', name: 'Leitor PDF', icon: FileText },
];

export const IMAGE_SUB_MODES = [
  { id: 'panoramica', name: 'Panorâmica', label: 'Radiografia Panorâmica' },
  { id: 'periapical', name: 'Periapical', label: 'Radiografia Periapical' },
  { id: 'intraoral', name: 'Foto Intraoral', label: 'Fotografia Intraoral' },
  { id: 'extraoral_photo', name: 'Foto Extraoral', label: 'Fotografia Extraoral' },
  { id: 'extraoral', name: 'Estética / HOF', label: 'Estética & HOF' },
  { id: 'tomografia', name: 'Tomografia CBCT', label: 'Tomografia Computadorizada' },
  { id: 'escaneamento', name: 'Escaneamento', label: 'Escaneamento Intraoral' },
];

export const CLINICAL_SUGGESTIONS = [
  {
    tag: 'Protocolo Clínico',
    text: 'Protocolo antibiótico e analgésico para exodontia de terceiro molar incluso',
    mode: 'clinic_general',
  },
  {
    tag: 'Diagnóstico',
    text: 'Diagnóstico diferencial entre pulpite reversível, irreversível e necrose pulpar',
    mode: 'clinic_general',
  },
  {
    tag: 'Pesquisa Web',
    text: 'Resoluções atuais do CFO sobre publicidade e redes sociais na odontologia',
    mode: 'web_search',
  },
  {
    tag: 'Mapeamento FDI',
    text: 'Organizar prioridades clínicas para paciente com restaurações extensas e lesão periapical no 36',
    mode: 'odontograma',
  },
];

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
  links?: { title: string; url: string }[];
  proposedTreatments?: ProposedProcedureItem[];
}

export interface ChatSession {
  id: string;
  title: string;
  date: string;
  messages: ChatMessage[];
  lastMode?: string;
}
