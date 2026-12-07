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
  Eraser,
  Crop,
  Palette,
  Moon,
  Smartphone,
  ShieldCheck,
} from 'lucide-react';
import {
  MAX_LOGO_DIMENSION,
  HORIZONTAL_LOGO_WIDTH,
  HORIZONTAL_LOGO_HEIGHT,
  LogoBackgroundMode,
  LogoShapeMode,
  LogoSlot,
  CropRect,
  ExtractedBrandColor,
  PwaIconBundle,
  hexToRgb,
  computeDuotonePixel,
  computeDarkModeLightenedPixel,
  extractPaletteFromRgba,
  removeSolidBackgroundFromRgba,
  computeOpaqueBoundingBox,
  encodeOptimizedLogoCanvas,
  generatePwaIconBundleFromCanvas,
  resolveLogoBackgroundColor,
  computeIntersectedDrawMapping,
  computeContainCropRect,
  formatPwaShortName,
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

export interface CropCompletePayload {
  dataUrl: string;
  pwaBundle?: PwaIconBundle;
  extractedColors: ExtractedBrandColor[];
  maskableBgHex: string;
}

interface ImageCropperModalProps {
  isOpen: boolean;
  onClose: () => void;
  imageSrc: string;
  slot?: LogoSlot;
  onCropComplete: (
    croppedImageBase64: string,
    meta?: CropCompletePayload
  ) => Promise<void> | void;
  accentColor: string;
  onApplyAccentColor?: (hex: string) => void;
  clinicName?: string;
  brandAppName?: string;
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

async function normalizeCropSource(src: string): Promise<{
  resolvedSrc: string;
  width: number;
  height: number;
}> {
  const img = await loadImageElement(src);
  const naturalW = img.naturalWidth || img.width || 0;
  const naturalH = img.naturalHeight || img.height || 0;
  const isSvg =
    src.startsWith('data:image/svg+xml') || src.toLowerCase().includes('.svg');

  if (!isSvg && naturalW > 0 && naturalH > 0) {
    return { resolvedSrc: src, width: naturalW, height: naturalH };
  }

  const targetW = naturalW > 0 ? Math.min(1200, Math.max(512, naturalW)) : 512;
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

function buildProcessedSourceCanvas(
  rawImg: HTMLImageElement,
  options: { removeBg: boolean; bgTolerance: number; autoTrim: boolean }
): { canvas: HTMLCanvasElement; palette: ExtractedBrandColor[] } {
  const naturalW = rawImg.naturalWidth || rawImg.width || 512;
  const naturalH = rawImg.naturalHeight || rawImg.height || 512;

  // Cap working canvas at 1024px max side so background removal & auto-trim stay instant (<40ms)
  const maxWork = 1024;
  const scale = Math.min(1, maxWork / Math.max(naturalW, naturalH));
  const workW = Math.max(1, Math.round(naturalW * scale));
  const workH = Math.max(1, Math.round(naturalH * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = workW;
  workCanvas.height = workH;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { canvas: workCanvas, palette: [] };
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(rawImg, 0, 0, workW, workH);

  let imgData = ctx.getImageData(0, 0, workW, workH);

  if (options.removeBg) {
    const cleaned = removeSolidBackgroundFromRgba(imgData.data, workW, workH, {
      tolerance: options.bgTolerance,
      edgeSoftness: 14,
    });
    imgData = new ImageData(cleaned, workW, workH);
    ctx.putImageData(imgData, 0, 0);
  }

  const palette = extractPaletteFromRgba(imgData.data, workW, workH, 5);

  if (options.autoTrim) {
    const bbox = computeOpaqueBoundingBox(imgData.data, workW, workH, 16);
    if (bbox && (bbox.width < workW || bbox.height < workH)) {
      const pad = Math.max(4, Math.round(Math.max(bbox.width, bbox.height) * 0.04));
      const trimmedCanvas = document.createElement('canvas');
      trimmedCanvas.width = bbox.width + pad * 2;
      trimmedCanvas.height = bbox.height + pad * 2;
      const tCtx = trimmedCanvas.getContext('2d');
      if (tCtx) {
        tCtx.drawImage(
          workCanvas,
          bbox.x,
          bbox.y,
          bbox.width,
          bbox.height,
          pad,
          pad,
          bbox.width,
          bbox.height
        );
        return { canvas: trimmedCanvas, palette };
      }
    }
  }

  return { canvas: workCanvas, palette };
}

function renderLogoToCanvas(
  image: HTMLImageElement,
  pixelCrop: CropRect,
  options: {
    outputWidth: number;
    outputHeight: number;
    rotation: number;
    applyDuotone: boolean;
    applyDarkLighten: boolean;
    accentColor: string;
    bgMode: LogoBackgroundMode;
    shapeMode: LogoShapeMode;
  }
): HTMLCanvasElement | null {
  const {
    outputWidth,
    outputHeight,
    rotation,
    applyDuotone,
    applyDarkLighten,
    accentColor,
    bgMode,
    shapeMode,
  } = options;
  const naturalW = image.naturalWidth || image.width;
  const naturalH = image.naturalHeight || image.height;
  if (!naturalW || !naturalH) return null;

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

  const canvas = document.createElement('canvas');
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const mapping = computeIntersectedDrawMapping(
    pixelCrop,
    rotW,
    rotH,
    outputWidth,
    outputHeight
  );
  if (!mapping) return null;

  ctx.save();
  if (shapeMode === 'round' && outputWidth === outputHeight) {
    ctx.beginPath();
    ctx.arc(outputWidth / 2, outputHeight / 2, outputWidth / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
  }

  const bgColor = resolveLogoBackgroundColor(bgMode, accentColor);
  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, outputWidth, outputHeight);
  }

  if (applyDuotone || applyDarkLighten) {
    const fgCanvas = document.createElement('canvas');
    fgCanvas.width = outputWidth;
    fgCanvas.height = outputHeight;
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
      const imageData = fgCtx.getImageData(0, 0, outputWidth, outputHeight);
      const data = imageData.data;
      const accentRgb = hexToRgb(accentColor);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        const next = applyDuotone
          ? computeDuotonePixel(data[i], data[i + 1], data[i + 2], accentRgb)
          : computeDarkModeLightenedPixel(data[i], data[i + 1], data[i + 2]);
        data[i] = next.r;
        data[i + 1] = next.g;
        data[i + 2] = next.b;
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
  { id: 'transparent', label: 'Nenhum' },
  { id: 'white', label: 'Branco', swatchClass: 'bg-white border-zinc-300' },
  { id: 'dark', label: 'Escuro', swatchClass: 'bg-zinc-900 border-zinc-700' },
  { id: 'accent', label: 'Tema' },
];

const SLOT_META: Record<LogoSlot, { title: string; subtitle: string; aspect: number }> = {
  primary: {
    title: 'Editor de Ícone & Logomarca',
    subtitle: 'Alta definição (512px) com remoção de fundo, paleta automática e ícones PWA',
    aspect: 1,
  },
  dark: {
    title: 'Versão para Modo Escuro',
    subtitle: 'Ajuste ou clareie sua logomarca para máximo contraste no tema escuro',
    aspect: 1,
  },
  horizontal: {
    title: 'Logo Horizontal para Timbres e PDFs',
    subtitle: 'Formato amplo (3:1) ideal para cabeçalhos de receitas, atestados e orçamentos',
    aspect: 3,
  },
};

export const ImageCropperModal: React.FC<ImageCropperModalProps> = ({
  isOpen,
  onClose,
  imageSrc,
  slot = 'primary',
  onCropComplete,
  accentColor,
  onApplyAccentColor,
  clinicName = 'OdontoAdmin',
  brandAppName,
}) => {
  const isHorizontal = slot === 'horizontal';
  const slotInfo = SLOT_META[slot];
  const aspect = slotInfo.aspect;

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
  const [useDarkLighten, setUseDarkLighten] = useState(slot === 'dark');
  const [removeBg, setRemoveBg] = useState(false);
  const [bgTolerance, setBgTolerance] = useState(28);
  const [autoTrim, setAutoTrim] = useState(false);
  const [showPwaSafeZone, setShowPwaSafeZone] = useState(slot === 'primary');
  const [bgMode, setBgMode] = useState<LogoBackgroundMode>('transparent');
  const [shapeMode, setShapeMode] = useState<LogoShapeMode>('square');
  const [isProcessing, setIsProcessing] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [extractedColors, setExtractedColors] = useState<ExtractedBrandColor[]>([]);
  const [appliedColorHex, setAppliedColorHex] = useState<string | null>(null);

  const rawImageRef = useRef<HTMLImageElement | null>(null);
  const processedImageRef = useRef<HTMLImageElement | null>(null);

  const fitZoom = React.useMemo(() => {
    if (!sourceSize) return 0.9;
    const isQuarterTurn = ((rotation % 180) + 180) % 180 === 90;
    const w = isQuarterTurn ? sourceSize.height : sourceSize.width;
    const h = isQuarterTurn ? sourceSize.width : sourceSize.height;
    const imageAspect = w / Math.max(1, h);
    const ratio = imageAspect > aspect ? aspect / imageAspect : imageAspect / aspect;
    return Math.max(0.25, Math.min(1, Number((ratio * 0.88).toFixed(2))));
  }, [sourceSize, rotation, aspect]);

  const minZoom = Math.min(0.4, Number((fitZoom * 0.75).toFixed(2)));

  // Initial load of raw image when modal opens or imageSrc changes
  useEffect(() => {
    let active = true;
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
    setUseDuotone(false);
    setUseDarkLighten(slot === 'dark');
    setRemoveBg(false);
    setBgTolerance(28);
    setAutoTrim(false);
    setShowPwaSafeZone(slot === 'primary');
    setBgMode('transparent');
    setShapeMode('square');
    setCroppedAreaPixels(null);
    setPreviewDataUrl(null);
    setExtractedColors([]);
    setAppliedColorHex(null);
    setSaveError(null);
    setLoadError(null);
    setIsLoadingImage(true);
    setResolvedSrc(null);
    rawImageRef.current = null;
    processedImageRef.current = null;

    if (!imageSrc) {
      setIsLoadingImage(false);
      return;
    }

    normalizeCropSource(imageSrc)
      .then(async ({ resolvedSrc: nextSrc }) => {
        if (!active) return;
        const img = await loadImageElement(nextSrc);
        if (!active) return;
        rawImageRef.current = img;
        processedImageRef.current = img;

        const { canvas, palette } = buildProcessedSourceCanvas(img, {
          removeBg: false,
          bgTolerance: 28,
          autoTrim: false,
        });
        if (!active) return;
        setExtractedColors(palette);
        setSourceSize({ width: canvas.width, height: canvas.height });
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
  }, [imageSrc, slot]);

  // Reprocess source canvas when Remove Background / Tolerance / Auto-Trim toggles change
  useEffect(() => {
    const rawImg = rawImageRef.current;
    if (!rawImg || !isOpen) return;

    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const { canvas, palette } = buildProcessedSourceCanvas(rawImg, {
          removeBg,
          bgTolerance,
          autoTrim,
        });
        const processedDataUrl = canvas.toDataURL('image/png');
        const processedImg = await loadImageElement(processedDataUrl);
        if (!active) return;
        processedImageRef.current = processedImg;
        setSourceSize({ width: canvas.width, height: canvas.height });
        setResolvedSrc(processedDataUrl);
        if (palette.length > 0) {
          setExtractedColors(palette);
        }
        if (autoTrim) {
          setCrop({ x: 0, y: 0 });
        }
      } catch {
        // Ignore transient canvas processing errors
      }
    }, 55);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [removeBg, bgTolerance, autoTrim, isOpen]);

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

  // Debounced live preview thumbnail
  useEffect(() => {
    const img = processedImageRef.current;
    if (!img || !sourceSize || !isOpen) return;

    const effectiveCrop: CropRect =
      croppedAreaPixels && croppedAreaPixels.width > 0 && croppedAreaPixels.height > 0
        ? croppedAreaPixels
        : computeContainCropRect(sourceSize.width, sourceSize.height, 0.06, aspect);

    const timer = window.setTimeout(() => {
      try {
        const previewCanvas = renderLogoToCanvas(img, effectiveCrop, {
          outputWidth: isHorizontal ? 300 : 160,
          outputHeight: isHorizontal ? 100 : 160,
          rotation,
          applyDuotone: useDuotone,
          applyDarkLighten: useDarkLighten,
          accentColor,
          bgMode,
          shapeMode: isHorizontal ? 'square' : shapeMode,
        });
        if (previewCanvas) {
          setPreviewDataUrl(previewCanvas.toDataURL('image/png'));
        }
      } catch {
        // Ignore transient preview errors
      }
    }, 60);

    return () => window.clearTimeout(timer);
  }, [
    croppedAreaPixels,
    sourceSize,
    rotation,
    useDuotone,
    useDarkLighten,
    accentColor,
    bgMode,
    shapeMode,
    isOpen,
    isHorizontal,
    aspect,
  ]);

  const handleFitLogo = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(fitZoom);
  };

  const handleResetAdjustments = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
    setUseDuotone(false);
    setUseDarkLighten(slot === 'dark');
    setRemoveBg(false);
    setBgTolerance(28);
    setAutoTrim(false);
    setBgMode('transparent');
    setShapeMode('square');
    setSaveError(null);
  };

  const handleRotate = () => {
    setRotation((prev) => (prev + 90) % 360);
  };

  const handleSave = async () => {
    const img = processedImageRef.current;
    if (!img || !sourceSize) {
      setSaveError('A imagem ainda está carregando ou é inválida.');
      return;
    }

    const effectiveCrop: CropRect =
      croppedAreaPixels && croppedAreaPixels.width > 0 && croppedAreaPixels.height > 0
        ? croppedAreaPixels
        : computeContainCropRect(sourceSize.width, sourceSize.height, 0.06, aspect);

    try {
      setIsProcessing(true);
      setSaveError(null);

      const outputWidth = isHorizontal ? HORIZONTAL_LOGO_WIDTH : MAX_LOGO_DIMENSION;
      const outputHeight = isHorizontal ? HORIZONTAL_LOGO_HEIGHT : MAX_LOGO_DIMENSION;

      const canvas = renderLogoToCanvas(img, effectiveCrop, {
        outputWidth,
        outputHeight,
        rotation,
        applyDuotone: useDuotone,
        applyDarkLighten: useDarkLighten,
        accentColor,
        bgMode,
        shapeMode: isHorizontal ? 'square' : shapeMode,
      });

      if (!canvas) {
        throw new Error('Não foi possível processar a imagem recortada.');
      }

      const croppedImage = encodeOptimizedLogoCanvas(canvas);
      if (!croppedImage) {
        throw new Error('Falha ao codificar a logomarca.');
      }

      const maskableBgHex = resolveLogoBackgroundColor(bgMode, accentColor) || '#f6f4f0';
      const pwaBundle =
        slot === 'primary' ? generatePwaIconBundleFromCanvas(canvas, maskableBgHex) : undefined;

      await onCropComplete(croppedImage, {
        dataUrl: croppedImage,
        pwaBundle,
        extractedColors,
        maskableBgHex,
      });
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
  const displayShortName = formatPwaShortName(brandAppName || clinicName || 'OdontoAdmin');
  const maskablePreviewBg = resolvedBgHex || '#f6f4f0';

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={slotInfo.title}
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
            className="relative bg-white dark:bg-zinc-900 rounded-2xl sm:rounded-[28px] shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden border border-zinc-200 dark:border-zinc-800"
          >
            {/* Header */}
            <div className="px-5 py-4 sm:px-6 sm:py-5 flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 shrink-0">
              <div className="min-w-0 pr-3">
                <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-text-primary truncate">
                  {slotInfo.title}
                </h2>
                <p className="text-[11px] text-text-muted mt-0.5 truncate">{slotInfo.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={isProcessing}
                aria-label="Fechar editor"
                className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              {/* Cropper Canvas */}
              <div
                className="relative w-full h-[235px] sm:h-[270px] rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-700"
                style={
                  resolvedBgHex
                    ? { backgroundColor: resolvedBgHex }
                    : slot === 'dark'
                      ? { backgroundColor: '#1a1816' }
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
                  <>
                    <Cropper
                      image={resolvedSrc}
                      crop={crop}
                      zoom={zoom}
                      rotation={rotation}
                      minZoom={minZoom}
                      maxZoom={4}
                      aspect={aspect}
                      restrictPosition={false}
                      onCropChange={setCrop}
                      onCropComplete={onCropCompleteHandler}
                      onZoomChange={setZoom}
                      cropShape={!isHorizontal && shapeMode === 'round' ? 'round' : 'rect'}
                      showGrid={true}
                    />
                    {slot === 'primary' && showPwaSafeZone && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <div
                          className="w-[162px] h-[162px] sm:w-[186px] sm:h-[186px] rounded-full border-2 border-dashed border-emerald-400/90 shadow-[0_0_0_1px_rgba(0,0,0,0.25)]"
                          title="Área segura do ícone no Android"
                        />
                      </div>
                    )}
                  </>
                ) : null}
              </div>

              {/* Magic Tools Bar: Remove Background + Auto-Trim + Framing */}
              <div className="space-y-3 bg-zinc-50 dark:bg-zinc-800/40 p-3.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRemoveBg((v) => !v)}
                    disabled={isLoadingImage || !!loadError}
                    aria-pressed={removeBg}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-40 ${
                      removeBg
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-text-primary hover:border-zinc-300'
                    }`}
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    {removeBg ? 'Fundo removido' : 'Remover fundo'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setAutoTrim((v) => !v)}
                    disabled={isLoadingImage || !!loadError}
                    aria-pressed={autoTrim}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-40 ${
                      autoTrim
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100 shadow-xs'
                        : 'bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-text-primary hover:border-zinc-300'
                    }`}
                  >
                    <Crop className="w-3.5 h-3.5" />
                    Ajustar bordas
                  </button>

                  <button
                    type="button"
                    onClick={handleFitLogo}
                    disabled={isLoadingImage || !!loadError}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-text-primary hover:border-zinc-300 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Encaixar
                  </button>

                  <button
                    type="button"
                    onClick={handleRotate}
                    disabled={isLoadingImage || !!loadError}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-text-primary hover:border-zinc-300 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Girar 90°
                  </button>

                  {slot === 'primary' && (
                    <button
                      type="button"
                      onClick={() => setShowPwaSafeZone((v) => !v)}
                      aria-pressed={showPwaSafeZone}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        showPwaSafeZone
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                          : 'bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-text-secondary'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Zona segura PWA
                    </button>
                  )}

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

                {/* Background Removal Sensitivity Slider */}
                {removeBg && (
                  <div className="flex items-center gap-3 pt-1 border-t border-zinc-200/70 dark:border-zinc-700/70">
                    <span className="text-[11px] font-medium text-text-secondary whitespace-nowrap">
                      Sensibilidade do fundo:
                    </span>
                    <input
                      type="range"
                      min={10}
                      max={65}
                      step={2}
                      value={bgTolerance}
                      aria-label="Sensibilidade da remoção de fundo"
                      onChange={(e) => setBgTolerance(Number(e.target.value))}
                      className="flex-1 h-1.5 bg-zinc-200 dark:bg-zinc-700 rounded-lg appearance-none cursor-pointer"
                      style={{ accentColor: '#059669' }}
                    />
                    <span className="text-[11px] font-mono tabular-nums text-text-muted w-9 text-right">
                      {bgTolerance}%
                    </span>
                  </div>
                )}

                {/* Zoom Slider */}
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
                    className="flex-1 h-2 bg-zinc-200 dark:bg-zinc-700 rounded-lg appearance-none cursor-pointer"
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
              </div>

              {/* Suggestion 1: Auto-extracted Brand Palette */}
              {extractedColors.length > 0 && onApplyAccentColor && (
                <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Palette className="w-3.5 h-3.5 text-text-muted" />
                      <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                        Cores Detectadas na Logomarca
                      </span>
                    </div>
                    <span className="text-[10px] text-text-muted">
                      Clique para sincronizar o tema
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {extractedColors.map((swatch) => {
                      const isApplied =
                        appliedColorHex === swatch.hex ||
                        accentColor.toLowerCase() === swatch.hex.toLowerCase();
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          onClick={() => {
                            onApplyAccentColor(swatch.hex);
                            setAppliedColorHex(swatch.hex);
                          }}
                          className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                            isApplied
                              ? 'bg-white dark:bg-zinc-900 border-zinc-900 dark:border-zinc-100 text-text-primary shadow-xs'
                              : 'bg-white dark:bg-zinc-900/60 border-zinc-200 dark:border-zinc-700 text-text-secondary hover:border-zinc-400'
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded-full border border-black/10 shrink-0"
                            style={{ backgroundColor: swatch.hex }}
                          />
                          <span className="font-mono text-[11px] uppercase">{swatch.hex}</span>
                          {swatch.isRecommended && (
                            <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                              Ideal
                            </span>
                          )}
                          {isApplied && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Shape & Background Controls */}
              <div className={`grid grid-cols-1 ${isHorizontal ? '' : 'sm:grid-cols-2'} gap-3`}>
                {!isHorizontal && (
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
                )}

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

              {/* Filter Toggles: Dark Mode Auto-Lighten & Duotone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center justify-between gap-3 p-3 bg-zinc-50 dark:bg-zinc-800/40 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 cursor-pointer">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                      style={{ backgroundColor: `${accentColor}18`, color: accentColor }}
                    >
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-text-primary block">
                        Filtro Duotone
                      </span>
                      <span className="text-[10px] text-text-muted block truncate">
                        Harmoniza com a cor do tema
                      </span>
                    </div>
                  </div>
                  <div className="relative inline-flex items-center shrink-0">
                    <input
                      type="checkbox"
                      checked={useDuotone}
                      onChange={(e) => {
                        setUseDuotone(e.target.checked);
                        if (e.target.checked) setUseDarkLighten(false);
                      }}
                      className="sr-only peer"
                    />
                    <div
                      className="w-10 h-5.5 bg-zinc-200 dark:bg-zinc-700 rounded-full peer peer-checked:after:translate-x-4.5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4.5 after:w-4.5 after:transition-transform"
                      style={useDuotone ? { backgroundColor: accentColor } : undefined}
                    />
                  </div>
                </label>

                <label className="flex items-center justify-between gap-3 p-3 bg-zinc-50 dark:bg-zinc-800/40 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 cursor-pointer">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-zinc-900 text-zinc-100">
                      <Moon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-text-primary block">
                        Clarear p/ Modo Escuro
                      </span>
                      <span className="text-[10px] text-text-muted block truncate">
                        Destaca traços escuros no tema dark
                      </span>
                    </div>
                  </div>
                  <div className="relative inline-flex items-center shrink-0">
                    <input
                      type="checkbox"
                      checked={useDarkLighten}
                      onChange={(e) => {
                        setUseDarkLighten(e.target.checked);
                        if (e.target.checked) setUseDuotone(false);
                      }}
                      className="sr-only peer"
                    />
                    <div
                      className="w-10 h-5.5 bg-zinc-200 dark:bg-zinc-700 rounded-full peer peer-checked:after:translate-x-4.5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4.5 after:w-4.5 after:transition-transform"
                      style={useDarkLighten ? { backgroundColor: '#18181b' } : undefined}
                    />
                  </div>
                </label>
              </div>

              {/* Live Multi-Context + Phone Home Screen Previews */}
              {previewDataUrl && !loadError && (
                <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                      Pré-visualização Real (App, PDF & Tela Inicial)
                    </span>
                    {slot === 'primary' && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        <Smartphone className="w-3 h-3" />
                        PNG 192px + 512px + Maskable
                      </span>
                    )}
                  </div>

                  {isHorizontal ? (
                    <div className="p-3.5 rounded-xl bg-white border border-zinc-200 flex items-center justify-between gap-4">
                      <img
                        src={previewDataUrl}
                        alt="Prévia horizontal no cabeçalho PDF"
                        className="h-11 max-w-[200px] object-contain"
                      />
                      <div className="text-right min-w-0">
                        <p className="text-xs font-serif font-bold text-slate-900 truncate">
                          {clinicName || 'Consultório'}
                        </p>
                        <p className="text-[9px] uppercase tracking-wider text-slate-500">
                          Cabeçalho de Receituário & Orçamento
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {/* Light menu */}
                      <div className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-white border border-zinc-200">
                        <div className="w-8 h-8 rounded-lg border border-zinc-200 overflow-hidden shrink-0 flex items-center justify-center bg-white">
                          <img src={previewDataUrl} alt="Preview claro" className="w-full h-full object-contain" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-zinc-900 truncate">
                            {brandAppName || 'OdontoAdmin'}
                          </p>
                          <p className="text-[9px] text-zinc-500 truncate">Menu Claro</p>
                        </div>
                      </div>

                      {/* Dark menu */}
                      <div className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-[#1a1816] border border-zinc-800">
                        <div className="w-8 h-8 rounded-lg border border-zinc-700 overflow-hidden shrink-0 flex items-center justify-center bg-[#1a1816]">
                          <img src={previewDataUrl} alt="Preview escuro" className="w-full h-full object-contain" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-zinc-100 truncate">
                            {brandAppName || 'OdontoAdmin'}
                          </p>
                          <p className="text-[9px] text-zinc-400 truncate">Menu Escuro</p>
                        </div>
                      </div>

                      {/* Android Home Screen (Maskable Circle) */}
                      <div className="flex flex-col items-center justify-center py-2 px-2 rounded-xl bg-gradient-to-br from-slate-800 to-slate-950 border border-slate-700 text-center">
                        <div
                          className="w-10 h-10 rounded-full p-1.5 flex items-center justify-center shadow-md overflow-hidden"
                          style={{ backgroundColor: maskablePreviewBg }}
                        >
                          <img
                            src={previewDataUrl}
                            alt="Ícone Android"
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <p className="text-[9px] text-white/90 font-medium mt-1 truncate max-w-full">
                          {displayShortName}
                        </p>
                        <p className="text-[8px] text-slate-400">Android</p>
                      </div>

                      {/* iOS Home Screen (Squircle) */}
                      <div className="flex flex-col items-center justify-center py-2 px-2 rounded-xl bg-gradient-to-br from-sky-900/80 to-indigo-950 border border-indigo-800/60 text-center">
                        <div
                          className="w-10 h-10 rounded-[11px] p-1 flex items-center justify-center shadow-md overflow-hidden"
                          style={{ backgroundColor: maskablePreviewBg }}
                        >
                          <img
                            src={previewDataUrl}
                            alt="Ícone iOS"
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <p className="text-[9px] text-white/95 font-medium mt-1 truncate max-w-full">
                          {displayShortName}
                        </p>
                        <p className="text-[8px] text-indigo-300">iOS</p>
                      </div>
                    </div>
                  )}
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
                    Processando...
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
