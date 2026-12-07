import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioExtractedStyle,
  StudioFormat,
  StudioMediaAsset,
  StudioProject,
  StudioTemplateTone,
} from '../../../types/marketingStudio';
import {
  STUDIO_FORMATS,
  STUDIO_PRESET_TEMPLATES,
  STUDIO_TEMPLATE_TONES,
  STUDIO_TOPIC_OPTIONS,
  StudioPresetTemplate,
} from '../../../utils/marketingStudioUtils';
import { StudioLinkStyleSection } from './StudioLinkStyleSection';

interface StudioPromptPanelProps {
  project: StudioProject;
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'specialty' | 'city'>;
  brandKit?: StudioBrandKit;
  assets: StudioMediaAsset[];
  clinicMediaCount?: number;
  autoUseClinicMedia?: boolean;
  aiLoading: boolean;
  aiError: string | null;
  templateLoading: boolean;
  templateError: string | null;
  styleLoading: boolean;
  styleError: string | null;
  extractedStyle: StudioExtractedStyle | null;
  applyStyleToNewTemplates: boolean;
  canUndo: boolean;
  onOpenBrandKit?: () => void;
  onOpenMediaLibrary?: () => void;
  onToggleAutoUseClinicMedia?: (enabled: boolean) => void;
  onChangeFormat: (format: StudioFormat) => void;
  onUploadFiles: (files: FileList) => Promise<void>;
  onRemoveAsset: (assetId: string) => void;
  onApplyAssetToActiveScene: (assetId: string) => void;
  onRunPrompt: (mode: 'create' | 'edit', prompt: string) => Promise<void>;
  onGenerateTemplate: (params: {
    topicLabel: string;
    topicBrief?: string;
    tone: StudioTemplateTone;
  }) => Promise<void>;
  onExtractStyleFromLink: (params: {
    urls: string[];
    extraNotes?: string;
    manualScreenshotDataUrl?: string;
  }) => Promise<void>;
  onToggleApplyStyleToNewTemplates: (enabled: boolean) => void;
  onApplyExtractedStyle: (style: StudioExtractedStyle) => void;
  onClearCustomStyle: () => void;
  onUndo: () => void;
  onSelectPreset: (preset: StudioPresetTemplate) => void;
}

const QUICK_PROMPT_SUGGESTIONS: { label: string; mode: 'create' | 'edit'; prompt: string }[] = [
  {
    label: 'Reels sobre clareamento seguro',
    mode: 'create',
    prompt:
      'Crie um Reels educativo de 15 segundos explicando os cuidados antes do clareamento dental, tom moderno e acolhedor, com chamada suave para avaliação.',
  },
  {
    label: 'Usar minhas mídias nas cenas',
    mode: 'edit',
    prompt:
      'Distribua as fotos e vídeos enviados nas cenas do projeto com recortes dinâmicos e legendas curtas sincronizadas.',
  },
  {
    label: 'Ritmo mais ágil (2.5s/cena)',
    mode: 'edit',
    prompt:
      'Deixe o ritmo mais ágil reduzindo cada cena para 2.5 a 3 segundos e encurtando os títulos para leitura rápida no Reels.',
  },
  {
    label: 'Estilo escuro sofisticado',
    mode: 'edit',
    prompt:
      'Altere a direção visual para Clínica Premium Escuro com transições suaves e textos mais diretos.',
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
  templateLoading,
  templateError,
  styleLoading,
  styleError,
  extractedStyle,
  applyStyleToNewTemplates,
  canUndo,
  onOpenBrandKit,
  onOpenMediaLibrary,
  onToggleAutoUseClinicMedia,
  onChangeFormat,
  onUploadFiles,
  onRemoveAsset,
  onApplyAssetToActiveScene,
  onRunPrompt,
  onGenerateTemplate,
  onExtractStyleFromLink,
  onToggleApplyStyleToNewTemplates,
  onApplyExtractedStyle,
  onClearCustomStyle,
  onUndo,
  onSelectPreset,
}) => {
  const [panelTab, setPanelTab] = useState<'templates' | 'prompt'>('templates');
  const [selectedTopicId, setSelectedTopicId] = useState<string>(STUDIO_TOPIC_OPTIONS[0].id);
  const [customTopic, setCustomTopic] = useState('');
  const [selectedTone, setSelectedTone] = useState<StudioTemplateTone>('educativo');

  const [promptMode, setPromptMode] = useState<'create' | 'edit'>('create');
  const [promptText, setPromptText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedTopic = useMemo(
    () =>
      STUDIO_TOPIC_OPTIONS.find((item) => item.id === selectedTopicId) ||
      STUDIO_TOPIC_OPTIONS[0],
    [selectedTopicId]
  );

  const activeTopicLabel = customTopic.trim() || selectedTopic.label;
  const showCfoTopicNote = Boolean(
    customTopic.trim()
      ? PROMO_CFO_PATTERN.test(customTopic)
      : selectedTopic.cfoNote
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadError(null);
    try {
      await onUploadFiles(files);
    } catch (err: any) {
      setUploadError(err?.message || 'Erro ao carregar mídia.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handlePromptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptText.trim() || aiLoading) return;
    const submitted = promptText.trim();
    await onRunPrompt(promptMode, submitted);
    setPromptText('');
    setPromptMode('edit');
  };

  const handleTemplateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTopicLabel.trim() || templateLoading) return;
    await onGenerateTemplate({
      topicLabel: activeTopicLabel,
      topicBrief: customTopic.trim() ? undefined : selectedTopic.brief,
      tone: selectedTone,
    });
  };

  const activeLinkStyle =
    project.customStyle?.sourceUrl === 'brand-kit://clinic'
      ? null
      : project.customStyle;
  const activeStyleSummary = activeLinkStyle || extractedStyle;

  return (
    <section
      aria-label="Gerador de templates, referência visual e direção por prompt"
      className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-5 flex flex-col"
    >
      {/* Format Selector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-text-primary">Formato</h3>
          <span className="text-xs text-text-muted">Instagram</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 bg-bg p-1 rounded-xl border border-border-subtle">
          {STUDIO_FORMATS.map((fmt) => {
            const active = project.format === fmt.id;
            return (
              <button
                key={fmt.id}
                type="button"
                onClick={() => onChangeFormat(fmt.id)}
                className={`px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-between gap-1 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-accent text-white shadow-sm'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <span className="truncate">{fmt.label}</span>
                <span
                  className={`font-mono text-[10px] ${
                    active ? 'text-white/85' : 'text-text-muted'
                  }`}
                >
                  {fmt.ratioLabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Instagram Reference Links Style Extractor (above the fold so dentists can paste links before generating templates) */}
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

      {/* Mode Switcher: Templates IA vs Editor por Prompt */}
      <div
        role="tablist"
        aria-label="Modo de criação do Estúdio"
        className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-bg border border-border-subtle"
      >
        <button
          type="button"
          role="tab"
          aria-selected={panelTab === 'templates'}
          onClick={() => setPanelTab('templates')}
          className={`px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
            panelTab === 'templates'
              ? 'bg-surface text-text-primary shadow-xs'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-accent" />
          Templates IA
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={panelTab === 'prompt'}
          onClick={() => setPanelTab('prompt')}
          className={`px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
            panelTab === 'prompt'
              ? 'bg-surface text-text-primary shadow-xs'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Wand2 className="w-3.5 h-3.5 text-accent" />
          Editor por Prompt
        </button>
      </div>

      {/* TAB 1: AI POST TEMPLATES BY CLINIC PROFILE */}
      {panelTab === 'templates' && (
        <form onSubmit={handleTemplateSubmit} className="space-y-4">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-text-primary">
                Template por Tema da Clínica
              </h3>
              {canUndo && (
                <button
                  type="button"
                  onClick={onUndo}
                  className="inline-flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-text-primary cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Desfazer
                </button>
              )}
            </div>
            <p className="text-[11px] text-text-muted leading-relaxed">
              Baseado em{' '}
              <span className="font-semibold text-text-secondary">
                {clinicProfile.clinicName}
              </span>{' '}
              · {clinicProfile.specialty}
              {clinicProfile.cro ? ` · ${clinicProfile.cro}` : ''}
            </p>
          </div>

          {/* Topic Grid */}
          <div className="space-y-2">
            <span className="block text-[11px] font-semibold text-text-secondary">
              Escolha o tema do post
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {STUDIO_TOPIC_OPTIONS.map((topic) => {
                const active = !customTopic.trim() && selectedTopicId === topic.id;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => {
                      setSelectedTopicId(topic.id);
                      setCustomTopic('');
                    }}
                    className={`text-left px-2.5 py-2 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'border-accent bg-accent/10 text-text-primary'
                        : 'border-border-subtle bg-bg hover:bg-surface-raised text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <p className="text-xs font-semibold leading-snug line-clamp-2">
                      {topic.label}
                    </p>
                    <p className="text-[10px] text-text-muted mt-0.5">{topic.category}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Topic Input */}
          <div>
            <label
              htmlFor="studio-custom-topic"
              className="block text-[11px] font-semibold text-text-secondary mb-1"
            >
              Ou digite outro tema
            </label>
            <input
              id="studio-custom-topic"
              type="text"
              maxLength={100}
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
              placeholder="Ex: Promoção de Clareamento, Dicas de Higiene, Implantes..."
              className="w-full rounded-xl border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
            />
          </div>

          {showCfoTopicNote && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2 leading-relaxed">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                Enquadramento ético CFO automático: a IA adapta temas promocionais para convite de avaliação clínica, sem preços, descontos ou promessas.
              </span>
            </div>
          )}

          {/* Tone Selector */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-text-secondary">
              Tom da legenda e layout
            </span>
            <div className="flex flex-wrap gap-1.5">
              {STUDIO_TEMPLATE_TONES.map((tone) => {
                const active = selectedTone === tone.id;
                return (
                  <button
                    key={tone.id}
                    type="button"
                    onClick={() => setSelectedTone(tone.id)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'border-accent bg-accent text-white'
                        : 'border-border-subtle bg-bg text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {tone.label}
                  </button>
                );
              })}
            </div>
          </div>

          {brandKit?.enabled && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-text-secondary">
              <span className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full border border-black/15 shrink-0"
                  style={{ backgroundColor: brandKit.palette.primary }}
                />
                <span className="truncate">
                  Identidade visual da clínica aplicada automaticamente
                </span>
              </span>
              {onOpenBrandKit && (
                <button
                  type="button"
                  onClick={onOpenBrandKit}
                  className="font-semibold text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Editar
                </button>
              )}
            </div>
          )}

          {/* Persistent Clinic Media Library status & auto-integrate toggle */}
          <div className="flex items-center justify-between gap-2 text-[11px] text-text-secondary">
            {clinicMediaCount > 0 ? (
              <label className="flex items-center gap-1.5 min-w-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoUseClinicMedia}
                  onChange={(e) => onToggleAutoUseClinicMedia?.(e.target.checked)}
                  className="accent-accent shrink-0 cursor-pointer"
                />
                <span className="truncate">
                  Integrar {clinicMediaCount}{' '}
                  {clinicMediaCount === 1
                    ? 'foto real da clínica'
                    : 'fotos reais da clínica'}{' '}
                  automaticamente
                </span>
              </label>
            ) : (
              <span className="truncate text-text-muted">
                Adicione fotos do consultório e equipe em Mídia para a IA usar.
              </span>
            )}
            {onOpenMediaLibrary && (
              <button
                type="button"
                onClick={onOpenMediaLibrary}
                className="font-semibold text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                {clinicMediaCount > 0 ? 'Gerenciar' : 'Abrir Mídia'}
              </button>
            )}
          </div>

          {activeStyleSummary &&
            activeStyleSummary.sourceUrl !== 'brand-kit://clinic' &&
            applyStyleToNewTemplates && (
              <p className="text-[11px] text-text-secondary">
                Diretrizes do link ativas para novos templates:{' '}
                <span className="font-semibold text-text-primary">
                  {activeStyleSummary.styleName}
                </span>
              </p>
            )}

          {templateError && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 flex items-start gap-2"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{templateError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={templateLoading || !activeTopicLabel.trim()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {templateLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Gerando template e legenda...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Gerar Template com IA
              </>
            )}
          </button>

          {/* Compact media shortcut */}
          <div className="flex items-center justify-between gap-2 text-[11px] text-text-secondary pt-1">
            <span>
              {assets.length > 0
                ? `${assets.length} ${assets.length === 1 ? 'mídia anexada' : 'mídias anexadas'} para o template`
                : 'Quer incluir foto ou vídeo real da clínica?'}
            </span>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="font-semibold text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Anexar mídia
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: PROMPT DIRECTOR & MEDIA UPLOAD */}
      {panelTab === 'prompt' && (
        <div className="space-y-5">
          {/* Reference Media Upload */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-text-primary">
                  Mídias de Referência
                </h3>
                <p className="text-xs text-text-secondary">
                  Fotos ou vídeos da clínica para a IA editar e combinar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-semibold text-text-primary transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {uploading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5 text-accent" />
                )}
                Enviar
              </button>
            </div>

            {uploadError && (
              <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{uploadError}</span>
              </div>
            )}

            {assets.length === 0 ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-4 px-4 rounded-xl border border-dashed border-border-subtle bg-bg/60 hover:bg-bg text-center transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4 text-accent mx-auto mb-1.5" />
                <p className="text-xs font-medium text-text-primary">
                  Anexar vídeos (.mp4, .webm) ou fotos (.jpg, .png)
                </p>
                <p className="text-[11px] text-text-muted mt-0.5">
                  A IA analisa os arquivos para encaixar e recortar nas cenas
                </p>
              </button>
            ) : (
              <div className="space-y-2 max-h-[168px] overflow-y-auto pr-0.5">
                {assets.map((asset) => (
                  <div
                    key={asset.id}
                    className="flex items-center gap-2.5 p-2 rounded-xl border border-border-subtle bg-bg"
                  >
                    <div className="w-11 h-11 rounded-lg overflow-hidden bg-surface-raised border border-border-subtle shrink-0 flex items-center justify-center">
                      {asset.thumbnailDataUrl ? (
                        <img
                          src={asset.thumbnailDataUrl}
                          alt={asset.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : asset.kind === 'video' ? (
                        <Film className="w-4 h-4 text-accent" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-accent" />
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
                      className="px-2 py-1 rounded-md bg-surface hover:bg-surface-raised border border-border-subtle text-[11px] font-semibold text-text-primary whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Usar na cena
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveAsset(asset.id)}
                      aria-label={`Remover mídia ${asset.name}`}
                      className="p-1.5 rounded-md text-text-muted hover:text-red-600 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* AI Prompt Director */}
          <form
            onSubmit={handlePromptSubmit}
            className="space-y-3 pt-3 border-t border-border-subtle"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-text-primary">
                Prompt de Edição com IA
              </h3>
              {canUndo && (
                <button
                  type="button"
                  onClick={onUndo}
                  className="inline-flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-text-primary cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Desfazer
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-bg border border-border-subtle">
              <button
                type="button"
                onClick={() => setPromptMode('create')}
                className={`py-1.5 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  promptMode === 'create'
                    ? 'bg-surface text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                Criar novo roteiro
              </button>
              <button
                type="button"
                onClick={() => setPromptMode('edit')}
                className={`py-1.5 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  promptMode === 'edit'
                    ? 'bg-surface text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                Editar atual
              </button>
            </div>

            <div>
              <label htmlFor="studio-ai-prompt" className="sr-only">
                Descreva o vídeo ou ajuste desejado
              </label>
              <textarea
                id="studio-ai-prompt"
                rows={3}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder={
                  promptMode === 'create'
                    ? 'Ex: Crie um Reels de 15s sobre prevenção gengival usando o vídeo enviado, estilo limpo e moderno...'
                    : 'Ex: Deixe o título da cena 1 mais curto, corte os primeiros 2s do vídeo e mude para tema escuro...'
                }
                className="w-full rounded-xl border border-border-subtle bg-bg px-3 py-2.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none resize-none leading-relaxed"
              />
            </div>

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
                  className="px-2.5 py-1 rounded-lg border border-border-subtle bg-bg hover:bg-surface-raised text-[11px] font-medium text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>

            {aiError && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 flex items-start gap-2"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={aiLoading || !promptText.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {aiLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Gerando composição...
                </>
              ) : (
                <>
                  <Wand2 className="w-4 h-4" />
                  {promptMode === 'create' ? 'Gerar composição com IA' : 'Aplicar edição com IA'}
                </>
              )}
            </button>

            {/* Prompt History */}
            {project.promptHistory.length > 0 && (
              <div className="space-y-1.5 max-h-[120px] overflow-y-auto pt-1">
                {project.promptHistory.slice(-4).map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-2 rounded-lg text-[11px] leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-bg text-text-primary border border-border-subtle'
                        : 'bg-accent/5 text-text-secondary border border-accent/15'
                    }`}
                  >
                    <span className="font-semibold text-text-primary">
                      {msg.role === 'user' ? 'Você: ' : 'IA: '}
                    </span>
                    {msg.text}
                  </div>
                ))}
              </div>
            )}
          </form>

          {/* Preset Templates */}
          <div className="space-y-2 pt-3 border-t border-border-subtle">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
              <Layers className="w-3.5 h-3.5 text-accent" />
              Modelos Odontológicos Prontos
            </div>
            <div className="space-y-1.5">
              {STUDIO_PRESET_TEMPLATES.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectPreset(preset)}
                  className="w-full text-left p-2.5 rounded-xl border border-border-subtle bg-bg hover:bg-surface-raised transition-colors cursor-pointer"
                >
                  <p className="text-xs font-semibold text-text-primary">{preset.name}</p>
                  <p className="text-[11px] text-text-secondary mt-0.5 line-clamp-1">
                    {preset.summary}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Hidden shared file input for both tabs */}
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
