import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  Image as ImageIcon,
  Layers,
  Loader2,
  Palette,
  Save,
  Trash2,
  Type,
  Upload,
  Wand2,
} from 'lucide-react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioBrandSurfaceStyle,
  StudioFontPairingId,
} from '../../../types/marketingStudio';
import {
  computeContrastTextColor,
  sanitizeHexColor,
  STUDIO_BODY_FONT_OPTIONS,
  STUDIO_BRAND_PALETTE_PRESETS,
  STUDIO_FONT_PAIRINGS,
  STUDIO_HEADING_FONT_OPTIONS,
  STUDIO_SURFACE_STYLES,
} from '../../../utils/marketingStudioUtils';
import {
  compressClinicMediaImageFile,
  compressLogoImageFile,
  extractBrandSystemWithAI,
} from '../../../services/marketingStudioAiService';

interface StudioBrandKitViewProps {
  brandKit: StudioBrandKit;
  clinicProfile: Pick<
    ClinicProfile,
    'clinicName' | 'dentistName' | 'cro' | 'specialty' | 'phone' | 'logoUrl'
  >;
  isSaving: boolean;
  onSaveBrandKit: (next: StudioBrandKit, applyToCurrent?: boolean) => Promise<void>;
  onApplyToCurrentAndEdit: (next: StudioBrandKit) => Promise<void>;
}

const COLOR_FIELDS: {
  key: 'primary' | 'background' | 'secondary' | 'text';
  label: string;
}[] = [
  { key: 'primary', label: 'Cor Principal (Destaque)' },
  { key: 'background', label: 'Fundo Principal' },
  { key: 'secondary', label: 'Fundo Secundário' },
  { key: 'text', label: 'Cor do Texto' },
];

export const StudioBrandKitView: React.FC<StudioBrandKitViewProps> = ({
  brandKit,
  clinicProfile,
  isSaving,
  onSaveBrandKit,
  onApplyToCurrentAndEdit,
}) => {
  const [draft, setDraft] = useState<StudioBrandKit>(brandKit);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [extractingBrand, setExtractingBrand] = useState(false);
  const [extractNotes, setExtractNotes] = useState('');
  const [extractError, setExtractError] = useState<string | null>(null);
  const [refScreenshots, setRefScreenshots] = useState<string[]>([]);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const refShotsInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(brandKit);
  }, [brandKit]);

  const effectiveLogoUrl = draft.useClinicLogo
    ? clinicProfile.logoUrl || draft.customLogoDataUrl
    : draft.customLogoDataUrl || clinicProfile.logoUrl;

  const accentTextColor = computeContrastTextColor(draft.palette.primary);

  const handleAddReferenceScreenshots = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 3);
    if (files.length === 0) return;
    setExtractError(null);
    try {
      const next: string[] = [];
      for (const f of files) {
        const compressed = await compressClinicMediaImageFile(f);
        next.push(compressed.dataUrl);
      }
      setRefScreenshots((prev) => [...prev, ...next].slice(0, 3));
    } catch (err: any) {
      setExtractError(err?.message || 'Erro ao ler imagem de referência.');
    }
    e.target.value = '';
  };

  const handleExtractBrandSystem = async () => {
    setExtractingBrand(true);
    setExtractError(null);
    try {
      const extracted = await extractBrandSystemWithAI({
        clinicProfile,
        logoDataUrl: effectiveLogoUrl?.startsWith('data:image/') ? effectiveLogoUrl : null,
        screenshotDataUrls: refScreenshots,
        notes: extractNotes,
      });
      setDraft((prev) => ({
        ...prev,
        ...extracted,
        palette: extracted.palette || prev.palette,
      }));
    } catch (err: any) {
      setExtractError(err?.message || 'Não foi possível extrair a identidade agora.');
    } finally {
      setExtractingBrand(false);
    }
  };

  const handleColorChange = (
    key: 'primary' | 'background' | 'secondary' | 'text',
    value: string
  ) => {
    setDraft((prev) => ({
      ...prev,
      palette: {
        ...prev.palette,
        [key]: value,
      },
    }));
  };

  const handleColorBlur = (
    key: 'primary' | 'background' | 'secondary' | 'text'
  ) => {
    setDraft((prev) => ({
      ...prev,
      palette: {
        ...prev.palette,
        [key]: sanitizeHexColor(prev.palette[key], brandKit.palette[key]),
      },
    }));
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    setLogoError(null);
    try {
      const compressed = await compressLogoImageFile(file);
      setDraft((prev) => ({
        ...prev,
        customLogoDataUrl: compressed,
        useClinicLogo: false,
      }));
    } catch (err: any) {
      setLogoError(err?.message || 'Não foi possível carregar o logotipo.');
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveBrandKit(draft, true);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  const headingFontStyle =
    draft.headingFont === 'editorial-serif'
      ? { fontFamily: '"Source Serif 4", Georgia, serif', fontWeight: 600 }
      : draft.headingFont === 'bold-condensed'
        ? {
            fontFamily: '"Outfit", sans-serif',
            fontWeight: 800,
            letterSpacing: '-0.02em',
          }
        : { fontFamily: '"Outfit", sans-serif', fontWeight: 700 };

  const bodyFontFamily =
    draft.bodyFont === 'serif'
      ? '"Source Serif 4", Georgia, serif'
      : draft.bodyFont === 'outfit'
        ? '"Outfit", sans-serif'
        : '"Inter", sans-serif';

  const clinicInitials = (clinicProfile.clinicName || 'CL')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <form
      onSubmit={handleSave}
      className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
    >
      {/* Left Column: Persistent Brand Kit Configuration */}
      <div className="xl:col-span-7 space-y-5">
        {/* Auto-apply & Save Bar */}
        <div className="bg-surface border border-border-subtle rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, enabled: e.target.checked }))
              }
              className="accent-accent mt-0.5"
            />
            <div>
              <p className="text-xs font-semibold text-text-primary">
                Aplicar identidade visual automaticamente nos novos posts da IA
              </p>
              <p className="text-[11px] text-text-secondary mt-0.5">
                Paleta, tipografia e logotipo ficam salvos na nuvem da clínica e são aplicados em cada novo template ou roteiro.
              </p>
            </div>
          </label>

          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Salvando...
              </>
            ) : savedNotice ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Identidade salva
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                Salvar Identidade
              </>
            )}
          </button>
        </div>

        {/* 0. Auto-Extract Living Brand System */}
        <section className="bg-surface border border-border-subtle rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-medium text-text-primary flex items-center gap-1.5">
                <Wand2 className="w-4 h-4 text-accent" strokeWidth={1.5} />
                Extrair identidade visual automática
              </h3>
              <p className="text-xs text-text-secondary mt-0.5">
                Analise o logotipo da clínica e até 3 prints de referência para montar paleta, tipografia e estilo fotográfico
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => refShotsInputRef.current?.click()}
                className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                Prints ({refScreenshots.length}/3)
              </button>
              <button
                type="button"
                disabled={extractingBrand}
                onClick={handleExtractBrandSystem}
                className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
              >
                {extractingBrand ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                    Analisando...
                  </>
                ) : (
                  'Gerar Brand System'
                )}
              </button>
            </div>
          </div>

          <input
            ref={refShotsInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            onChange={handleAddReferenceScreenshots}
            className="hidden"
          />

          <input
            type="text"
            value={extractNotes}
            onChange={(e) => setExtractNotes(e.target.value)}
            placeholder="Opcional: descreva o posicionamento desejado (ex: estética editorial acolhedora, clínica boutique clara)"
            className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
          />

          {refScreenshots.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              {refScreenshots.map((src, idx) => (
                <div key={idx} className="relative w-14 h-14 rounded-lg overflow-hidden border border-border-subtle">
                  <img src={src} alt={`Referência ${idx + 1}`} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setRefScreenshots((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white text-[10px] flex items-center justify-center cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          {extractError && (
            <p className="text-xs text-red-600 dark:text-red-400">{extractError}</p>
          )}
        </section>

        {/* 1. Color Palette */}
        <section className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-text-primary flex items-center gap-1.5">
              <Palette className="w-4 h-4 text-accent" />
              Paleta de Cores da Clínica
            </h3>
            <label className="inline-flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={draft.palette.isDark}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    palette: { ...prev.palette, isDark: e.target.checked },
                  }))
                }
                className="accent-accent"
              />
              Fundo escuro
            </label>
          </div>

          {/* Curated quick presets */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {STUDIO_BRAND_PALETTE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    palette: { ...preset.palette },
                  }))
                }
                className="p-2 rounded-xl border border-border-subtle bg-bg hover:bg-surface-raised text-left transition-colors cursor-pointer space-y-1.5"
              >
                <div className="flex items-center gap-1">
                  <span
                    className="h-4 flex-1 rounded-sm border border-black/10"
                    style={{ backgroundColor: preset.palette.background }}
                  />
                  <span
                    className="h-4 w-4 rounded-sm border border-black/10"
                    style={{ backgroundColor: preset.palette.primary }}
                  />
                  <span
                    className="h-4 w-4 rounded-sm border border-black/10"
                    style={{ backgroundColor: preset.palette.text }}
                  />
                </div>
                <p className="text-[11px] font-semibold text-text-primary truncate">
                  {preset.label}
                </p>
              </button>
            ))}
          </div>

          {/* 4 Color Pickers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {COLOR_FIELDS.map((field) => {
              const safeVal = sanitizeHexColor(
                draft.palette[field.key],
                brandKit.palette[field.key]
              );
              return (
                <div
                  key={field.key}
                  className="p-2.5 rounded-xl border border-border-subtle bg-bg flex items-center gap-2.5"
                >
                  <input
                    type="color"
                    aria-label={field.label}
                    value={safeVal}
                    onChange={(e) => handleColorChange(field.key, e.target.value.toUpperCase())}
                    className="w-9 h-9 rounded-lg border border-border-subtle cursor-pointer bg-transparent shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor={`brand-color-${field.key}`}
                      className="block text-[11px] font-semibold text-text-secondary"
                    >
                      {field.label}
                    </label>
                    <input
                      id={`brand-color-${field.key}`}
                      type="text"
                      maxLength={7}
                      value={draft.palette[field.key]}
                      onChange={(e) => handleColorChange(field.key, e.target.value)}
                      onBlur={() => handleColorBlur(field.key)}
                      className="w-full mt-0.5 bg-transparent text-xs font-mono text-text-primary focus:outline-none uppercase"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 2. Typography */}
        <section className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-4">
          <h3 className="text-sm font-semibold text-text-primary flex items-center gap-1.5">
            <Type className="w-4 h-4 text-accent" />
            Tipografia Oficial
          </h3>

          <div className="space-y-2">
            <span className="block text-[11px] font-semibold text-text-secondary">
              Fonte dos Títulos
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {STUDIO_HEADING_FONT_OPTIONS.map((opt) => {
                const active = draft.headingFont === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, headingFont: opt.id }))
                    }
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer space-y-1 ${
                      active
                        ? 'border-accent bg-accent/10'
                        : 'border-border-subtle bg-bg hover:bg-surface-raised'
                    }`}
                  >
                    <p className={`text-sm text-text-primary ${opt.sampleClass}`}>
                      Sorriso Clínico
                    </p>
                    <p className="text-xs font-semibold text-text-primary">
                      {opt.label}
                    </p>
                    <p className="text-[11px] text-text-muted leading-snug">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-border-subtle">
            <span className="block text-[11px] font-semibold text-text-secondary">
              Fonte dos Textos e Legendas
            </span>
            <div className="flex flex-wrap gap-2">
              {STUDIO_BODY_FONT_OPTIONS.map((opt) => {
                const active = draft.bodyFont === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, bodyFont: opt.id }))
                    }
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'border-accent bg-accent text-white'
                        : 'border-border-subtle bg-bg text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Curated Font Pairings */}
          <div className="space-y-2 pt-3 border-t border-border-subtle">
            <span className="block text-[11px] font-medium text-text-secondary">
              Dupla tipográfica curada (Google Fonts)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {STUDIO_FONT_PAIRINGS.map((pair) => {
                const active = draft.fontPairing === pair.id;
                return (
                  <button
                    key={pair.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        fontPairing: pair.id as StudioFontPairingId,
                        headingFont: pair.headingFont,
                        bodyFont: pair.bodyFont,
                      }))
                    }
                    className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-accent bg-accent/10'
                        : 'border-border-subtle bg-bg hover:bg-surface-raised'
                    }`}
                  >
                    <p className="text-xs font-medium text-text-primary">{pair.label}</p>
                    <p className="text-[11px] text-text-muted mt-0.5">{pair.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Component Surface Style */}
          <div className="space-y-2 pt-3 border-t border-border-subtle">
            <span className="block text-[11px] font-medium text-text-secondary flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
              Acabamento de cartões e superfícies
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {STUDIO_SURFACE_STYLES.map((surf) => {
                const active = (draft.surfaceStyle || 'editorial-clean') === surf.id;
                return (
                  <button
                    key={surf.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        surfaceStyle: surf.id as StudioBrandSurfaceStyle,
                      }))
                    }
                    className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-accent bg-accent/10'
                        : 'border-border-subtle bg-bg hover:bg-surface-raised'
                    }`}
                  >
                    <p className="text-xs font-medium text-text-primary">{surf.label}</p>
                    <p className="text-[11px] text-text-muted leading-snug mt-0.5">
                      {surf.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. Logos & Brand Voice */}
        <section className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-text-primary flex items-center gap-1.5">
              <ImageIcon className="w-4 h-4 text-accent" />
              Logotipo da Clínica
            </h3>
            <div className="inline-flex p-0.5 rounded-lg bg-bg border border-border-subtle">
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({ ...prev, logoPosition: 'top' }))
                }
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                  draft.logoPosition === 'top'
                    ? 'bg-surface text-text-primary shadow-xs'
                    : 'text-text-secondary'
                }`}
              >
                Topo
              </button>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({ ...prev, logoPosition: 'bottom' }))
                }
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                  draft.logoPosition === 'bottom'
                    ? 'bg-surface text-text-primary shadow-xs'
                    : 'text-text-secondary'
                }`}
              >
                Rodapé
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Clinic Profile Default Logo Card */}
            <div
              className={`p-3 rounded-xl border space-y-2 ${
                draft.useClinicLogo
                  ? 'border-accent bg-accent/5'
                  : 'border-border-subtle bg-bg'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-accent" />
                  Logo do Perfil da Clínica
                </span>
                <input
                  type="radio"
                  name="studio-logo-source"
                  checked={draft.useClinicLogo}
                  onChange={() =>
                    setDraft((prev) => ({ ...prev, useClinicLogo: true }))
                  }
                  aria-label="Usar logo do Perfil da Clínica"
                  className="accent-accent cursor-pointer"
                />
              </div>

              <div className="h-16 rounded-lg border border-border-subtle bg-surface flex items-center justify-center p-2">
                {clinicProfile.logoUrl ? (
                  <img
                    src={clinicProfile.logoUrl}
                    alt={clinicProfile.clinicName}
                    referrerPolicy="no-referrer"
                    className="max-h-12 max-w-full object-contain"
                  />
                ) : (
                  <p className="text-[11px] text-text-muted text-center">
                    Nenhum logo cadastrado no Perfil da Clínica ainda.
                  </p>
                )}
              </div>
              <p className="text-[11px] text-text-muted leading-snug">
                Sincronizado automaticamente com o logotipo salvo no Perfil da Clínica.
              </p>
            </div>

            {/* Optional Studio-Specific Logo Variant */}
            <div
              className={`p-3 rounded-xl border space-y-2 ${
                !draft.useClinicLogo && draft.customLogoDataUrl
                  ? 'border-accent bg-accent/5'
                  : 'border-border-subtle bg-bg'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-text-primary">
                  Logo Alternativo (Estúdio)
                </span>
                {draft.customLogoDataUrl && (
                  <input
                    type="radio"
                    name="studio-logo-source"
                    checked={!draft.useClinicLogo}
                    onChange={() =>
                      setDraft((prev) => ({ ...prev, useClinicLogo: false }))
                    }
                    aria-label="Usar logo alternativo do Estúdio"
                    className="accent-accent cursor-pointer"
                  />
                )}
              </div>

              <div className="h-16 rounded-lg border border-border-subtle bg-surface flex items-center justify-center p-2">
                {draft.customLogoDataUrl ? (
                  <img
                    src={draft.customLogoDataUrl}
                    alt="Logo alternativo do Estúdio"
                    referrerPolicy="no-referrer"
                    className="max-h-12 max-w-full object-contain"
                  />
                ) : (
                  <p className="text-[11px] text-text-muted text-center">
                    Ideal para versão clara/monocromática do logo
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={uploadingLogo}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface hover:bg-surface-raised border border-border-subtle text-[11px] font-semibold text-text-primary whitespace-nowrap cursor-pointer"
                >
                  {uploadingLogo ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Upload className="w-3 h-3 text-accent" />
                  )}
                  {draft.customLogoDataUrl ? 'Trocar logo' : 'Enviar PNG/JPG'}
                </button>
                {draft.customLogoDataUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        customLogoDataUrl: null,
                        useClinicLogo: true,
                      }))
                    }
                    aria-label="Remover logo alternativo"
                    className="p-1.5 rounded-lg text-text-muted hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleLogoFileChange}
                className="hidden"
                aria-label="Enviar logotipo alternativo para o Estúdio"
              />
            </div>
          </div>

          {logoError && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 flex items-center gap-2"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{logoError}</span>
            </div>
          )}

          {/* Brand visual notes & Photo direction + Verbal Identity */}
          <div className="pt-3 border-t border-border-subtle space-y-3">
            <div>
              <label
                htmlFor="brand-voice-notes"
                className="block text-[11px] font-medium text-text-secondary mb-1"
              >
                Diretrizes visuais para a IA (opcional)
              </label>
              <input
                id="brand-voice-notes"
                type="text"
                maxLength={200}
                value={draft.brandVoiceNotes}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, brandVoiceNotes: e.target.value }))
                }
                placeholder="Ex: Visual minimalista, linguagem acolhedora, foco em prevenção e naturalidade"
                className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="brand-photo-direction"
                className="block text-[11px] font-medium text-text-secondary mb-1"
              >
                Direção fotográfica fixa (aplicada em imagens IA)
              </label>
              <input
                id="brand-photo-direction"
                type="text"
                maxLength={260}
                value={draft.photoDirection || ''}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, photoDirection: e.target.value }))
                }
                placeholder="Ex: Luz natural suave de consultório, lente 50mm, tons bege e madeira, fotografia realista sem exagero"
                className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-border-subtle">
              <div>
                <label
                  htmlFor="verbal-ig"
                  className="block text-[11px] font-medium text-text-secondary mb-1"
                >
                  Instagram oficial (@)
                </label>
                <input
                  id="verbal-ig"
                  type="text"
                  maxLength={60}
                  value={draft.verbalIdentity?.instagramHandle || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      verbalIdentity: { ...prev.verbalIdentity, instagramHandle: e.target.value },
                    }))
                  }
                  placeholder="@clinica.exemplo"
                  className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="verbal-city"
                  className="block text-[11px] font-medium text-text-secondary mb-1"
                >
                  Bairro / Cidade
                </label>
                <input
                  id="verbal-city"
                  type="text"
                  maxLength={80}
                  value={draft.verbalIdentity?.neighborhoodCity || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      verbalIdentity: { ...prev.verbalIdentity, neighborhoodCity: e.target.value },
                    }))
                  }
                  placeholder="Jardins · São Paulo"
                  className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="verbal-diffs"
                  className="block text-[11px] font-medium text-text-secondary mb-1"
                >
                  Diferenciais da clínica (usados no Estúdio, Campanhas e Atendente IA)
                </label>
                <input
                  id="verbal-diffs"
                  type="text"
                  maxLength={220}
                  value={draft.verbalIdentity?.differentials || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      verbalIdentity: { ...prev.verbalIdentity, differentials: e.target.value },
                    }))
                  }
                  placeholder="Ex: Escaneamento digital 3D, atendimento com hora marcada e acolhimento humanizado"
                  className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="verbal-signature"
                  className="block text-[11px] font-medium text-text-secondary mb-1"
                >
                  Assinatura padrão de rodapé / legenda
                </label>
                <input
                  id="verbal-signature"
                  type="text"
                  maxLength={140}
                  value={draft.verbalIdentity?.signature || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      verbalIdentity: { ...prev.verbalIdentity, signature: e.target.value },
                    }))
                  }
                  placeholder="Ex: Odontologia preventiva com transparência"
                  className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="verbal-avoid"
                  className="block text-[11px] font-medium text-text-secondary mb-1"
                >
                  Palavras a evitar pela IA
                </label>
                <input
                  id="verbal-avoid"
                  type="text"
                  maxLength={180}
                  value={draft.verbalIdentity?.avoidWords || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      verbalIdentity: { ...prev.verbalIdentity, avoidWords: e.target.value },
                    }))
                  }
                  placeholder="Ex: barato, imperdível, promoção, sorriso hollywood"
                  className="w-full rounded-lg border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                />
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Right Column: Live Visual Identity Preview */}
      <aside className="xl:col-span-5 xl:sticky xl:top-6 space-y-3">
        <div className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-text-primary">
              Prévia da Identidade da Clínica
            </h3>
            <span className="text-[11px] text-text-muted">Post 4:5</span>
          </div>

          {/* Live Brand Preview Canvas Card */}
          <div
            className="w-full aspect-[4/5] rounded-2xl p-6 flex flex-col justify-between border border-black/10 relative overflow-hidden"
            style={{
              background: `linear-gradient(155deg, ${sanitizeHexColor(
                draft.palette.background,
                '#F7F3EC'
              )} 0%, ${sanitizeHexColor(draft.palette.secondary, '#ECE4D8')} 100%)`,
              color: sanitizeHexColor(draft.palette.text, '#1C1917'),
            }}
          >
            {/* Optional Top Brand Header */}
            {draft.logoPosition === 'top' ? (
              <div className="flex items-center gap-2.5">
                {effectiveLogoUrl ? (
                  <img
                    src={effectiveLogoUrl}
                    alt={clinicProfile.clinicName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-lg object-contain bg-white/80 p-1"
                  />
                ) : (
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
                    style={{
                      backgroundColor: sanitizeHexColor(draft.palette.primary, '#9A4A17'),
                      color: accentTextColor,
                    }}
                  >
                    {clinicInitials}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{clinicProfile.clinicName}</p>
                  {clinicProfile.cro && (
                    <p className="text-[10px] opacity-75 truncate">{clinicProfile.cro}</p>
                  )}
                </div>
              </div>
            ) : (
              <div />
            )}

            {/* Central Editorial Sample */}
            <div className="space-y-3 my-auto py-4">
              <p
                className="text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: sanitizeHexColor(draft.palette.primary, '#9A4A17') }}
              >
                Saúde Bucal · 01 / 04
              </p>

              <h4
                className="text-2xl leading-tight"
                style={headingFontStyle}
              >
                Cuidado preventivo que protege seu sorriso
              </h4>

              <div
                className="w-12 h-1 rounded-full"
                style={{
                  backgroundColor: sanitizeHexColor(draft.palette.primary, '#9A4A17'),
                }}
              />

              <p
                className="text-xs leading-relaxed opacity-85"
                style={{ fontFamily: bodyFontFamily }}
              >
                Avaliações periódicas mantêm a gengiva saudável e evitam tratamentos complexos no futuro.
              </p>

              <div className="pt-2">
                <span
                  className="inline-flex items-center px-3.5 py-2 rounded-xl text-[11px] font-bold"
                  style={{
                    backgroundColor: sanitizeHexColor(draft.palette.primary, '#9A4A17'),
                    color: accentTextColor,
                  }}
                >
                  Agendar avaliação clínica
                </span>
              </div>
            </div>

            {/* Bottom Brand Footer */}
            {draft.logoPosition === 'bottom' ? (
              <div className="flex items-center gap-2.5 pt-3 border-t border-current/15">
                {effectiveLogoUrl ? (
                  <img
                    src={effectiveLogoUrl}
                    alt={clinicProfile.clinicName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-lg object-contain bg-white/80 p-1"
                  />
                ) : (
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
                    style={{
                      backgroundColor: sanitizeHexColor(draft.palette.primary, '#9A4A17'),
                      color: accentTextColor,
                    }}
                  >
                    {clinicInitials}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{clinicProfile.clinicName}</p>
                  <p className="text-[10px] opacity-75 truncate">
                    {[clinicProfile.cro, clinicProfile.phone].filter(Boolean).join(' · ') ||
                      clinicProfile.specialty}
                  </p>
                </div>
              </div>
            ) : (
              <div />
            )}
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => onApplyToCurrentAndEdit(draft)}
            className="w-full h-9 inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Check className="w-3.5 h-3.5 text-accent" strokeWidth={1.5} />
            Salvar e aplicar ao projeto aberto
          </button>
        </div>
      </aside>
    </form>
  );
};
