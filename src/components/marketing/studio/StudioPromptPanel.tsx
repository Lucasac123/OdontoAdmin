import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { MarketingSegmentedSwitch } from '../MarketingSegmentedSwitch';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioExtractedStyle,
  StudioMediaAsset,
  StudioProject,
  StudioTemplateTone,
} from '../../../types/marketingStudio';
import { STUDIO_TEMPLATE_TONES } from '../../../utils/marketingStudioUtils';
import { StudioLinkStyleSection } from './StudioLinkStyleSection';

interface StudioPromptPanelProps {
  project: StudioProject;
  clinicProfile: Pick<
    ClinicProfile,
    'clinicName' | 'dentistName' | 'cro' | 'specialty' | 'city'
  >;
  brandKit?: StudioBrandKit;
  assets: StudioMediaAsset[];
  clinicMediaCount?: number;
  autoUseClinicMedia?: boolean;
  aiLoading: boolean;
  aiError: string | null;
  styleLoading: boolean;
  styleError: string | null;
  extractedStyle: StudioExtractedStyle | null;
  applyStyleToNewTemplates: boolean;
  canUndo: boolean;
  onOpenBrandKit?: () => void;
  onOpenMediaLibrary?: () => void;
  onToggleAutoUseClinicMedia?: (enabled: boolean) => void;
  onUploadFiles: (files: FileList) => Promise<void>;
  onRemoveAsset: (assetId: string) => void;
  onApplyAssetToActiveScene: (assetId: string) => void;
  onRunPrompt: (
    mode: 'create' | 'edit',
    prompt: string,
    tone?: StudioTemplateTone
  ) => Promise<boolean>;
  onRunThreeDirections?: (prompt: string, tone?: StudioTemplateTone) => Promise<void>;
  threeDirsLoading?: boolean;
  initialPromptSeed?: { prompt: string; nonce: number } | null;
  onExtractStyleFromLink: (params: {
    urls: string[];
    extraNotes?: string;
    manualScreenshotDataUrl?: string;
    manualScreenshotDataUrls?: string[];
  }) => Promise<void>;
  onToggleApplyStyleToNewTemplates: (enabled: boolean) => void;
  onApplyExtractedStyle: (style: StudioExtractedStyle) => void;
  onClearCustomStyle: () => void;
  onUndo: () => void;
  postEngineMode?: 'free' | 'templates';
  onChangePostEngineMode?: (mode: 'free' | 'templates') => void;
}

const QUICK_PROMPT_SUGGESTIONS: {
  label: string;
  mode: 'create' | 'edit';
  prompt: string;
}[] = [
  {
    label: 'Clareamento seguro',
    mode: 'create',
    prompt:
      'Crie uma sequência educativa explicando os cuidados antes do clareamento dental, com convite discreto para avaliação clínica.',
  },
  {
    label: 'Check-up preventivo',
    mode: 'create',
    prompt:
      'Crie um conteúdo objetivo sobre a importância do retorno semestral e profilaxia para manter a saúde gengival.',
  },
  {
    label: 'Usar minhas mídias',
    mode: 'edit',
    prompt:
      'Distribua as fotos e vídeos anexados nas cenas do projeto com legendas curtas e leitura rápida.',
  },
  {
    label: 'Ritmo mais ágil',
    mode: 'edit',
    prompt:
      'Reduza cada cena para 2.5 a 3 segundos e encurte os títulos para leitura imediata no celular.',
  },
];

const PROMO_CFO_PATTERN =
  /promo[çc][ãa]o|desconto|off|gr[áa]tis|brinde|sorteio|pre[çc]o|parcela|antes e depois|sem dor|indolor/i;

export const StudioPromptPanel: React.FC<StudioPromptPanelProps> = ({
  project,
  clinicProfile,
  brandKit,
  assets,
  clinicMediaCount = 0,
  autoUseClinicMedia = true,
  aiLoading,
  aiError,
  styleLoading,
  styleError,
  extractedStyle,
  applyStyleToNewTemplates,
  canUndo,
  onOpenBrandKit,
  onOpenMediaLibrary,
  onToggleAutoUseClinicMedia,
  onUploadFiles,
  onRemoveAsset,
  onApplyAssetToActiveScene,
  onRunPrompt,
  onRunThreeDirections,
  threeDirsLoading = false,
  initialPromptSeed,
  onExtractStyleFromLink,
  onToggleApplyStyleToNewTemplates,
  onApplyExtractedStyle,
  onClearCustomStyle,
  onUndo,
  postEngineMode = 'free',
  onChangePostEngineMode,
}) => {
  const [promptMode, setPromptMode] = useState<'create' | 'edit'>('create');
  const [selectedTone, setSelectedTone] = useState<StudioTemplateTone>('educativo');
  const [promptText, setPromptText] = useState('');
  const [showLinkDrawer, setShowLinkDrawer] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (initialPromptSeed?.prompt) {
      setPromptMode('create');
      setPromptText(initialPromptSeed.prompt);
    }
  }, [initialPromptSeed?.nonce]);

  const showCfoTopicNote = PROMO_CFO_PATTERN.test(promptText);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadError(null);
    try {
      await onUploadFiles(files);
    } catch (err: any) {
      setUploadError(err?.message || 'Erro ao carregar mídia');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handlePromptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptText.trim() || aiLoading) return;
    const submitted = promptText.trim();
    const succeeded = await onRunPrompt(promptMode, submitted, selectedTone);
    if (succeeded) {
      setPromptText('');
      setPromptMode('edit');
    }
  };

  const activeLinkStyle =
    project.customStyle?.sourceUrl === 'brand-kit://clinic'
      ? null
      : project.customStyle;
  const activeStyleSummary = activeLinkStyle || extractedStyle;

  return (
    <section
      aria-label="Prompt e mídia de referência"
      className="bg-surface border border-border-subtle rounded-xl p-4 space-y-5 flex flex-col"
    >
      {/* Unified Google AI Studio Prompt Composer */}
      <form onSubmit={handlePromptSubmit} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <MarketingSegmentedSwitch
            variant="compact"
            ariaLabel="Modo de direção"
            value={promptMode}
            onChange={setPromptMode}
            options={[
              { id: 'create', label: 'Criar novo' },
              { id: 'edit', label: 'Editar atual' },
            ]}
          />

          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-text-primary shrink-0 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
              Desfazer
            </button>
          )}
        </div>

        {project.format === 'post' || project.format === 'carousel' ? (
          onChangePostEngineMode && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-text-secondary">Motor de criação</span>
              <MarketingSegmentedSwitch
                variant="compact"
                ariaLabel="Motor de criação para Post e Carrossel"
                value={postEngineMode}
                onChange={onChangePostEngineMode}
                options={[
                  { id: 'free', label: 'Livre (HTML/SVG + Nano Banana)' },
                  { id: 'templates', label: 'Templates' },
                ]}
              />
            </div>
          )
        ) : (
          <p className="text-[11px] text-text-secondary flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5 text-accent shrink-0" strokeWidth={1.5} />
            <span>HyperFrames Motion Livre · HTML + CSS + GSAP + SVG</span>
          </p>
        )}

        <div>
          <label htmlFor="studio-ai-prompt" className="sr-only">
            Descreva o conteúdo ou ajuste desejado
          </label>
          <textarea
            id="studio-ai-prompt"
            rows={4}
            value={promptText}
            onChange={(e) => setPromptText(e.target.value)}
            placeholder={
              promptMode === 'create'
                ? 'Descreva o post, carrossel ou Reels que deseja criar para a clínica'
                : 'Descreva o ajuste desejado nas cenas, textos ou ritmo'
            }
            className="w-full rounded-lg border border-border-subtle bg-bg p-3 text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none resize-none leading-relaxed"
          />
          <p className="text-[11px] text-text-muted mt-1.5">
            {clinicProfile.clinicName} · {clinicProfile.specialty}
            {clinicProfile.cro ? ` · ${clinicProfile.cro}` : ''}
          </p>
        </div>

        {showCfoTopicNote && (
          <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2 leading-relaxed">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
            <span>
              Enquadramento ético CFO: termos promocionais serão adaptados para convite de avaliação clínica, sem preços ou descontos
            </span>
          </div>
        )}

        {/* Quick suggestions */}
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROMPT_SUGGESTIONS.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setPromptMode(item.mode);
                setPromptText(item.prompt);
              }}
              className="px-2.5 py-1 rounded-md border border-border-subtle bg-bg hover:bg-surface-raised text-xs text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Tone + Primary CTA */}
        <div className="space-y-2 pt-1">
          <select
            aria-label="Tom do conteúdo"
            value={selectedTone}
            onChange={(e) => setSelectedTone(e.target.value as StudioTemplateTone)}
            className="w-full h-9 rounded-lg border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus:border-accent focus:outline-none"
          >
            {STUDIO_TEMPLATE_TONES.map((tone) => (
              <option key={tone.id} value={tone.id}>
                Tom: {tone.label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={aiLoading || threeDirsLoading || !promptText.trim()}
              className="flex-1 min-w-0 h-10 sm:h-9 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {aiLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" strokeWidth={1.5} />
                  <span>Gerando...</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span>{promptMode === 'create' ? 'Gerar com IA' : 'Aplicar edição'}</span>
                </>
              )}
            </button>

            {promptMode === 'create' && onRunThreeDirections && (
              <button
                type="button"
                disabled={aiLoading || threeDirsLoading || !promptText.trim()}
                onClick={() => onRunThreeDirections(promptText, selectedTone)}
                title="Gerar 3 variações visuais e de abordagem para escolher"
                className="h-10 sm:h-9 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {threeDirsLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" strokeWidth={1.5} />
                    <span>3 direções...</span>
                  </>
                ) : (
                  '3 direções'
                )}
              </button>
            )}
          </div>
        </div>

        {aiError && (
          <div
            role="alert"
            className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
            <span>{aiError}</span>
          </div>
        )}
      </form>

      {/* Progressive Disclosure: Link Visual Reference */}
      <div className="pt-3 border-t border-border-subtle">
        <button
          type="button"
          onClick={() => setShowLinkDrawer((prev) => !prev)}
          className="w-full flex items-center justify-between gap-2 text-left text-xs font-medium text-text-secondary hover:text-text-primary cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Link2 className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
            <span className="truncate">
              Referência visual por link
              {activeStyleSummary &&
              activeStyleSummary.sourceUrl !== 'brand-kit://clinic'
                ? ` · ${activeStyleSummary.styleName}`
                : ''}
            </span>
          </span>
          {showLinkDrawer ? (
            <ChevronUp className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
          ) : (
            <ChevronDown className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
          )}
        </button>

        {showLinkDrawer && (
          <StudioLinkStyleSection
            activeProjectStyle={activeLinkStyle}
            extractedStyle={extractedStyle}
            applyToNewTemplates={applyStyleToNewTemplates}
            loading={styleLoading}
            error={styleError}
            onToggleApplyToNewTemplates={onToggleApplyStyleToNewTemplates}
            onExtractStyle={onExtractStyleFromLink}
            onApplyStyle={onApplyExtractedStyle}
            onClearStyle={onClearCustomStyle}
          />
        )}
      </div>

      {/* Media & Clinic Identity */}
      <div className="pt-3 border-t border-border-subtle space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-text-primary">
            Mídias da sessão
          </span>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {uploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
            ) : (
              <Upload className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
            )}
            Anexar foto ou vídeo
          </button>
        </div>

        {uploadError && (
          <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{uploadError}</span>
          </div>
        )}

        {assets.length > 0 && (
          <div className="space-y-1.5 max-h-[168px] overflow-y-auto pr-0.5">
            {assets.map((asset) => (
              <div
                key={asset.id}
                className="flex items-center gap-2.5 p-2 rounded-lg border border-border-subtle bg-bg"
              >
                <div className="w-10 h-10 rounded-md overflow-hidden bg-surface-raised border border-border-subtle shrink-0 flex items-center justify-center">
                  {asset.thumbnailDataUrl ? (
                    <img
                      src={asset.thumbnailDataUrl}
                      alt={asset.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : asset.kind === 'video' ? (
                    <Film className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
                  ) : (
                    <ImageIcon className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-text-primary truncate">
                    {asset.name}
                  </p>
                  <p className="text-[11px] text-text-muted tabular-nums">
                    {asset.kind === 'video'
                      ? `Vídeo · ${asset.durationSec || 0}s`
                      : `Foto · ${asset.width || 1080}×${asset.height || 1080}`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onApplyAssetToActiveScene(asset.id)}
                  className="h-7 px-2 rounded-md bg-surface hover:bg-surface-raised border border-border-subtle text-[11px] font-medium text-text-primary whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Usar na cena
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveAsset(asset.id)}
                  aria-label={`Remover mídia ${asset.name}`}
                  className="p-1.5 rounded-md text-text-muted hover:text-red-600 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Quiet status line for Brand Kit and Clinic Library */}
        <div className="space-y-1.5 text-xs text-text-secondary">
          {brandKit?.enabled && (
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: brandKit.palette.primary }}
                />
                <span className="truncate">Identidade visual ativa</span>
              </span>
              {onOpenBrandKit && (
                <button
                  type="button"
                  onClick={onOpenBrandKit}
                  className="text-xs font-medium text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Editar
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            {clinicMediaCount > 0 ? (
              <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoUseClinicMedia}
                  onChange={(e) => onToggleAutoUseClinicMedia?.(e.target.checked)}
                  className="accent-accent shrink-0 cursor-pointer"
                />
                <span className="truncate">
                  Usar {clinicMediaCount}{' '}
                  {clinicMediaCount === 1
                    ? 'foto da clínica'
                    : 'fotos da clínica'}
                </span>
              </label>
            ) : (
              <span className="truncate text-text-muted">
                Nenhuma foto da clínica salva
              </span>
            )}
            {onOpenMediaLibrary && (
              <button
                type="button"
                onClick={onOpenMediaLibrary}
                className="text-xs font-medium text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                {clinicMediaCount > 0 ? 'Gerenciar' : 'Abrir biblioteca'}
              </button>
            )}
          </div>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        onChange={handleFileChange}
        className="hidden"
        aria-label="Selecionar fotos ou vídeos de referência"
      />
    </section>
  );
};
