import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Loader2,
  Palette,
  Save,
  SlidersHorizontal,
  Trash2,
  Type,
  Upload,
  Wand2,
} from 'lucide-react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioBrandSurfaceStyle,
  StudioCustomFont,
} from '../../../types/marketingStudio';
import {
  computeContrastTextColor,
  sanitizeHexColor,
  STUDIO_BRAND_PALETTE_PRESETS,
  STUDIO_SURFACE_STYLES,
} from '../../../utils/marketingStudioUtils';
import {
  compressClinicMediaImageFile,
  compressLogoImageFile,
  extractBrandSystemWithAI,
} from '../../../services/marketingStudioAiService';
import { uploadFileToStudioBlob } from '../../../services/studioAiMediaService';
import {
  deriveFontFamilyFromFileName,
  ensureBrandKitFontsLoaded,
  inferCustomFontFormat,
  loadCustomFontFace,
  loadGoogleFontFamily,
  sanitizeFontFamilyName,
  STUDIO_GOOGLE_FONTS,
} from '../../../utils/studioFonts';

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
  { key: 'primary', label: 'Cor Principal' },
  { key: 'background', label: 'Fundo' },
  { key: 'secondary', label: 'Secundário' },
  { key: 'text', label: 'Texto' },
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

  // AI extraction collapsible
  const [showAiExtract, setShowAiExtract] = useState(false);
  const [extractingBrand, setExtractingBrand] = useState(false);
  const [extractNotes, setExtractNotes] = useState('');
  const [extractError, setExtractError] = useState<string | null>(null);
  const [refScreenshots, setRefScreenshots] = useState<string[]>([]);

  // Typography free-text Google Font & custom font upload
  const [customGoogleHeadingInput, setCustomGoogleHeadingInput] = useState(
    brandKit.headingFontFamily || ''
  );
  const [customGoogleBodyInput, setCustomGoogleBodyInput] = useState(
    brandKit.bodyFontFamily || ''
  );
  const [uploadingFont, setUploadingFont] = useState(false);
  const [fontError, setFontError] = useState<string | null>(null);
  const [fontLoadedTick, setFontLoadedTick] = useState(0);

  // Advanced options collapsed by default to keep UI clean
  const [showAdvanced, setShowAdvanced] = useState(false);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const refShotsInputRef = useRef<HTMLInputElement | null>(null);
  const fontInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(brandKit);
    setCustomGoogleHeadingInput(brandKit.headingFontFamily || '');
    setCustomGoogleBodyInput(brandKit.bodyFontFamily || '');
  }, [brandKit]);

  // Dynamically load active Google Fonts / custom uploaded fonts for live preview
  useEffect(() => {
    let active = true;
    void ensureBrandKitFontsLoaded(draft).then(() => {
      if (active) setFontLoadedTick((t) => t + 1);
    });
    return () => {
      active = false;
    };
  }, [draft.headingFontFamily, draft.bodyFontFamily, draft.customFonts]);

  const effectiveLogoUrl = draft.useClinicLogo
    ? clinicProfile.logoUrl || draft.customLogoDataUrl
    : draft.customLogoDataUrl || clinicProfile.logoUrl;

  const accentTextColor = computeContrastTextColor(draft.palette.primary);

  const customFonts = useMemo(() => draft.customFonts || [], [draft.customFonts]);

  const handleAddReferenceScreenshots = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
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
        logoDataUrl: effectiveLogoUrl?.startsWith('data:image/')
          ? effectiveLogoUrl
          : null,
        screenshotDataUrls: refScreenshots,
        notes: extractNotes,
      });
      setDraft((prev) => ({
        ...prev,
        ...extracted,
        palette: extracted.palette || prev.palette,
      }));
    } catch (err: any) {
      setExtractError(
        err?.message || 'Não foi possível extrair a identidade agora.'
      );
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

  const handleLogoFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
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

  const handleSelectFontFamily = async (
    target: 'heading' | 'body',
    family: string
  ) => {
    const clean = sanitizeFontFamilyName(family);
    const catalogHit = STUDIO_GOOGLE_FONTS.find(
      (f) => f.family.toLowerCase() === clean.toLowerCase()
    );
    const isCustom = customFonts.some(
      (cf) => cf.family.toLowerCase() === clean.toLowerCase()
    );
    if (clean && !isCustom) {
      await loadGoogleFontFamily(clean);
    }

    setDraft((prev) => {
      if (target === 'heading') {
        return {
          ...prev,
          headingFontFamily: clean || undefined,
          headingFont:
            catalogHit?.category === 'serif'
              ? 'editorial-serif'
              : catalogHit?.category === 'display'
                ? 'bold-condensed'
                : 'modern-sans',
        };
      }
      return {
        ...prev,
        bodyFontFamily: clean || undefined,
        bodyFont: catalogHit?.category === 'serif' ? 'serif' : 'inter',
      };
    });
    if (target === 'heading') setCustomGoogleHeadingInput(clean);
    else setCustomGoogleBodyInput(clean);
  };

  const handleCustomFontUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFontError(null);

    const extOk = /\.(ttf|otf|woff2?|TTF|OTF|WOFF2?)$/.test(file.name);
    if (!extOk) {
      setFontError('Envie um arquivo de fonte válido (.ttf, .otf, .woff2 ou .woff).');
      e.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFontError('Arquivo de fonte muito grande (máximo 5 MB).');
      e.target.value = '';
      return;
    }

    setUploadingFont(true);
    try {
      const family = deriveFontFamilyFromFileName(file.name);
      const format = inferCustomFontFormat(file.name);

      let url = '';
      const uploaded = await uploadFileToStudioBlob(file, file.name, 'fonts');
      if (uploaded.storage === 'blob' && uploaded.url.startsWith('https://')) {
        url = uploaded.url;
      } else if (file.size <= 350 * 1024) {
        url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Falha ao ler arquivo de fonte.'));
          reader.readAsDataURL(file);
        });
      } else {
        throw new Error(
          'Armazenamento na nuvem indisponível para fontes acima de 350 KB.'
        );
      }

      const newFont: StudioCustomFont = {
        id: `font-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        family,
        fileName: file.name,
        url,
        format,
        uploadedAt: new Date().toISOString(),
      };

      await loadCustomFontFace(newFont);

      setDraft((prev) => ({
        ...prev,
        customFonts: [
          ...(prev.customFonts || []).filter(
            (f) => f.family.toLowerCase() !== family.toLowerCase()
          ),
          newFont,
        ].slice(0, 8),
        headingFontFamily: family,
      }));
      setCustomGoogleHeadingInput(family);
      setFontLoadedTick((t) => t + 1);
    } catch (err: any) {
      setFontError(err?.message || 'Não foi possível enviar a fonte.');
    } finally {
      setUploadingFont(false);
      e.target.value = '';
    }
  };

  const handleRemoveCustomFont = (fontId: string) => {
    const removed = customFonts.find((f) => f.id === fontId);
    setDraft((prev) => ({
      ...prev,
      customFonts: (prev.customFonts || []).filter((f) => f.id !== fontId),
      headingFontFamily:
        removed && prev.headingFontFamily === removed.family
          ? undefined
          : prev.headingFontFamily,
      bodyFontFamily:
        removed && prev.bodyFontFamily === removed.family
          ? undefined
          : prev.bodyFontFamily,
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveBrandKit(draft, true);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  const fallbackHeadingStack =
    draft.headingFont === 'editorial-serif'
      ? '"Source Serif 4", Georgia, serif'
      : '"Outfit", sans-serif';
  const resolvedHeadingFontFamily = draft.headingFontFamily
    ? `"${draft.headingFontFamily}", ${fallbackHeadingStack}`
    : fallbackHeadingStack;

  const fallbackBodyStack =
    draft.bodyFont === 'serif'
      ? '"Source Serif 4", Georgia, serif'
      : draft.bodyFont === 'outfit'
        ? '"Outfit", sans-serif'
        : '"Inter", sans-serif';
  const resolvedBodyFontFamily = draft.bodyFontFamily
    ? `"${draft.bodyFontFamily}", ${fallbackBodyStack}`
    : fallbackBodyStack;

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
      {/* Left Column: 3 Essential Blocks + Optional Advanced */}
      <div className="xl:col-span-7 space-y-4">
        {/* Compact Enable & Save Header */}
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
                Aplicar identidade visual automaticamente nos posts da IA
              </p>
              <p className="text-[11px] text-text-secondary mt-0.5">
                Logo, cores e fontes ficam salvos na nuvem da clínica.
              </p>
            </div>
          </label>

          <button
            type="submit"
            disabled={isSaving}
            className="h-9 px-4 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : savedNotice ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            {savedNotice ? 'Salvo!' : 'Salvar identidade'}
          </button>
        </div>

        {/* BLOCK 1: Logo + Optional AI Extraction */}
        <div className="bg-surface border border-border-subtle rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-accent" />
              <h3 className="text-sm font-semibold text-text-primary">
                1. Logotipo da clínica
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowAiExtract((v) => !v)}
              className="text-xs font-medium text-accent hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              {showAiExtract ? 'Ocultar extração IA' : 'Extrair cores por IA'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="w-16 h-16 rounded-xl border border-border-subtle bg-bg flex items-center justify-center overflow-hidden shrink-0">
              {effectiveLogoUrl ? (
                <img
                  src={effectiveLogoUrl}
                  alt="Logotipo da clínica"
                  className="w-full h-full object-contain p-1.5"
                />
              ) : (
                <Building2 className="w-6 h-6 text-text-muted" />
              )}
            </div>

            <div className="flex-1 min-w-[200px] space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => logoInputRef.current?.click()}
                  className="h-8 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {uploadingLogo ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  {effectiveLogoUrl ? 'Trocar logo' : 'Enviar logo'}
                </button>

                {clinicProfile.logoUrl && !draft.useClinicLogo && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        useClinicLogo: true,
                        customLogoDataUrl: null,
                      }))
                    }
                    className="h-8 px-2.5 rounded-lg text-xs text-text-secondary hover:text-text-primary cursor-pointer"
                  >
                    Usar logo do cadastro
                  </button>
                )}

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
                    className="h-8 px-2 rounded-lg text-xs text-red-500 hover:bg-red-500/10 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}

                <div className="ml-auto flex items-center gap-1 bg-bg p-0.5 rounded-lg border border-border-subtle">
                  {(['top', 'bottom'] as const).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, logoPosition: pos }))
                      }
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                        draft.logoPosition === pos
                          ? 'bg-accent text-white'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {pos === 'top' ? 'Topo' : 'Rodapé'}
                    </button>
                  ))}
                </div>
              </div>

              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleLogoFileChange}
                className="hidden"
              />
              {logoError && (
                <p className="text-[11px] text-red-500 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {logoError}
                </p>
              )}
            </div>
          </div>

          {showAiExtract && (
            <div className="pt-3 border-t border-border-subtle space-y-3">
              <p className="text-xs text-text-secondary">
                Envie até 3 prints do Instagram ou manual da marca e a IA preenche paleta e tipografia automaticamente.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => refShotsInputRef.current?.click()}
                  className="h-8 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs text-text-primary inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Adicionar prints ({refScreenshots.length}/3)
                </button>
                <input
                  ref={refShotsInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  onChange={handleAddReferenceScreenshots}
                  className="hidden"
                />
                {refScreenshots.map((src, idx) => (
                  <div
                    key={idx}
                    className="relative w-10 h-10 rounded-lg overflow-hidden border border-border-subtle"
                  >
                    <img
                      src={src}
                      alt={`Ref ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setRefScreenshots((prev) =>
                          prev.filter((_, i) => i !== idx)
                        )
                      }
                      className="absolute inset-0 bg-black/50 text-white text-[10px] opacity-0 hover:opacity-100 flex items-center justify-center cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={extractNotes}
                  onChange={(e) => setExtractNotes(e.target.value)}
                  placeholder="Opcional: descreva o estilo (ex: clínica boutique minimalista em tons areia)"
                  className="flex-1 h-9 px-3 rounded-lg bg-bg border border-border-subtle text-xs text-text-primary outline-none focus:border-accent"
                />
                <button
                  type="button"
                  disabled={extractingBrand}
                  onClick={() => void handleExtractBrandSystem()}
                  className="h-9 px-3.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {extractingBrand ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  Extrair com IA
                </button>
              </div>
              {extractError && (
                <p className="text-[11px] text-red-500">{extractError}</p>
              )}
            </div>
          )}
        </div>

        {/* BLOCK 2: Essential Colors */}
        <div className="bg-surface border border-border-subtle rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-accent" />
              <h3 className="text-sm font-semibold text-text-primary">
                2. Cores da marca
              </h3>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-text-secondary cursor-pointer">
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
              Tema escuro
            </label>
          </div>

          {/* Quick Palette Presets */}
          <div className="flex flex-wrap gap-2">
            {STUDIO_BRAND_PALETTE_PRESETS.map((preset) => {
              const isSelected =
                draft.palette.primary.toUpperCase() ===
                  preset.palette.primary.toUpperCase() &&
                draft.palette.background.toUpperCase() ===
                  preset.palette.background.toUpperCase();
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      palette: { ...preset.palette },
                    }))
                  }
                  className={`px-2.5 py-1.5 rounded-xl border text-left transition-all cursor-pointer inline-flex items-center gap-2 ${
                    isSelected
                      ? 'border-accent bg-accent/10'
                      : 'border-border-subtle bg-bg hover:border-border-strong'
                  }`}
                >
                  <span className="flex items-center -space-x-1">
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/15"
                      style={{ backgroundColor: preset.palette.background }}
                    />
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/15"
                      style={{ backgroundColor: preset.palette.primary }}
                    />
                  </span>
                  <span className="text-xs font-medium text-text-primary">
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 4 Essential Color Pickers */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {COLOR_FIELDS.map(({ key, label }) => (
              <div
                key={key}
                className="p-2.5 rounded-xl bg-bg border border-border-subtle space-y-1.5"
              >
                <span className="block text-[11px] font-medium text-text-secondary">
                  {label}
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={sanitizeHexColor(
                      draft.palette[key],
                      brandKit.palette[key]
                    )}
                    onChange={(e) => handleColorChange(key, e.target.value)}
                    className="w-7 h-7 rounded-md border border-border-subtle bg-transparent cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    value={draft.palette[key]}
                    onChange={(e) => handleColorChange(key, e.target.value)}
                    onBlur={() => handleColorBlur(key)}
                    className="w-full min-w-0 h-7 px-1.5 rounded bg-surface border border-border-subtle text-[11px] font-mono text-text-primary uppercase outline-none focus:border-accent"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* BLOCK 3: Typography (Google Fonts + Any Google Font + Custom Font Upload) */}
        <div className="bg-surface border border-border-subtle rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Type className="w-4 h-4 text-accent" />
              <h3 className="text-sm font-semibold text-text-primary">
                3. Tipografia (Google Fonts ou fonte própria)
              </h3>
            </div>

            <button
              type="button"
              disabled={uploadingFont}
              onClick={() => fontInputRef.current?.click()}
              className="h-8 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              {uploadingFont ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              Subir fonte (.ttf / .otf / .woff2)
            </button>
            <input
              ref={fontInputRef}
              type="file"
              accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
              onChange={handleCustomFontUpload}
              className="hidden"
            />
          </div>

          {fontError && (
            <p className="text-xs text-red-500 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5" />
              {fontError}
            </p>
          )}

          {/* Uploaded custom clinic fonts list */}
          {customFonts.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {customFonts.map((cf) => (
                <div
                  key={cf.id}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-accent/10 border border-accent/25 text-xs text-text-primary"
                >
                  <span
                    className="font-semibold"
                    style={{ fontFamily: `"${cf.family}", sans-serif` }}
                  >
                    {cf.family}
                  </span>
                  <span className="text-[10px] text-text-muted">própria</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveCustomFont(cf.id)}
                    className="text-text-muted hover:text-red-500 cursor-pointer"
                    title="Remover fonte"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Heading Font */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-text-primary">
                Fonte de Títulos
              </label>
              <select
                value={draft.headingFontFamily || ''}
                onChange={(e) =>
                  void handleSelectFontFamily('heading', e.target.value)
                }
                className="w-full h-9 px-3 rounded-lg bg-bg border border-border-subtle text-xs text-text-primary outline-none focus:border-accent"
              >
                <option value="">Padrão do tema (Outfit / Source Serif 4)</option>
                {customFonts.length > 0 && (
                  <optgroup label="Fontes próprias da clínica">
                    {customFonts.map((cf) => (
                      <option key={cf.id} value={cf.family}>
                        {cf.family} (enviada)
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Editorial / Serifa">
                  {STUDIO_GOOGLE_FONTS.filter((f) => f.category === 'serif').map(
                    (f) => (
                      <option key={f.family} value={f.family}>
                        {f.label} — {f.vibe}
                      </option>
                    )
                  )}
                </optgroup>
                <optgroup label="Moderna / Clean">
                  {STUDIO_GOOGLE_FONTS.filter((f) => f.category === 'sans').map(
                    (f) => (
                      <option key={f.family} value={f.family}>
                        {f.label} — {f.vibe}
                      </option>
                    )
                  )}
                </optgroup>
                <optgroup label="Impacto / Display">
                  {STUDIO_GOOGLE_FONTS.filter((f) => f.category === 'display').map(
                    (f) => (
                      <option key={f.family} value={f.family}>
                        {f.label} — {f.vibe}
                      </option>
                    )
                  )}
                </optgroup>
              </select>

              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={customGoogleHeadingInput}
                  onChange={(e) => setCustomGoogleHeadingInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSelectFontFamily(
                        'heading',
                        customGoogleHeadingInput
                      );
                    }
                  }}
                  placeholder="Ou digite qualquer Google Font (ex: Cinzel)"
                  className="flex-1 h-8 px-2.5 rounded-lg bg-bg border border-border-subtle text-[11px] text-text-primary outline-none focus:border-accent"
                />
                <button
                  type="button"
                  onClick={() =>
                    void handleSelectFontFamily(
                      'heading',
                      customGoogleHeadingInput
                    )
                  }
                  className="h-8 px-2.5 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-[11px] font-medium text-text-primary cursor-pointer"
                >
                  Aplicar
                </button>
              </div>
            </div>

            {/* Body Font */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-text-primary">
                Fonte de Textos e Legendas
              </label>
              <select
                value={draft.bodyFontFamily || ''}
                onChange={(e) =>
                  void handleSelectFontFamily('body', e.target.value)
                }
                className="w-full h-9 px-3 rounded-lg bg-bg border border-border-subtle text-xs text-text-primary outline-none focus:border-accent"
              >
                <option value="">Padrão do tema (Inter)</option>
                {customFonts.length > 0 && (
                  <optgroup label="Fontes próprias da clínica">
                    {customFonts.map((cf) => (
                      <option key={cf.id} value={cf.family}>
                        {cf.family} (enviada)
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Clean / Alta legibilidade">
                  {STUDIO_GOOGLE_FONTS.filter((f) => f.category === 'sans').map(
                    (f) => (
                      <option key={f.family} value={f.family}>
                        {f.label} — {f.vibe}
                      </option>
                    )
                  )}
                </optgroup>
                <optgroup label="Editorial / Serifa">
                  {STUDIO_GOOGLE_FONTS.filter((f) => f.category === 'serif').map(
                    (f) => (
                      <option key={f.family} value={f.family}>
                        {f.label} — {f.vibe}
                      </option>
                    )
                  )}
                </optgroup>
              </select>

              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={customGoogleBodyInput}
                  onChange={(e) => setCustomGoogleBodyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSelectFontFamily('body', customGoogleBodyInput);
                    }
                  }}
                  placeholder="Ou digite qualquer Google Font (ex: Mulish)"
                  className="flex-1 h-8 px-2.5 rounded-lg bg-bg border border-border-subtle text-[11px] text-text-primary outline-none focus:border-accent"
                />
                <button
                  type="button"
                  onClick={() =>
                    void handleSelectFontFamily('body', customGoogleBodyInput)
                  }
                  className="h-8 px-2.5 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-[11px] font-medium text-text-primary cursor-pointer"
                >
                  Aplicar
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* COLLAPSIBLE ADVANCED SETTINGS */}
        <div className="bg-surface border border-border-subtle rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-bg/60 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-text-secondary">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Ajustes avançados (tom de voz, @instagram, estilo de layout)
            </span>
            {showAdvanced ? (
              <ChevronUp className="w-4 h-4 text-text-muted" />
            ) : (
              <ChevronDown className="w-4 h-4 text-text-muted" />
            )}
          </button>

          {showAdvanced && (
            <div className="px-5 pb-5 pt-2 border-t border-border-subtle space-y-4">
              {/* Surface Style */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-text-secondary">
                  Acabamento visual dos cards
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {STUDIO_SURFACE_STYLES.map((style) => {
                    const active =
                      (draft.surfaceStyle || 'editorial-clean') === style.id;
                    return (
                      <button
                        key={style.id}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            surfaceStyle: style.id as StudioBrandSurfaceStyle,
                          }))
                        }
                        className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                          active
                            ? 'border-accent bg-accent/10'
                            : 'border-border-subtle bg-bg hover:border-border-strong'
                        }`}
                      >
                        <div className="text-xs font-semibold text-text-primary">
                          {style.label}
                        </div>
                        <div className="text-[10px] text-text-muted line-clamp-2 mt-0.5">
                          {style.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Verbal Identity */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-text-secondary mb-1">
                    @Instagram da clínica
                  </label>
                  <input
                    type="text"
                    value={draft.verbalIdentity?.instagramHandle || ''}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        verbalIdentity: {
                          ...prev.verbalIdentity,
                          instagramHandle: e.target.value,
                        },
                      }))
                    }
                    placeholder="@clinica.sorriso"
                    className="w-full h-9 px-3 rounded-lg bg-bg border border-border-subtle text-xs text-text-primary outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-text-secondary mb-1">
                    Bairro / Cidade
                  </label>
                  <input
                    type="text"
                    value={draft.verbalIdentity?.neighborhoodCity || ''}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        verbalIdentity: {
                          ...prev.verbalIdentity,
                          neighborhoodCity: e.target.value,
                        },
                      }))
                    }
                    placeholder="Ex: Jardins · São Paulo"
                    className="w-full h-9 px-3 rounded-lg bg-bg border border-border-subtle text-xs text-text-primary outline-none focus:border-accent"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-text-secondary mb-1">
                  Tom de voz e diferenciais (usado pela IA nas legendas)
                </label>
                <textarea
                  rows={2}
                  value={draft.brandVoiceNotes}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      brandVoiceNotes: e.target.value,
                    }))
                  }
                  placeholder="Ex: Comunicação acolhedora, sem termos assustadores, foco em estética natural e prevenção."
                  className="w-full p-2.5 rounded-lg bg-bg border border-border-subtle text-xs text-text-primary outline-none focus:border-accent resize-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-text-secondary mb-1">
                  Direção fotográfica (opcional)
                </label>
                <input
                  type="text"
                  value={draft.photoDirection || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      photoDirection: e.target.value,
                    }))
                  }
                  placeholder="Ex: Luz natural quente, clínica clara, sorrisos espontâneos"
                  className="w-full h-9 px-3 rounded-lg bg-bg border border-border-subtle text-xs text-text-primary outline-none focus:border-accent"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Live Editorial Preview */}
      <div className="xl:col-span-5 xl:sticky xl:top-4 space-y-3">
        <div className="bg-surface border border-border-subtle rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-text-primary">
              Prévia da identidade ao vivo
            </span>
            <span className="text-[11px] text-text-muted">
              {draft.headingFontFamily || 'Padrão'} ·{' '}
              {draft.bodyFontFamily || 'Inter'}
            </span>
          </div>

          <div
            data-font-tick={fontLoadedTick}
            className="aspect-[4/5] w-full rounded-2xl p-6 flex flex-col justify-between border border-black/10 overflow-hidden shadow-sm"
            style={{
              backgroundColor: draft.palette.background,
              color: draft.palette.text,
            }}
          >
            {/* Top bar */}
            <div className="flex items-center justify-between gap-2">
              {draft.logoPosition === 'top' ? (
                <div className="flex items-center gap-2">
                  {effectiveLogoUrl ? (
                    <img
                      src={effectiveLogoUrl}
                      alt="Logo"
                      className="h-7 max-w-[110px] object-contain"
                    />
                  ) : (
                    <span
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold"
                      style={{
                        backgroundColor: draft.palette.primary,
                        color: accentTextColor,
                      }}
                    >
                      {clinicInitials}
                    </span>
                  )}
                  <span className="text-xs font-semibold opacity-90 truncate">
                    {clinicProfile.clinicName || 'Sua Clínica'}
                  </span>
                </div>
              ) : (
                <span
                  className="px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider"
                  style={{
                    backgroundColor: draft.palette.secondary,
                    color: draft.palette.primary,
                  }}
                >
                  Odontologia estética
                </span>
              )}
              <span className="text-[11px] opacity-65">
                {draft.verbalIdentity?.instagramHandle || '@suaclinica'}
              </span>
            </div>

            {/* Editorial Headline & Body */}
            <div className="space-y-3 my-auto">
              <div
                className="w-9 h-1 rounded-full"
                style={{ backgroundColor: draft.palette.primary }}
              />
              <h4
                className="text-2xl leading-tight"
                style={{
                  fontFamily: resolvedHeadingFontFamily,
                  fontWeight: 700,
                }}
              >
                Por que a profilaxia a cada 6 meses preserva seu sorriso natural
              </h4>
              <p
                className="text-xs leading-relaxed opacity-80"
                style={{ fontFamily: resolvedBodyFontFamily }}
              >
                Cuidado preventivo contínuo evita sensibilidade, protege o esmalte e mantém a gengiva saudável com conforto.
              </p>
              <span
                className="inline-flex items-center px-3.5 py-1.5 rounded-full text-[11px] font-semibold"
                style={{
                  backgroundColor: draft.palette.primary,
                  color: accentTextColor,
                  fontFamily: resolvedBodyFontFamily,
                }}
              >
                Agende sua avaliação
              </span>
            </div>

            {/* Bottom bar */}
            <div
              className="pt-3 border-t flex items-center justify-between gap-2 text-[11px] opacity-80"
              style={{
                borderColor: draft.palette.isDark
                  ? 'rgba(255,255,255,0.14)'
                  : 'rgba(0,0,0,0.08)',
                fontFamily: resolvedBodyFontFamily,
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                {draft.logoPosition === 'bottom' && effectiveLogoUrl && (
                  <img
                    src={effectiveLogoUrl}
                    alt="Logo"
                    className="h-5 max-w-[80px] object-contain shrink-0"
                  />
                )}
                <span className="truncate font-medium">
                  {clinicProfile.dentistName || clinicProfile.clinicName || 'Clínica'}
                </span>
              </div>
              {clinicProfile.cro && (
                <span className="shrink-0 opacity-75">
                  CRO {clinicProfile.cro}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => void onApplyToCurrentAndEdit(draft)}
            className="w-full h-9 rounded-xl bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary cursor-pointer transition-colors"
          >
            Salvar e aplicar na arte atual
          </button>
        </div>
      </div>
    </form>
  );
};
