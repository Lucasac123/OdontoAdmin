import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ImagePlus,
  Loader2,
  Palette,
  Plus,
  X,
} from 'lucide-react';
import { StudioExtractedStyle } from '../../../types/marketingStudio';
import { parseReferenceLinkList } from '../../../utils/marketingStudioUtils';
import { extractMediaAssetFromFile } from '../../../services/marketingStudioAiService';

interface StudioLinkStyleSectionProps {
  activeProjectStyle?: StudioExtractedStyle | null;
  extractedStyle: StudioExtractedStyle | null;
  applyToNewTemplates: boolean;
  loading: boolean;
  error: string | null;
  onToggleApplyToNewTemplates: (enabled: boolean) => void;
  onExtractStyle: (params: {
    urls: string[];
    extraNotes?: string;
    manualScreenshotDataUrl?: string;
  }) => Promise<void>;
  onApplyStyle: (style: StudioExtractedStyle) => void;
  onClearStyle: () => void;
}

const FONT_STYLE_LABELS: Record<StudioExtractedStyle['fontStyle'], string> = {
  'modern-sans': 'Sans Moderna',
  'editorial-serif': 'Editorial Serifada',
  'bold-condensed': 'Impacto Condensado',
};

const MAX_REFERENCE_LINKS = 3;

function formatCompactLink(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/+$/, '');
    const combined = `${host}${path}`;
    return combined.length > 42 ? `${combined.slice(0, 39)}...` : combined;
  } catch {
    return rawUrl.slice(0, 42);
  }
}

export const StudioLinkStyleSection: React.FC<StudioLinkStyleSectionProps> = ({
  activeProjectStyle,
  extractedStyle,
  applyToNewTemplates,
  loading,
  error,
  onToggleApplyToNewTemplates,
  onExtractStyle,
  onApplyStyle,
  onClearStyle,
}) => {
  const [linkInput, setLinkInput] = useState('');
  const [queuedLinks, setQueuedLinks] = useState<string[]>([]);
  const [extraNotes, setExtraNotes] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | undefined>(undefined);
  const [screenshotName, setScreenshotName] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);

  const displayStyle = activeProjectStyle || extractedStyle;
  const isAppliedToProject = Boolean(
    displayStyle &&
      activeProjectStyle &&
      activeProjectStyle.sourceUrl === displayStyle.sourceUrl &&
      activeProjectStyle.styleName === displayStyle.styleName
  );

  const handleAddLinksFromInput = () => {
    const parsed = parseReferenceLinkList(linkInput, MAX_REFERENCE_LINKS);
    if (parsed.length === 0) {
      setLocalError('Link inválido. Exemplo: https://youtube.com/watch?v=... ou instagram.com/reel/...');
      return;
    }
    const merged = Array.from(new Set([...queuedLinks, ...parsed])).slice(0, MAX_REFERENCE_LINKS);
    setQueuedLinks(merged);
    setLinkInput('');
    setLocalError(null);
  };

  const handleRemoveQueuedLink = (target: string) => {
    setQueuedLinks((prev) => prev.filter((item) => item !== target));
  };

  const handleScreenshotChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLocalError(null);
    try {
      if (!file.type.startsWith('image/')) {
        setLocalError('Envie uma imagem (JPG, PNG ou WebP) para o print de referência.');
        return;
      }
      const asset = await extractMediaAssetFromFile(file);
      if (asset.url.startsWith('blob:')) {
        URL.revokeObjectURL(asset.url);
      }
      if (!asset.thumbnailDataUrl) {
        setLocalError('Não foi possível processar a imagem selecionada.');
        return;
      }
      setScreenshotDataUrl(asset.thumbnailDataUrl);
      setScreenshotName(file.name);
    } catch (err: any) {
      setLocalError(err?.message || 'Erro ao carregar print de referência.');
    } finally {
      e.target.value = '';
    }
  };

  const handleExtractSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = linkInput.trim();
    const fromInput = trimmed ? parseReferenceLinkList(trimmed, MAX_REFERENCE_LINKS) : [];

    if (trimmed && fromInput.length === 0) {
      setLocalError('Link inválido. Exemplo: https://youtube.com/watch?v=... ou instagram.com/reel/...');
      return;
    }

    const finalUrls = Array.from(new Set([...queuedLinks, ...fromInput])).slice(
      0,
      MAX_REFERENCE_LINKS
    );

    if (finalUrls.length === 0) {
      setLocalError('Cole pelo menos um link público (YouTube, Instagram, TikTok ou Vimeo).');
      return;
    }

    setLocalError(null);
    setQueuedLinks(finalUrls);
    setLinkInput('');

    await onExtractStyle({
      urls: finalUrls,
      extraNotes: extraNotes.trim() || undefined,
      manualScreenshotDataUrl: screenshotDataUrl,
    });
  };

  const combinedError = localError || error;
  const hasAnyLink = queuedLinks.length > 0 || linkInput.trim().length > 0;
  const refCount = displayStyle?.sourceUrls?.length || 1;

  return (
    <div className="space-y-3 pt-2">
      <p className="text-xs text-text-secondary leading-relaxed">
        Cole até 3 links públicos (YouTube, Instagram, TikTok, Vimeo) para extrair paleta, tipografia e direção visual
      </p>

      <form onSubmit={handleExtractSubmit} className="space-y-2.5">
        <div className="flex items-center gap-1.5">
          <label htmlFor="studio-reference-link" className="sr-only">
            Links de referência visual (YouTube, Instagram, TikTok, Vimeo)
          </label>
          <input
            id="studio-reference-link"
            type="text"
            inputMode="url"
            value={linkInput}
            onChange={(e) => {
              setLinkInput(e.target.value);
              if (localError) setLocalError(null);
            }}
            placeholder="https://youtube.com/watch?v=... ou instagram.com/reel/..."
            className="flex-1 min-w-0 h-9 rounded-lg border border-border-subtle bg-bg px-3 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
          />
          <button
            type="button"
            onClick={handleAddLinksFromInput}
            disabled={!linkInput.trim() || queuedLinks.length >= MAX_REFERENCE_LINKS}
            title="Adicionar outro link de referência (máx. 3)"
            aria-label="Adicionar link de referência"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-text-secondary hover:text-text-primary disabled:opacity-45 shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Queued reference links list */}
        {queuedLinks.length > 0 && (
          <div className="space-y-1">
            {queuedLinks.map((item, idx) => (
              <div
                key={item}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-bg border border-border-subtle text-xs text-text-secondary"
              >
                <span className="truncate font-mono text-[11px] tabular-nums">
                  {idx + 1}. {formatCompactLink(item)}
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveQueuedLink(item)}
                  aria-label={`Remover link ${idx + 1}`}
                  className="text-text-muted hover:text-text-primary shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <label htmlFor="studio-reference-notes" className="sr-only">
            Observações sobre o estilo do link
          </label>
          <input
            id="studio-reference-notes"
            type="text"
            maxLength={140}
            value={extraNotes}
            onChange={(e) => setExtraNotes(e.target.value)}
            placeholder="Opcional: o que replicar (ex: luz clara, fonte serifada)"
            className="flex-1 min-w-0 h-8 rounded-lg border border-border-subtle bg-bg px-2.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
          />

          <button
            type="button"
            onClick={() => screenshotInputRef.current?.click()}
            title="Anexe um print caso o post ou Story seja privado"
            className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-secondary hover:text-text-primary whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImagePlus className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
            Print
          </button>
          <input
            ref={screenshotInputRef}
            type="file"
            accept="image/*"
            onChange={handleScreenshotChange}
            className="hidden"
            aria-label="Anexar print de referência visual"
          />
        </div>

        {screenshotName && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-bg border border-border-subtle text-xs text-text-secondary">
            <span className="truncate">Print anexado: {screenshotName}</span>
            <button
              type="button"
              onClick={() => {
                setScreenshotDataUrl(undefined);
                setScreenshotName(null);
              }}
              aria-label="Remover print anexado"
              className="text-text-muted hover:text-text-primary cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        )}

        {combinedError && (
          <div
            role="alert"
            className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
            <span>{combinedError}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={loading || !hasAnyLink}
          className="w-full h-9 inline-flex items-center justify-center gap-2 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin text-accent" strokeWidth={1.5} />
              Analisando estilo visual...
            </>
          ) : (
            <>
              <Palette className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
              Extrair estilo com IA
            </>
          )}
        </button>
      </form>

      {/* Extracted Visual Guidelines Card */}
      {displayStyle && (
        <div className="p-3 rounded-lg border border-accent/25 bg-bg space-y-2.5">
          <div className="flex items-start gap-2.5">
            {displayStyle.thumbnailDataUrl && (
              <img
                src={displayStyle.thumbnailDataUrl}
                alt={displayStyle.referenceTitle}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-md object-cover border border-border-subtle shrink-0"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-text-primary truncate">
                  {displayStyle.styleName}
                </p>
                <button
                  type="button"
                  onClick={onClearStyle}
                  aria-label="Remover diretrizes visuais extraídas"
                  className="p-0.5 text-text-muted hover:text-text-primary cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
              <p className="text-[11px] text-text-muted tabular-nums mt-0.5">
                {displayStyle.platform}
                {refCount > 1 ? ` (+${refCount - 1})` : ''} · {displayStyle.recommendedPaceSec}s/cena
              </p>
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] text-text-muted">
              Cores predominantes
            </p>
            <div className="flex items-center gap-1.5">
              {[
                { label: 'Fundo', color: displayStyle.palette.bgPrimary },
                { label: 'Secundário', color: displayStyle.palette.bgSecondary },
                { label: 'Destaque', color: displayStyle.palette.accent },
                { label: 'Texto', color: displayStyle.palette.textPrimary },
              ].map((swatch) => (
                <div
                  key={swatch.label}
                  className="flex items-center gap-1 flex-1 min-w-0"
                  title={`${swatch.label}: ${swatch.color}`}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-sm border border-black/15 shrink-0"
                    style={{ backgroundColor: swatch.color }}
                  />
                  <span className="text-[10px] font-mono text-text-muted truncate">
                    {swatch.color}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-1 text-[11px] leading-relaxed">
            <p className="text-text-secondary">
              <span className="font-medium text-text-primary">Tipografia:</span>{' '}
              {FONT_STYLE_LABELS[displayStyle.fontStyle]} — {displayStyle.typographyNotes}
            </p>
            <p className="text-text-secondary">
              <span className="font-medium text-text-primary">Imagem:</span>{' '}
              {displayStyle.imageStyle}
            </p>
          </div>

          <div className="pt-2 border-t border-border-subtle space-y-2">
            <label className="flex items-center gap-2 text-xs text-text-primary cursor-pointer">
              <input
                type="checkbox"
                checked={applyToNewTemplates}
                onChange={(e) => onToggleApplyToNewTemplates(e.target.checked)}
                className="accent-accent"
              />
              <span>Aplicar aos próximos prompts</span>
            </label>

            {isAppliedToProject ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                Ativo neste projeto
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onApplyStyle(displayStyle)}
                className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
              >
                Aplicar ao projeto atual
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
