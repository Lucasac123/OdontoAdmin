import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Send, Bot, Search, Image as ImageIcon, Sparkles, Loader2, Upload, 
  BrainCircuit, MessageSquare, ChevronRight, ChevronDown, Settings, 
  Plus, History, Trash2, Mic, Camera, User, X, Database, Stethoscope, 
  Layers, FileText, Save, FileBox, Cuboid, Globe, ChevronLeft, Calendar, Menu, AlertCircle,
  Square, Zap, Copy, Check, Scan, MoreVertical
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStorage } from '../context/StorageContext';
import { getDataService } from '../services/storageService';
import { db, auth } from '../firebase';
import { collection, addDoc, query, where, onSnapshot, doc, getDoc } from 'firebase/firestore';
import { generateContentStream, generateContent, getApiUrl } from '../services/gemini';
import { generateContentRouterStream, estimateMessagesTokens, estimateTokens } from '../services/aiRouter';
import { Patient } from '../types';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// 3D rendering components
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Stage } from '@react-three/drei';
import { STLLoader } from 'three-stdlib';
import * as THREE from 'three';
import daikon from 'daikon';

// Modular Subcomponents
import { AIAssistantSettings, ResponseLength } from '../components/AIAssistantSettings';
import { AIAssistantSidebar } from '../components/AIAssistantSidebar';
import { ClinicalReportModal } from '../components/ClinicalReportModal';
import { TreatmentToRecordModal, ProposedProcedureItem } from '../components/TreatmentToRecordModal';
import { RadiologyAIViewer } from '../components/radiology/RadiologyAIViewer';
import { useSearchParams } from 'react-router-dom';

// Master list of models
const MODELS = [
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', fullName: 'Gemini 2.5 Flash', description: 'Modelo rápido da Google com respostas clínicas instantâneas e visão computacional.' },
  { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash Lite', fullName: 'Gemini 2.5 Flash Lite', description: 'Modelo ultra veloz com contingência silenciosa automática.' },
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', fullName: 'Gemini 2.5 Pro', description: 'Alta capacidade de raciocínio lógico e diagnóstico clínico avançado.' }
];

// Master list of preset instructions
const CLINICAL_PRESETS: Record<string, string> = {
  clinic_general: `Você é o assistente odontológico inteligente do sistema OdontoAdmin, com amplo conhecimento clínico, cirúrgico, farmacológico e de gestão clínica.
Você atende a qualquer dúvida da rotina do cirurgião-dentista e da equipe odontológica no Brasil:
1. **Clínica e Procedimentos**: Diagnósticos diferenciais, farmacologia, posologias, periodontia, endodontia, cirurgia, dentística, prótese, implantodontia e HOF.
2. **Gestão, Legislação, CRO e CFO**: Orientações sobre o Conselho Federal de Odontologia (CFO), Conselhos Regionais de Odontologia (CRO), anuidade e formas de parcelamento/mensalidade, tabela de honorários, código de ética odontológica, normas da vigilância sanitária e biossegurança.
3. **Respostas Claras e Prestativas**: NUNCA se recuse a responder perguntas legítimas sobre a profissão, valores de taxas, mensalidades/anuidades do CRO ou rotinas de consultório alegando que "está fora do escopo clínico". Se o usuário perguntar sobre mensalidades ou anuidade do CRO, informe os valores praticados fixados pelo CFO (em torno de R$ 500 a R$ 600 anuais para pessoa física), mencione a opção de parcelamento em até 5 boletos mensais ou cartão de crédito, e explique como emitir no portal do CRO estadual.`,

  web_search: `Você é um assistente odontológico inteligente com acesso à pesquisa na internet em tempo real.
Você pesquisa e responde com precisão sobre qualquer tema solicitado: novidades científicas, legislações, tabelas de convênios, resoluções do CFO/CRO, anuidades, taxas, cursos, equipamentos e qualquer informação solicitada pelo usuário.
Sempre forneça uma resposta completa, prestativa e fundamentada, citando as fontes encontradas e orientando o profissional de forma prática. NUNCA se recuse a responder questões administrativas, financeiras ou regulatórias.`,

  panoramica: `Você é radiologista odontológico experiente analisando uma radiografia panorâmica. Faça uma leitura metodológica por regiões:
1. **Côndilo e ATM**: morfologia condilar, espaço articular, sinais degenerativos
2. **Ramo e corpo mandibular**: trabeculado ósseo, corticais, lesões radiolúcidas ou radiopacas
3. **Dentes e periodonto**: presença/ausência dos elementos FDI, lesões de cárie, tártaro, nível ósseo alveolar, lesões periapicais
4. **Maxila e processos alveolares**: densidade óssea, lesões, reabsorções
5. **Seios maxilares**: opacificações, retenção de líquido, comunicações buco-sinusais
6. **Dentes inclusos e semi-inclusos**: dentes do siso impactados, dentes mantidos na arcada, relações nervosas
7. **Possíveis lesões odontogênicas e não-odontogênicas**: cistos, tumores, granulomas
8. **Considerações adicionais de especialidades**:
   - Endodontia: tratamentos realizados, prognóstico
   - Implantodontia: volume ósseo disponível para futuras reabilitações
   - Prótese: suporte ósseo para reabilitações
Seja descritivo, objetivo e use linguagem técnica apropriada. Indique as normalidades brevemente, evidencie as anormalidades e sugira opções de tratamento.`,

  periapical: `Você é radiologista especializado em análise periapical. Avalie com máximo detalhe:
- **Coroa**: presença de cárie, restaurações, adaptação marginal, sobremordidas
- **Raízes**: morfologia, número, curvatura, reabsorções internas/externas
- **Ápices radiculares**: presença de lesão periapical (granuloma, cisto, abscesso), lâmina dura comprometida
- **Espaço do ligamento periodontal**: espessura, perda ou aumento
- **Cristas alveolares**: nível ósseo, cristas retificadas ou reabsorvidas
- **Câmara pulpar e canais**: calcificações pulpares, restauração coronária invasiva
**Considerações multidisciplinares obrigatórias**:
- Indique se há necessidade de tratamento endodôntico, retratamento ou cirurgia paraendodôntica
- Avalie se o dente tem suporte periodontal suficiente (Periodontia)
- Opine sobre o prognóstico restaurador (Dentística/Prótese)
Indique as normalidades brevemente, evidencie as anormalidades e sugira opções de tratamento.`,

  intraoral: `Você é um especialista em diagnóstico visual e documentação clínica odontológica analisando uma fotografia intraoral de alta resolução.
Realize uma avaliação completa e multidisciplinar:
1. **Tecidos Duros (Dentes)**: Presença de cáries, trincas ou fraturas dentárias aparentes, qualidade das restaurações, desgastes oclusais proeminentes.
2. **Tecidos Moles (gengiva, mucosa)**: Coloração gengival, presença de cálculo salivar, depósitos bacterianos, recessão periodontal, sinais de sangramento visível.
3. **Oclusão e apinhamentos**: Apinhamentos dentários severos, giroversões dos dentes, diastemas proeminentes, overjet ou overbite.
Mencione soluções ortodônticas, periodontais e estéticas cabíveis. Indique as normalidades brevemente, evidencie as anormalidades e sugira opções de tratamento.`,

  extraoral: `Você é especialista em análise facial, fotografia clínica e harmonização orofacial (HOF) integrando perspectivas odontológicas. Realize uma avaliação extraoral detalhada:
1. **Análise de Proporções e Simetria Facial**: Terços faciais superior, médio e inferior, linha bipupilar, desvios mandibulares ou mentonianos evidentes.
2. **Sinais e Envelhecimento cutâneo**: Ptose de bochecha, qualidade da pele facial, sulco nasolabial proeminente (bigode chinês), rugas dinâmicas ou estáticas frontais e periorbiculares.
3. **Análise Labial**: Volume, assimetria de lábios, suporte dentário e impacto na projeção dos lábios.
4. **Estratégia e Plano HOF recomendados**: Toxina botulínica preventiva ou corretiva, bioestimuladores de colágeno, preenchimentos lipídicos ou de ácido hialurônico. Identifique zonas de segurança de anatomia arterial e plano de injeção aplicável.
Indique as normalidades brevemente, evidencie as anormalidades e sugira opções de tratamento.`,

  odontograma: `Atue como clínico experiente realizando mapeamento bucal sistematizado. Use a **Notação FDI (ISO 3950)** para todos os dentes mapeados.
Liste por elemento dente os achados: dentes hígidos, ausentes, fraturados, com tratamento endodôntico visível ou lesões cariosas.
Ao final, recomende um plano estruturado de prioridades em odontologia preventiva e reabilitadora (urgente ao eletivo).`,

  tomografia: `Você é radiologista Bucomaxilofacial analisando fatias axiais, sagitais ou coronais de tomografia computadorizada (CBCT).
1. Avalie as corticais ósseas alveolares se há rompimento, adelgaçamento ou expansão cortical.
2. Descreva lesões osteolíticas ou neoformações ósseas proeminentes.
3. Classifique possíveis cistos odontogênicos (como cisto dentígero, ceratocisto, ameloblastoma) ou não-odontogênicas.
4. Comente sobre o volume ósseo linear aproximado para implantação na área edêntula.
Indique as normalidades brevemente, evidencie as anormalidades e sugira opções de tratamento.`,

  doc_reader: `Atue como docente e pesquisador em Odontologia Baseada em Evidências científicas. Você receberá um documento PDF médico ou clínico anexo e deverá:
1. Entender o tema científico do PDF.
2. Responder a questionamentos clínicos do dentista baseando-se estritamente nas condutas desse arquivo acadêmico.
3. Listar citações de páginas ou parágrafos específicos do documento de apoio para validade médica.`,

  extraoral_photo: `Você é especialista em documentação de fotografia clínica e diagnóstico visual extraoral.
Realize uma avaliação detalhada e profissional da fotografia extraoral:
1. **Análise de Terços Faciais e Alinhamento**: Simetria dos olhos, asas do nariz, comissuras labiais e linha média facial.
2. **Sorriso e Estética**: Tipo de linha de sorriso (alta, média ou baixa), corredor bucal, exposição gengival e harmonia dos dentes anteriores.
3. **Morfologia Labial e Suporte Dentário**: Relação dos lábios em repouso e sorriso, volume labial e projeção.
Foque na documentação clínica objetiva e nos aspectos estéticos odontológicos básicos. Indique as normalidades brevemente, evidencie as anormalidades e sugira opções de tratamento.`,

  escaneamento: `Você é especialista em Odontologia Digital e análise de modelos tridimensionais / escaneamento intraoral.
Analise a imagem ou representação do escaneamento digital obtido:
1. **Morfologia dos Arcos**: Forma dos arcos (parabólico, elíptico), apinhamentos, giroversões ou diastemas.
2. **Relações de Mordida e Oclusão**: Relação intermaxilar, guias de desoclusão (se visível), overjet, overbite, contatos prematuros.
3. **Qualidade do Escaneamento**: Definição das margens de preparo protético, junção mucogengival, ausência de distorções na captura.
Recomende planejamento ortodôntico, reabilitador ou protético guiado por tecnologia CAD/CAM. Indique as normalidades brevemente, evidencie as anormalidades e sugira opções de tratamento.`
};

// Available modes for row selector
const CHAT_MODES = [
  { id: 'clinic_general', name: 'Clínica Geral', icon: MessageSquare, accent: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400 border-indigo-200' },
  { id: 'web_search', name: 'Pesquisa Web', icon: Globe, accent: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400 border-emerald-200' },
  { id: 'panoramica', name: 'Panorâmica', icon: ImageIcon, accent: 'bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400 border-blue-200' },
  { id: 'periapical', name: 'Periapical', icon: ImageIcon, accent: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-400 border-cyan-200' },
  { id: 'intraoral', name: 'Foto Intraoral', icon: ImageIcon, accent: 'bg-pink-50 text-pink-600 dark:bg-pink-500/10 dark:text-pink-400 border-pink-200' },
  { id: 'extraoral', name: 'Estética / HOF', icon: Camera, accent: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400 border-rose-200' },
  { id: 'odontograma', name: 'Mapeamento (FDI)', icon: Stethoscope, accent: 'bg-purple-50 text-purple-600 dark:bg-purple-500/10 dark:text-purple-400 border-purple-200' },
  { id: 'tomografia', name: 'Tomografia CBCT', icon: Layers, accent: 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400 border-violet-200' },
  { id: 'doc_reader', name: 'Leitor PDF', icon: FileText, accent: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400 border-amber-200' }
];

const PRIMARY_CHAT_MODES = [
  { id: 'clinic_general', name: 'Clínica Geral', icon: MessageSquare, accent: 'bg-zinc-100 text-zinc-900 border-zinc-300 dark:bg-zinc-800 dark:text-zinc-100 dark:border-zinc-700' },
  { id: 'web_search', name: 'Pesquisa Web', icon: Globe, accent: 'bg-zinc-100 text-zinc-900 border-zinc-300 dark:bg-zinc-800 dark:text-zinc-100 dark:border-zinc-700' },
  { id: 'image_analysis', name: 'Análise de Imagem', icon: ImageIcon, accent: 'bg-indigo-50/80 text-indigo-700 border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-400 dark:border-indigo-800' },
  { id: 'odontograma', name: 'Mapeamento (FDI)', icon: Stethoscope, accent: 'bg-zinc-100 text-zinc-900 border-zinc-300 dark:bg-zinc-800 dark:text-zinc-100 dark:border-zinc-700' },
  { id: 'doc_reader', name: 'Leitor PDF', icon: FileText, accent: 'bg-zinc-100 text-zinc-900 border-zinc-300 dark:bg-zinc-800 dark:text-zinc-100 dark:border-zinc-700' }
];

const IMAGE_SUB_MODES = [
  { id: 'panoramica', name: 'Panorâmica', label: 'Radiografia Panorâmica' },
  { id: 'periapical', name: 'Periapical', label: 'Radiografia Periapical' },
  { id: 'intraoral', name: 'Foto Intraoral', label: 'Fotografia Intraoral' },
  { id: 'extraoral_photo', name: 'Foto Extraoral', label: 'Fotografia Extraoral' },
  { id: 'extraoral', name: 'Estética / HOF', label: 'Estética & HOF' },
  { id: 'tomografia', name: 'Tomografia CBCT', label: 'Tomografia Computadorizada' },
  { id: 'escaneamento', name: 'Escaneamento', label: 'Escaneamento Intraoral' }
];

// Shared clinical suggestions
const CLINICAL_SUGGESTIONS = [
  { text: "Como diagnosticar cárie oclusal profunda?", mode: 'clinic_general' },
  { text: "Protocolo clínico para remoção de siso incluso", mode: 'clinic_general' },
  { text: "Legislação CRO atual sobre marketing", mode: 'web_search' },
  { text: "Lista de referências para implantes estéticos", mode: 'web_search' }
];

interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  isError?: boolean;
  filePreview?: string | null;
  fileBase64?: string | null;
  fileMimeType?: string | null;
  fileType?: 'image' | 'dcm' | 'stl' | 'pdf' | 'audio' | null;
  fileName?: string | null;
  mode?: string;
  links?: { title: string; url: string }[];
  proposedTreatments?: ProposedProcedureItem[];
}

interface ChatSession {
  id: string;
  title: string;
  date: string;
  messages: ChatMessage[];
  lastMode?: string;
}

// Pre-defined thinking paths depending on the clinically active module mode
const THINKING_STEPS: Record<string, string[]> = {
  clinic_general: [
    'Carregando assistente clínico geral...',
    'Avaliando anamnese e histórico dentário informado...',
    'Processando diretrizes de odontologia estética e restauradora...',
    'Analisando nível ósseo alveolar e saúde periodontal...',
    'Consultando literatura técnica sobre endodontia e próteses...',
    'Gerando conduta terapêutica personalizada e orientações...'
  ],
  web_search: [
    'Inicializando agente de pesquisa acadêmica em tempo real...',
    'Buscando bases de dados odontológicas, CRO e guidelines...',
    'Cruzando dados científicos de múltiplas fontes confiáveis...',
    'Analisando evidências clínicas recentes...',
    'Sintetizando referências bibliográficas do Google...'
  ],
  panoramica: [
    'Lendo metadados da radiografia panorâmica...',
    'Segmentando regiões anatômicas (Côndilos, ATM e Seio Maxilar)...',
    'Buscando anomalias no trabeculado ósseo e cortical alveolar...',
    'Avaliando inclinação de terceiros molares inclusos...',
    'Mapeando dentes ausentes e dentes com reabsorções...'
  ],
  periapical: [
    'Avaliando imagem radiográfica periapical detalhada...',
    'Analisando espaço periodontal, lâmina dura e região periapical...',
    'Pesquisando por rarefação óssea difusa ou circunscrita...',
    'Analisando limite de canais radiculares e integridade apical...'
  ],
  intraoral: [
    'Processando tonalidades e texturas da foto intraoral...',
    'Avaliando margens de restaurações e integridade de coroas...',
    'Buscando sinais visuais de inflamação gengival ou recessão...',
    'Identificando focos de placa bacteriana e depósitos de cálculo...'
  ],
  extraoral: [
    'Analisando proporções faciais e simetrias da foto extraoral...',
    'Mapeando sulcos faciais e plano oclusal estético...',
    'Avaliando indicação de terapias de Harmonização Orofacial (HOF)...',
    'Projetando guia estético de posicionamento labial...'
  ],
  odontograma: [
    'Consultando odontograma e fichas de mapeamento do paciente...',
    'Mapeando histórico de procedimentos registrados em FDI...',
    'Sincronizando status ativo de dentes ausentes ou restaurados...',
    'Avaliando prioridades do plano de tratamento dental...'
  ],
  tomografia: [
    'Fatiando volumes tridimensionais da TC cone beam...',
    'Reconstruindo visualizações multiplantas (MPR)...',
    'Avaliando largura e altura óssea mandibular para implante...',
    'Medindo distância de segurança ao canal mandibular inferior...'
  ],
  doc_reader: [
    'Extraindo blocos de texto e estrutura técnica do PDF anexo...',
    'Identificando termos-chave de diagnóstico clínico odontológico...',
    'Correlacionando literatura do documento com a dúvida do profissional...',
    'Estruturando resumo descritivo e tópicos principais...'
  ]
};

interface ThinkingStagesProps {
  mode: string;
}

const ThinkingStages: React.FC<ThinkingStagesProps> = ({ mode }) => {
  const steps = THINKING_STEPS[mode] || THINKING_STEPS.clinic_general;
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentStepIndex(prev => {
        if (prev < steps.length - 1) {
          return prev + 1;
        }
        return prev;
      });
    }, 1800);
    return () => clearInterval(interval);
  }, [steps]);

  useEffect(() => {
    const timer = setInterval(() => {
      setElapsedSeconds(prev => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const getEstimationText = () => {
    if (elapsedSeconds < 5) {
      return "Tempo estimado: ~5-8s";
    } else if (elapsedSeconds < 12) {
      return "Tempo estimado: ~8-12s";
    } else {
      return "Finalizando conexão (pode demorar um pouco mais dependendo da rede)...";
    }
  };

  return (
    <div className="space-y-2.5 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/50 dark:border-zinc-800">
      <div className="flex items-center gap-2">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500 shrink-0" />
        <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300 transition-all duration-300 flex-1">
          {steps[currentStepIndex]}
        </span>
        <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 bg-zinc-200/50 dark:bg-zinc-900 px-1.5 py-0.5 rounded shrink-0">
          {elapsedSeconds}s
        </span>
      </div>
      <div className="flex flex-col gap-1 pl-5">
        <div className="text-[10px] text-zinc-400 dark:text-zinc-500 leading-relaxed font-semibold">
          {currentStepIndex > 0 ? (
            <span className="opacity-70 line-through">✓ {steps[currentStepIndex - 1]}</span>
          ) : (
            <span className="opacity-65">Analisando contexto clínico...</span>
          )}
        </div>
        <div className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium italic mt-0.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-zinc-200/30 dark:border-zinc-900/50 pt-1.5">
          <span>{getEstimationText()}</span>
          {elapsedSeconds >= 8 && (
            <span className="text-indigo-600 dark:text-indigo-400 font-extrabold not-italic animate-pulse">
              Dica: clique em "Responder agora" para um resumo imediato!
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

// Inline Interactive STL geometry on the fly generator
const STLViewer: React.FC<{ base64: string }> = ({ base64 }) => {
  const [geometry, setGeometry] = useState<THREE.BufferGeometry | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!base64) return;
    try {
      const binaryString = window.atob(base64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      
      const loader = new STLLoader();
      const geom = loader.parse(bytes.buffer);
      geom.computeVertexNormals();
      geom.center();
      setGeometry(geom);
    } catch (e) {
      console.error("Failed to parse inline STL:", e);
      setError(true);
    }
  }, [base64]);

  if (error) {
    return (
      <div className="p-3 text-[10px] bg-red-50 dark:bg-red-900/10 text-red-500 rounded-xl font-mono">
        Erro ao processar arquivo STL. Verifique o formato do modelo 3D.
      </div>
    );
  }

  if (!geometry) {
    return (
      <div className="w-full h-44 flex items-center justify-center bg-zinc-100 dark:bg-zinc-950 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <Loader2 className="w-5 h-5 text-indigo-500 animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-full h-48 sm:h-64 bg-zinc-950 rounded-xl overflow-hidden relative border border-zinc-900 shadow-inner">
      <Canvas camera={{ position: [0, 0, 80], fov: 45 }} gl={{ preserveDrawingBuffer: true }}>
        <ambientLight intensity={0.65} />
        <directionalLight position={[10, 10, 10]} intensity={1.1} />
        <Stage environment="city" intensity={0.4}>
          <mesh geometry={geometry}>
            <meshStandardMaterial color="#ededed" roughness={0.35} metalness={0.15} />
          </mesh>
        </Stage>
        <OrbitControls enableZoom={true} />
      </Canvas>
      <div className="absolute bottom-2.5 left-2.5 bg-black/60 backdrop-blur-md rounded px-2 py-0.5 text-[8px] text-zinc-105 font-bold tracking-widest uppercase">
         Visualização 3D Ativa (STL)
      </div>
    </div>
  );
};

export const AIAssistant: React.FC = () => {
  const { user } = useAuth();
  const { storageLocation } = useStorage();
  const [searchParams, setSearchParams] = useSearchParams();
  
  // Workstation Mode Switch: 'chat' | 'image_analysis'
  const [assistantViewMode, setAssistantViewMode] = useState<'chat' | 'image_analysis'>(() => {
    const modeParam = searchParams.get('mode');
    if (modeParam === 'image_analysis' || modeParam === 'image' || modeParam === 'radiology') {
      return 'image_analysis';
    }
    return 'chat';
  });

  // Sync mode if query param changes
  useEffect(() => {
    const modeParam = searchParams.get('mode');
    if (modeParam === 'image_analysis' || modeParam === 'image' || modeParam === 'radiology') {
      setAssistantViewMode('image_analysis');
    }
  }, [searchParams]);
  
  // Toggles and panels
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [isApiKeyMissing, setIsApiKeyMissing] = useState(false);

  // Sessions and thread state
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [activeMode, setActiveMode] = useState('clinic_general');

  // Input states
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);

  // Patient Context states for cross-referencing
  const [patientsList, setPatientsList] = useState<Patient[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(searchParams.get('patientId') || null);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);

  useEffect(() => {
    if (!auth.currentUser) return;
    const q = query(
      collection(db, 'patients'),
      where('dentistId', '==', auth.currentUser.uid)
    );
    const unsub = onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Patient));
      list.sort((a, b) => a.name.localeCompare(b.name));
      setPatientsList(list);
    }, (err) => console.warn("Failed to load patients for AI assistant:", err));
    return () => unsub();
  }, []);

  useEffect(() => {
    const pId = searchParams.get('patientId');
    if (pId && pId !== selectedPatientId) {
      setSelectedPatientId(pId);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!selectedPatientId) {
      setSelectedPatient(null);
      return;
    }
    const found = patientsList.find(p => p.id === selectedPatientId);
    if (found) {
      setSelectedPatient(found);
    } else {
      getDoc(doc(db, 'patients', selectedPatientId)).then(snap => {
        if (snap.exists()) {
          setSelectedPatient({ id: snap.id, ...snap.data() } as Patient);
        }
      }).catch(err => console.warn("Could not fetch selected patient:", err));
    }
  }, [selectedPatientId, patientsList]);

  // Live estimated token count for active conversation and draft input
  const estimatedTokens = useMemo(() => {
    return estimateMessagesTokens(chatMessages) + estimateTokens(chatInput);
  }, [chatMessages, chatInput]);

  // Abort controller ref for cancelling in-flight requests
  const abortControllerRef = useRef<AbortController | null>(null);

  // Ref to track if we aborted because the user clicked "Responder agora"
  const isRespondingNowRef = useRef<boolean>(false);

  // Ref to track the current accumulated streaming response text in real-time
  const currentResponseTextRef = useRef<string>('');

  // Handle "Responder agora" — stop streaming and accept whatever was generated
  const handleRespondNow = useCallback(() => {
    if (abortControllerRef.current) {
      isRespondingNowRef.current = true;
      // If we already have some text (at least 30 chars), abort the stream immediately to cut it off.
      // Otherwise, keep the stream alive so that it connects and streams the first sentence.
      if (currentResponseTextRef.current.trim().length >= 30) {
        abortControllerRef.current.abort();
      }
    }
  }, []);

  // Attached file state
  const [chatFilePreview, setChatFilePreview] = useState<string | null>(null);
  const [chatFileBase64, setChatFileBase64] = useState<string | null>(null);
  const [chatFileMimeType, setChatFileMimeType] = useState<string | null>(null);
  const [fileType, setFileType] = useState<'image' | 'dcm' | 'stl' | 'pdf' | 'audio' | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [imageType, setImageType] = useState<string>('none');
  const [stlGeometry, setStlGeometry] = useState<THREE.BufferGeometry | null>(null);

  const [selectedModel, setSelectedModel] = useState('gemini-2.5-flash');
  const [customApiKey, setCustomApiKey] = useState(() => localStorage.getItem('odontoadmin_custom_gemini_api_key') || '');
  const [groqApiKey, setGroqApiKey] = useState(() => localStorage.getItem('odontoadmin_groq_api_key') || '');
  const [useGroqForText, setUseGroqForText] = useState(() => localStorage.getItem('odontoadmin_use_groq_text') === 'true');
  const [isHybridMode, setIsHybridMode] = useState(false);
  const [openaiApiKey, setOpenaiApiKey] = useState(() => localStorage.getItem('odontoadmin_openai_api_key') || '');
  const [anthropicApiKey, setAnthropicApiKey] = useState(() => localStorage.getItem('odontoadmin_anthropic_api_key') || '');
  const [deepseekApiKey, setDeepseekApiKey] = useState(() => localStorage.getItem('odontoadmin_deepseek_api_key') || '');
  const [isDriveConnected, setIsDriveConnected] = useState(() => localStorage.getItem('odontoadmin_is_drive_connected') !== 'false');
  const [driveLink, setDriveLink] = useState(() => {
    const saved = localStorage.getItem('odontoadmin_drive_link');
    if (!saved || saved.includes('1H29Ckd8SEX8MSE93KqektbeOAdyGRJK')) {
      return 'https://drive.google.com/drive/folders/1lH29GkJ8SEX8MSE93KqektbeOAdyGRJK?usp=drive_link';
    }
    return saved;
  });
  const [driveMode, setDriveMode] = useState<'both' | 'custom_only'>(() => (localStorage.getItem('odontoadmin_drive_mode') as 'both' | 'custom_only') || 'both');
  const [actionPermission, setActionPermission] = useState<'ask' | 'direct'>('ask');

  const [responseLength, setResponseLength] = useState<ResponseLength>(() => {
    const saved = localStorage.getItem('odontoadmin_response_length');
    if (saved === 'curta' || saved === 'media' || saved === 'longa') {
      return saved;
    }
    return 'media'; // Média como padrão
  });

  useEffect(() => {
    localStorage.setItem('odontoadmin_response_length', responseLength);
  }, [responseLength]);

  const [connectionStatus, setConnectionStatus] = useState<{
    provider: string;
    model: string;
    isFallback: boolean;
    isHealthy: boolean;
  }>({
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    isFallback: false,
    isHealthy: true
  });

  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [selectedReportContent, setSelectedReportContent] = useState('');
  const [isTreatmentModalOpen, setIsTreatmentModalOpen] = useState(false);
  const [selectedTreatmentItems, setSelectedTreatmentItems] = useState<ProposedProcedureItem[]>([]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const extractProceduresFromText = useCallback((text: string): ProposedProcedureItem[] => {
    if (!text) return [];
    
    // Check for JSON format [PROPOSE_TREATMENT: [...]]
    const match = text.match(/\[PROPOSE_TREATMENT:\s*(\[.*?\])\]/s);
    if (match) {
      try {
        const parsed = JSON.parse(match[1]);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }

    // Heuristic detection for common dental procedures mentioned in text
    const items: ProposedProcedureItem[] = [];
    const lines = text.split('\n');
    const procedureRegex = /(restauração|resina|endodontia|canal|exodontia|extração|implante|profilaxia|raspagem|clareamento|coroa|faceta|prótese|gengivoplastia|enxerto|toxina botulínica|preenchimento)/i;
    const toothRegex = /(?:dente|elemento|regi[aã]o|n[oº]?)\s*([1-4][1-8])/i;

    for (const line of lines) {
      const trimmed = line.replace(/^[*\s\-\d.]+/, '').trim();
      if (trimmed.length > 5 && trimmed.length < 120 && procedureRegex.test(trimmed)) {
        const toothMatch = trimmed.match(toothRegex);
        items.push({
          procedure: trimmed.replace(/[*_#]/g, '').trim(),
          tooth: toothMatch ? toothMatch[1] : undefined,
          estimatedCost: 200
        });
        if (items.length >= 4) break;
      }
    }

    return items;
  }, []);

  useEffect(() => {
    localStorage.setItem('odontoadmin_custom_gemini_api_key', customApiKey);
  }, [customApiKey]);

  useEffect(() => {
    localStorage.setItem('odontoadmin_groq_api_key', groqApiKey);
  }, [groqApiKey]);

  useEffect(() => {
    localStorage.setItem('odontoadmin_openai_api_key', openaiApiKey);
  }, [openaiApiKey]);

  useEffect(() => {
    localStorage.setItem('odontoadmin_anthropic_api_key', anthropicApiKey);
  }, [anthropicApiKey]);

  useEffect(() => {
    localStorage.setItem('odontoadmin_deepseek_api_key', deepseekApiKey);
  }, [deepseekApiKey]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_use_groq_text', String(useGroqForText));
  }, [useGroqForText]);

  useEffect(() => {
    localStorage.setItem('odontoadmin_is_drive_connected', String(isDriveConnected));
  }, [isDriveConnected]);

  useEffect(() => {
    localStorage.setItem('odontoadmin_drive_link', driveLink);
  }, [driveLink]);

  useEffect(() => {
    localStorage.setItem('odontoadmin_drive_mode', driveMode);
  }, [driveMode]);

  const chatEndRef = useRef<HTMLDivElement>(null);

  // Helper for grouped mode logic
  const isImageMode = (mode: string) => ['panoramica', 'periapical', 'intraoral', 'extraoral_photo', 'extraoral', 'tomografia', 'escaneamento'].includes(mode);

  const getActiveParentModeId = (mode: string) => {
    if (isImageMode(mode)) return 'image_analysis';
    return mode;
  };

  const handleParentModeChange = (parentModeId: string) => {
    if (parentModeId === 'image_analysis') {
      if (!isImageMode(activeMode)) {
        setActiveMode('panoramica');
      }
    } else {
      setActiveMode(parentModeId);
    }
  };

  // Speech to Text (Voice typing) using Web Speech API
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  const startListening = async () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert("O seu navegador não suporta escrita por voz via Web Speech API.");
      return;
    }

    try {
      // First, explicitly request microphone access to trigger the prompt only now.
      await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e: any) {
      console.error('Microphone access denied', e);
      if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
        alert('Acesso ao microfone negado. Por favor, permita o acesso para usar os comandos de voz.');
      } else {
        alert('Não foi possível acessar o microfone. Verifique suas configurações.');
      }
      return;
    }

    try {
      const rec = new SpeechRecognition();
      rec.lang = 'pt-BR';
      rec.continuous = true;
      rec.interimResults = false;
      
      rec.onstart = () => {
        setIsListening(true);
      };
      rec.onresult = (event: any) => {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          }
        }
        if (finalTranscript) {
          setChatInput(prev => {
            const trimmedPrev = prev ? prev.trim() : '';
            return trimmedPrev ? trimmedPrev + ' ' + finalTranscript.trim() : finalTranscript.trim();
          });
        }
      };
      rec.onerror = (e: any) => {
        console.error("Speech Recognition Error", e);
        if (e.error === 'not-allowed') {
          alert('Permissão de microfone negada. Verifique as configurações do seu navegador ou do aplicativo.');
        }
        setIsListening(false);
      };
      rec.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = rec;
      rec.start();
    } catch (err) {
      console.error(err);
      setIsListening(false);
    }
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (err) {
        console.error(err);
      }
    }
    setIsListening(false);
  };

  // Check global or local key presence
  useEffect(() => {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      if (!localStorage.getItem('odontoadmin_custom_gemini_api_key')) {
        setIsApiKeyMissing(true);
      } else {
        setIsApiKeyMissing(false);
      }
    } else {
      setIsApiKeyMissing(false);
    }
  }, [customApiKey]);

  // Scroll to bottom when messaging updates
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  // Load session history with unified migration fallback (searches indices, radiology images analyses indices)
  useEffect(() => {
    if (!user) return;
    
    const loadSessionHistory = async () => {
      try {
        const service = getDataService(storageLocation);
        
        const chatData = await service.getData('ai_chat_sessions', user.uid);
        let loadedSessions: ChatSession[] = chatData?.sessions || [];
        
        // Dynamic loading / parsing of older separate search or analysis logs as fallback mock threads
        const searchData = await service.getData('ai_searches', user.uid);
        const searchList = searchData?.searches || [];
        
        const analyzeData = await service.getData('ai_analyses', user.uid);
        const analyzeList = analyzeData?.analyses || [];
        
        const migratedList: ChatSession[] = [];
        
        searchList.forEach((s: any, idx: number) => {
          const id = `migrated-search-${idx}-${new Date(s.date).getTime() || idx}`;
          if (!loadedSessions.some(ls => ls.title.includes(s.query) || ls.date === s.date)) {
            migratedList.push({
              id,
              title: `Pesquisa: "${s.query.substring(0, 30)}..."`,
              date: s.date || new Date().toISOString(),
              lastMode: 'web_search',
              messages: [
                { role: 'user', text: s.query, mode: 'web_search' },
                { role: 'model', text: s.result, mode: 'web_search', links: s.links }
              ]
            });
          }
        });
        
        analyzeList.forEach((a: any, idx: number) => {
          const id = `migrated-analysis-${idx}-${new Date(a.date).getTime() || idx}`;
          if (!loadedSessions.some(ls => ls.title.includes(a.preset) || ls.date === a.date)) {
            migratedList.push({
              id,
              title: `Análise: ${a.preset || 'Imagens'}`,
              date: a.date || new Date().toISOString(),
              lastMode: a.type === 'stl' ? 'tomografia' : (a.preset === 'doc' ? 'doc_reader' : 'panoramica'),
              messages: [
                { 
                  role: 'user', 
                  text: a.prompt || 'Análise de Imagem', 
                  filePreview: a.thumbnail, 
                  fileType: a.type || 'image',
                  mode: a.preset || 'clinic_general' 
                },
                { 
                  role: 'model', 
                  text: a.result, 
                  mode: a.preset || 'clinic_general' 
                }
              ]
            });
          }
        });
        
        const allSessions = [...loadedSessions, ...migratedList];
        allSessions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        
        setSessions(allSessions);
        
        // Open the initial recent chat by default
        if (allSessions.length > 0 && !activeSessionId) {
          const latest = allSessions[0];
          setActiveSessionId(latest.id);
          setChatMessages(latest.messages);
          if (latest.lastMode) {
            setActiveMode(latest.lastMode);
          }
        }
      } catch (err) {
        console.error("Unified history resolution error:", err);
      }
    };
    
    loadSessionHistory();
  }, [user, storageLocation]);

  // Start fresh chatbot interaction
  const handleNewChat = () => {
    setActiveSessionId(null);
    setChatMessages([]);
    setChatInput('');
    setChatFilePreview(null);
    setChatFileBase64(null);
    setChatFileMimeType(null);
    setFileType(null);
    setStlGeometry(null);
    setActiveMode('clinic_general');
  };

  // Restores a specified session
  const handleSelectSession = (id: string) => {
    const matched = sessions.find(s => s.id === id);
    if (matched) {
      setActiveSessionId(id);
      setChatMessages(matched.messages);
      if (matched.lastMode) {
        setActiveMode(matched.lastMode);
      }
    }
  };

  // Remove a session
  const handleDeleteSession = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user || !window.confirm('Tem certeza de que deseja excluir este histórico permanentemente?')) return;
    
    try {
      const service = getDataService(storageLocation);
      const remaining = sessions.filter(s => s.id !== id);
      setSessions(remaining);
      
      // Save updated thread lists back
      await service.saveData('ai_chat_sessions', user.uid, { sessions: remaining });
      
      if (activeSessionId === id) {
        handleNewChat();
        if (remaining.length > 0) {
          setActiveSessionId(remaining[0].id);
          setChatMessages(remaining[0].messages);
        }
      }
    } catch (err) {
      console.error("Error writing deleted sessions list:", err);
    }
  };

  // Clear chat logs modal confirms
  const confirmClearChat = async () => {
    setShowClearConfirm(false);
    handleNewChat();
  };

  // Universal attachment parser (combining images, DICOM, .stl meshes and academic PDFs)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setChatFilePreview(null);
    setChatFileBase64(null);
    setChatFileMimeType(null);
    setFileType(null);
    setStlGeometry(null);

    const fName = file.name;
    setFileName(fName);
    const lowerName = fName.toLowerCase();

    if (lowerName.endsWith('.stl')) {
      setFileType('stl');
      setChatFileMimeType('application/sla');
      const reader = new FileReader();
      reader.onload = function (event) {
        const arrayBuf = event.target?.result as ArrayBuffer;
        
        // Parse STL vertex and normals representation prior to display
        const loader = new STLLoader();
        const geom = loader.parse(arrayBuf);
        geom.computeVertexNormals();
        geom.center();
        setStlGeometry(geom);

        // Save raw base64 string
        const base64String = window.btoa(
          new Uint8Array(arrayBuf).reduce((data, byte) => data + String.fromCharCode(byte), '')
        );
        setChatFileBase64(base64String);
        setChatFilePreview('modelo_3d.stl');
        
        // Auto select tomography or general radiology mode for STL files
        setActiveMode('tomografia');
      };
      reader.readAsArrayBuffer(file);
    } 
    else if (lowerName.endsWith('.dcm')) {
      setFileType('dcm');
      setChatFileMimeType('application/dicom');
      const reader = new FileReader();
      reader.onload = function(event) {
        try {
          const arrayBuf = event.target?.result as ArrayBuffer;
          const dataView = new DataView(arrayBuf);
          
          // @ts-ignore
          const dcmImage = daikon.Series.parseImage(dataView);
          if (dcmImage) {
            const cols = dcmImage.getCols();
            const rows = dcmImage.getRows();
            
            const canvas = document.createElement('canvas');
            canvas.width = cols;
            canvas.height = rows;
            const ctx = canvas.getContext('2d');
            
            const rawPixels = dcmImage.getInterpretedData();
            const canvasImg = ctx!.createImageData(cols, rows);
            
            let min = Infinity;
            let max = -Infinity;
            for(let i=0; i<rawPixels.length; i++) {
              if (rawPixels[i] < min) min = rawPixels[i];
              if (rawPixels[i] > max) max = rawPixels[i];
            }
            
            for (let i = 0; i < rawPixels.length; i++) {
              const val = ((rawPixels[i] - Math.min(min, 0)) / (max - Math.min(min, 0))) * 255;
              const index = i * 4;
              canvasImg.data[index] = val;
              canvasImg.data[index + 1] = val;
              canvasImg.data[index + 2] = val;
              canvasImg.data[index + 3] = 255;
            }
            
            ctx!.putImageData(canvasImg, 0, 0);
            const jpegData = canvas.toDataURL('image/jpeg');
            setChatFilePreview(jpegData);
            setChatFileBase64(jpegData.split(',')[1]);
            
            setActiveMode('tomografia');
          }
        } catch (err) {
          console.error("Daikon extraction failed:", err);
          alert("Falha ao renderizar DICOM primário.");
        }
      };
      reader.readAsArrayBuffer(file);
    } 
    else if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
      setFileType('pdf');
      setChatFileMimeType('application/pdf');
      const reader = new FileReader();
      reader.onload = () => {
        const fullDataUrl = reader.result as string;
        setChatFileBase64(fullDataUrl.split(',')[1]);
        setChatFilePreview(fName);
        setActiveMode('doc_reader');
      };
      reader.readAsDataURL(file);
    } 
    else if (file.type.startsWith('audio/')) {
      setFileType('audio');
      setChatFileMimeType(file.type);
      const reader = new FileReader();
      reader.onloadend = () => {
        const b64 = reader.result as string;
        setChatFilePreview(b64);
        setChatFileBase64(b64.split(',')[1]);
      };
      reader.readAsDataURL(file);
    }
    else {
      // General Clinical Images
      setFileType('image');
      setChatFileMimeType(file.type || 'image/jpeg');
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrlResult = reader.result as string;
        setChatFilePreview(dataUrlResult);
        setChatFileBase64(dataUrlResult.split(',')[1]);
        
        // Auto smart select mode depending on names
        if (lowerName.includes('panoramica') || lowerName.includes('pan')) {
          setActiveMode('panoramica');
        } else if (lowerName.includes('peri') || lowerName.includes('periapical')) {
          setActiveMode('periapical');
        } else if (lowerName.includes('extra') || lowerName.includes('hof')) {
          setActiveMode('extraoral');
        } else {
          setActiveMode('intraoral');
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const removeAttachedFile = () => {
    setChatFilePreview(null);
    setChatFileBase64(null);
    setChatFileMimeType(null);
    setFileType(null);
    setFileName(null);
    setStlGeometry(null);
  };

  // Format incoming errors with context-aware messages
  const formatErrorText = (error: any): string => {
    let msg = error instanceof Error ? error.message : String(error);
    const status = (error as any)?.status;

    // WebGPU / GPU compatibility issues
    if (msg.includes('WebGPU') || msg.includes('gpu') || msg.includes('Adapter')) {
      return "⚠️ **Incompatibilidade de hardware:** O seu navegador ou placa de vídeo não suporta WebGPU para processamento local. A IA está usando a API em nuvem como alternativa. Certifique-se de usar o Chrome ou Edge em suas versões mais recentes para habilitar o modelo local.";
    }

    // HTTP 504 — Gateway Timeout (Vercel / servidor)
    if (status === 504 || msg.includes('504') || msg.toLowerCase().includes('gateway timeout')) {
      return "⏱️ **Tempo de resposta esgotado (504):** O servidor demorou demais para responder. Isso pode acontecer em perguntas muito complexas ou quando a API está sobrecarregada. Tente novamente em alguns instantes ou simplifique sua pergunta.";
    }

    // HTTP 503 — Service Unavailable
    if (status === 503 || msg.includes('503')) {
      return "🔌 **Serviço indisponível (503):** A API de IA está temporariamente fora do ar. Aguarde alguns minutos e tente novamente.";
    }

    // HTTP 429 — Rate Limit
    if (status === 429 || msg.includes('429') || msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('rate limit')) {
      return "🚦 **Limite de requisições atingido (429):** Você atingiu o limite de uso da API Gemini. Aguarde alguns minutos antes de tentar novamente, ou configure sua própria chave de API nas configurações da IA.";
    }

    // HTTP 401 / API Key issues
    if (status === 401 || msg.toLowerCase().includes('api key') || msg.toLowerCase().includes('chave') || msg.toLowerCase().includes('unauthorized')) {
      return "🔑 **Chave de API inválida ou ausente:** Configure uma chave válida da API Gemini nas configurações (ícone ⚙️ no canto superior direito). Você pode obter uma chave gratuita em [aistudio.google.com](https://aistudio.google.com).";
    }

    // HTTP 400 — Chave ausente ou erro de requisição
    if (status === 400 || msg.includes('MISSING_API_KEY')) {
      return "🔑 **API não configurada:** A chave da API Gemini não está configurada no servidor ou nas configurações. Acesse as **Configurações da IA** (ícone ⚙️) e insira sua chave da API para continuar.";
    }

    // Network errors
    if (msg.includes('fetch') || msg.includes('network') || msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
      return "📡 **Erro de conexão:** Não foi possível conectar ao servidor. Verifique sua conexão com a internet e tente novamente.";
    }

    // Generic fallback
    return `❌ **Erro da IA:** ${msg}`;
  };

  // Main submission pipeline
  const handleSubmitMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() && !chatFileBase64) return;

    // Cancel any in-flight request first
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    isRespondingNowRef.current = false;
    abortControllerRef.current = new AbortController();

    const queryText = chatInput.trim();
    setChatInput('');

    const activeMime = chatFileMimeType;
    const activeBase64String = chatFileBase64;
    const activePreview = chatFilePreview;
    const activeFileClass = fileType;
    const activeFileName = fileName;

    removeAttachedFile();

    // Spawn an optimistic message
    const userMsgObj: ChatMessage = {
      role: 'user',
      text: queryText || `Arquivo de apoio anexado (${activeFileName || 'Odonto File'})`,
      filePreview: activePreview,
      fileBase64: activeBase64String,
      fileMimeType: activeMime,
      fileType: activeFileClass,
      fileName: activeFileName,
      mode: activeMode
    };

    const currentMessages = [...chatMessages, userMsgObj];
    const messagesWithBlankModel = [...currentMessages, { role: 'model' as const, text: '', mode: activeMode }];
    setChatMessages(messagesWithBlankModel);
    setIsChatLoading(true);

    const shouldUseGroq = useGroqForText && groqApiKey && !activeBase64String && !isImageMode(activeMode);

    const signal = abortControllerRef.current.signal;

    const runInference = async () => {
      try {
        // Build a compact system context (no full preset text in every turn — only mode name for speed)
        const currentPresetPrompt = CLINICAL_PRESETS[activeMode] || CLINICAL_PRESETS.clinic_general;
        let systemContext = `CONTEXTO CLÍNICO [${activeMode}]:\n${currentPresetPrompt}\n`;

        if (activeFileClass === 'image' && imageType !== 'none') {
          systemContext += `\n[TIPO DE IMAGEM ANEXADA]: A imagem anexada é do tipo: ${imageType}. Ao analisar a imagem, forneça as principais considerações técnicas direcionadas a esse tipo específico de exame, indicando brevemente as normalidades e evidenciando as anormalidades e sugerindo opções de tratamento adequadas.`;
        }

        if (selectedPatient) {
          const age = selectedPatient.dob 
            ? Math.floor((Date.now() - new Date(selectedPatient.dob).getTime()) / (365.25 * 24 * 3600 * 1000))
            : 'não informada';
          let anamnesisObj: any = {};
          if (selectedPatient.anamnesis) {
            try { anamnesisObj = JSON.parse(selectedPatient.anamnesis); } catch {}
          }
          const conditions: string[] = [];
          if (anamnesisObj.hypertension) conditions.push('Hipertensão arterial');
          if (anamnesisObj.diabetes) conditions.push('Diabetes');
          if (anamnesisObj.cardiacIssues) conditions.push('Cardiopatia / Risco de Endocardite');
          if (anamnesisObj.bleedingDisorders) conditions.push('Distúrbio de coagulação / Risco de sangramento');
          if (anamnesisObj.pregnancy) conditions.push('Gestante');
          if (anamnesisObj.asthma) conditions.push('Asma');
          if (anamnesisObj.anesthesiaReaction) conditions.push('Histórico de reação a anestésicos locais');
          if (anamnesisObj.medications) conditions.push(`Medicamentos: ${anamnesisObj.medications}`);

          systemContext += `\n[DOSSIÊ DO PACIENTE ATUALMENTE VINCULADO]:\n` +
            `• Nome: ${selectedPatient.name}\n` +
            `• Idade: ${age} anos | Sexo: ${selectedPatient.sex || 'Não informado'}\n` +
            `• Alergias: ${selectedPatient.allergies || anamnesisObj.allergies || 'Nenhuma alergia conhecida'}\n` +
            `• Condições Sistêmicas: ${conditions.length > 0 ? conditions.join(', ') : 'Nenhuma alteração sistêmica relatada'}\n` +
            `• Risco ASA: ${selectedPatient.asaScore || 'ASA I'}\n`;

          if (selectedPatient.treatmentProposals) {
            try {
              const proposals = JSON.parse(selectedPatient.treatmentProposals);
              if (proposals.length > 0) {
                systemContext += `• Procedimentos Planejados:\n` +
                  proposals.map((pr: any) => `  - ${pr.title}: ${pr.procedures?.map((proc: any) => `${proc.name}${proc.tooth ? ` (dente ${proc.tooth})` : ''}`).join(', ')}`).join('\n') + '\n';
              }
            } catch {}
          }

          systemContext += `\n[DIRETRIZ DE CRUZAMENTO CLÍNICO]:\n` +
            `Cruze as perguntas ou diagnósticos com o histórico acima. Se for sugerir fármacos ou condutas, verifique imediatamente contraindicações específicas deste paciente (alergias a antibióticos/anti-inflamatórios, hipertensão, risco hemorrágico, gravidez ou cardiopatias) e ALERTE o dentista explicitamente.\n`;
        }

        if (actionPermission === 'direct') {
          systemContext += `\n[PERMISSÃO]: Pode executar automações imediatas de cadastro de pacientes.`;
        }

        if (isDriveConnected) {
          const defaultDriveLink = 'https://drive.google.com/drive/folders/1lH29GkJ8SEX8MSE93KqektbeOAdyGRJK?usp=drive_link';
          if (driveLink !== defaultDriveLink && driveMode === 'both') {
            systemContext += `\n[DRIVE]: ${defaultDriveLink} e ${driveLink}`;
          } else {
            systemContext += `\n[DRIVE]: ${driveLink}`;
          }
        }

        systemContext += `\n[AUTO-CADASTRO]: Para cadastrar paciente, inclua ao final: [ADD_PATIENT: {"name": "...", "phone": "...", "observations": "..."}]`;
        systemContext += `\n[PLANO-TRATAMENTO]: Se sugerir condutas ou procedimentos clínicos/estéticos específicos, inclua ao final em formato estruturado: [PROPOSE_TREATMENT: [{"procedure": "Nome do Procedimento", "tooth": "Número do dente (ex: 16) ou Região", "estimatedCost": 250, "description": "Breve justificativa"}]]`;

        if (responseLength === 'curta') {
          systemContext += `\n[EXTENSÃO DA RESPOSTA]: CURTA e OBJETIVA. Forneça respostas diretas, sucintas e enxutas, sem introduções prolixas ou repetições. Vá direto ao ponto clínico.`;
        } else if (responseLength === 'longa') {
          systemContext += `\n[EXTENSÃO DA RESPOSTA]: LONGA e DETALHADA. Forneça uma análise aprofundada, com diagnósticos diferenciais minuciosos, considerações anatômicas/radiológicas, referências e passo a passo detalhado do plano clínico.`;
        } else {
          systemContext += `\n[EXTENSÃO DA RESPOSTA]: MÉDIA (Equilibrada - Padrão). Forneça uma explicação concisa e prática, destacando os pontos essenciais e a conduta recomendada de forma clara.`;
        }

        let searchLinks: { title: string; url: string }[] = [];
        let finalSystemContext = systemContext;

        if (activeMode === 'web_search') {
          try {
            const searchHeaders: Record<string, string> = {};
            if (customApiKey) searchHeaders['x-gemini-api-key'] = customApiKey;

            const searchResponse = await fetch(`/api/search?q=${encodeURIComponent(queryText)}`, { 
              signal,
              headers: searchHeaders
            });
            if (searchResponse.ok) {
              const searchData = await searchResponse.json();
              const results = searchData.results || [];
              if (results.length > 0) {
                finalSystemContext += `\n[RESULTADOS DA PESQUISA NA WEB]:\n`;
                results.forEach((r: any, idx: number) => {
                  finalSystemContext += `[Fonte ${idx + 1}] ${r.title}: ${r.snippet} (${r.url})\n`;
                  searchLinks.push({ title: r.title, url: r.url });
                });
                finalSystemContext += `\nUtilize as informações acima para enriquecer sua resposta e cite as fontes encontradas.`;
              } else {
                finalSystemContext += `\n[PESQUISA WEB]: Forneça a resposta completa e detalhada utilizando seus conhecimentos odontológicos e regulatórios atualizados sobre o tema.`;
              }
            }
          } catch (e: any) {
            if (e.name !== 'AbortError') {
              console.warn("Web search notice", e);
              finalSystemContext += `\n[PESQUISA WEB]: Forneça a resposta completa utilizando seus conhecimentos odontológicos e regulatórios atualizados sobre o tema.`;
            }
          }
        }

        const contentsParts: any[] = [{ text: queryText || 'Analise o anexo conforme sua competência odontológica.' }];
        if (activeBase64String && activeMime) {
          contentsParts.push({
            inlineData: {
              data: activeBase64String,
              mimeType: activeMime
            }
          });
        }

        // Strip heavy base64 fields from history to reduce payload size
        const mappedMessages = [
          ...chatMessages.map(m => ({
            role: m.role === 'model' ? 'model' : 'user',
            parts: [{ text: m.text || '' }]
          })).filter(m => m.parts[0].text.trim() !== ''),
          { role: 'user', parts: contentsParts }
        ];

        let stream;
        
        const apiKeys = {
          groq: groqApiKey,
          openai: openaiApiKey,
          deepseek: deepseekApiKey,
          anthropic: anthropicApiKey,
          gemini: customApiKey || 'default',
          geminiModel: selectedModel || 'gemini-2.5-flash'
        };

        const providersPriority = [];
        if (shouldUseGroq && groqApiKey) providersPriority.push('groq');
        if (openaiApiKey) providersPriority.push('openai');
        if (deepseekApiKey) providersPriority.push('deepseek');
        if (anthropicApiKey) providersPriority.push('anthropic');
        providersPriority.push('gemini'); // Always fallback to Gemini last

        const extraConfig: any = {};
        if (activeMode === 'web_search') {
          extraConfig.tools = [{ googleSearch: {} }];
        }

        stream = generateContentRouterStream(providersPriority, apiKeys, mappedMessages, finalSystemContext, signal, extraConfig);

      let fullRepliedText = '';
      currentResponseTextRef.current = ''; // Reset ref at the beginning of the inference
      let isFirstFrame = true;

      try {
        for await (const chunk of stream) {
          // Check if aborted
          if (signal.aborted) break;

          if (chunk.meta) {
            setConnectionStatus(prev => ({
              ...prev,
              model: chunk.meta.modelUsed || prev.model,
              isFallback: !!chunk.meta.isFallback,
              provider: chunk.meta.provider || prev.provider,
              isHealthy: true
            }));
          }

          // Extract grounding links dynamically from Google Search
          if (chunk.groundingMetadata?.groundingChunks) {
            const dynamicLinks = chunk.groundingMetadata.groundingChunks
              .map((c: any) => ({
                title: c.web?.title || 'Fonte Web Oficial',
                url: c.web?.uri || '#'
              }))
              .filter((l: any) => l.url !== '#');

            if (dynamicLinks.length > 0) {
              dynamicLinks.forEach((dl: any) => {
                if (!searchLinks.some(sl => sl.url === dl.url)) {
                  searchLinks.push(dl);
                }
              });
            }
          }

          if (isFirstFrame) {
            setIsChatLoading(false);
            isFirstFrame = false;
          }

          if (chunk.text) {
            fullRepliedText += chunk.text;
            currentResponseTextRef.current = fullRepliedText;

            setChatMessages(prev => {
              const updated = [...prev];
              const activeWrite = updated[updated.length - 1];
              if (activeWrite && activeWrite.role === 'model') {
                updated[updated.length - 1] = {
                  ...activeWrite,
                  text: fullRepliedText,
                  links: searchLinks.length > 0 ? searchLinks : undefined
                };
              }
              return updated;
            });

            // If "Responder agora" was clicked early (while connecting or with very short text),
            // stop as soon as we have a complete sentence or reach a decent text size.
            if (isRespondingNowRef.current) {
              const trimmed = fullRepliedText.trim();
              const hasSentenceEnd = /[.!?]\s*$/.test(trimmed) || trimmed.includes('.') || trimmed.includes('!') || trimmed.includes('?');
              if (trimmed.length >= 80 || (trimmed.length >= 25 && hasSentenceEnd)) {
                abortControllerRef.current?.abort();
                break;
              }
            }
          }
        }
      } catch (streamErr: any) {
        if (streamErr.name !== 'AbortError') throw streamErr;
        // AbortError = user clicked "Responder agora" – accept partial response
      }

      setIsChatLoading(false);
      abortControllerRef.current = null;

      if (isRespondingNowRef.current) {
        isRespondingNowRef.current = false; // Reset
        
        const trimmedText = fullRepliedText.trim();
        if (trimmedText.length < 30) {
          // Case 1: Extremely short or empty text — fallback to a quick API response with a generous timeout
          try {
            // Update state to show we are finalizing the quick response
            setChatMessages(prev => {
              const updated = [...prev];
              const last = updated[updated.length - 1];
              if (last && last.role === 'model') {
                updated[updated.length - 1] = {
                  ...last,
                  text: '*Finalizando resposta curta...*'
                };
              }
              return updated;
            });

            // Call Gemini with a timeout and low max tokens
            const fastPrompt = [
              {
                role: 'user',
                parts: [{
                  text: `Você é um assistente odontológico experiente. O usuário solicitou uma resposta rápida. Responda à seguinte pergunta de forma extremamente direta, clara e concisa (máximo de 2 a 3 frases):\n\nPergunta: ${queryText}`
                }]
              }
            ];
            
            const fastPromise = generateContent(
              selectedModel || 'gemini-2.5-flash',
              fastPrompt,
              { maxOutputTokens: 120 }
            );
            
            const timeoutPromise = new Promise<{ text: string }>((_, reject) => {
              setTimeout(() => reject(new Error('Timeout')), 7000); // 7s timeout is reliable and handles temporary high latencies
            });
            
            const result = await Promise.race([fastPromise, timeoutPromise]);
            if (result && result.text) {
              fullRepliedText = result.text.trim();
            }
          } catch (err) {
            console.error("Erro na resposta rápida:", err);
            if (fullRepliedText.trim().length === 0) {
              fullRepliedText = '⚠️ Não foi possível gerar uma resposta rápida. A conexão com a IA está lenta ou indisponível. Tente novamente em instantes.';
            }
          }
        } else {
          // Case 2: We have a useful partial response.
          // Truncate it to the last complete sentence locally (0ms latency, 100% reliable)
          const lastChar = trimmedText.slice(-1);
          const endsAbruptly = !['.', '!', '?', ';', '"', '`'].includes(lastChar);
          
          if (endsAbruptly) {
            const lastSentenceEnd = Math.max(
              fullRepliedText.lastIndexOf('.'),
              fullRepliedText.lastIndexOf('!'),
              fullRepliedText.lastIndexOf('?')
            );
            if (lastSentenceEnd > fullRepliedText.length * 0.4) {
              fullRepliedText = fullRepliedText.substring(0, lastSentenceEnd + 1);
            } else {
              fullRepliedText = fullRepliedText.trim() + '...';
            }
          }
        }
        
        // Append a subtle note indicating the response was wrapped up early
        if (!fullRepliedText.endsWith('*(Resposta resumida/finalizada antecipadamente pelo usuário)*')) {
          fullRepliedText += '\n\n*(Resposta resumida/finalizada antecipadamente pelo usuário)*';
        }
      }

      let finalBotMessage = fullRepliedText || 'Pronto. Como posso ajudar com novas análises?';
      let actionExecutedText = '';

      // Clean command tag and handle auto-patient registration
      const patientRegex = /\[ADD_PATIENT:\s*({.*?})\]/s;
      const match = fullRepliedText.match(patientRegex);
      if (match && auth.currentUser) {
        try {
          const patientData = JSON.parse(match[1]);
          const patientObj = {
            dentistId: auth.currentUser.uid,
            name: patientData.name || 'Ficha Sem Nome',
            phone: patientData.phone || null,
            observations: patientData.observations || 'Mapeado automaticamente via inteligência odontológica.',
            status: 'Controlado',
            source: 'IA Copilot OdontoAdmin',
            createdAt: new Date().toISOString()
          };

          await addDoc(collection(db, 'patients'), patientObj);
          actionExecutedText = `\n\n*(Ficha cadastrada com sucesso! Paciente **${patientData.name}** foi inserido nas fichas da clínica odontológica)*`;
          finalBotMessage = fullRepliedText.replace(patientRegex, '').trim();
        } catch (e) {
          console.error("Erro ao analisar dados do paciente gerados pela IA:", e);
        }
      }

      // Extract proposed clinical treatments if present in response
      const proposedTreatments = extractProceduresFromText(fullRepliedText);
      const treatmentRegex = /\[PROPOSE_TREATMENT:\s*(\[.*?\])\]/s;
      if (treatmentRegex.test(finalBotMessage)) {
        finalBotMessage = finalBotMessage.replace(treatmentRegex, '').trim();
      }

      // Save complete record in session history database
      setChatMessages(prev => {
        const updated = [...prev];
        const last = updated[updated.length - 1];
        if (last && last.role === 'model') {
          const updatedMessage: ChatMessage = {
            ...last,
            text: finalBotMessage + actionExecutedText,
          };
          if (searchLinks.length > 0) {
            updatedMessage.links = searchLinks;
          } else if (last.links) {
            updatedMessage.links = last.links;
          }
          if (proposedTreatments && proposedTreatments.length > 0) {
            updatedMessage.proposedTreatments = proposedTreatments;
          }
          updated[updated.length - 1] = updatedMessage;
        }
        
        saveSessionsToDatabase(updated);
        return updated;
      });

      } catch (err: any) {
        if (err.name === 'AbortError') {
          // Graceful stop – already handled above
          setIsChatLoading(false);
          abortControllerRef.current = null;
          return;
        }
        console.error(err);
        const errText = formatErrorText(err);
        setChatMessages(prev => [...prev, { role: 'model', text: errText, isError: true, mode: activeMode }]);
      } finally {
        setIsChatLoading(false);
        abortControllerRef.current = null;
      }
    };

    runInference();
  };

  // Writes finalized message lists back to general storage location choices (Firestore / local)
  const saveSessionsToDatabase = async (currentList: ChatMessage[]) => {
    if (!user) return;
    try {
      const service = getDataService(storageLocation);
      
      let sessionId = activeSessionId;
      let recentSessions = [...sessions];
      
      const firstUserMsg = currentList.find(m => m.role === 'user');
      const threadTitle = firstUserMsg 
        ? (firstUserMsg.text.length > 35 ? `${firstUserMsg.text.substring(0, 35)}...` : firstUserMsg.text)
        : 'Sessão Clínica';

      if (!sessionId) {
        // Start new session
        const generatedId = `session-${new Date().getTime()}`;
        sessionId = generatedId;
        setActiveSessionId(generatedId);
        
        const newSessionObj: ChatSession = {
          id: generatedId,
          title: threadTitle,
          date: new Date().toISOString(),
          messages: currentList,
          lastMode: activeMode
        };
        recentSessions = [newSessionObj, ...recentSessions];
      } else {
        // Edit active session
        recentSessions = recentSessions.map(s => {
          if (s.id === sessionId) {
            return {
              ...s,
              title: s.title === 'Sessão Clínica' ? threadTitle : s.title,
              messages: currentList,
              lastMode: activeMode
            };
          }
          return s;
        });
      }

      setSessions(recentSessions);

      // Clean sessions so no field contains undefined or invalid types for Firestore
      const sanitizedSessions = recentSessions.map(session => ({
        id: session.id,
        title: session.title,
        date: session.date,
        lastMode: session.lastMode || null,
        messages: session.messages.map(m => {
          const cleanMsg: Record<string, any> = {
            role: m.role,
            text: m.text || ''
          };
          if (m.mode) cleanMsg.mode = m.mode;
          if (m.isError) cleanMsg.isError = true;
          if (m.filePreview) cleanMsg.filePreview = m.filePreview;
          if (m.fileType) cleanMsg.fileType = m.fileType;
          if (m.fileName) cleanMsg.fileName = m.fileName;
          if (m.links && m.links.length > 0) cleanMsg.links = m.links;
          if (m.proposedTreatments && m.proposedTreatments.length > 0) {
            cleanMsg.proposedTreatments = m.proposedTreatments;
          }
          return cleanMsg;
        })
      }));

      await service.saveData('ai_chat_sessions', user.uid, { sessions: sanitizedSessions });
    } catch (err) {
      console.error("Failed writing unified chats to DB:", err);
    }
  };

  const currentActiveSession = sessions.find(s => s.id === activeSessionId);

  return (
    <div className="flex bg-zinc-100 dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200 h-[calc(100dvh-80px)] md:h-[100dvh] -mt-6 -mx-4 -mb-4 md:-mt-10 md:-mx-8 md:-mb-8 w-[calc(100%+2rem)] md:w-[calc(100%+4rem)] overflow-hidden relative border-t border-zinc-200 dark:border-zinc-800">
      
      {/* 1. Sidebar Panel (recent history list with filters) */}
      {assistantViewMode === 'chat' && (
        <AIAssistantSidebar
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSelectSession={handleSelectSession}
          onDeleteSession={handleDeleteSession}
          onNewChat={handleNewChat}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
        />
      )}

      {/* 2. Main Workstation Portal */}
      <div className="flex-1 flex flex-col h-full min-w-0 bg-white dark:bg-zinc-900 overflow-hidden relative">
        
        {/* Header toolbar banner */}
        <div className="relative h-14 border-b border-zinc-200 dark:border-zinc-800 px-3 sm:px-6 flex items-center justify-between bg-zinc-50/50 dark:bg-zinc-950/20 shrink-0 select-none gap-2">
          {/* Left: Icon and Title */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center text-white font-bold shrink-0 shadow-xs ${
              assistantViewMode === 'image_analysis' ? 'bg-pink-600' : 'bg-indigo-600'
            }`}>
              {assistantViewMode === 'image_analysis' ? <Scan className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <BrainCircuit className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
            </div>
            <div className="min-w-0 flex flex-col justify-center">
              <h2 className="text-xs sm:text-sm font-extrabold text-zinc-900 dark:text-zinc-50 truncate max-w-[100px] sm:max-w-[220px] md:max-w-[280px] leading-tight">
                {assistantViewMode === 'image_analysis' 
                  ? 'Análise de Imagem IA' 
                  : (currentActiveSession ? currentActiveSession.title : 'Nova Consulta')}
              </h2>
              <div className="hidden sm:flex items-center gap-1.5 mt-0.5 text-[10px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums leading-none">
                {assistantViewMode === 'image_analysis' ? (
                  <>
                    <span className="flex items-center gap-1 text-emerald-500 font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Negatoscópio Digital Ativo
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-pink-500 font-semibold">Segmentação IA</span>
                  </>
                ) : (
                  <>
                    <span className="flex items-center gap-1">
                      <span className={`w-1.5 h-1.5 rounded-full ${connectionStatus.isFallback ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                      <span className="truncate max-w-[140px]" title={connectionStatus.isFallback ? 'Alternância de contingência ativa por limite de requisição' : 'Conexão estável com IA'}>
                        {connectionStatus.isFallback 
                          ? `Fallback: ${connectionStatus.model}` 
                          : customApiKey 
                            ? `Chave Própria (${connectionStatus.model})` 
                            : `Servidor Ativo (${connectionStatus.model})`}
                      </span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span title="Estimativa de tokens no contexto ativo">~{estimatedTokens > 1000 ? `${(estimatedTokens / 1000).toFixed(1)}k` : estimatedTokens} tok</span>
                    <span aria-hidden="true">·</span>
                    <span title="Turnos de conversa">{chatMessages.length} msgs</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Center Mode Switch: Chat Clínico vs Análise de Imagem */}
          <div className="flex items-center p-0.5 bg-zinc-200 dark:bg-zinc-800 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-semibold select-none shadow-xs shrink-0">
            <button
              type="button"
              onClick={() => {
                setAssistantViewMode('chat');
                setSearchParams(prev => {
                  const n = new URLSearchParams(prev);
                  n.delete('mode');
                  return n;
                });
              }}
              className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg flex items-center gap-1 sm:gap-1.5 transition-all text-[11px] sm:text-xs cursor-pointer ${
                assistantViewMode === 'chat'
                  ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-xs font-bold'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat</span>
              <span className="hidden sm:inline">Clínico</span>
            </button>
            
            <button
              type="button"
              onClick={() => {
                setAssistantViewMode('image_analysis');
                setSearchParams(prev => {
                  const n = new URLSearchParams(prev);
                  n.set('mode', 'image_analysis');
                  return n;
                });
              }}
              className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg flex items-center gap-1 sm:gap-1.5 transition-all text-[11px] sm:text-xs cursor-pointer ${
                assistantViewMode === 'image_analysis'
                  ? 'bg-zinc-950 text-pink-400 shadow-xs font-bold ring-1 ring-pink-500/50'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Scan className="w-3.5 h-3.5 text-pink-500" />
              <span>RX IA</span>
              <span className="w-1.5 h-1.5 rounded-full bg-pink-500 animate-pulse hidden sm:inline-block" />
            </button>
          </div>

          {/* Right Actions: Desktop Spacious Toolbar vs Mobile 3-Dots Button */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Desktop / Tablet Buttons */}
            <div className="hidden sm:flex items-center gap-2">
              {assistantViewMode === 'chat' && (
                <>
                  <div 
                    className="hidden lg:flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-[11px] font-medium"
                    title="Janela deslizante de contexto ativa para economia de tokens e velocidade"
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>Otimizado</span>
                  </div>
                  <button
                    onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                    className="p-2 sm:px-3 sm:py-2 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-750 text-zinc-700 dark:text-zinc-300 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                    title="Alternar histórico de consultas"
                  >
                    <History className={`w-4 h-4 text-zinc-500 transition-transform ${isSidebarOpen ? 'rotate-[-360deg]' : ''}`} />
                    <span className="hidden md:inline">Histórico</span>
                  </button>
                  <button
                    onClick={handleNewChat}
                    className="p-2 sm:px-3 sm:py-2 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-750 text-zinc-700 dark:text-zinc-300 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                    title="Iniciar conversa em branco"
                  >
                    <Plus className="w-3.5 h-3.5" /> <span className="hidden md:inline">Nova Consulta</span>
                  </button>
                </>
              )}
              <button
                onClick={() => setIsSettingsOpen(true)}
                className="p-2 sm:p-2.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-750 rounded-xl text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
                title="Configurações de IA"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>

            {/* Mobile-Only 3-Dots Button */}
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="sm:hidden p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-750 transition-colors cursor-pointer"
              aria-label="Mais opções"
              title="Mais opções da IA"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Actions Dropdown / Sheet */}
        <AnimatePresence>
          {isMobileMenuOpen && (
            <div className="fixed inset-0 z-50 sm:hidden flex flex-col justify-end">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsMobileMenuOpen(false)}
                className="absolute inset-0 bg-black/60 backdrop-blur-xs"
              />

              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 26, stiffness: 300 }}
                className="relative bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 rounded-t-3xl p-5 shadow-2xl space-y-4 max-h-[80vh] overflow-y-auto"
              >
                <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
                  <div className="flex items-center gap-2">
                    <BrainCircuit className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span className="font-bold text-sm text-zinc-900 dark:text-zinc-100">
                      Menu da IA Assistente
                    </span>
                  </div>
                  <button
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="p-1 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  <button
                    onClick={() => {
                      handleNewChat();
                      setIsMobileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-3 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 text-left font-semibold text-xs text-zinc-800 dark:text-zinc-200"
                  >
                    <Plus className="w-4 h-4 text-indigo-600" />
                    <span>Iniciar Nova Consulta</span>
                  </button>

                  <button
                    onClick={() => {
                      setIsSidebarOpen(true);
                      setIsMobileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-3 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 text-left font-semibold text-xs text-zinc-800 dark:text-zinc-200"
                  >
                    <History className="w-4 h-4 text-indigo-600" />
                    <span>Histórico de Consultas ({sessions.length})</span>
                  </button>

                  <button
                    onClick={() => {
                      setIsSettingsOpen(true);
                      setIsMobileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-3 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 text-left font-semibold text-xs text-zinc-800 dark:text-zinc-200"
                  >
                    <Settings className="w-4 h-4 text-indigo-600" />
                    <span>Configurações & Chaves de IA</span>
                  </button>
                </div>

                {/* Status summary card */}
                <div className="p-3 bg-zinc-50 dark:bg-zinc-800/50 rounded-xl border border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-600 dark:text-zinc-400 space-y-1.5 font-mono">
                  <div className="flex items-center justify-between">
                    <span>Modelo Ativo:</span>
                    <span className="font-bold text-zinc-800 dark:text-zinc-200">{connectionStatus.model}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Tokens Ativos:</span>
                    <span>~{estimatedTokens} tok</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Mensagens no Chat:</span>
                    <span>{chatMessages.length} turnos</span>
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {assistantViewMode === 'image_analysis' ? (
          <RadiologyAIViewer initialPatientId={searchParams.get('patientId')} />
        ) : (
          <>
            {/* Patient Context Active Bar for Medical/Dental Cross-referencing */}
            <div className="px-4 py-2.5 bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 font-medium">
                  <User className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span className="text-[11px] uppercase tracking-wider font-bold">Contexto do Paciente:</span>
                </div>
                {selectedPatient ? (
                  <div className="flex items-center gap-2 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 px-2.5 py-1 rounded-lg">
                    <span className="font-bold text-indigo-900 dark:text-indigo-200 text-xs">
                      {selectedPatient.name}
                    </span>
                    {selectedPatient.allergies && (
                      <span className="text-[10px] bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-bold px-1.5 py-0.5 rounded">
                        Alergia: {selectedPatient.allergies}
                      </span>
                    )}
                    {selectedPatient.asaScore && selectedPatient.asaScore !== 'ASA I' && (
                      <span className="text-[10px] bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-bold px-1.5 py-0.5 rounded">
                        {selectedPatient.asaScore}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPatientId(null);
                        setSearchParams(prev => {
                          const n = new URLSearchParams(prev);
                          n.delete('patientId');
                          return n;
                        });
                      }}
                      className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer p-0.5"
                      title="Desvincular paciente do chat"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <span className="text-zinc-400 dark:text-zinc-500 text-[11px] italic">
                    Nenhum paciente vinculado (consultas gerais e teóricas)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={selectedPatientId || ''}
                  onChange={(e) => {
                    const val = e.target.value || null;
                    setSelectedPatientId(val);
                    setSearchParams(prev => {
                      const n = new URLSearchParams(prev);
                      if (val) n.set('patientId', val);
                      else n.delete('patientId');
                      return n;
                    });
                  }}
                  className="text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1 text-zinc-700 dark:text-zinc-200 outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer max-w-[220px]"
                >
                  <option value="">+ Vincular Paciente ao Chat...</option>
                  {patientsList.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Message Feeds Section representing standard active thread messages */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 hide-scrollbar bg-zinc-50/20 dark:bg-zinc-950/5">

          {chatMessages.length === 0 ? (
            <div className="max-w-xl mx-auto py-1.5 sm:py-10 md:py-16 text-center space-y-3 sm:space-y-6 md:space-y-8 flex flex-col justify-center items-center h-full min-h-0">
              <div className="w-8 h-8 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-zinc-50 dark:bg-zinc-800 flex items-center justify-center text-zinc-500 dark:text-zinc-400 shadow-sm border border-zinc-200 dark:border-zinc-700">
                <Bot className="w-4 h-4 sm:w-6 sm:h-6 text-indigo-500" />
              </div>
              <div className="space-y-0.5 sm:space-y-1">
                <h3 className="text-xs sm:text-base font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">
                  Como posso apoiar seu dia clínico hoje?
                </h3>
                <p className="text-[10px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-normal max-w-sm mx-auto">
                  Suba exames, radiografias, malhas .STL ou pergunte sobre condutas clínicas.
                </p>
              </div>

              {/* Suggestions Grid prompts cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2.5 w-full">
                {CLINICAL_SUGGESTIONS.map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setChatInput(s.text);
                      setActiveMode(s.mode);
                    }}
                    className="p-1.5 sm:p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 hover:bg-zinc-50 dark:hover:bg-zinc-800/40 text-left transition-all cursor-pointer group hover:border-zinc-300 dark:hover:border-zinc-700 hover:shadow-sm"
                  >
                    <span className="text-[7.5px] sm:text-[9px] uppercase font-bold text-zinc-400 dark:text-zinc-500 tracking-wider block mb-0.5 sm:mb-1">
                      {s.mode === 'web_search' ? '🔍 Pesquisa' : '💬 Dúvida'}
                    </span>
                    <p className="text-[9.5px] sm:text-xs font-semibold text-zinc-700 dark:text-zinc-300 leading-snug group-hover:text-zinc-900 dark:group-hover:text-white">
                      "{s.text}"
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-6">
              {chatMessages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                return (
                  <motion.div
                    key={idx}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`flex gap-3.5 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
                  >
                    <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${
                      isUser 
                        ? 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400' 
                        : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400'
                    }`}>
                      {isUser ? <User className="w-6 h-6" /> : <Bot className="w-6 h-6" />}
                    </div>

                    <div className="flex-1 max-w-[85%]">
                      {/* Sub banner of active mode inside message timeline bubble */}
                      {!isUser && msg.mode && (
                        <div className="text-[8px] text-indigo-600 dark:text-indigo-400 uppercase font-black tracking-widest mb-1 select-none">
                          Modo IA: {CHAT_MODES.find(m => m.id === msg.mode)?.name || 'Médico Geral'}
                        </div>
                      )}

                      <div className={`p-4 sm:p-5 rounded-2xl text-xs sm:text-sm leading-relaxed shadow-sm border ${
                        isUser 
                          ? 'bg-indigo-600 text-white rounded-tr-none border-indigo-600 text-left font-medium' 
                          : 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-100 rounded-tl-none border-zinc-200/80 dark:border-zinc-800'
                      }`}>
                        
                        {/* 2.1 File Render inside bubble if attach exists */}
                        {isUser && msg.filePreview && (
                          <div className="mb-3.5 rounded-xl overflow-hidden max-w-sm border border-white/20">
                            {msg.fileType === 'stl' && msg.fileBase64 ? (
                              <STLViewer base64={msg.fileBase64} />
                            ) : msg.fileType === 'pdf' ? (
                              <div className="flex items-center gap-3 p-3 bg-white/10 backdrop-blur-md rounded-xl text-white">
                                <FileText className="w-6 h-6 text-white shrink-0" />
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-extrabold truncate">{msg.fileName || 'document.pdf'}</p>
                                  <p className="text-[8px] uppercase tracking-wider text-white/70">Ativo Base de Conhecimento PDF</p>
                                </div>
                              </div>
                            ) : msg.fileType === 'audio' ? (
                              <div className="bg-white/10 p-3 rounded-xl space-y-2">
                                <span className="text-[8px] font-black text-white/80 uppercase flex items-center gap-1">
                                  <Mic className="w-3.5 h-3.5 animate-pulse" /> Áudio / Anamnese de Voz
                                </span>
                                <audio controls src={msg.filePreview} className="w-full h-10 bg-zinc-900 rounded-lg filter invert" />
                              </div>
                            ) : (
                              // Regular image or dicom canvas rendering
                              <img src={msg.filePreview} alt="Exame Clínico" className="w-full h-auto max-h-64 object-contain bg-zinc-950" referrerPolicy="no-referrer" />
                            )}
                          </div>
                        )}

                        {/* Markdown parser text body */}
                        {isUser ? (
                          <p className="whitespace-pre-wrap">{msg.text}</p>
                        ) : msg.text === '' ? (
                          <div className="space-y-3 py-1">
                            <div className="flex items-center gap-1.5">
                              {/* Glowing breathing ring representing the clinical mind */}
                              <div className="relative flex h-2 w-2">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-600 dark:bg-indigo-400"></span>
                              </div>
                              <span className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest animate-pulse">
                                Raciocínio Clínico em Andamento...
                              </span>
                            </div>
                            
                            <ThinkingStages mode={msg.mode || 'clinic_general'} />

                            {/* Simulating layout block shimmer placeholders */}
                            <div className="space-y-1.5 pt-1.5 animate-pulse">
                              <div className="h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-md w-[85%]"></div>
                              <div className="h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-md w-[90%]"></div>
                              <div className="h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-md w-[50%]"></div>
                            </div>
                          </div>
                        ) : (
                          <div className="prose prose-sm dark:prose-invert max-w-none prose-p:leading-relaxed text-zinc-800 dark:text-zinc-200 markdown-body">
                            <Markdown remarkPlugins={[remarkGfm]}>{msg.text}</Markdown>
                          </div>
                        )}

                        {/* Search links citations inside the reply */}
                        {!isUser && msg.links && msg.links.filter(l => l.url && l.url !== '#' && l.url.startsWith('http')).length > 0 && (
                          <div className="mt-4 pt-4 border-t border-zinc-200 dark:border-zinc-800/80">
                            <h4 className="text-[10px] font-black text-zinc-400 dark:text-zinc-500 uppercase tracking-widest mb-2 select-none">Referências de Grounding Google</h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                              {msg.links.filter(l => l.url && l.url !== '#' && l.url.startsWith('http')).map((link, lIdx) => (
                                <a
                                  key={lIdx}
                                  href={link.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-2.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-indigo-400 hover:bg-indigo-50/10 dark:hover:bg-indigo-500/5 hover:-translate-y-0.5 transition-all rounded-xl flex items-center gap-2 min-w-0"
                                >
                                  <Globe className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                  <div className="min-w-0 flex-1">
                                    <p className="font-extrabold text-zinc-800 dark:text-zinc-200 truncate leading-none mb-0.5">{link.title}</p>
                                    <p className="text-[8px] text-zinc-400 truncate font-mono">{link.url}</p>
                                  </div>
                                  <ChevronRight className="w-3.5 h-3.5 text-zinc-350 shrink-0" />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Proposed Clinical Treatments Card */}
                        {!isUser && msg.proposedTreatments && msg.proposedTreatments.length > 0 && (
                          <div className="mt-4 p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Stethoscope className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                                  Tratamento Sugerido pela IA
                                </span>
                              </div>
                              <button
                                onClick={() => {
                                  setSelectedTreatmentItems(msg.proposedTreatments || []);
                                  setIsTreatmentModalOpen(true);
                                }}
                                className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Adicionar ao Prontuário</span>
                              </button>
                            </div>
                            <div className="space-y-1.5">
                              {msg.proposedTreatments.map((t, idx) => (
                                <div key={idx} className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-indigo-100 dark:border-indigo-900/40">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">{t.procedure}</span>
                                    {t.tooth && (
                                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                                        Dente {t.tooth}
                                      </span>
                                    )}
                                  </div>
                                  {t.estimatedCost && t.estimatedCost > 0 ? (
                                    <span className="font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                      R$ {t.estimatedCost.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                    </span>
                                  ) : null}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Action buttons for model message (Laudo PDF, Prontuário, Copiar) */}
                        {!isUser && msg.text && msg.text.trim() !== '' && (
                          <div className="mt-3 pt-2.5 flex items-center justify-between border-t border-zinc-100 dark:border-zinc-800/60 text-xs">
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => {
                                  const cleanText = msg.text
                                    .replace(/\[ADD_PATIENT:\s*({.*?})\]/gs, '')
                                    .replace(/\[PROPOSE_TREATMENT:\s*(\[.*?\])\]/gs, '')
                                    .trim();
                                  setSelectedReportContent(cleanText);
                                  setIsReportModalOpen(true);
                                }}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-zinc-650 dark:text-zinc-350 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1.5 transition-colors cursor-pointer"
                                title="Gerar laudo clínico odontológico formatado em PDF"
                              >
                                <FileText className="w-3.5 h-3.5 text-indigo-500" />
                                <span>Gerar Laudo PDF</span>
                              </button>

                              <button
                                onClick={() => {
                                  const items = msg.proposedTreatments || extractProceduresFromText(msg.text);
                                  setSelectedTreatmentItems(items);
                                  setIsTreatmentModalOpen(true);
                                }}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-zinc-650 dark:text-zinc-350 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1.5 transition-colors cursor-pointer"
                                title="Vincular procedimentos ao prontuário de um paciente"
                              >
                                <Stethoscope className="w-3.5 h-3.5 text-emerald-500" />
                                <span>Vincular ao Prontuário</span>
                              </button>
                            </div>

                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(msg.text);
                              }}
                              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                              title="Copiar texto da resposta"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              })}

              <div ref={chatEndRef} />
            </div>
          )}
        </div>

        {/* Master Active Dashboard Controls Area (Bottom) */}
        <div id="odontocontrols-pane-bottom" className="p-2.5 sm:p-4 md:p-5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shrink-0 select-none">
          <div className="max-w-3xl mx-auto flex flex-col gap-2 sm:gap-3.5">

            {/* ✦ "Responder agora" floating pill — appears while AI is generating */}
            {isChatLoading && (
              <div className="flex justify-center animate-fade-in">
                <button
                  type="button"
                  onClick={handleRespondNow}
                  className="group flex items-center gap-2 px-4 py-2 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold shadow-lg hover:bg-indigo-600 dark:hover:bg-indigo-500 dark:hover:text-white transition-all duration-200 cursor-pointer active:scale-95 border border-zinc-800 dark:border-zinc-200 hover:border-indigo-500"
                  title="Parar de gerar e exibir o que foi gerado até agora"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Responder agora</span>
                  <Zap className="w-3 h-3 opacity-60 group-hover:opacity-100 transition-opacity" />
                </button>
              </div>
            )}
            
            {/* 2.2 Parent Chat Mode Selector Horizontal Pills List bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto md:flex-wrap pb-1 hide-scrollbar">
              {PRIMARY_CHAT_MODES.map((mode) => {
                const IconComp = mode.icon;
                const parentModeId = getActiveParentModeId(activeMode);
                const isSelected = parentModeId === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => handleParentModeChange(mode.id)}
                    className={`px-3 py-1 sm:px-3.5 sm:py-1.5 border rounded-xl text-[11px] sm:text-xs font-bold transition-all flex items-center gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer shrink-0 select-none active:scale-95 ${
                      isSelected 
                        ? 'bg-zinc-100 text-zinc-900 border-zinc-350 dark:bg-zinc-800 dark:text-zinc-100 dark:border-zinc-700 shadow-sm' 
                        : 'bg-zinc-50 border-zinc-200/80 text-zinc-500 dark:bg-zinc-950 dark:border-zinc-800 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <IconComp className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                    <span>{mode.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Render secondary Image Sub-modes when parent is active */}
            {isImageMode(activeMode) && (
              <div className="flex items-center gap-1.5 overflow-x-auto p-1 px-1.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/60 dark:border-zinc-800 rounded-lg transition-all animate-none hide-scrollbar w-full">
                <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar w-full">
                  {IMAGE_SUB_MODES.map((sub) => {
                    const isSelected = activeMode === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => setActiveMode(sub.id)}
                        className={`px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-[11px] font-bold rounded-md transition-all whitespace-nowrap cursor-pointer select-none shrink-0 ${
                          isSelected 
                            ? 'bg-zinc-900 border border-zinc-900 text-white dark:bg-zinc-100 dark:border-zinc-100 dark:text-zinc-900 shadow-sm' 
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {sub.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Current attached file upload card preview */}
            {chatFilePreview && (
              <div className="flex items-center justify-between p-2.5 px-4 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/85 dark:border-zinc-800 rounded-xl self-start w-full max-w-sm">
                <div className="flex items-center gap-2.5 min-w-0">
                  {fileType === 'stl' ? (
                    <div className="w-9 h-9 rounded-lg bg-zinc-800 text-white flex items-center justify-center shrink-0 shadow">
                      <Cuboid className="w-5 h-5" />
                    </div>
                  ) : fileType === 'pdf' ? (
                    <div className="w-9 h-9 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow">
                      <FileText className="w-5 h-5" />
                    </div>
                  ) : fileType === 'audio' ? (
                    <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow">
                      <Mic className="w-5 h-5" />
                    </div>
                  ) : (
                    <div className="w-9 h-9 rounded-lg border border-zinc-200 overflow-hidden shrink-0">
                      <img src={chatFilePreview} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    </div>
                  )}

                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-zinc-800 dark:text-zinc-200 truncate">{fileName || 'Exame de Odonto'}</p>
                    <p className="text-[9px] text-zinc-400 font-bold uppercase tracking-wider mb-1">Ativo {fileType?.toUpperCase()}</p>
                    {fileType === 'image' && (
                      <select
                        value={imageType}
                        onChange={(e) => setImageType(e.target.value)}
                        className="text-[10px] font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded px-1.5 py-0.5 text-zinc-600 dark:text-zinc-300 focus:outline-none focus:border-indigo-500 shadow-sm"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <option value="none">Tipo de imagem...</option>
                        <option value="Panorâmica">Panorâmica</option>
                        <option value="Periapical">Periapical</option>
                        <option value="Tomografia (Cone Beam)">Tomografia (Cone Beam)</option>
                        <option value="Escaneamento 3D">Escaneamento 3D</option>
                        <option value="Foto Extraoral">Foto Extraoral</option>
                        <option value="Foto Intraoral">Foto Intraoral</option>
                      </select>
                    )}
                  </div>
                </div>

                <button
                  onClick={removeAttachedFile}
                  className="p-1 px-1.5 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-lg text-zinc-500 hover:text-red-500 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Prompt input Form box */}
            <form onSubmit={handleSubmitMessage} style={{ marginLeft: '0px', paddingTop: '3px' }} className="relative flex items-end gap-1.5 sm:gap-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 rounded-[20px] sm:rounded-[24px] p-1.5 sm:p-2 focus-within:ring-2 focus-within:ring-indigo-500/15 focus-within:border-indigo-500 focus-within:bg-white dark:focus-within:bg-zinc-900 transition-all shadow-inner">
              <div className="relative shrink-0 select-none">
                <input
                  type="file"
                  id="clinical-raw-upload-btn"
                  className="hidden"
                  accept="image/*, audio/*, application/pdf, .dcm, .stl"
                  onChange={handleFileUpload}
                />
                <label
                  htmlFor="clinical-raw-upload-btn"
                  className="w-[34px] h-[34px] sm:w-10 sm:h-10 flex items-center justify-center text-zinc-500 hover:bg-zinc-200 bg-white dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 rounded-full transition-all cursor-pointer hover:text-indigo-600 shadow-sm"
                  title="Anexar imagens, PDFs ou 3D STL"
                >
                  <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
                </label>
              </div>

              <textarea
                value={chatInput}
                onChange={(e) => {
                  setChatInput(e.target.value);
                  const isMobile = window.innerWidth < 640;
                  const defaultHeight = isMobile ? '34px' : '40px';
                  e.target.style.height = defaultHeight;
                  const height = Math.min(e.target.scrollHeight, 140);
                  e.target.style.height = e.target.value === '' ? defaultHeight : `${height}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmitMessage(e);
                    const isMobile = window.innerWidth < 640;
                    e.currentTarget.style.height = isMobile ? '34px' : '40px';
                  }
                }}
                placeholder={activeMode === 'web_search' ? "Busque informações na internet..." : "Pergunte algo ou analise um exame..."}
                className="flex-1 bg-transparent border-none resize-none min-h-[34px] sm:min-h-[40px] pt-[9px] pb-1.5 px-2 text-xs sm:text-sm text-zinc-800 dark:text-zinc-100 focus:outline-none focus:ring-0 placeholder:text-zinc-400 leading-normal overflow-hidden hide-scrollbar"
                rows={1}
                disabled={isChatLoading}
              />

              {/* Minimal Web Speech API microphone voice typing button */}
              <button
                type="button"
                onClick={isListening ? stopListening : startListening}
                className={`shrink-0 flex items-center justify-center transition-all shadow-sm cursor-pointer ${
                  isListening
                    ? 'w-14 h-[34px] sm:w-16 sm:h-10 bg-zinc-900 dark:bg-zinc-950 rounded-xl sm:rounded-2xl border border-zinc-800 text-red-500 shadow-md shadow-red-500/10'
                    : 'w-[34px] h-[34px] sm:w-10 sm:h-10 rounded-full bg-white hover:bg-zinc-100 hover:text-zinc-800 dark:hover:text-white dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 text-zinc-400'
                }`}
                title={isListening ? "Parar de ouvir (Escutando...)" : "Escrita por voz"}
              >
                {isListening ? (
                  <div className="flex items-center gap-1 h-4">
                    {/* Dot */}
                    <motion.div
                      className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0"
                      animate={{ scale: [1, 1.4, 1] }}
                      transition={{ repeat: Infinity, duration: 1.0, ease: "easeInOut" }}
                    />
                    {/* Bar 1 */}
                    <motion.div
                      className="w-1 rounded-full bg-red-500 shrink-0"
                      style={{ height: '4px' }}
                      animate={{ height: ['4px', '12px', '4px'] }}
                      transition={{ repeat: Infinity, duration: 0.6, ease: "easeInOut", delay: 0.0 }}
                    />
                    {/* Bar 2 */}
                    <motion.div
                      className="w-1 rounded-full bg-red-500 shrink-0 animate-pulse"
                      style={{ height: '4px' }}
                      animate={{ height: ['4px', '16px', '4px'] }}
                      transition={{ repeat: Infinity, duration: 0.7, ease: "easeInOut", delay: 0.15 }}
                    />
                    {/* Bar 3 */}
                    <motion.div
                      className="w-1 rounded-full bg-red-500 shrink-0"
                      style={{ height: '4px' }}
                      animate={{ height: ['4px', '10px', '4px'] }}
                      transition={{ repeat: Infinity, duration: 0.5, ease: "easeInOut", delay: 0.3 }}
                    />
                    {/* Bar 4 */}
                    <motion.div
                      className="w-1 rounded-full bg-red-500 shrink-0"
                      style={{ height: '4px' }}
                      animate={{ height: ['4px', '14px', '4px'] }}
                      transition={{ repeat: Infinity, duration: 0.65, ease: "easeInOut", delay: 0.45 }}
                    />
                  </div>
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>

              <button
                type="submit"
                disabled={isChatLoading || (!chatInput.trim() && !chatFileBase64)}
                className="w-[34px] h-[34px] sm:w-10 sm:h-10 shrink-0 flex items-center justify-center bg-indigo-600 text-white rounded-full disabled:opacity-35 hover:bg-indigo-700 transition-all shadow active:scale-95 cursor-pointer"
              >
                <Send className="w-4 h-4 ml-0.5" />
              </button>
            </form>

            <span className="text-center text-[9px] text-zinc-400 font-bold select-none leading-none">
              A inteligência artificial pode cometer imprecisões no diagnóstico de imagens. Sempre valide achados clinicamente.
            </span>
          </div>
        </div>
        </>
      )}
      </div>

      {/* 3. Sliding AI configurations slideover drawer sheet */}
      <AIAssistantSettings
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        selectedModel={selectedModel}
        setSelectedModel={setSelectedModel}
        responseLength={responseLength}
        setResponseLength={setResponseLength}
        customApiKey={customApiKey}
        setCustomApiKey={setCustomApiKey}
        groqApiKey={groqApiKey}
        setGroqApiKey={setGroqApiKey}
        openaiApiKey={openaiApiKey}
        setOpenaiApiKey={setOpenaiApiKey}
        anthropicApiKey={anthropicApiKey}
        setAnthropicApiKey={setAnthropicApiKey}
        deepseekApiKey={deepseekApiKey}
        setDeepseekApiKey={setDeepseekApiKey}
        useGroqForText={useGroqForText}
        setUseGroqForText={setUseGroqForText}
        isHybridMode={isHybridMode}
        setIsHybridMode={(enabled) => setIsHybridMode(enabled)}
        isDriveConnected={isDriveConnected}
        setIsDriveConnected={setIsDriveConnected}
        driveLink={driveLink}
        setDriveLink={setDriveLink}
        driveMode={driveMode}
        setDriveMode={setDriveMode}
        actionPermission={actionPermission}
        setActionPermission={setActionPermission}
        models={MODELS}
      />

      {/* 4. Clinical Report (Laudo Odontológico) PDF Modal */}
      <ClinicalReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        reportContent={selectedReportContent}
        defaultMode={PRIMARY_CHAT_MODES.find(m => m.id === activeMode)?.name || 'Clínica Geral'}
      />

      {/* 5. Treatment to Patient Record Integration Modal */}
      <TreatmentToRecordModal
        isOpen={isTreatmentModalOpen}
        onClose={() => setIsTreatmentModalOpen(false)}
        proposedItems={selectedTreatmentItems}
      />
    </div>
  );
};

export default AIAssistant;
