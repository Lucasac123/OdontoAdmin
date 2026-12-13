import { StudioBrandKit, StudioFormat } from '../types/marketingStudio';

export interface CanvaFormatSpec {
  id: StudioFormat;
  label: string;
  canvaLabel: string;
  width: number;
  height: number;
  aspectRatio: string;
  isVideo: boolean;
}

export const CANVA_FORMAT_SPECS: Record<StudioFormat, CanvaFormatSpec> = {
  post: {
    id: 'post',
    label: 'Post Feed (1:1)',
    canvaLabel: 'Post para Instagram (Quadrado)',
    width: 1080,
    height: 1080,
    aspectRatio: '1:1',
    isVideo: false,
  },
  carousel: {
    id: 'carousel',
    label: 'Carrossel (4:5)',
    canvaLabel: 'Carrossel Instagram (Retrato 4:5)',
    width: 1080,
    height: 1350,
    aspectRatio: '4:5',
    isVideo: false,
  },
  reels: {
    id: 'reels',
    label: 'Reels / TikTok (9:16)',
    canvaLabel: 'Vídeo vertical Reels (9:16)',
    width: 1080,
    height: 1920,
    aspectRatio: '9:16',
    isVideo: true,
  },
  story: {
    id: 'story',
    label: 'Story (9:16)',
    canvaLabel: 'Story Instagram (9:16)',
    width: 1080,
    height: 1920,
    aspectRatio: '9:16',
    isVideo: true,
  },
  landscape: {
    id: 'landscape',
    label: 'Vídeo YouTube (16:9)',
    canvaLabel: 'Vídeo Horizontal HD (16:9)',
    width: 1920,
    height: 1080,
    aspectRatio: '16:9',
    isVideo: true,
  },
};

export interface CoraPromptInput {
  format: StudioFormat;
  topic: string;
  objective: 'educativo' | 'institucional' | 'preventivo' | 'bastidores' | 'depoimento';
  clinicName?: string;
  dentistName?: string;
  cro?: string;
  specialty?: string;
  brandKit?: Partial<StudioBrandKit>;
  slideCount?: number;
}

const OBJECTIVE_GUIDANCE: Record<CoraPromptInput['objective'], string> = {
  educativo: 'tom educativo e acolhedor, explicando benefícios de saúde bucal com linguagem acessível',
  institucional: 'tom premium e confiável, apresentando a estrutura, tecnologia e equipe da clínica',
  preventivo: 'foco em prevenção e check-up odontológico periódico, sem promessas milagrosas',
  bastidores: 'estilo editorial humanizado mostrando cuidados e rotina do consultório',
  depoimento: 'narrativa leve sobre experiência e bem-estar do paciente (sem fotos de antes e depois)',
};

export function buildCoraCanvaPrompt(input: CoraPromptInput): string {
  const spec = CANVA_FORMAT_SPECS[input.format] || CANVA_FORMAT_SPECS.post;
  const cleanTopic = input.topic.trim() || 'Cuidados preventivos com a saúde bucal';
  const clinic = input.clinicName?.trim() || 'Clínica Odontológica';
  const dentist = input.dentistName?.trim();
  const cro = input.cro?.trim();
  const specialty = input.specialty?.trim() || 'Odontologia';
  const primary = input.brandKit?.palette?.primary || '#78350F';
  const accent = input.brandKit?.palette?.secondary || '#D97706';
  const bg = input.brandKit?.palette?.background || '#FAFAF9';

  const mediaInstruction = spec.isVideo
    ? `Crie um vídeo curto (${spec.canvaLabel}, ${spec.width}x${spec.height}px, proporção ${spec.aspectRatio}) com cenas dinâmicas, legendas legíveis e ritmo suave.`
    : input.format === 'carousel'
      ? `Crie um carrossel de ${Math.max(3, Math.min(8, input.slideCount || 5))} páginas (${spec.canvaLabel}, ${spec.width}x${spec.height}px, proporção ${spec.aspectRatio}) com capa chamativa, páginas informativas limpas e último slide com convite para agendamento.`
      : `Crie uma arte profissional (${spec.canvaLabel}, ${spec.width}x${spec.height}px, proporção ${spec.aspectRatio}) com hierarquia tipográfica limpa e respiro visual.`;

  const signatureParts = [clinic, dentist, cro].filter(Boolean).join(' · ');

  return [
    mediaInstruction,
    `Tema principal: ${cleanTopic}.`,
    `Especialidade: ${specialty}. Direção editorial: ${OBJECTIVE_GUIDANCE[input.objective]}.`,
    `Identidade visual da clínica: cor principal ${primary}, destaque ${accent}, fundo ${bg}, tipografia moderna e legível.`,
    `Assinatura no rodapé: ${signatureParts}.`,
    `Regras éticas (CFO): conteúdo informativo e ético, sem preços promocionais, sem garantias absolutas e sem imagens de "antes e depois".`,
  ].join('\n');
}

export function getCanvaFormatDimensions(format: StudioFormat): { width: number; height: number } {
  const spec = CANVA_FORMAT_SPECS[format] || CANVA_FORMAT_SPECS.post;
  return { width: spec.width, height: spec.height };
}

export function isTrustedCanvaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'canva.com' || parsed.hostname.endsWith('.canva.com'))
    );
  } catch {
    return false;
  }
}
