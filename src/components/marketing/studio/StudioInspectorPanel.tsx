import React, { useState } from 'react';
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  Check,
  Copy,
  FolderOpen,
  Info,
  Link2,
  Music,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { MarketingSegmentedSwitch } from '../MarketingSegmentedSwitch';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioAmbientMusicTrack,
  StudioAnimation,
  StudioBrandOverlay,
  StudioComplianceIssue,
  StudioMediaAsset,
  StudioProject,
  StudioScene,
  StudioSceneBlock,
  StudioSceneLayout,
  StudioTransition,
  StudioVisualTheme,
} from '../../../types/marketingStudio';
import {
  STUDIO_AMBIENT_MUSIC_TRACKS,
  STUDIO_ANIMATION_OPTIONS,
  STUDIO_LAYOUT_OPTIONS,
  STUDIO_THEMES,
  STUDIO_TRANSITION_OPTIONS,
} from '../../../utils/marketingStudioUtils';
import { buildTrackableWhatsAppUrl } from '../../../utils/marketingAnalytics';
import { formatShortDateBr } from '../../../utils/studioCalendarUtils';
import {
  resolveEditorialStyleVariant,
  STUDIO_EDITORIAL_STYLE_VARIANTS,
} from '../../../utils/studioEditorialLayouts';

interface StudioInspectorPanelProps {
  project: StudioProject;
  selectedSceneIndex: number;
  assets: StudioMediaAsset[];
  clinicProfile: Pick<ClinicProfile, 'clinicName' | 'dentistName' | 'cro' | 'phone'>;
  complianceIssues: StudioComplianceIssue[];
  savedProjects: StudioProject[];
  isSavingProject: boolean;
  onUpdateProjectMeta: (patch: Partial<StudioProject>) => void;
  onUpdateScene: (index: number, patch: Partial<StudioScene>) => void;
  onUpdateBrandOverlay: (patch: Partial<StudioBrandOverlay>) => void;
  onSaveCurrentProject: () => Promise<void>;
  onLoadProject: (proj: StudioProject) => void;
  onDeleteSavedProject: (id: string) => Promise<void>;
  onCreateNewProject: () => void;
}

function studioSceneBlockEditor(
  scene: StudioScene,
  sceneIndex: number,
  inputClass: string,
  onUpdateScene: (index: number, patch: Partial<StudioScene>) => void
) {
  const bd: StudioSceneBlock = scene.blockData || {};
  const patchBlock = (next: Partial<StudioSceneBlock>) =>
    onUpdateScene(sceneIndex, { blockData: { ...bd, ...next } });

  if (scene.layout === 'myth-truth') {
    return (
      <div className="p-3 rounded-lg bg-bg border border-border-subtle space-y-2">
        <p className="text-[11px] font-medium text-text-primary">Bloco Mito vs. Verdade</p>
        <input
          type="text"
          maxLength={140}
          value={bd.myth || ''}
          onChange={(e) => patchBlock({ myth: e.target.value })}
          placeholder="Mito: o que os pacientes acreditam"
          className={inputClass}
        />
        <input
          type="text"
          maxLength={160}
          value={bd.truth || ''}
          onChange={(e) => patchBlock({ truth: e.target.value })}
          placeholder="Verdade clínica: explicação ética"
          className={inputClass}
        />
      </div>
    );
  }
  if (scene.layout === 'checklist') {
    return (
      <div className="p-3 rounded-lg bg-bg border border-border-subtle space-y-2">
        <p className="text-[11px] font-medium text-text-primary">
          Itens do Checklist (um por linha)
        </p>
        <textarea
          rows={3}
          value={(bd.checklistItems || []).join('\n')}
          onChange={(e) =>
            patchBlock({
              checklistItems: e.target.value
                .split('\n')
                .map((l) => l.trim())
                .slice(0, 5),
            })
          }
          placeholder={'Escovar com cerdas macias\nFio dental diário\nRevisão a cada 6 meses'}
          className={`${inputClass} resize-none`}
        />
      </div>
    );
  }
  if (scene.layout === 'ig-question') {
    return (
      <div className="p-3 rounded-lg bg-bg border border-border-subtle space-y-2">
        <p className="text-[11px] font-medium text-text-primary">Caixinha de Perguntas</p>
        <input
          type="text"
          maxLength={120}
          value={bd.questionPrompt || ''}
          onChange={(e) => patchBlock({ questionPrompt: e.target.value })}
          placeholder="Pergunta da caixinha"
          className={inputClass}
        />
        <input
          type="text"
          maxLength={60}
          value={bd.questionPlaceholder || ''}
          onChange={(e) => patchBlock({ questionPlaceholder: e.target.value })}
          placeholder="Texto de exemplo na resposta"
          className={inputClass}
        />
      </div>
    );
  }
  if (scene.layout === 'metric-stat') {
    return (
      <div className="p-3 rounded-lg bg-bg border border-border-subtle space-y-2">
        <p className="text-[11px] font-medium text-text-primary">Dado / Estatística</p>
        <input
          type="text"
          maxLength={24}
          value={bd.statValue || ''}
          onChange={(e) => patchBlock({ statValue: e.target.value })}
          placeholder="Ex: 6 meses"
          className={inputClass}
        />
        <input
          type="text"
          maxLength={120}
          value={bd.statLabel || ''}
          onChange={(e) => patchBlock({ statLabel: e.target.value })}
          placeholder="Descrição breve do indicador"
          className={inputClass}
        />
      </div>
    );
  }
  if (scene.layout === 'before-after') {
    return (
      <div className="p-3 rounded-lg bg-bg border border-border-subtle space-y-2">
        <p className="text-[11px] font-medium text-text-primary">Antes / Depois</p>
        <p className="text-[10px] leading-snug text-text-muted">
          Cole URLs públicas das duas imagens. Sem as duas URLs, a cena cai para foto em tela cheia.
        </p>
        <input
          type="text"
          maxLength={600}
          value={bd.beforeImageUrl || ''}
          onChange={(e) => patchBlock({ beforeImageUrl: e.target.value })}
          placeholder="URL da imagem ANTES"
          className={inputClass}
        />
        <input
          type="text"
          maxLength={600}
          value={bd.afterImageUrl || ''}
          onChange={(e) => patchBlock({ afterImageUrl: e.target.value })}
          placeholder="URL da imagem DEPOIS"
          className={inputClass}
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            maxLength={24}
            value={bd.beforeLabel || ''}
            onChange={(e) => patchBlock({ beforeLabel: e.target.value })}
            placeholder="Antes"
            className={inputClass}
          />
          <input
            type="text"
            maxLength={24}
            value={bd.afterLabel || ''}
            onChange={(e) => patchBlock({ afterLabel: e.target.value })}
            placeholder="Depois"
            className={inputClass}
          />
        </div>
      </div>
    );
  }
  if (scene.layout === 'review-quote') {
    return (
      <div className="p-3 rounded-lg bg-bg border border-border-subtle space-y-2">
        <p className="text-[11px] font-medium text-text-primary">Depoimento ético</p>
        <textarea
          rows={2}
          maxLength={200}
          value={bd.reviewQuote || ''}
          onChange={(e) => patchBlock({ reviewQuote: e.target.value })}
          placeholder="Relato sobre acolhimento ou clareza no atendimento"
          className={`${inputClass} resize-none`}
        />
        <input
          type="text"
          maxLength={50}
          value={bd.reviewAuthor || ''}
          onChange={(e) => patchBlock({ reviewAuthor: e.target.value })}
          placeholder="Autor ou iniciais (ex: Paciente · M.S.)"
          className={inputClass}
        />
      </div>
    );
  }
  if (scene.layout === 'cta-profile') {
    return (
      <div className="p-3 rounded-lg bg-bg border border-border-subtle space-y-2">
        <p className="text-[11px] font-medium text-text-primary">Botão de Chamada (CTA)</p>
        <input
          type="text"
          maxLength={50}
          value={bd.ctaLabel || ''}
          onChange={(e) => patchBlock({ ctaLabel: e.target.value })}
          placeholder="Ex: Agendar avaliação pelo WhatsApp"
          className={inputClass}
        />
      </div>
    );
  }
  return null;
}

export const StudioInspectorPanel: React.FC<StudioInspectorPanelProps> = ({
  project,
  selectedSceneIndex,
  assets,
  clinicProfile,
  complianceIssues,
  savedProjects,
  isSavingProject,
  onUpdateProjectMeta,
  onUpdateScene,
  onUpdateBrandOverlay,
  onSaveCurrentProject,
  onLoadProject,
  onDeleteSavedProject,
  onCreateNewProject,
}) => {
  const [inspectorTab, setInspectorTab] = useState<'scene' | 'caption' | 'projects'>(
    'scene'
  );
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [copiedTrackLink, setCopiedTrackLink] = useState(false);

  const trackableLink = buildTrackableWhatsAppUrl({
    phone: clinicProfile.phone,
    origin: 'studio',
    sourceId: project.trackingCode || project.id,
    prefillMessage: `Olá! Vi o conteúdo "${project.title}" no Instagram e gostaria de verificar horários para avaliação.`,
  });

  const handleCopyTrackLink = async () => {
    try {
      await navigator.clipboard.writeText(trackableLink);
      setCopiedTrackLink(true);
      setTimeout(() => setCopiedTrackLink(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const scene = project.scenes[selectedSceneIndex] || project.scenes[0];
  const linkedAsset = scene?.assetId
    ? assets.find((a) => a.id === scene.assetId)
    : undefined;
  const warningCount = complianceIssues.filter((i) => i.severity === 'warning').length;

  const handleCopyInstagramCaption = async () => {
    const fullText = [
      project.instagramCaption.trim(),
      project.hashtags.length > 0 ? `\n\n${project.hashtags.join(' ')}` : '',
    ]
      .filter(Boolean)
      .join('');
    try {
      await navigator.clipboard.writeText(fullText);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const inputClass =
    'w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none';

  return (
    <section
      aria-label="Propriedades da cena, legenda e projetos"
      className="bg-surface border border-border-subtle rounded-xl p-4 flex flex-col gap-4"
    >
      {/* Inspector Tab Switcher */}
      <MarketingSegmentedSwitch
        variant="segmented"
        ariaLabel="Seções do inspetor"
        value={inspectorTab}
        onChange={setInspectorTab}
        options={[
          { id: 'scene', label: 'Cena', icon: SlidersHorizontal },
          {
            id: 'caption',
            label: 'Legenda e CFO',
            icon: ShieldCheck,
            badge: warningCount > 0 ? warningCount : undefined,
            badgeTone: 'warning',
          },
          { id: 'projects', label: 'Projetos', icon: FolderOpen },
        ]}
      />

      {/* TAB 1: SCENE INSPECTOR */}
      {inspectorTab === 'scene' && project.mode === 'hyperframes_code' && project.customHyperframes ? (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl border border-accent/25 bg-bg space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                {project.customHyperframes.engine === 'html-slides'
                  ? 'Modo Livre · HTML/SVG + Nano Banana'
                  : 'HyperFrames Motion Livre · GSAP + SVG'}
              </span>
              <span className="text-[11px] font-mono text-text-secondary tabular-nums">
                {project.customHyperframes.width}×{project.customHyperframes.height}
              </span>
            </div>
            <p className="text-xs text-text-secondary leading-relaxed">
              {project.customHyperframes.engine === 'html-slides'
                ? `${project.customHyperframes.slideCount || 1} ${(project.customHyperframes.slideCount || 1) === 1 ? 'slide' : 'slides'} gerados em composição HTML/CSS/SVG livre.`
                : `Animação contínua de ${project.customHyperframes.durationSec.toFixed(1)}s controlada por GSAP 3 e SVGs vetoriais.`}
            </p>
            <p className="text-[11px] text-text-muted leading-relaxed">
              Para ajustar textos, cores, ritmo, SVGs ou adaptar de 16:9 para 9:16, use o modo{' '}
              <strong className="text-text-primary">Editar atual</strong> no painel de prompt ao lado.
            </p>
          </div>

          <div>
            <label
              htmlFor="hf-project-title"
              className="block text-[11px] font-semibold text-text-secondary mb-1"
            >
              Título do projeto
            </label>
            <input
              id="hf-project-title"
              type="text"
              maxLength={90}
              value={project.title}
              onChange={(e) => onUpdateProjectMeta({ title: e.target.value })}
              className={inputClass}
            />
          </div>

          {project.customHyperframes.chapters && project.customHyperframes.chapters.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-text-secondary">
                Capítulos / Cenas da Timeline
              </p>
              <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                {project.customHyperframes.chapters.map((ch, idx) => (
                  <div
                    key={`${ch.label}-${idx}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-bg border border-border-subtle text-xs"
                  >
                    <span className="truncate text-text-primary">{ch.label}</span>
                    <span className="font-mono text-[11px] text-text-muted tabular-nums shrink-0">
                      {ch.startSec.toFixed(1)}s
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="p-2.5 rounded-lg bg-bg border border-border-subtle space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-text-primary">
                <Link2 className="w-3.5 h-3.5 text-accent" strokeWidth={1.5} />
                Link rastreável para Bio / Story
              </span>
              <button
                type="button"
                onClick={handleCopyTrackLink}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface border border-border-subtle text-[11px] text-text-primary hover:border-accent cursor-pointer"
              >
                {copiedTrackLink ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-accent" />
                    Copiar link
                  </>
                )}
              </button>
            </div>
            <p className="text-[10px] text-text-muted leading-snug">
              Quando um paciente chama por este link, o funil identifica automaticamente que ele veio deste conteúdo.
            </p>
          </div>
        </div>
      ) : inspectorTab === 'scene' && scene && (
        <div className="space-y-4">
          {/* Visual Theme Swatches */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-text-primary">
                Direção Visual (Tema)
              </label>
              {project.customStyle && (
                <button
                  type="button"
                  onClick={() => onUpdateProjectMeta({ customStyle: null })}
                  className="text-[11px] font-semibold text-accent hover:underline whitespace-nowrap cursor-pointer"
                >
                  Voltar aos temas
                </button>
              )}
            </div>

            {project.customStyle && (
              <div className="p-2.5 rounded-xl border border-accent/25 bg-bg flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-text-primary truncate">
                    {project.customStyle.sourceUrl === 'brand-kit://clinic'
                      ? project.customStyle.styleName
                      : `Estilo do link: ${project.customStyle.styleName}`}
                  </p>
                  <p className="text-[10px] text-text-muted truncate">
                    {project.customStyle.sourceUrl === 'brand-kit://clinic'
                      ? 'Paleta e tipografia salvas ativas'
                      : `${project.customStyle.platform} · paleta e tipografia ativas`}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className="w-3.5 h-3.5 rounded-sm border border-black/15"
                    style={{ backgroundColor: project.customStyle.palette.bgPrimary }}
                  />
                  <span
                    className="w-3.5 h-3.5 rounded-sm border border-black/15"
                    style={{ backgroundColor: project.customStyle.palette.accent }}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-5 gap-1.5">
              {(Object.keys(STUDIO_THEMES) as StudioVisualTheme[]).map((themeId) => {
                const pal = STUDIO_THEMES[themeId];
                const active = !project.customStyle && project.theme === themeId;
                return (
                  <button
                    key={themeId}
                    type="button"
                    onClick={() => onUpdateProjectMeta({ theme: themeId, customStyle: null })}
                    title={pal.label}
                    aria-label={`Tema ${pal.label}`}
                    aria-pressed={active}
                    className={`p-1.5 rounded-lg border transition-colors flex flex-col items-center gap-1 cursor-pointer ${
                      active
                        ? 'border-accent bg-accent/5'
                        : 'border-border-subtle hover:border-text-muted/50'
                    }`}
                  >
                    <span
                      className="w-full h-6 rounded-md border border-black/10 flex items-center justify-end p-1"
                      style={{ backgroundColor: pal.bgPrimary }}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: pal.accent }}
                      />
                    </span>
                    <span className="text-[10px] font-medium text-text-secondary truncate w-full text-center">
                      {pal.label.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="pt-2">
              <span className="block text-[11px] font-semibold text-text-secondary mb-1.5">
                Estilo Gráfico da Arte
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {STUDIO_EDITORIAL_STYLE_VARIANTS.map((v) => {
                  const active = resolveEditorialStyleVariant(project) === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onUpdateProjectMeta({ editorialStyleVariant: v.id })}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-accent bg-accent/10 text-accent'
                          : 'border-border-subtle bg-bg hover:border-text-muted/50 text-text-secondary'
                      }`}
                    >
                      {v.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="scene-layout-select"
                className="block text-[11px] font-semibold text-text-secondary mb-1"
              >
                Layout da Cena
              </label>
              <select
                id="scene-layout-select"
                value={scene.layout}
                onChange={(e) =>
                  onUpdateScene(selectedSceneIndex, {
                    layout: e.target.value as StudioSceneLayout,
                  })
                }
                className={inputClass}
              >
                {STUDIO_LAYOUT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="scene-duration-input"
                className="block text-[11px] font-semibold text-text-secondary mb-1"
              >
                Duração (segundos)
              </label>
              <input
                id="scene-duration-input"
                type="number"
                min={1.5}
                max={15}
                step={0.5}
                value={scene.durationSec}
                onChange={(e) =>
                  onUpdateScene(selectedSceneIndex, {
                    durationSec: Math.min(15, Math.max(1.5, Number(e.target.value) || 3)),
                  })
                }
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="scene-animation-select"
                className="block text-[11px] font-semibold text-text-secondary mb-1"
              >
                Animação de Texto
              </label>
              <select
                id="scene-animation-select"
                value={scene.animation}
                onChange={(e) =>
                  onUpdateScene(selectedSceneIndex, {
                    animation: e.target.value as StudioAnimation,
                  })
                }
                className={inputClass}
              >
                {STUDIO_ANIMATION_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="scene-transition-select"
                className="block text-[11px] font-semibold text-text-secondary mb-1"
              >
                Transição
              </label>
              <select
                id="scene-transition-select"
                value={scene.transition}
                onChange={(e) =>
                  onUpdateScene(selectedSceneIndex, {
                    transition: e.target.value as StudioTransition,
                  })
                }
                className={inputClass}
              >
                {STUDIO_TRANSITION_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-border-subtle">
            {studioSceneBlockEditor(scene, selectedSceneIndex, inputClass, onUpdateScene)}

            {/* Text Alignment & Scale */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div>
                <span className="block text-[11px] font-medium text-text-secondary mb-1">
                  Alinhamento
                </span>
                <div className="inline-flex w-full p-0.5 rounded-lg bg-bg border border-border-subtle">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateScene(selectedSceneIndex, { textAlign: 'left' })
                    }
                    className={`flex-1 h-7 inline-flex items-center justify-center gap-1 rounded-md text-xs cursor-pointer ${
                      (scene.textAlign || 'left') === 'left'
                        ? 'bg-surface text-text-primary border border-border-subtle'
                        : 'text-text-secondary'
                    }`}
                  >
                    <AlignLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Esq
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateScene(selectedSceneIndex, { textAlign: 'center' })
                    }
                    className={`flex-1 h-7 inline-flex items-center justify-center gap-1 rounded-md text-xs cursor-pointer ${
                      scene.textAlign === 'center'
                        ? 'bg-surface text-text-primary border border-border-subtle'
                        : 'text-text-secondary'
                    }`}
                  >
                    <AlignCenter className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Centro
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] text-text-secondary mb-1">
                  <label htmlFor="scene-font-scale">Tamanho do texto</label>
                  <span className="font-mono tabular-nums">
                    {Math.round((scene.fontScale ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  id="scene-font-scale"
                  type="range"
                  min={0.85}
                  max={1.25}
                  step={0.05}
                  value={scene.fontScale ?? 1}
                  onChange={(e) =>
                    onUpdateScene(selectedSceneIndex, {
                      fontScale: Number(e.target.value),
                    })
                  }
                  className="w-full accent-accent cursor-pointer h-1.5 mt-2"
                />
              </div>
            </div>

            {(project.format === 'reels' || project.format === 'story') && (
              <div className="pt-2 border-t border-border-subtle space-y-2.5">
                <label className="flex items-center justify-between text-xs text-text-primary cursor-pointer">
                  <span>Legenda palavra por palavra (dinâmica)</span>
                  <input
                    type="checkbox"
                    checked={scene.dynamicSubtitles !== false}
                    onChange={(e) =>
                      onUpdateScene(selectedSceneIndex, {
                        dynamicSubtitles: e.target.checked,
                      })
                    }
                    className="accent-accent"
                  />
                </label>

                <div>
                  <label
                    htmlFor="project-ambient-music"
                    className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary mb-1"
                  >
                    <Music className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                    Trilha sonora ambiente (com auto-ducking na voz)
                  </label>
                  <select
                    id="project-ambient-music"
                    value={project.ambientMusicTrack || 'none'}
                    onChange={(e) =>
                      onUpdateProjectMeta({
                        ambientMusicTrack: e.target.value as StudioAmbientMusicTrack,
                      })
                    }
                    className={inputClass}
                  >
                    {STUDIO_AMBIENT_MUSIC_TRACKS.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.label} — {tr.description}
                      </option>
                    ))}
                  </select>
                </div>

                {(project.ambientMusicTrack || 'none') !== 'none' && (
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-text-secondary mb-1">
                      <span>Volume da trilha ambiente</span>
                      <span className="font-mono tabular-nums">
                        {Math.round((project.ambientMusicVolume ?? 0.22) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={0.5}
                      step={0.05}
                      value={project.ambientMusicVolume ?? 0.22}
                      onChange={(e) =>
                        onUpdateProjectMeta({
                          ambientMusicVolume: Number(e.target.value),
                        })
                      }
                      className="w-full accent-accent cursor-pointer h-1.5"
                    />
                  </div>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="scene-badge-input"
                className="block text-[11px] font-semibold text-text-secondary mb-1"
              >
                Kicker / Rótulo Superior
              </label>
              <input
                id="scene-badge-input"
                type="text"
                maxLength={36}
                value={scene.badgeText || ''}
                onChange={(e) =>
                  onUpdateScene(selectedSceneIndex, { badgeText: e.target.value })
                }
                placeholder="Ex: Saúde Bucal, Dica 01..."
                className={inputClass}
              />
            </div>

            <div>
              <label
                htmlFor="scene-title-input"
                className="block text-[11px] font-semibold text-text-secondary mb-1"
              >
                Título Principal
              </label>
              <textarea
                id="scene-title-input"
                rows={2}
                maxLength={110}
                value={scene.title}
                onChange={(e) =>
                  onUpdateScene(selectedSceneIndex, { title: e.target.value })
                }
                className={`${inputClass} resize-none`}
              />
            </div>

            <div>
              <label
                htmlFor="scene-subtitle-input"
                className="block text-[11px] font-semibold text-text-secondary mb-1"
              >
                Subtítulo / Texto de Apoio
              </label>
              <textarea
                id="scene-subtitle-input"
                rows={2}
                maxLength={220}
                value={scene.subtitle}
                onChange={(e) =>
                  onUpdateScene(selectedSceneIndex, { subtitle: e.target.value })
                }
                className={`${inputClass} resize-none`}
              />
            </div>

            <div>
              <label
                htmlFor="scene-caption-input"
                className="block text-[11px] font-semibold text-text-secondary mb-1"
              >
                Legenda em Tela (Estilo Reels)
              </label>
              <input
                id="scene-caption-input"
                type="text"
                maxLength={120}
                value={scene.caption}
                onChange={(e) =>
                  onUpdateScene(selectedSceneIndex, { caption: e.target.value })
                }
                placeholder="Frase curta destacada na parte inferior"
                className={inputClass}
              />
            </div>

            {/* Trackable WhatsApp Link for Closed-Loop Funnel */}
            <div className="p-3 rounded-lg bg-bg border border-border-subtle space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-text-primary flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-accent" strokeWidth={1.5} />
                  Link rastreável para Bio / Story
                </span>
                <button
                  type="button"
                  onClick={handleCopyTrackLink}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface border border-border-subtle text-[11px] text-text-primary hover:border-accent cursor-pointer"
                >
                  {copiedTrackLink ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 text-accent" />
                      Copiar link
                    </>
                  )}
                </button>
              </div>
              <p className="text-[10px] text-text-muted leading-snug">
                Quando um paciente chama por este link, o funil identifica automaticamente que ele veio deste post.
              </p>
            </div>
          </div>

          {/* Media binding & Video Trim */}
          <div className="space-y-2.5 pt-2 border-t border-border-subtle">
            <div>
              <label
                htmlFor="scene-media-select"
                className="block text-[11px] font-semibold text-text-secondary mb-1"
              >
                Mídia de Fundo / Cena
              </label>
              <select
                id="scene-media-select"
                value={scene.assetId || ''}
                onChange={(e) =>
                  onUpdateScene(selectedSceneIndex, {
                    assetId: e.target.value || null,
                  })
                }
                className={inputClass}
              >
                <option value="">Sem mídia (Composição tipográfica)</option>
                {assets.some((a) => a.source === 'library') && (
                  <optgroup label="Biblioteca da Clínica">
                    {assets
                      .filter((a) => a.source === 'library')
                      .map((asset) => (
                        <option key={asset.id} value={asset.id}>
                          Foto da clínica: {asset.name}
                        </option>
                      ))}
                  </optgroup>
                )}
                {assets.some((a) => a.source !== 'library') && (
                  <optgroup label="Mídias desta sessão">
                    {assets
                      .filter((a) => a.source !== 'library')
                      .map((asset) => (
                        <option key={asset.id} value={asset.id}>
                          {asset.kind === 'video' ? 'Vídeo: ' : 'Foto: '}
                          {asset.name}
                        </option>
                      ))}
                  </optgroup>
                )}
              </select>
            </div>

            {linkedAsset && (
              <div>
                <div className="flex items-center justify-between text-[11px] text-text-secondary mb-1">
                  <label htmlFor="scene-overlay-range">Escurecimento de Contraste</label>
                  <span className="font-mono tabular-nums">
                    {Math.round(scene.overlayOpacity * 100)}%
                  </span>
                </div>
                <input
                  id="scene-overlay-range"
                  type="range"
                  min={0.15}
                  max={0.85}
                  step={0.05}
                  value={scene.overlayOpacity}
                  onChange={(e) =>
                    onUpdateScene(selectedSceneIndex, {
                      overlayOpacity: Number(e.target.value),
                    })
                  }
                  className="w-full accent-accent cursor-pointer h-1.5"
                />

                {/* Focal Point & Zoom */}
                <div className="grid grid-cols-3 gap-2 pt-2">
                  <div>
                    <div className="flex items-center justify-between text-[10px] text-text-muted">
                      <span>Foco X</span>
                      <span className="font-mono tabular-nums">{scene.mediaFocusX ?? 50}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={scene.mediaFocusX ?? 50}
                      onChange={(e) =>
                        onUpdateScene(selectedSceneIndex, {
                          mediaFocusX: Number(e.target.value),
                        })
                      }
                      className="w-full accent-accent cursor-pointer h-1"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[10px] text-text-muted">
                      <span>Foco Y</span>
                      <span className="font-mono tabular-nums">{scene.mediaFocusY ?? 50}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={scene.mediaFocusY ?? 50}
                      onChange={(e) =>
                        onUpdateScene(selectedSceneIndex, {
                          mediaFocusY: Number(e.target.value),
                        })
                      }
                      className="w-full accent-accent cursor-pointer h-1"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[10px] text-text-muted">
                      <span>Zoom</span>
                      <span className="font-mono tabular-nums">
                        {(scene.mediaZoom ?? 1).toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={1.6}
                      step={0.05}
                      value={scene.mediaZoom ?? 1}
                      onChange={(e) =>
                        onUpdateScene(selectedSceneIndex, {
                          mediaZoom: Number(e.target.value),
                        })
                      }
                      className="w-full accent-accent cursor-pointer h-1"
                    />
                  </div>
                </div>
              </div>
            )}

            {linkedAsset?.kind === 'video' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="video-trim-start"
                    className="block text-[11px] font-semibold text-text-secondary mb-1"
                  >
                    Início do Recorte (s)
                  </label>
                  <input
                    id="video-trim-start"
                    type="number"
                    min={0}
                    max={Math.max(0, (linkedAsset.durationSec || 15) - 0.5)}
                    step={0.5}
                    value={scene.mediaTrimStartSec ?? 0}
                    onChange={(e) =>
                      onUpdateScene(selectedSceneIndex, {
                        mediaTrimStartSec: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="video-trim-end"
                    className="block text-[11px] font-semibold text-text-secondary mb-1"
                  >
                    Fim do Recorte (s)
                  </label>
                  <input
                    id="video-trim-end"
                    type="number"
                    min={0.5}
                    max={linkedAsset.durationSec || 60}
                    step={0.5}
                    value={
                      scene.mediaTrimEndSec ??
                      Math.min(linkedAsset.durationSec || 10, scene.durationSec)
                    }
                    onChange={(e) =>
                      onUpdateScene(selectedSceneIndex, {
                        mediaTrimEndSec: Math.max(0.5, Number(e.target.value) || 3),
                      })
                    }
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CAPTION, BRAND KIT & CFO COMPLIANCE */}
      {inspectorTab === 'caption' && (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="studio-ig-caption"
                className="text-xs font-semibold text-text-primary"
              >
                Legenda para o Instagram
              </label>
              <button
                type="button"
                onClick={handleCopyInstagramCaption}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-[11px] font-semibold text-text-primary cursor-pointer"
              >
                {copiedCaption ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    Copiada
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-accent" />
                    Copiar
                  </>
                )}
              </button>
            </div>
            <textarea
              id="studio-ig-caption"
              rows={5}
              value={project.instagramCaption}
              onChange={(e) =>
                onUpdateProjectMeta({ instagramCaption: e.target.value })
              }
              className={`${inputClass} resize-y leading-relaxed`}
              placeholder="Escreva ou gere a legenda do post..."
            />

            <div>
              <label
                htmlFor="studio-hashtags"
                className="block text-[11px] font-semibold text-text-secondary mb-1"
              >
                Hashtags (separadas por espaço)
              </label>
              <input
                id="studio-hashtags"
                type="text"
                value={project.hashtags.join(' ')}
                onChange={(e) =>
                  onUpdateProjectMeta({
                    hashtags: e.target.value
                      .split(/\s+/)
                      .map((h) => h.trim())
                      .filter(Boolean)
                      .map((h) => (h.startsWith('#') ? h : `#${h}`)),
                  })
                }
                className={inputClass}
              />
            </div>

            {/* Trackable WhatsApp Link for Closed-Loop Funnel */}
            <div className="p-3 rounded-lg bg-bg border border-border-subtle space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-text-primary flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-accent" strokeWidth={1.5} />
                  Link rastreável para Bio / Story
                </span>
                <button
                  type="button"
                  onClick={handleCopyTrackLink}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface border border-border-subtle text-[11px] text-text-primary hover:border-accent cursor-pointer"
                >
                  {copiedTrackLink ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 text-accent" />
                      Copiar link
                    </>
                  )}
                </button>
              </div>
              <p className="text-[10px] text-text-muted leading-snug">
                Quando um paciente chama por este link, o funil identifica automaticamente que ele veio deste post.
              </p>
            </div>
          </div>

          {/* Brand Kit Controls */}
          <div className="space-y-2.5 pt-3 border-t border-border-subtle">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-text-primary">
                Identidade da Clínica (Brand Kit)
              </h4>
              <span className="text-[11px] text-text-muted truncate max-w-[140px]">
                {clinicProfile.clinicName}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs text-text-primary">
              <label className="flex items-center gap-2 p-2 rounded-lg bg-bg border border-border-subtle cursor-pointer">
                <input
                  type="checkbox"
                  checked={project.brandOverlay.showLogo}
                  onChange={(e) =>
                    onUpdateBrandOverlay({ showLogo: e.target.checked })
                  }
                  className="accent-accent"
                />
                <span>Logo</span>
              </label>
              <label className="flex items-center gap-2 p-2 rounded-lg bg-bg border border-border-subtle cursor-pointer">
                <input
                  type="checkbox"
                  checked={project.brandOverlay.showClinicName}
                  onChange={(e) =>
                    onUpdateBrandOverlay({ showClinicName: e.target.checked })
                  }
                  className="accent-accent"
                />
                <span>Nome</span>
              </label>
              <label className="flex items-center gap-2 p-2 rounded-lg bg-bg border border-border-subtle cursor-pointer">
                <input
                  type="checkbox"
                  checked={project.brandOverlay.showCro}
                  onChange={(e) =>
                    onUpdateBrandOverlay({ showCro: e.target.checked })
                  }
                  className="accent-accent"
                />
                <span>Exibir CRO</span>
              </label>
              <label className="flex items-center gap-2 p-2 rounded-lg bg-bg border border-border-subtle cursor-pointer">
                <input
                  type="checkbox"
                  checked={project.brandOverlay.showPhone}
                  onChange={(e) =>
                    onUpdateBrandOverlay({ showPhone: e.target.checked })
                  }
                  className="accent-accent"
                />
                <span>Telefone</span>
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-text-secondary">Posição na arte</span>
              <div className="inline-flex p-0.5 rounded-lg bg-bg border border-border-subtle">
                <button
                  type="button"
                  onClick={() => onUpdateBrandOverlay({ position: 'top' })}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    project.brandOverlay.position === 'top'
                      ? 'bg-surface text-text-primary shadow-xs'
                      : 'text-text-secondary'
                  }`}
                >
                  Topo
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateBrandOverlay({ position: 'bottom' })}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    project.brandOverlay.position === 'bottom'
                      ? 'bg-surface text-text-primary shadow-xs'
                      : 'text-text-secondary'
                  }`}
                >
                  Rodapé
                </button>
              </div>
            </div>
          </div>

          {/* CFO Ethical Compliance Audit */}
          <div className="space-y-2 pt-3 border-t border-border-subtle">
            <h4 className="text-xs font-semibold text-text-primary">
              Revisão Ética (CFO-118/2012)
            </h4>

            {complianceIssues.length === 0 ? (
              <div className="p-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-xs flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Conteúdo em conformidade</p>
                  <p className="text-[11px] opacity-90 mt-0.5">
                    Nenhum termo restrito detectado nas cenas ou na legenda, e o CRO está configurado.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2 max-h-[210px] overflow-y-auto pr-0.5">
                {complianceIssues.map((issue, idx) => (
                  <div
                    key={`${issue.source}-${idx}`}
                    className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                      issue.severity === 'warning'
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                        : 'border-sky-500/25 bg-sky-500/10 text-sky-900 dark:text-sky-200'
                    }`}
                  >
                    {issue.severity === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-semibold">
                        {issue.source} · {issue.rule}
                      </p>
                      <p className="text-[11px] opacity-90 leading-relaxed">
                        {issue.suggestion}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SAVED PROJECTS */}
      {inspectorTab === 'projects' && (
        <div className="space-y-3">
          <div className="space-y-2">
            <label
              htmlFor="studio-project-title"
              className="block text-[11px] font-semibold text-text-secondary"
            >
              Nome do Projeto Atual
            </label>
            <input
              id="studio-project-title"
              type="text"
              maxLength={90}
              value={project.title}
              onChange={(e) => onUpdateProjectMeta({ title: e.target.value })}
              className={inputClass}
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onSaveCurrentProject}
                disabled={isSavingProject}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {isSavingProject ? 'Salvando...' : 'Salvar rascunho'}
              </button>
              <button
                type="button"
                onClick={onCreateNewProject}
                className="px-3 py-2 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-semibold text-text-primary transition-colors cursor-pointer"
              >
                Novo
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-border-subtle space-y-2">
            <p className="text-xs font-semibold text-text-primary">
              Rascunhos Salvos ({savedProjects.length})
            </p>
            {savedProjects.length === 0 ? (
              <p className="text-xs text-text-secondary py-4 text-center bg-bg rounded-xl border border-border-subtle">
                Nenhum rascunho salvo ainda. Clique em "Salvar rascunho" para guardar este projeto na nuvem.
              </p>
            ) : (
              <div className="space-y-2 max-h-[320px] overflow-y-auto pr-0.5">
                {savedProjects.map((saved) => {
                  const isCurrent = saved.id === project.id;
                  return (
                    <div
                      key={saved.id}
                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                        isCurrent
                          ? 'border-accent bg-accent/5'
                          : 'border-border-subtle bg-bg'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onLoadProject(saved)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <p className="text-xs font-semibold text-text-primary truncate">
                          {saved.title}
                        </p>
                        <p className="text-[11px] text-text-muted tabular-nums mt-0.5">
                          {saved.format.toUpperCase()} · {saved.scenes.length}{' '}
                          {saved.scenes.length === 1 ? 'cena' : 'cenas'}
                          {saved.scheduledDate
                            ? ` · ${formatShortDateBr(saved.scheduledDate)}${
                                saved.scheduledTime ? ` ${saved.scheduledTime}` : ''
                              }${saved.publishStatus === 'published' ? ' (Publicado)' : ''}`
                            : ''}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedProject(saved.id)}
                        aria-label={`Excluir projeto ${saved.title}`}
                        className="p-1.5 rounded-lg text-text-muted hover:text-red-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
