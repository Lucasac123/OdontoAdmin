import React, { useState, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import Cropper from 'react-easy-crop';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Check,
  RotateCw,
  Maximize2,
  Square,
  Circle,
  Sparkles,
  AlertCircle,
  Loader2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import {
  MAX_LOGO_DIMENSION,
  LogoBackgroundMode,
  LogoShapeMode,
  CropRect,
  hexToRgb,
  computeDuotonePixel,
  encodeOptimizedLogoCanvas,
  resolveLogoBackgroundColor,
  computeIntersectedDrawMapping,
  computeContainCropRect,
} from '../utils/logoUtils';

interface Point {
  x: number;
  y: number;
}

interface Area {
  width: number;
  height: number;
  x: number;
  y: number;
}

interface ImageCropperModalProps {
  isOpen: boolean;
  onClose: () => void;
  imageSrc: string;
  onCropComplete: (croppedImageBase64: string) => Promise<void> | void;
  accentColor: string;
  clinicName?: string;
}

const loadImageElement = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.addEventListener('load', () => resolve(image));
    image.addEventListener('error', (error) => reject(error));
    if (!url.startsWith('blob:') && !url.startsWith('data:')) {
      image.setAttribute('crossOrigin', 'anonymous');
    }
    image.src = url;
  });

/**
 * Ensures any SVG or zero-intrinsic-size image is rasterized to a clean PNG data URL
 * so react-easy-crop always receives reliable pixel dimensions.
 */
async function normalizeCropSource(src: string): Promise<{
  resolvedSrc: string;
  width: number;
  height: number;
}> {
  const img = await loadImageElement(src);
  const naturalW = img.naturalWidth || img.width || 0;
  const naturalH = img.naturalHeight || img.height || 0;
  const isSvg =
    src.startsWith('data:image/svg+xml') ||
    src.toLowerCase().includes('.svg');

  if (!isSvg && naturalW > 0 && naturalH > 0) {
    return { resolvedSrc: src, width: naturalW, height: naturalH };
  }

  const targetW = naturalW > 0 ? Math.min(1024, Math.max(512, naturalW)) : 512;
  const targetH =
    naturalW > 0 && naturalH > 0
      ? Math.max(1, Math.round((targetW * naturalH) / naturalW))
      : 512;

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D indisponível neste navegador.');
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return {
    resolvedSrc: canvas.toDataURL('image/png'),
    width: targetW,
    height: targetH,
  };
}

function renderLogoToCanvas(
  image: HTMLImageElement,
  pixelCrop: CropRect,
  options: {
    outputSize: number;
    rotation: number;
    applyDuotone: boolean;
    accentColor: string;
    bgMode: LogoBackgroundMode;
    shapeMode: LogoShapeMode;
  }
): HTMLCanvasElement | null {
  const { outputSize, rotation, applyDuotone, accentColor, bgMode, shapeMode } = options;
  const naturalW = image.naturalWidth || image.width;
  const naturalH = image.naturalHeight || image.height;
  if (!naturalW || !naturalH) return null;

  // Step 1: Draw rotated source onto an intermediate canvas so pixelCrop aligns 1:1
  const normalizedRot = ((rotation % 360) + 360) % 360;
  const rad = (normalizedRot * Math.PI) / 180;
  const sin = Math.abs(Math.sin(rad));
  const cos = Math.abs(Math.cos(rad));
  const rotW = Math.max(1, Math.round(naturalW * cos + naturalH * sin));
  const rotH = Math.max(1, Math.round(naturalW * sin + naturalH * cos));

  const rotatedCanvas = document.createElement('canvas');
  rotatedCanvas.width = rotW;
  rotatedCanvas.height = rotH;
  const rCtx = rotatedCanvas.getContext('2d');
  if (!rCtx) return null;

  rCtx.translate(rotW / 2, rotH / 2);
  rCtx.rotate(rad);
  rCtx.drawImage(image, -naturalW / 2, -naturalH / 2);

  // Step 2: Compose final square logo canvas
  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const mapping = computeIntersectedDrawMapping(pixelCrop, rotW, rotH, outputSize);
  if (!mapping) return null;

  ctx.save();
  if (shapeMode === 'round') {
    ctx.beginPath();
    ctx.arc(outputSize / 2, outputSize / 2, outputSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
  }

  const bgColor = resolveLogoBackgroundColor(bgMode, accentColor);
  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, outputSize, outputSize);
  }

  // Draw the cropped logo onto a temporary layer if duotone is active so background isn't tinted
  if (applyDuotone) {
    const fgCanvas = document.createElement('canvas');
    fgCanvas.width = outputSize;
    fgCanvas.height = outputSize;
    const fgCtx = fgCanvas.getContext('2d');
    if (fgCtx) {
      fgCtx.imageSmoothingEnabled = true;
      fgCtx.imageSmoothingQuality = 'high';
      fgCtx.drawImage(
        rotatedCanvas,
        mapping.sx,
        mapping.sy,
        mapping.sw,
        mapping.sh,
        mapping.dx,
        mapping.dy,
        mapping.dw,
        mapping.dh
      );
      const imageData = fgCtx.getImageData(0, 0, outputSize, outputSize);
      const data = imageData.data;
      const accentRgb = hexToRgb(accentColor);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        const tinted = computeDuotonePixel(data[i], data[i + 1], data[i + 2], accentRgb);
        data[i] = tinted.r;
        data[i + 1] = tinted.g;
        data[i + 2] = tinted.b;
      }
      fgCtx.putImageData(imageData, 0, 0);
      ctx.drawImage(fgCanvas, 0, 0);
    }
  } else {
    ctx.drawImage(
      rotatedCanvas,
      mapping.sx,
      mapping.sy,
      mapping.sw,
      mapping.sh,
      mapping.dx,
      mapping.dy,
      mapping.dw,
      mapping.dh
    );
  }

  ctx.restore();
  return canvas;
}

const BG_OPTIONS: Array<{ id: LogoBackgroundMode; label: string; swatchClass?: string }> = [
  { id: 'transparent', label: 'Transparente' },
  { id: 'white', label: 'Branco', swatchClass: 'bg-white border-zinc-300' },
  { id: 'dark', label: 'Escuro', swatchClass: 'bg-zinc-900 border-zinc-700' },
  { id: 'accent', label: 'Tema' },
];

export const ImageCropperModal: React.FC<ImageCropperModalProps> = ({
  isOpen,
  onClose,
  imageSrc,
  onCropComplete,
  accentColor,
  clinicName = 'OdontoAdmin',
}) => {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [sourceSize, setSourceSize] = useState<{ width: number; height: number } | null>(null);
  const [isLoadingImage, setIsLoadingImage] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [useDuotone, setUseDuotone] = useState(false);
  const [bgMode, setBgMode] = useState<LogoBackgroundMode>('transparent');
  const [shapeMode, setShapeMode] = useState<LogoShapeMode>('square');
  const [isProcessing, setIsProcessing] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);

  const loadedImageRef = useRef<HTMLImageElement | null>(null);

  // Compute dynamic minZoom so wide/tall logos can always be zoomed out to fit completely
  const fitZoom = React.useMemo(() => {
    if (!sourceSize) return 0.9;
    const isQuarterTurn = ((rotation % 180) + 180) % 180 === 90;
    const w = isQuarterTurn ? sourceSize.height : sourceSize.width;
    const h = isQuarterTurn ? sourceSize.width : sourceSize.height;
    const ratio = Math.min(w, h) / Math.max(w, h);
    return Math.max(0.25, Math.min(1, Number((ratio * 0.88).toFixed(2))));
  }, [sourceSize, rotation]);

  const minZoom = Math.min(0.4, Number((fitZoom * 0.75).toFixed(2)));

  useEffect(() => {
    let active = true;
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
    setUseDuotone(false);
    setBgMode('transparent');
    setShapeMode('square');
    setCroppedAreaPixels(null);
    setPreviewDataUrl(null);
    setSaveError(null);
    setLoadError(null);
    setIsLoadingImage(true);
    setResolvedSrc(null);
    loadedImageRef.current = null;

    if (!imageSrc) {
      setIsLoadingImage(false);
      return;
    }

    normalizeCropSource(imageSrc)
      .then(async ({ resolvedSrc: nextSrc, width, height }) => {
        if (!active) return;
        const img = await loadImageElement(nextSrc);
        if (!active) return;
        loadedImageRef.current = img;
        setSourceSize({ width, height });
        setResolvedSrc(nextSrc);
        setIsLoadingImage(false);
      })
      .catch((err) => {
        if (!active) return;
        console.error('Erro ao carregar imagem no editor de logo:', err);
        setLoadError('Não foi possível abrir esta imagem. Use um arquivo PNG, JPG, WebP ou SVG válido.');
        setIsLoadingImage(false);
      });

    return () => {
      active = false;
    };
  }, [imageSrc]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isProcessing, onClose]);

  const onCropCompleteHandler = useCallback((_croppedArea: Area, areaPixels: Area) => {
    setCroppedAreaPixels(areaPixels);
  }, []);

  // Debounced live preview thumbnail so Duotone, Background, Shape, Rotation, and Crop are visible immediately
  useEffect(() => {
    const img = loadedImageRef.current;
    if (!img || !sourceSize || !isOpen) return;

    const effectiveCrop: CropRect =
      croppedAreaPixels && croppedAreaPixels.width > 0 && croppedAreaPixels.height > 0
        ? croppedAreaPixels
        : computeContainCropRect(sourceSize.width, sourceSize.height, 0.06);

    const timer = window.setTimeout(() => {
      try {
        const previewCanvas = renderLogoToCanvas(img, effectiveCrop, {
          outputSize: 128,
          rotation,
          applyDuotone: useDuotone,
          accentColor,
          bgMode,
          shapeMode,
        });
        if (previewCanvas) {
          setPreviewDataUrl(previewCanvas.toDataURL('image/png'));
        }
      } catch {
        // Ignore transient preview errors
      }
    }, 60);

    return () => window.clearTimeout(timer);
  }, [croppedAreaPixels, sourceSize, rotation, useDuotone, accentColor, bgMode, shapeMode, isOpen]);

  const handleFitLogo = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(fitZoom);
  };

  const handleResetAdjustments = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
    setUseDuotone(false);
    setBgMode('transparent');
    setShapeMode('square');
    setSaveError(null);
  };

  const handleRotate = () => {
    setRotation((prev) => (prev + 90) % 360);
  };

  const handleSave = async () => {
    const img = loadedImageRef.current;
    if (!img || !sourceSize) {
      setSaveError('A imagem ainda está carregando ou é inválida.');
      return;
    }

    const effectiveCrop: CropRect =
      croppedAreaPixels && croppedAreaPixels.width > 0 && croppedAreaPixels.height > 0
        ? croppedAreaPixels
        : computeContainCropRect(sourceSize.width, sourceSize.height, 0.06);

    try {
      setIsProcessing(true);
      setSaveError(null);

      const canvas = renderLogoToCanvas(img, effectiveCrop, {
        outputSize: MAX_LOGO_DIMENSION,
        rotation,
        applyDuotone: useDuotone,
        accentColor,
        bgMode,
        shapeMode,
      });

      if (!canvas) {
        throw new Error('Não foi possível processar a imagem recortada.');
      }

      const croppedImage = encodeOptimizedLogoCanvas(canvas);
      if (!croppedImage) {
        throw new Error('Falha ao codificar a logomarca.');
      }

      await onCropComplete(croppedImage);
      onClose();
    } catch (e) {
      console.error('Error processing/saving logo:', e);
      setSaveError(
        e instanceof Error && e.message
          ? e.message
          : 'Erro ao processar ou salvar a logomarca. Tente outra imagem.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const checkerboardStyle: React.CSSProperties = {
    backgroundImage:
      'linear-gradient(45deg, rgba(120,113,108,0.12) 25%, transparent 25%), linear-gradient(-45deg, rgba(120,113,108,0.12) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(120,113,108,0.12) 75%), linear-gradient(-45deg, transparent 75%, rgba(120,113,108,0.12) 75%)',
    backgroundSize: '16px 16px',
    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
  };

  const resolvedBgHex = resolveLogoBackgroundColor(bgMode, accentColor);

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Ajustar Logomarca"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={isProcessing ? undefined : onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="relative bg-white dark:bg-zinc-900 rounded-2xl sm:rounded-[28px] shadow-2xl w-full max-w-xl max-h-[92dvh] flex flex-col overflow-hidden border border-zinc-200 dark:border-zinc-800"
          >
            {/* Header */}
            <div className="px-5 py-4 sm:px-6 sm:py-5 flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 shrink-0">
              <div>
                <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-text-primary">
                  Editor de Logomarca
                </h2>
                <p className="text-[11px] text-text-muted mt-0.5">
                  Enquadre, escolha o fundo e visualize como ficará no aplicativo
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={isProcessing}
                aria-label="Fechar editor"
                className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              {/* Cropper Canvas */}
              <div
                className="relative w-full h-[240px] sm:h-[280px] rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-700"
                style={
                  resolvedBgHex
                    ? { backgroundColor: resolvedBgHex }
                    : checkerboardStyle
                }
              >
                {isLoadingImage ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-text-secondary bg-zinc-50/80 dark:bg-zinc-900/80">
                    <Loader2 className="w-7 h-7 animate-spin" style={{ color: accentColor }} />
                    <span className="text-xs font-medium">Carregando imagem...</span>
                  </div>
                ) : loadError ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center bg-red-50/80 dark:bg-red-950/30 text-red-600 dark:text-red-300">
                    <AlertCircle className="w-8 h-8" />
                    <p className="text-xs sm:text-sm font-medium">{loadError}</p>
                  </div>
                ) : resolvedSrc ? (
                  <Cropper
                    image={resolvedSrc}
                    crop={crop}
                    zoom={zoom}
                    rotation={rotation}
                    minZoom={minZoom}
                    maxZoom={4}
                    aspect={1}
                    restrictPosition={false}
                    onCropChange={setCrop}
                    onCropComplete={onCropCompleteHandler}
                    onZoomChange={setZoom}
                    cropShape={shapeMode === 'round' ? 'round' : 'rect'}
                    showGrid={true}
                  />
                ) : null}
              </div>

              {/* Quick Framing & Zoom Bar */}
              <div className="space-y-3 bg-zinc-50 dark:bg-zinc-800/40 p-3.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(minZoom, Number((z - 0.15).toFixed(2))))}
                    disabled={isLoadingImage || !!loadError}
                    aria-label="Diminuir zoom"
                    className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-zinc-200/60 dark:hover:bg-zinc-700/60 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <input
                    type="range"
                    value={zoom}
                    min={minZoom}
                    max={4}
                    step={0.05}
                    aria-label="Zoom da logomarca"
                    disabled={isLoadingImage || !!loadError}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    className="flex-1 h-2 bg-zinc-200 dark:bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-[var(--accent)]"
                    style={{ accentColor }}
                  />
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(4, Number((z + 0.15).toFixed(2))))}
                    disabled={isLoadingImage || !!loadError}
                    aria-label="Aumentar zoom"
                    className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-zinc-200/60 dark:hover:bg-zinc-700/60 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <span className="text-[11px] font-mono tabular-nums text-text-muted w-10 text-right">
                    {Math.round(zoom * 100)}%
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleFitLogo}
                    disabled={isLoadingImage || !!loadError}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-text-primary hover:border-zinc-300 dark:hover:border-zinc-600 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Encaixar inteira
                  </button>
                  <button
                    type="button"
                    onClick={handleRotate}
                    disabled={isLoadingImage || !!loadError}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-text-primary hover:border-zinc-300 dark:hover:border-zinc-600 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Girar 90°
                  </button>
                  <button
                    type="button"
                    onClick={handleResetAdjustments}
                    disabled={isLoadingImage || !!loadError}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-text-secondary hover:text-text-primary transition-colors cursor-pointer disabled:opacity-40 ml-auto"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Resetar
                  </button>
                </div>
              </div>

              {/* Shape & Background & Duotone Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Shape */}
                <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-2">
                  <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider block">
                    Formato do Recorte
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShapeMode('square')}
                      className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        shapeMode === 'square'
                          ? 'bg-white dark:bg-zinc-900 text-text-primary border-zinc-300 dark:border-zinc-600 shadow-xs'
                          : 'border-transparent text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      <Square className="w-3.5 h-3.5" />
                      Quadrado
                    </button>
                    <button
                      type="button"
                      onClick={() => setShapeMode('round')}
                      className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        shapeMode === 'round'
                          ? 'bg-white dark:bg-zinc-900 text-text-primary border-zinc-300 dark:border-zinc-600 shadow-xs'
                          : 'border-transparent text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      <Circle className="w-3.5 h-3.5" />
                      Redondo
                    </button>
                  </div>
                </div>

                {/* Background */}
                <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-2">
                  <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider block">
                    Preenchimento do Fundo
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {BG_OPTIONS.map((opt) => {
                      const active = bgMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setBgMode(opt.id)}
                          title={opt.label}
                          className={`flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-xl text-[10px] font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-white dark:bg-zinc-900 text-text-primary border-zinc-300 dark:border-zinc-600 shadow-xs'
                              : 'border-transparent text-text-secondary hover:text-text-primary'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded-full border ${
                              opt.swatchClass || 'border-zinc-300 dark:border-zinc-600'
                            }`}
                            style={
                              opt.id === 'transparent'
                                ? checkerboardStyle
                                : opt.id === 'accent'
                                  ? { backgroundColor: accentColor }
                                  : undefined
                            }
                          />
                          <span className="truncate max-w-full">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Duotone Toggle */}
              <label className="flex items-center justify-between gap-3 p-3.5 bg-zinc-50 dark:bg-zinc-800/40 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 cursor-pointer">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${accentColor}18`, color: accentColor }}
                  >
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs sm:text-sm font-semibold text-text-primary block">
                      Aplicar Filtro Duotone
                    </span>
                    <span className="text-[11px] text-text-muted block truncate">
                      Harmoniza a logomarca com a cor principal do aplicativo
                    </span>
                  </div>
                </div>
                <div className="relative inline-flex items-center shrink-0">
                  <input
                    type="checkbox"
                    checked={useDuotone}
                    onChange={(e) => setUseDuotone(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div
                    className="w-11 h-6 bg-zinc-200 dark:bg-zinc-700 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-transform"
                    style={useDuotone ? { backgroundColor: accentColor } : undefined}
                  />
                </div>
              </label>

              {/* Live Multi-Context Preview */}
              {previewDataUrl && !loadError && (
                <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-2.5">
                  <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider block">
                    Pré-visualização em Tempo Real
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {/* Light header preview */}
                    <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#ffffff] border border-zinc-200">
                      <div className="w-8 h-8 rounded-lg border border-zinc-200 overflow-hidden shrink-0 flex items-center justify-center bg-white">
                        <img src={previewDataUrl} alt="Preview claro" className="w-full h-full object-contain" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 truncate">OdontoAdmin</p>
                        <p className="text-[10px] text-zinc-500 truncate">Menu Claro</p>
                      </div>
                    </div>

                    {/* Dark header preview */}
                    <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#1a1816] border border-zinc-800">
                      <div className="w-8 h-8 rounded-lg border border-zinc-700 overflow-hidden shrink-0 flex items-center justify-center bg-[#1a1816]">
                        <img src={previewDataUrl} alt="Preview escuro" className="w-full h-full object-contain" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-100 truncate">OdontoAdmin</p>
                        <p className="text-[10px] text-zinc-400 truncate">Menu Escuro</p>
                      </div>
                    </div>

                    {/* Print header preview */}
                    <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white border border-zinc-200">
                      <img src={previewDataUrl} alt="Preview timbre" className="w-8 h-8 object-contain rounded shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[11px] font-serif font-bold text-slate-900 truncate">
                          {clinicName || 'Consultório'}
                        </p>
                        <p className="text-[9px] uppercase tracking-wider text-slate-500 truncate">
                          Timbre PDF
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {saveError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs font-medium text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{saveError}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-4 sm:px-6 border-t border-zinc-100 dark:border-zinc-800 flex justify-end gap-3 bg-zinc-50 dark:bg-zinc-900 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={isProcessing}
                className="px-5 py-2.5 rounded-xl font-semibold text-sm text-text-secondary hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={isProcessing || isLoadingImage || !!loadError}
                style={{ backgroundColor: accentColor }}
                className="px-5 py-2.5 text-white rounded-xl font-semibold text-sm hover:opacity-95 active:scale-95 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    Salvar Logomarca
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
