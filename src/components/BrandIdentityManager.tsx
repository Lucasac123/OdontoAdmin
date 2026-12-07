import React, { useEffect, useState } from 'react';
import {
  Upload,
  SlidersHorizontal,
  RotateCcw,
  Loader2,
  Palette,
  Sparkles,
  Moon,
  FileText,
  Smartphone,
  History,
  Trash2,
  Check,
  Wand2,
  Mail,
  Stamp,
  Globe,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { ImageCropperModal, CropCompletePayload } from './ImageCropperModal';
import {
  ExtractedBrandColor,
  LogoHistoryEntry,
  LogoSlot,
  extractPaletteFromImageUrl,
  formatPwaShortName,
  generateDarkModeLogoFromDataUrl,
  validateLogoFile,
} from '../utils/logoUtils';

interface BrandIdentityManagerProps {
  clinicName?: string;
  onNotify?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const SLOT_TABS: Array<{ id: LogoSlot; label: string; badge: string }> = [
  { id: 'primary', label: 'Ícone & App', badge: '1:1' },
  { id: 'dark', label: 'Modo Escuro', badge: 'Dark' },
  { id: 'horizontal', label: 'Timbre PDF', badge: '3:1' },
];

export const BrandIdentityManager: React.FC<BrandIdentityManagerProps> = ({
  clinicName = '',
  onNotify,
}) => {
  const {
    accentColor,
    setAccentColor,
    customLogo,
    customLogoDark,
    customLogoHorizontal,
    brandAppName,
    pdfWatermarkEnabled,
    logoHistory,
    pwaSyncStatus,
    setCustomLogo,
    setCustomLogoDark,
    setCustomLogoHorizontal,
    setBrandAppName,
    setPdfWatermarkEnabled,
    restoreLogoFromHistory,
    deleteLogoHistoryEntry,
  } = useTheme();

  const [activeSlot, setActiveSlot] = useState<LogoSlot>('primary');
  const [isDraggingLogo, setIsDraggingLogo] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [isGeneratingDark, setIsGeneratingDark] = useState(false);
  const [cropperImageSrc, setCropperImageSrc] = useState<string | null>(null);
  const [cropperSlot, setCropperSlot] = useState<LogoSlot>('primary');
  const [isCropperOpen, setIsCropperOpen] = useState(false);

  const [extractedColors, setExtractedColors] = useState<ExtractedBrandColor[]>([]);
  const [appNameDraft, setAppNameDraft] = useState(brandAppName);
  const [savingAppName, setSavingAppName] = useState(false);

  useEffect(() => {
    setAppNameDraft(brandAppName);
  }, [brandAppName]);

  // Extract WCAG-scored brand palette automatically whenever customLogo changes
  useEffect(() => {
    let active = true;
    if (!customLogo) {
      setExtractedColors([]);
      return;
    }
    void extractPaletteFromImageUrl(customLogo, 5).then((colors) => {
      if (active) setExtractedColors(colors);
    });
    return () => {
      active = false;
    };
  }, [customLogo]);

  // Cleanup any active blob URL created for the cropper
  useEffect(() => {
    return () => {
      if (cropperImageSrc?.startsWith('blob:')) {
        URL.revokeObjectURL(cropperImageSrc);
      }
    };
  }, [cropperImageSrc]);

  const notify = (msg: string, type: 'success' | 'error' | 'info' = 'success') => {
    onNotify?.(msg, type);
  };

  const currentSlotLogo =
    activeSlot === 'dark'
      ? customLogoDark
      : activeSlot === 'horizontal'
        ? customLogoHorizontal
        : customLogo;

  const openLogoFileInCropper = (file: File, targetSlot: LogoSlot = activeSlot) => {
    const validation = validateLogoFile(file);
    if (!validation.valid) {
      notify(validation.error || 'Arquivo de imagem inválido.', 'error');
      return;
    }

    if (cropperImageSrc?.startsWith('blob:')) {
      URL.revokeObjectURL(cropperImageSrc);
    }
    const objectUrl = URL.createObjectURL(file);
    setCropperSlot(targetSlot);
    setCropperImageSrc(objectUrl);
    setIsCropperOpen(true);
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    openLogoFileInCropper(file, activeSlot);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingLogo(false);
    if (logoUploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      openLogoFileInCropper(file, activeSlot);
    }
  };

  const handleEditCurrentSlot = () => {
    const src = currentSlotLogo || (activeSlot !== 'primary' ? customLogo : null);
    if (!src || logoUploading) return;
    if (cropperImageSrc?.startsWith('blob:')) {
      URL.revokeObjectURL(cropperImageSrc);
    }
    setCropperSlot(activeSlot);
    setCropperImageSrc(src);
    setIsCropperOpen(true);
  };

  const handleClearSlot = async () => {
    if (!currentSlotLogo || logoUploading) return;
    try {
      setLogoUploading(true);
      if (activeSlot === 'primary') {
        await setCustomLogo(null);
        notify('Logomarca padrão restaurada com sucesso!');
      } else if (activeSlot === 'dark') {
        await setCustomLogoDark(null);
        notify('Versão do modo escuro removida.');
      } else {
        await setCustomLogoHorizontal(null);
        notify('Logo horizontal removida.');
      }
    } catch (error) {
      console.error('Error clearing logo slot:', error);
      notify('Erro ao restaurar a logomarca.', 'error');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleAutoGenerateDarkLogo = async () => {
    if (!customLogo || isGeneratingDark) return;
    try {
      setIsGeneratingDark(true);
      const darkDataUrl = await generateDarkModeLogoFromDataUrl(customLogo);
      await setCustomLogoDark(darkDataUrl);
      notify('Versão clara para Modo Escuro gerada automaticamente!');
    } catch (err) {
      console.error('Error generating dark mode logo:', err);
      notify('Não foi possível gerar a versão do modo escuro.', 'error');
    } finally {
      setIsGeneratingDark(false);
    }
  };

  const handleCropComplete = async (croppedDataUrl: string, meta?: CropCompletePayload) => {
    try {
      setLogoUploading(true);
      if (cropperSlot === 'primary') {
        await setCustomLogo(croppedDataUrl, {
          pwaBundle: meta?.pwaBundle,
          maskableBgHex: meta?.maskableBgHex,
          label: brandAppName || clinicName || undefined,
        });
        if (meta?.extractedColors?.length) {
          setExtractedColors(meta.extractedColors);
        }
        notify('Logomarca em alta definição e ícones PWA atualizados com sucesso!');
      } else if (cropperSlot === 'dark') {
        await setCustomLogoDark(croppedDataUrl);
        notify('Versão para Modo Escuro atualizada com sucesso!');
      } else {
        await setCustomLogoHorizontal(croppedDataUrl);
        notify('Logo horizontal para timbres PDF salva com sucesso!');
      }
    } catch (error) {
      console.error('Error saving cropped logo:', error);
      notify('Erro ao salvar a logomarca.', 'error');
      throw error;
    } finally {
      setLogoUploading(false);
    }
  };

  const handleSaveAppName = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (savingAppName) return;
    try {
      setSavingAppName(true);
      await setBrandAppName(appNameDraft);
      notify(
        appNameDraft.trim()
          ? `Nome do aplicativo atualizado para "${appNameDraft.trim()}".`
          : 'Nome padrão OdontoAdmin restaurado.'
      );
    } catch {
      notify('Erro ao salvar o nome do aplicativo.', 'error');
    } finally {
      setSavingAppName(false);
    }
  };

  const handleRestoreHistory = async (entry: LogoHistoryEntry) => {
    if (logoUploading) return;
    try {
      setLogoUploading(true);
      await restoreLogoFromHistory(entry);
      notify('Versão anterior da logomarca restaurada!');
    } catch {
      notify('Erro ao restaurar versão do histórico.', 'error');
    } finally {
      setLogoUploading(false);
    }
  };

  const effectiveAppName = appNameDraft.trim() || brandAppName.trim() || 'OdontoAdmin';
  const effectiveShortName = formatPwaShortName(effectiveAppName, 'OdontoAdmin');
  const effectiveDarkPreview = customLogoDark || customLogo || '/icon-192.png';
  const effectivePdfLogo = customLogoHorizontal || customLogo;
  const recommendedSwatch = extractedColors.find((c) => c.isRecommended) || extractedColors[0];

  return (
    <div className="space-y-5">
      {/* Brand Kit Slot Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Slots do Kit de Marca"
          className="inline-flex p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200/80 dark:border-zinc-700/80"
        >
          {SLOT_TABS.map((tab) => {
            const isSelected = activeSlot === tab.id;
            const hasAsset =
              (tab.id === 'primary' && Boolean(customLogo)) ||
              (tab.id === 'dark' && Boolean(customLogoDark)) ||
              (tab.id === 'horizontal' && Boolean(customLogoHorizontal));
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={isSelected}
                onClick={() => setActiveSlot(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-white dark:bg-zinc-900 text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[9px] px-1.5 py-0.5 rounded font-mono ${
                    hasAsset
                      ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-zinc-200/70 dark:bg-zinc-700/70 text-text-muted'
                  }`}
                >
                  {hasAsset ? 'Ativo' : tab.badge}
                </span>
              </button>
            );
          })}
        </div>

        {customLogo && (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            <Globe className="w-3.5 h-3.5" />
            {pwaSyncStatus === 'syncing'
              ? 'Sincronizando ícones HTTPS...'
              : pwaSyncStatus === 'synced'
                ? 'PWA HTTPS sincronizado (192px & 512px PNG)'
                : 'Alta resolução local pronta'}
          </span>
        )}
      </div>

      {/* Main Dropzone & Active Slot Editor */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!isDraggingLogo) setIsDraggingLogo(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setIsDraggingLogo(false);
        }}
        onDrop={handleDrop}
        className={`p-5 sm:p-6 rounded-2xl border-2 border-dashed flex flex-col md:flex-row items-center gap-5 sm:gap-6 transition-colors ${
          isDraggingLogo
            ? 'border-accent bg-accent/5 dark:bg-accent/10'
            : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-900/20'
        }`}
      >
        {/* Active Slot Preview Tile */}
        <div className="flex flex-col items-center gap-2 shrink-0">
          <div
            className={`${
              activeSlot === 'horizontal' ? 'w-44 h-16 px-2.5' : 'w-22 h-22 sm:w-24 sm:h-24'
            } rounded-2xl border flex items-center justify-center overflow-hidden shadow-sm ${
              activeSlot === 'dark'
                ? 'bg-[#1a1816] border-zinc-700'
                : currentSlotLogo
                  ? 'bg-white border-zinc-200 dark:border-zinc-700'
                  : 'brand-gradient-bg border-zinc-200 dark:border-zinc-700'
            }`}
          >
            {activeSlot === 'horizontal' && !customLogoHorizontal ? (
              <div className="text-center px-2">
                <FileText className="w-5 h-5 mx-auto text-white/85" />
                <span className="text-[10px] font-medium text-white/90 block mt-0.5">
                  Timbre 3:1
                </span>
              </div>
            ) : (
              <img
                src={
                  activeSlot === 'dark'
                    ? effectiveDarkPreview
                    : currentSlotLogo || '/icon-192.png'
                }
                alt={`Preview ${activeSlot}`}
                className={`w-full h-full ${
                  currentSlotLogo || (activeSlot === 'dark' && customLogo)
                    ? 'object-contain p-1.5'
                    : 'object-cover mix-blend-luminosity opacity-95 brightness-110 grayscale contrast-125'
                }`}
              />
            )}
          </div>
          <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-text-secondary">
            {currentSlotLogo
              ? activeSlot === 'primary'
                ? 'Personalizada · 512px'
                : activeSlot === 'dark'
                  ? 'Dark Personalizada'
                  : 'Horizontal · 900×300'
              : activeSlot === 'primary'
                ? 'Padrão'
                : 'Usando principal'}
          </span>
        </div>

        {/* Slot Copy & Actions */}
        <div className="flex-1 space-y-3 text-center md:text-left min-w-0">
          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-text-primary">
              {activeSlot === 'primary'
                ? 'Ícone Principal do App, PWA & E-mails'
                : activeSlot === 'dark'
                  ? 'Variação Clara para o Modo Escuro'
                  : 'Logo Horizontal para Receitas, Atestados e PDFs'}
            </h4>
            <p className="text-xs text-text-secondary leading-relaxed">
              {activeSlot === 'primary'
                ? 'Arraste uma imagem (PNG, JPG, WebP ou SVG). O editor remove fundos brancos automaticamente, detecta as cores da sua marca e gera os ícones PNG oficiais para Android, iPhone e Desktop.'
                : activeSlot === 'dark'
                  ? 'Evite que logomarcas escuras desapareçam no tema escuro. Suba uma versão clara ou gere automaticamente com 1 clique a partir da sua logo principal.'
                  : 'Ideal para marcas retangulares com o nome da clínica. Ela aparece automaticamente no cabeçalho dos documentos impressos e PDFs.'}
            </p>
          </div>

          <div className="flex flex-wrap justify-center md:justify-start gap-2">
            <label className="inline-flex items-center gap-2 px-4 py-2 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 rounded-xl font-semibold text-xs cursor-pointer hover:opacity-90 active:scale-95 shadow-xs transition-all shrink-0">
              {logoUploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              {logoUploading
                ? 'Salvando...'
                : currentSlotLogo
                  ? 'Trocar Imagem'
                  : 'Enviar Imagem'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif,image/*"
                className="hidden"
                onChange={handleFileInput}
                disabled={logoUploading}
              />
            </label>

            {activeSlot === 'dark' && customLogo && (
              <button
                type="button"
                onClick={handleAutoGenerateDarkLogo}
                disabled={isGeneratingDark || logoUploading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-semibold text-xs border border-zinc-300 dark:border-zinc-700 bg-surface text-text-primary hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isGeneratingDark ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                Gerar versão clara automática
              </button>
            )}

            {(currentSlotLogo || (activeSlot !== 'primary' && customLogo)) && (
              <button
                type="button"
                onClick={handleEditCurrentSlot}
                disabled={logoUploading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-surface text-text-primary border border-zinc-200 dark:border-zinc-700 rounded-xl font-semibold text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Ajustar / Remover fundo
              </button>
            )}

            <button
              type="button"
              onClick={handleClearSlot}
              disabled={!currentSlotLogo || logoUploading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-surface text-text-muted hover:text-text-primary border border-zinc-200 dark:border-zinc-700 rounded-xl font-semibold text-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {activeSlot === 'primary' ? 'Restaurar Padrão' : 'Limpar'}
            </button>
          </div>
        </div>
      </div>

      {/* Suggestion 1: Automatic Color Palette Sync from Logo */}
      {extractedColors.length > 0 && (
        <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-surface space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-accent" />
              <div>
                <h5 className="text-xs font-semibold text-text-primary">
                  Paleta Extraída da Sua Logomarca
                </h5>
                <p className="text-[11px] text-text-muted">
                  Sincronize a cor principal do aplicativo com as cores reais da clínica
                </p>
              </div>
            </div>
            {recommendedSwatch && (
              <button
                type="button"
                onClick={() => {
                  setAccentColor(recommendedSwatch.hex);
                  notify(`Tema sincronizado com a cor ${recommendedSwatch.hex.toUpperCase()}!`);
                }}
                style={{ backgroundColor: recommendedSwatch.hex }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white text-xs font-semibold shadow-xs hover:opacity-95 cursor-pointer transition-opacity"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Sincronizar tema em 1 clique
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {extractedColors.map((swatch) => {
              const isActive = accentColor.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => {
                    setAccentColor(swatch.hex);
                    notify(`Cor principal alterada para ${swatch.hex.toUpperCase()}.`);
                  }}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                    isActive
                      ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-50 dark:bg-zinc-800 text-text-primary shadow-xs'
                      : 'border-zinc-200 dark:border-zinc-700 bg-surface text-text-secondary hover:border-zinc-400'
                  }`}
                >
                  <span
                    className="w-4 h-4 rounded-full border border-black/15 shrink-0"
                    style={{ backgroundColor: swatch.hex }}
                  />
                  <span className="font-mono text-[11px] uppercase">{swatch.hex}</span>
                  <span className="text-[10px] text-text-muted">
                    {swatch.contrastLight >= 4.5
                      ? 'AA'
                      : swatch.contrastLight >= 3
                        ? 'Bom'
                        : 'Suave'}
                  </span>
                  {isActive && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Suggestion 5: White-Label App Name & PDF Watermark */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* White-Label Name */}
        <form
          onSubmit={handleSaveAppName}
          className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-surface space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="brand-app-name-input"
              className="text-xs font-semibold text-text-primary flex items-center gap-1.5"
            >
              <Smartphone className="w-3.5 h-3.5 text-accent" />
              Nome White-Label do Aplicativo & PWA
            </label>
            {clinicName && clinicName !== appNameDraft && (
              <button
                type="button"
                onClick={() => setAppNameDraft(clinicName)}
                className="text-[10px] font-semibold text-accent hover:underline cursor-pointer"
              >
                Usar nome da clínica
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <input
              id="brand-app-name-input"
              type="text"
              maxLength={60}
              value={appNameDraft}
              onChange={(e) => setAppNameDraft(e.target.value)}
              placeholder="Ex: Clínica OdontoVida (padrão: OdontoAdmin)"
              className="flex-1 min-w-0 px-3 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/30"
            />
            <button
              type="submit"
              disabled={savingAppName || appNameDraft.trim() === brandAppName.trim()}
              style={{ backgroundColor: accentColor }}
              className="px-3.5 py-2 rounded-xl text-white text-xs font-semibold hover:opacity-95 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed shrink-0"
            >
              {savingAppName ? 'Salvando...' : 'Aplicar'}
            </button>
          </div>
          <p className="text-[11px] text-text-muted">
            Nome na tela inicial do celular: <strong className="text-text-primary">{effectiveShortName}</strong>{' '}
            (até 12 caracteres sem cortar).
          </p>
        </form>

        {/* PDF Watermark Toggle */}
        <label className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-surface flex items-center justify-between gap-4 cursor-pointer">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent/10 text-accent flex items-center justify-center shrink-0">
              <Stamp className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <span className="text-xs font-semibold text-text-primary block">
                Marca d&apos;água discreta nos PDFs
              </span>
              <span className="text-[11px] text-text-muted block mt-0.5 leading-relaxed">
                Exibe sua logomarca suavemente ao centro das receitas, atestados, recibos e
                orçamentos impressos.
              </span>
            </div>
          </div>
          <div className="relative inline-flex items-center shrink-0">
            <input
              type="checkbox"
              aria-label="Ativar marca d'água discreta nos PDFs"
              checked={pdfWatermarkEnabled}
              onChange={(e) => {
                void setPdfWatermarkEnabled(e.target.checked);
                notify(
                  e.target.checked
                    ? "Marca d'água ativada nos documentos impressos."
                    : "Marca d'água desativada."
                );
              }}
              className="sr-only peer"
            />
            <div
              className="w-11 h-6 bg-zinc-200 dark:bg-zinc-700 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-transform"
              style={pdfWatermarkEnabled ? { backgroundColor: accentColor } : undefined}
            />
          </div>
        </label>
      </div>

      {/* Multi-Context Live Brand Simulator */}
      <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-surface space-y-3">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted block">
          Simulador Completo da Marca (App, Modo Escuro, Celular, PDF e E-mail)
        </span>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {/* 1. Light Menu */}
          <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white border border-zinc-200">
            <div
              className={`w-8 h-8 rounded-lg border border-zinc-200 overflow-hidden shrink-0 flex items-center justify-center ${
                customLogo ? 'bg-white' : 'brand-gradient-bg'
              }`}
            >
              <img
                src={customLogo || '/icon-192.png'}
                alt="Menu claro"
                className={`w-full h-full ${customLogo ? 'object-contain p-0.5' : 'object-cover mix-blend-luminosity opacity-95 brightness-110 grayscale contrast-125'}`}
              />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-zinc-900 truncate">{effectiveAppName}</p>
              <p className="text-[9px] text-zinc-500">Menu Claro</p>
            </div>
          </div>

          {/* 2. Dark Menu */}
          <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#1a1816] border border-zinc-800">
            <div
              className={`w-8 h-8 rounded-lg border border-zinc-700 overflow-hidden shrink-0 flex items-center justify-center ${
                customLogoDark || customLogo ? 'bg-[#1a1816]' : 'brand-gradient-bg'
              }`}
            >
              <img
                src={effectiveDarkPreview}
                alt="Menu escuro"
                className={`w-full h-full ${customLogoDark || customLogo ? 'object-contain p-0.5' : 'object-cover mix-blend-luminosity opacity-95 brightness-110 grayscale contrast-125'}`}
              />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-zinc-100 truncate">{effectiveAppName}</p>
              <p className="text-[9px] text-zinc-400 flex items-center gap-1">
                <Moon className="w-2.5 h-2.5" /> Modo Escuro
              </p>
            </div>
          </div>

          {/* 3. Phone Home Screen (Android + iOS) */}
          <div className="flex items-center justify-around p-2.5 rounded-xl bg-gradient-to-br from-slate-800 to-slate-950 border border-slate-700">
            <div className="flex flex-col items-center">
              <div className="w-8 h-8 rounded-full bg-[#f6f4f0] p-1 flex items-center justify-center shadow-xs overflow-hidden">
                <img
                  src={customLogo || '/icon-192.png'}
                  alt="Android PWA"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="text-[8px] text-white/80 mt-0.5 truncate max-w-[54px]">
                {effectiveShortName}
              </span>
            </div>
            <div className="flex flex-col items-center">
              <div className="w-8 h-8 rounded-[9px] bg-[#f6f4f0] p-1 flex items-center justify-center shadow-xs overflow-hidden">
                <img
                  src={customLogo || '/icon-192.png'}
                  alt="iOS PWA"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="text-[8px] text-slate-300 mt-0.5">iOS / Android</span>
            </div>
          </div>

          {/* 4. PDF Letterhead + Watermark */}
          <div className="relative flex items-center gap-2 p-2.5 rounded-xl bg-white border border-zinc-200 overflow-hidden">
            {pdfWatermarkEnabled && (customLogo || customLogoHorizontal) && (
              <img
                src={customLogo || customLogoHorizontal || ''}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 object-contain opacity-15"
              />
            )}
            {effectivePdfLogo ? (
              <img
                src={effectivePdfLogo}
                alt="Timbre PDF"
                className={`${
                  customLogoHorizontal ? 'w-14 h-7' : 'w-7 h-7'
                } object-contain rounded shrink-0 relative z-10`}
              />
            ) : (
              <div className="w-7 h-7 rounded bg-zinc-100 border border-zinc-200 flex items-center justify-center text-[9px] font-bold text-zinc-400 shrink-0">
                PDF
              </div>
            )}
            <div className="min-w-0 relative z-10">
              <p className="text-[11px] font-serif font-bold text-slate-900 truncate">
                {clinicName || effectiveAppName}
              </p>
              <p className="text-[9px] text-slate-500 truncate">
                {pdfWatermarkEnabled ? "Timbre + Marca d'água" : 'Timbre PDF'}
              </p>
            </div>
          </div>

          {/* 5. Gmail Patient Reminder Preview */}
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-zinc-200">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 overflow-hidden border border-zinc-200"
              style={{ borderTop: `2px solid ${accentColor}` }}
            >
              {customLogo ? (
                <img src={customLogo} alt="E-mail" className="w-full h-full object-contain p-0.5" />
              ) : (
                <Mail className="w-3.5 h-3.5 text-zinc-400" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-zinc-900 truncate">Lembrete Gmail</p>
              <p className="text-[9px] text-zinc-500 truncate">Logo + cor no e-mail</p>
            </div>
          </div>
        </div>
      </div>

      {/* Suggestion 5: Logo Version History */}
      {logoHistory.length > 0 && (
        <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-surface space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-text-muted" />
              <h5 className="text-xs font-semibold text-text-primary">
                Histórico de Versões ({logoHistory.length}/5)
              </h5>
            </div>
            <span className="text-[10px] text-text-muted">Alterne com 1 clique</span>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {logoHistory.map((entry) => {
              const isCurrent = customLogo === entry.logoUrl;
              return (
                <div
                  key={entry.id}
                  className={`flex items-center gap-2.5 p-2 pr-2.5 rounded-xl border transition-colors ${
                    isCurrent
                      ? 'border-accent bg-accent/5'
                      : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50/60 dark:bg-zinc-900/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleRestoreHistory(entry)}
                    disabled={isCurrent || logoUploading}
                    className="flex items-center gap-2 text-left cursor-pointer disabled:cursor-default"
                    title={isCurrent ? 'Versão ativa' : 'Restaurar esta versão'}
                  >
                    <div className="w-9 h-9 rounded-lg bg-white border border-zinc-200 overflow-hidden flex items-center justify-center shrink-0">
                      <img
                        src={entry.logoUrl}
                        alt={entry.label}
                        className="w-full h-full object-contain p-0.5"
                      />
                    </div>
                    <div className="min-w-0 max-w-[110px]">
                      <p className="text-[11px] font-semibold text-text-primary truncate">
                        {entry.label}
                      </p>
                      <p className="text-[9px] text-text-muted">
                        {isCurrent ? 'Em uso agora' : 'Restaurar'}
                      </p>
                    </div>
                  </button>

                  {!isCurrent && (
                    <button
                      type="button"
                      onClick={() => void deleteLogoHistoryEntry(entry.id)}
                      aria-label={`Remover ${entry.label} do histórico`}
                      className="p-1 rounded-lg text-text-muted hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {cropperImageSrc && (
        <ImageCropperModal
          isOpen={isCropperOpen}
          onClose={() => {
            setIsCropperOpen(false);
            if (cropperImageSrc.startsWith('blob:')) {
              URL.revokeObjectURL(cropperImageSrc);
            }
            setCropperImageSrc(null);
          }}
          imageSrc={cropperImageSrc}
          slot={cropperSlot}
          onCropComplete={handleCropComplete}
          accentColor={accentColor}
          onApplyAccentColor={(hex) => {
            setAccentColor(hex);
            notify(`Cor principal sincronizada para ${hex.toUpperCase()}!`);
          }}
          clinicName={clinicName}
          brandAppName={effectiveAppName}
        />
      )}
    </div>
  );
};
