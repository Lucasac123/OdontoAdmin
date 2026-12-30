import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  RadiographicExam,
  RadiographicFinding,
  RadiographicMeasurement,
} from '../../data/radiologyMockData';
import type { ExamAnalysisProgress } from '../../services/visualDiagnosticService';
import { SVGSegmentationLayer } from './SVGSegmentationLayer';
import { DentalArchBottomBar } from './DentalArchBottomBar';
import { STLStageViewer } from './STLStageViewer';
import {
  WebGLRadiographCanvas,
  RADIOLOGY_PRESETS,
  type RadiologyPresetId,
} from './WebGLRadiographCanvas';
import {
  ClinicalMeasurementLayer,
  type MeasurementToolType,
} from './ClinicalMeasurementLayer';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Sliders,
  Sun,
  Contrast,
  Layers,
  Move,
  Scan,
  Upload,
  Plus,
  Loader2,
  Cuboid,
  Stethoscope,
  Hash,
  Crosshair,
  X,
  Search,
  Ruler,
  Activity,
} from 'lucide-react';

interface RadiographyCanvasStageProps {
  exams?: RadiographicExam[];
  exam?: RadiographicExam | null;
  selectedFinding: RadiographicFinding | null;
  onSelectFinding: (finding: RadiographicFinding) => void;
  selectedTooth: number | null;
  onSelectTooth: (toothNumber: number) => void;
  onSelectExam?: (exam: RadiographicExam) => void;
  onQuickUpload?: () => void;
  onDropFile?: (file: File) => void;
  onRetryAnalysis?: (exam: RadiographicExam) => void;
  onDismissError?: () => void;
  onUpdateFindingBox?: (findingId: string, newBox2d: [number, number, number, number]) => void;
  onAddMeasurement?: (measurement: RadiographicMeasurement) => void;
  onRemoveMeasurement?: (measurementId: string) => void;
  isUploading?: boolean;
  isStreamingFindings?: boolean;
  analysisProgress?: ExamAnalysisProgress | null;
  isBackgroundRefining?: boolean;
  onCancelAnalysis?: () => void;
  showRejected?: boolean;
}

const QUADRANT_CENTERS: Record<'Q1' | 'Q2' | 'Q3' | 'Q4', { cx: number; cy: number }> = {
  Q1: { cx: 280, cy: 290 },
  Q2: { cx: 720, cy: 290 },
  Q3: { cx: 720, cy: 710 },
  Q4: { cx: 280, cy: 710 },
};

function getCentroid(points?: { x: number; y: number }[]): { x: number; y: number } | null {
  if (!points || points.length === 0) return null;
  const sum = points.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / points.length, y: sum.y / points.length };
}

export const RadiographyCanvasStage: React.FC<RadiographyCanvasStageProps> = ({
  exams = [],
  exam,
  selectedFinding,
  onSelectFinding,
  selectedTooth,
  onSelectTooth,
  onSelectExam,
  onQuickUpload,
  onDropFile,
  onRetryAnalysis,
  onDismissError,
  onUpdateFindingBox,
  onAddMeasurement,
  onRemoveMeasurement,
  isUploading = false,
  isStreamingFindings = false,
  analysisProgress = null,
  isBackgroundRefining = false,
  onCancelAnalysis,
  showRejected = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageContentRef = useRef<HTMLDivElement>(null);
  const [imageSize, setImageSize] = useState<{ width: number; height: number }>({
    width: 1000,
    height: 500,
  });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isFileDragging, setIsFileDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const pinchStartRef = useRef<{
    distance: number;
    zoom: number;
    pan: { x: number; y: number };
    midX: number;
    midY: number;
  } | null>(null);

  // WebGL Negatoscope image filters & workstation presets
  const [preset, setPreset] = useState<RadiologyPresetId>('default');
  const [isInverted, setIsInverted] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [gamma, setGamma] = useState(1.0);
  const [sharpen, setSharpen] = useState(0);
  const [loupeEnabled, setLoupeEnabled] = useState(false);
  const [activeMeasurementTool, setActiveMeasurementTool] = useState<MeasurementToolType>('none');
  const [calibrationPxPerMm, setCalibrationPxPerMm] = useState<number | undefined>(undefined);
  const [localMeasurements, setLocalMeasurements] = useState<RadiographicMeasurement[]>([]);

  const [overlayOpacity, setOverlayOpacity] = useState(0.9);
  const [showFilterControls, setShowFilterControls] = useState(false);
  const [showOdontogramBar, setShowOdontogramBar] = useState(false);
  const [showToothMap, setShowToothMap] = useState(true);
  const [isEditMode, setIsEditMode] = useState(false);
  // While adjusting (visual-filters panel open or edit/adjust mode on), photo
  // pan/zoom gestures are locked so moving sliders or box handles never drags
  // or zooms the image along with them.
  const photoGesturesLocked = showFilterControls || isEditMode;

  const [visibleLayers, setVisibleLayers] = useState({
    caries: true,
    nerve: true,
    bone: true,
    teeth: true,
  });

  const [hoveredFindingId, setHoveredFindingId] = useState<string | null>(null);
  const prevToothExamIdRef = useRef<string | null>(null);
  const prevFindingExamIdRef = useRef<string | null>(null);

  const applyPreset = useCallback((nextPreset: RadiologyPresetId) => {
    const cfg = RADIOLOGY_PRESETS[nextPreset];
    setPreset(nextPreset);
    setBrightness(cfg.brightness);
    setContrast(cfg.contrast);
    setGamma(cfg.gamma);
    setSharpen(cfg.sharpen);
    setIsInverted(cfg.isInverted);
  }, []);

  // Reset ALL viewport/filter/tool state cleanly when switching exams
  useEffect(() => {
    const defaultCfg = RADIOLOGY_PRESETS.default;
    setPreset('default');
    setBrightness(defaultCfg.brightness);
    setContrast(defaultCfg.contrast);
    setGamma(defaultCfg.gamma);
    setSharpen(defaultCfg.sharpen);
    setIsInverted(defaultCfg.isInverted);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setLoupeEnabled(false);
    setActiveMeasurementTool('none');
    setCalibrationPxPerMm(undefined);
    setLocalMeasurements([]);
    setIsEditMode(false);
    setImageSize({ width: 1000, height: 500 });
  }, [exam?.id]);

  // Keep odontogram & tooth map visibility synced as findings/teeth stream or load
  useEffect(() => {
    const hasToothFindings = Boolean(
      exam?.findings?.some(
        (f) => typeof f.toothNumber === 'number' && f.verificationStatus !== 'rejected'
      )
    );
    const hasDetectedTeeth = Boolean(exam?.detectedTeeth && exam.detectedTeeth.length > 0);
    setShowOdontogramBar(Boolean(exam && !exam.isStl && (hasToothFindings || hasDetectedTeeth)));
    if (hasDetectedTeeth) {
      setShowToothMap(true);
    } else if (!exam?.detectedTeeth?.length) {
      setShowToothMap(false);
    }
  }, [exam?.id, exam?.isStl, exam?.findings?.length, exam?.detectedTeeth?.length]);

  const handleImageLoad = useCallback((size: { width: number; height: number }) => {
    if (size.width > 0 && size.height > 0) {
      setImageSize(size);
    }
  }, []);

  const focusOnNormPoint = useCallback(
    (cx: number, cy: number, overrideZoom?: number) => {
      const targetZoom =
        overrideZoom ??
        (exam?.modality === 'radiodontica'
          ? 2.2
          : exam?.modality === 'periapical'
            ? 1.3
            : 1.6);
      const stageW =
        stageContentRef.current?.parentElement?.clientWidth ||
        stageContentRef.current?.clientWidth ||
        700;
      const stageH =
        stageContentRef.current?.parentElement?.clientHeight ||
        stageContentRef.current?.clientHeight ||
        360;
      // On narrow screens the desktop focus zoom crops the image badly;
      // cap it so the finding stays framed instead of pushed off-screen.
      const effectiveZoom = stageW < 640 ? Math.min(targetZoom, 1.3) : targetZoom;
      setZoom(effectiveZoom);
      setPan({
        x: (0.5 - cx / 1000) * stageW * effectiveZoom,
        y: (0.5 - cy / 1000) * stageH * effectiveZoom,
      });
    },
    [exam?.modality]
  );

  const zoomToQuadrant = useCallback(
    (q: 'Q1' | 'Q2' | 'Q3' | 'Q4') => {
      const target = QUADRANT_CENTERS[q];
      focusOnNormPoint(target.cx, target.cy, 1.95);
    },
    [focusOnNormPoint]
  );

  // Non-passive wheel listener for smooth cursor-centered zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !exam || exam.isStl) return;

    const onWheel = (e: WheelEvent) => {
      // Wheel over the filters panel scrolls the panel, never zooms the photo.
      if ((e.target as HTMLElement | null)?.closest?.('[data-photo-gesture-lock]')) return;
      e.preventDefault();
      if (photoGesturesLocked) return;
      const rect = el.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      setZoom((prevZoom) => {
        const nextZoom = Math.min(Math.max(Number((prevZoom * factor).toFixed(3)), 0.7), 4.0);
        if (Math.abs(nextZoom - prevZoom) < 1e-4) return prevZoom;

        const dx = e.clientX - (rect.left + rect.width / 2);
        const dy = e.clientY - (rect.top + rect.height / 2);
        setPan((prevPan) => ({
          x: dx - ((dx - prevPan.x) / prevZoom) * nextZoom,
          y: dy - ((dy - prevPan.y) / prevZoom) * nextZoom,
        }));
        return nextZoom;
      });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [exam?.id, exam?.isStl, photoGesturesLocked]);

  // Block the browser's own pinch-zoom over the image: a two-finger gesture must
  // drive the radiograph zoom (see handleTouchMove), never zoom the app/page.
  // React attaches touch listeners passively, so preventDefault there cannot stop
  // the browser zoom; register a non-passive native listener (mainly for iOS Safari,
  // which also fires the proprietary gesturestart). The stage container also carries
  // touch-none (touch-action: none) so Chrome/Android never hijack the gesture.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !exam || exam.isStl) return;
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length >= 2) e.preventDefault();
    };
    const onGestureStart = (e: Event) => e.preventDefault();
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (el as any).addEventListener('gesturestart', onGestureStart);
    return () => {
      el.removeEventListener('touchmove', onTouchMove);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (el as any).removeEventListener('gesturestart', onGestureStart);
    };
  }, [exam?.id, exam?.isStl]);

  // Keyboard shortcuts (ignored when typing inside inputs/textareas/selects)
  useEffect(() => {
    if (!exam || exam.isStl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const k = e.key.toLowerCase();
      if (k === 'i') {
        e.preventDefault();
        applyPreset(preset === 'invert' ? 'default' : 'invert');
      } else if (k === 'l') {
        e.preventDefault();
        setLoupeEnabled((v) => !v);
      } else if (k === '1') {
        e.preventDefault();
        zoomToQuadrant('Q1');
      } else if (k === '2') {
        e.preventDefault();
        zoomToQuadrant('Q2');
      } else if (k === '3') {
        e.preventDefault();
        zoomToQuadrant('Q3');
      } else if (k === '4') {
        e.preventDefault();
        zoomToQuadrant('Q4');
      } else if (k === '0') {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else if (e.key === 'Escape') {
        setActiveMeasurementTool('none');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exam?.id, exam?.isStl, zoomToQuadrant, preset, applyPreset]);

  useEffect(() => {
    if (!exam) return;
    if (prevToothExamIdRef.current !== exam.id) {
      prevToothExamIdRef.current = exam.id;
      return;
    }
    if (isEditMode || !selectedTooth) return;
    const toothFinding = exam.findings?.find((f) => f.toothNumber === selectedTooth);
    const centroid = getCentroid(toothFinding?.overlay?.points);
    if (centroid) {
      focusOnNormPoint(centroid.x, centroid.y);
      return;
    }
    const mappedTooth = exam.detectedTeeth?.find((t) => t.toothNumber === selectedTooth);
    if (mappedTooth?.box2d) {
      const [y1, x1, y2, x2] = mappedTooth.box2d;
      focusOnNormPoint((x1 + x2) / 2, (y1 + y2) / 2);
    }
  }, [selectedTooth, exam?.id, isEditMode]);

  useEffect(() => {
    if (!exam) return;
    if (prevFindingExamIdRef.current !== exam.id) {
      prevFindingExamIdRef.current = exam.id;
      return;
    }
    if (isEditMode || !selectedFinding) return;
    const centroid = getCentroid(selectedFinding.overlay?.points);
    if (centroid) {
      focusOnNormPoint(centroid.x, centroid.y);
    }
  }, [selectedFinding?.id, exam?.id, isEditMode]);

  const handleDragOver = (e: React.DragEvent) => {
    if (!onDropFile) return;
    e.preventDefault();
    setIsFileDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) setIsFileDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!onDropFile) return;
    e.preventDefault();
    setIsFileDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) onDropFile(file);
  };

  if (!exam) {
    return (
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`flex-1 flex flex-col items-center justify-center h-full bg-zinc-100/80 dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 p-6 sm:p-10 text-center select-none relative transition-colors ${
          isFileDragging ? 'bg-indigo-50 dark:bg-indigo-950/30 ring-2 ring-inset ring-indigo-500' : ''
        }`}
      >
        <div className="max-w-md w-full border border-dashed border-zinc-300 dark:border-zinc-800 hover:border-indigo-400 dark:hover:border-indigo-500/60 rounded-3xl p-8 sm:p-10 bg-white/90 dark:bg-zinc-900/40 shadow-sm dark:shadow-none flex flex-col items-center transition-colors">
          <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 mb-5 shadow-inner">
            {isUploading ? <Loader2 className="w-8 h-8 animate-spin" /> : <Scan className="w-8 h-8" />}
          </div>

          <h3 className="text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
            {isUploading ? 'Analisando exame com IA...' : 'Diagnóstico Visual Inteligente'}
          </h3>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mb-6 leading-relaxed">
            Arraste ou envie uma radiografia, fotografia intraoral/extraoral, DICOM (.dcm) ou escaneamento 3D (.stl). A IA identifica o tipo de exame automaticamente.
          </p>

          {onQuickUpload && (
            <button
              type="button"
              onClick={onQuickUpload}
              disabled={isUploading}
              className="px-5 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              <span>{isUploading ? 'Processando...' : 'Enviar Exame ou Imagem'}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const handleMouseDown = (e: React.MouseEvent) => {
    if (exam.isStl || activeMeasurementTool !== 'none' || photoGesturesLocked) return;
    if (e.button === 0) {
      setIsDragging(true);
      setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (photoGesturesLocked) {
      if (isDragging) setIsDragging(false);
      return;
    }
    if (isDragging) {
      setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (exam.isStl || photoGesturesLocked) return;
    if (e.touches.length === 2) {
      // Pinch here zooms the radiograph, never the page/browser.
      e.preventDefault();
      setIsDragging(false);
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      pinchStartRef.current = {
        distance: Math.max(10, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY)),
        zoom,
        pan: { ...pan },
        midX: (t1.clientX + t2.clientX) / 2,
        midY: (t1.clientY + t2.clientY) / 2,
      };
      return;
    }
    if (e.touches.length === 1 && activeMeasurementTool === 'none') {
      setIsDragging(true);
      setDragStart({ x: e.touches[0].clientX - pan.x, y: e.touches[0].clientY - pan.y });
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (photoGesturesLocked) return;
    if (e.touches.length === 2) e.preventDefault();
    if (e.touches.length === 2 && pinchStartRef.current) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const scale = dist / pinchStartRef.current.distance;
      const nextZoom = Math.min(Math.max(Number((pinchStartRef.current.zoom * scale).toFixed(2)), 0.7), 4.0);
      const midX = (t1.clientX + t2.clientX) / 2;
      const midY = (t1.clientY + t2.clientY) / 2;
      setZoom(nextZoom);
      setPan({
        x: pinchStartRef.current.pan.x + (midX - pinchStartRef.current.midX),
        y: pinchStartRef.current.pan.y + (midY - pinchStartRef.current.midY),
      });
      return;
    }
    if (isDragging && e.touches.length === 1) {
      setPan({ x: e.touches[0].clientX - dragStart.x, y: e.touches[0].clientY - dragStart.y });
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
    pinchStartRef.current = null;
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    applyPreset('default');
  };

  const activeMeasurements = exam.measurements ?? localMeasurements;

  const handleAddMeasurementInternal = (m: RadiographicMeasurement) => {
    if (onAddMeasurement) {
      onAddMeasurement(m);
    } else {
      setLocalMeasurements((prev) => [...prev, m]);
    }
  };

  const handleRemoveMeasurementInternal = (id: string) => {
    if (onRemoveMeasurement) {
      onRemoveMeasurement(id);
    } else {
      setLocalMeasurements((prev) => prev.filter((m) => m.id !== id));
    }
  };

  const hasDeciduousBar =
    exam.dentitionType === 'mixed' ||
    exam.dentitionType === 'deciduous' ||
    exam.findings.some((f) => typeof f.toothNumber === 'number' && f.toothNumber >= 51) ||
    Boolean(exam.detectedTeeth?.some((t) => t.toothNumber >= 51));

  const stageMaxHeightClass = showOdontogramBar
    ? hasDeciduousBar
      ? 'max-h-[max(190px,calc(100vh-370px))]'
      : 'max-h-[max(170px,calc(100vh-295px))]'
    : 'max-h-[max(170px,calc(100vh-190px))]';

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex-1 flex flex-col h-full bg-zinc-100/90 dark:bg-zinc-950 overflow-hidden relative select-none"
    >
      {/* Drag overlay */}
      {isFileDragging && (
        <div className="absolute inset-0 z-40 bg-indigo-500/15 dark:bg-indigo-600/20 backdrop-blur-xs border-2 border-dashed border-indigo-400 flex items-center justify-center pointer-events-none">
          <div className="bg-white dark:bg-zinc-900 border border-indigo-300 dark:border-indigo-500/40 px-5 py-3 rounded-2xl text-xs font-bold text-zinc-800 dark:text-zinc-100 shadow-2xl">
            Solte para adicionar novo exame ao Diagnóstico Visual
          </div>
        </div>
      )}

      {/* Top Floating Pill Toolbar */}
      <div className="px-2.5 sm:px-3 pt-2 sm:pt-2.5 pb-1 z-20 flex flex-col gap-1.5 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2">
          {/* Left: Exam Title + Auto-detected Modality + Single-Row Switcher */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 w-full sm:w-auto sm:flex-1">
            <div className="bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full border border-zinc-200 dark:border-zinc-800 flex items-center gap-2 shadow-sm min-w-0 max-w-full">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  exam.aiError
                    ? 'bg-rose-500 dark:bg-rose-400'
                    : exam.isAiAnalyzed
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : 'bg-amber-500 dark:bg-amber-400'
                }`}
              />
              <span className="text-xs font-bold text-zinc-800 dark:text-zinc-100 truncate min-w-0 sm:max-w-[180px]">
                {exam.title}
              </span>
              <span className="inline-block text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-500/30 shrink-0 max-w-[130px] truncate">
                {exam.modalityLabel}
              </span>
            </div>

            {exams.length > 1 && onSelectExam && (
              <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto hide-scrollbar py-0.5 min-w-0 flex-1">
                {exams.map((item) => {
                  const isActive = item.id === exam.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectExam(item)}
                      className={`flex items-center gap-1.5 px-2 py-1 rounded-full border text-[10px] font-semibold transition-colors shrink-0 cursor-pointer backdrop-blur-md ${
                        isActive
                          ? 'bg-indigo-600/95 border-indigo-500 dark:border-indigo-400 text-white shadow-sm'
                          : 'bg-white/85 dark:bg-zinc-900/80 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-600'
                      }`}
                    >
                      {item.isStl ? (
                        <Cuboid className="w-3 h-3 shrink-0" />
                      ) : (
                        <img
                          src={item.imageUrl}
                          alt=""
                          className="w-3.5 h-3.5 rounded-full object-cover bg-black shrink-0"
                        />
                      )}
                      <span className="truncate max-w-[82px]">{item.title}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Core View Controls & Upload */}
          <div className="flex items-center justify-between sm:justify-start gap-0.5 sm:gap-1 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md p-1 rounded-full border border-zinc-200 dark:border-zinc-800 shadow-sm w-full sm:w-auto max-w-full overflow-x-auto hide-scrollbar shrink-0">
            {!exam.isStl && (
              <>
                <button
                  type="button"
                  onClick={() => setZoom((prev) => Math.min(prev + 0.25, 4.0))}
                  className="p-1.5 rounded-full text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                  title="Aproximar Zoom"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <span className="text-[10px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 px-1 min-w-[34px] text-center shrink-0">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((prev) => Math.max(prev - 0.25, 0.7))}
                  className="p-1.5 rounded-full text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                  title="Afastar Zoom"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleResetView}
                  className="p-1.5 rounded-full text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                  title="Redefinir visualização (0)"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>

                <div className="w-px h-4 bg-zinc-200 dark:bg-zinc-700/80 mx-0.5 shrink-0" />

                <button
                  type="button"
                  onClick={() => setLoupeEnabled((v) => !v)}
                  className={`px-2 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                    loupeEnabled
                      ? 'bg-cyan-600 text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                  title="Lupa HD 2.5× (Tecla L)"
                >
                  <Search className="w-3 h-3" />
                  <span className="hidden sm:inline">2.5×</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowFilterControls(!showFilterControls)}
                  className={`p-1.5 rounded-full transition-colors cursor-pointer shrink-0 ${
                    showFilterControls
                      ? 'bg-indigo-50 dark:bg-zinc-800 text-indigo-600 dark:text-indigo-400'
                      : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                  title="Brilho, contraste, gamma, nitidez e camadas IA"
                >
                  <Sliders className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowOdontogramBar((v) => !v)}
                  className={`p-1.5 rounded-full transition-colors cursor-pointer shrink-0 ${
                    showOdontogramBar
                      ? 'bg-emerald-50 dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400'
                      : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                  title="Alternar régua dental FDI"
                >
                  <Stethoscope className="w-3.5 h-3.5" />
                </button>

                {exam.detectedTeeth && exam.detectedTeeth.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowToothMap((v) => !v)}
                    className={`p-1.5 rounded-full transition-colors cursor-pointer shrink-0 ${
                      showToothMap
                        ? 'bg-indigo-50 dark:bg-zinc-800 text-indigo-600 dark:text-indigo-400'
                        : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                    title="Alternar mapa de numeração FDI sobre os dentes"
                  >
                    <Hash className="w-3.5 h-3.5" />
                  </button>
                )}

                {exam.findings.length > 0 && onUpdateFindingBox && (
                  <button
                    type="button"
                    onClick={() => setIsEditMode((v) => !v)}
                    className={`px-2 py-1 rounded-full text-[10px] font-semibold flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                      isEditMode
                        ? 'bg-amber-500 text-zinc-950 font-bold'
                        : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                    title="Ajustar manualmente a delimitação do achado selecionado"
                  >
                    <Crosshair className="w-3 h-3" />
                    <span className="hidden md:inline">Ajustar</span>
                  </button>
                )}
              </>
            )}

            {onQuickUpload && (
              <button
                type="button"
                onClick={onQuickUpload}
                disabled={isUploading}
                className="px-2.5 py-1 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 ml-0.5 shrink-0"
                title="Enviar outro exame ou imagem"
              >
                {isUploading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{isUploading ? 'Analisando...' : 'Novo Exame'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Clinical Workstation Secondary Strip: Presets + Quadrant Zoom + Measurements */}
        {!exam.isStl && (
          <div className="flex flex-nowrap lg:flex-wrap items-center lg:justify-between gap-1.5 overflow-x-auto hide-scrollbar py-0.5 -mx-2.5 px-2.5 sm:mx-0 sm:px-0">
            {/* Presets */}
            <div className="flex items-center gap-1 bg-white/85 dark:bg-zinc-900/85 backdrop-blur-md px-1.5 py-0.5 rounded-full border border-zinc-200 dark:border-zinc-800 shadow-xs shrink-0">
              {(Object.keys(RADIOLOGY_PRESETS) as RadiologyPresetId[]).map((pId) => {
                const isActive = preset === pId;
                return (
                  <button
                    key={pId}
                    type="button"
                    onClick={() => applyPreset(pId)}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {RADIOLOGY_PRESETS[pId].label}
                  </button>
                );
              })}
            </div>

            {/* Quadrant Quick Zoom + Measurement Tools */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="flex items-center gap-0.5 bg-white/85 dark:bg-zinc-900/85 backdrop-blur-md px-1.5 py-0.5 rounded-full border border-zinc-200 dark:border-zinc-800 shadow-xs">
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                    zoom <= 1.05
                      ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                      : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                  title="Visão panorâmica 1× (Tecla 0)"
                >
                  1×
                </button>
                {(['Q1', 'Q2', 'Q3', 'Q4'] as const).map((q, idx) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => zoomToQuadrant(q)}
                    className="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold text-zinc-600 dark:text-zinc-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-600 dark:hover:text-indigo-300 cursor-pointer transition-colors"
                    title={`Focar ${q} (Tecla ${idx + 1})`}
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-0.5 bg-white/85 dark:bg-zinc-900/85 backdrop-blur-md px-1.5 py-0.5 rounded-full border border-zinc-200 dark:border-zinc-800 shadow-xs">
                <button
                  type="button"
                  onClick={() =>
                    setActiveMeasurementTool((t) => (t === 'ruler' ? 'none' : 'ruler'))
                  }
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                    activeMeasurementTool === 'ruler'
                      ? 'bg-cyan-600 text-white'
                      : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                  title="Régua linear calibrada (MF 1.27×)"
                >
                  <Ruler className="w-3 h-3" />
                  <span>Régua 1.27×</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setActiveMeasurementTool((t) =>
                      t === 'perio_ratio' ? 'none' : 'perio_ratio'
                    )
                  }
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                    activeMeasurementTool === 'perio_ratio'
                      ? 'bg-amber-600 text-white'
                      : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                  title="Razão periodontal JCE / Crista / Ápice (%)"
                >
                  <Activity className="w-3 h-3" />
                  <span>Perio %</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Non-overlapping Status & Error Flow Strip */}
      {(isUploading || exam.aiError) && (
        <div className="px-3 pb-1.5 z-20 flex flex-col items-center gap-1.5 shrink-0">
          {isUploading && (
            <div className="w-full max-w-md bg-white/95 dark:bg-zinc-900/95 border border-indigo-200 dark:border-indigo-500/40 backdrop-blur-md px-4 py-2 rounded-2xl shadow-md space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 font-semibold text-zinc-800 dark:text-zinc-100 min-w-0 truncate">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500 shrink-0" />
                  <span className="truncate">{analysisProgress?.label || 'Analisando exame com IA...'}</span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {analysisProgress && analysisProgress.totalSteps > 1 && (
                    <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                      {analysisProgress.stepIndex}/{analysisProgress.totalSteps}
                    </span>
                  )}
                  {onCancelAnalysis && (
                    <button
                      type="button"
                      onClick={onCancelAnalysis}
                      className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-zinc-700 dark:text-zinc-200 hover:text-rose-600 dark:hover:text-rose-300 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      Cancelar
                    </button>
                  )}
                </div>
              </div>
              {analysisProgress && analysisProgress.totalSteps > 0 && (
                <div className="w-full h-1 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 dark:bg-indigo-400 transition-[width] duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(12, Math.round((analysisProgress.stepIndex / analysisProgress.totalSteps) * 100))
                      )}%`,
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {!isUploading && exam.aiError && (
            <div className="w-full max-w-xl bg-rose-50/95 dark:bg-rose-950/90 border border-rose-200 dark:border-rose-500/50 backdrop-blur-md text-rose-800 dark:text-rose-100 px-4 py-2 rounded-xl shadow-md flex items-center justify-between gap-3 overflow-hidden text-xs">
              <span className="flex-1 min-w-0 break-words overflow-hidden font-medium leading-snug">
                Análise IA indisponível: {exam.aiError}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {onRetryAnalysis && (
                  <button
                    type="button"
                    onClick={() => onRetryAnalysis(exam)}
                    disabled={isUploading}
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    Reanalisar com IA
                  </button>
                )}
                {onDismissError && (
                  <button
                    type="button"
                    onClick={onDismissError}
                    aria-label="Fechar aviso"
                    title="Fechar aviso"
                    className="p-1 rounded-lg text-rose-600 dark:text-rose-300 hover:bg-rose-200/60 dark:hover:bg-rose-900/60 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Viewport: 3D STL Stage or 2D Radiograph / Clinical Photo Stage */}
      {exam.isStl && exam.stlBase64 ? (
        <div className="flex-1 min-h-0 relative overflow-hidden">
          <STLStageViewer base64={exam.stlBase64} label={exam.modalityLabel} />
        </div>
      ) : (
        <div
          ref={containerRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className={`flex-1 min-h-0 relative overflow-hidden flex items-center justify-center touch-none ${
            activeMeasurementTool !== 'none'
              ? 'cursor-crosshair'
              : photoGesturesLocked
                ? 'cursor-auto'
                : isDragging
                  ? 'cursor-grabbing'
                  : 'cursor-grab'
          }`}
        >
          {/* Filter & Layer Customizer Popover anchored cleanly inside canvas stage */}
          {showFilterControls && (
            <div
              data-photo-gesture-lock
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
              onTouchCancel={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
              className="absolute top-2 right-3 z-30 w-72 touch-pan-y bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-2xl space-y-3.5 text-xs text-zinc-700 dark:text-zinc-200 max-h-[calc(100%-1rem)] overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
                <span className="font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" /> Ajustes Visuais
                </span>
                <button
                  type="button"
                  onClick={() => setShowFilterControls(false)}
                  className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white text-xs cursor-pointer"
                >
                  Fechar
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  <span className="flex items-center gap-1">
                    <Sun className="w-3 h-3" /> Brilho
                  </span>
                  <span>{brightness}%</span>
                </div>
                <input
                  type="range"
                  min="50"
                  max="180"
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full accent-indigo-500 h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-lg"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  <span className="flex items-center gap-1">
                    <Contrast className="w-3 h-3" /> Contraste
                  </span>
                  <span>{contrast}%</span>
                </div>
                <input
                  type="range"
                  min="60"
                  max="200"
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-full accent-indigo-500 h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-lg"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  <span>Gamma</span>
                  <span>{gamma.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.55"
                  max="1.65"
                  step="0.05"
                  value={gamma}
                  onChange={(e) => setGamma(Number(e.target.value))}
                  className="w-full accent-indigo-500 h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-lg"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  <span>Nitidez (Unsharp)</span>
                  <span>{Math.round(sharpen * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1.5"
                  step="0.05"
                  value={sharpen}
                  onChange={(e) => setSharpen(Number(e.target.value))}
                  className="w-full accent-indigo-500 h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-lg"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  <span className="flex items-center gap-1">
                    <Layers className="w-3 h-3" /> Opacidade das Máscaras IA
                  </span>
                  <span>{Math.round(overlayOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={overlayOpacity}
                  onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                  className="w-full accent-pink-500 h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded-lg"
                />
              </div>

              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5">
                <span className="text-[10px] font-mono tabular-nums uppercase text-zinc-500 dark:text-zinc-400 font-bold block">
                  Camadas Anatômicas
                </span>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={visibleLayers.caries}
                      onChange={(e) => setVisibleLayers((v) => ({ ...v, caries: e.target.checked }))}
                      className="rounded text-pink-500 focus:ring-0 bg-zinc-100 dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-pink-600 dark:text-pink-300">Lesões / Cáries</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={visibleLayers.nerve}
                      onChange={(e) => setVisibleLayers((v) => ({ ...v, nerve: e.target.checked }))}
                      className="rounded text-emerald-500 focus:ring-0 bg-zinc-100 dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-emerald-600 dark:text-emerald-300">Estruturas</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={visibleLayers.bone}
                      onChange={(e) => setVisibleLayers((v) => ({ ...v, bone: e.target.checked }))}
                      className="rounded text-cyan-500 focus:ring-0 bg-zinc-100 dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-cyan-600 dark:text-cyan-300">Tecido Ósseo</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={visibleLayers.teeth}
                      onChange={(e) => setVisibleLayers((v) => ({ ...v, teeth: e.target.checked }))}
                      className="rounded text-purple-500 focus:ring-0 bg-zinc-100 dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700"
                    />
                    <span className="text-purple-600 dark:text-purple-300">Dentes</span>
                  </label>

                  {exam.detectedTeeth && exam.detectedTeeth.length > 0 && (
                    <label className="flex items-center gap-2 cursor-pointer col-span-2 pt-1 border-t border-zinc-200 dark:border-zinc-800/80">
                      <input
                        type="checkbox"
                        checked={showToothMap}
                        onChange={(e) => setShowToothMap(e.target.checked)}
                        className="rounded text-indigo-500 focus:ring-0 bg-zinc-100 dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700"
                      />
                      <span className="text-indigo-600 dark:text-indigo-300">Contorno de Todos os Dentes (Mapa FDI)</span>
                    </label>
                  )}
                </div>
              </div>
            </div>
          )}

          <div
            ref={stageContentRef}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
              transition: isDragging ? 'none' : 'transform 0.15s ease-out',
            }}
            className="inline-block relative leading-none"
          >
            <WebGLRadiographCanvas
              src={exam.imageUrl}
              alt={exam.title}
              brightness={brightness}
              contrast={contrast}
              gamma={gamma}
              sharpen={sharpen}
              isInverted={isInverted}
              loupeEnabled={loupeEnabled}
              onImageLoad={handleImageLoad}
              className={`block w-auto h-auto ${stageMaxHeightClass} max-w-[calc(100vw-24px)] lg:max-w-full rounded-lg shadow-xl dark:shadow-2xl ring-1 ring-black/10 dark:ring-white/5 select-none`}
            />

            <SVGSegmentationLayer
              findings={exam.findings}
              selectedFindingId={selectedFinding?.id || null}
              hoveredFindingId={hoveredFindingId}
              onSelectFinding={onSelectFinding}
              onHoverFinding={setHoveredFindingId}
              visibleLayers={visibleLayers}
              overlayOpacity={overlayOpacity}
              imageSize={imageSize}
              imageUrl={exam.imageUrl}
              modality={exam.modality}
              detectedTeeth={exam.detectedTeeth}
              showToothMap={showToothMap}
              showRejected={showRejected}
              selectedTooth={selectedTooth}
              onSelectTooth={onSelectTooth}
              isEditMode={isEditMode}
              onUpdateFindingBox={onUpdateFindingBox}
            />

            <ClinicalMeasurementLayer
              activeTool={activeMeasurementTool}
              measurements={activeMeasurements}
              imageWidth={imageSize.width}
              imageHeight={imageSize.height}
              calibrationPxPerMm={calibrationPxPerMm}
              onAddMeasurement={handleAddMeasurementInternal}
              onRemoveMeasurement={handleRemoveMeasurementInternal}
              onCalibrateMm={(pxPerMm) => setCalibrationPxPerMm(pxPerMm)}
            />
          </div>

          {( (isStreamingFindings && isUploading) || isEditMode || (!isUploading && isBackgroundRefining) ) && (
            <div className="absolute bottom-2 right-3 z-20 flex flex-col items-end gap-1.5 pointer-events-none">
              {isStreamingFindings && isUploading && (
                <div className="bg-indigo-950/90 text-indigo-100 border border-indigo-400/50 px-3 py-1 rounded-full text-[11px] font-semibold shadow-lg flex items-center gap-1.5 backdrop-blur-md">
                  <Loader2 className="w-3 h-3 animate-spin text-indigo-300" />
                  <span>Detectando achados ao vivo...</span>
                </div>
              )}

              {isEditMode && (
                <div className="bg-amber-500/95 text-zinc-950 px-3 py-1 rounded-full text-[11px] font-bold shadow-lg">
                  Modo ajuste: arraste a marcação selecionada ou os cantos para reposicionar
                </div>
              )}

              {!isUploading && isBackgroundRefining && (
                <div className="bg-zinc-900/90 dark:bg-zinc-800/95 text-zinc-100 border border-indigo-500/40 px-3 py-1 rounded-full text-[11px] font-medium shadow-lg flex items-center gap-1.5 backdrop-blur-md">
                  <Loader2 className="w-3 h-3 animate-spin text-indigo-400" />
                  <span>Refinando zoom em segundo plano...</span>
                </div>
              )}
            </div>
          )}

          <div className="hidden xl:flex absolute bottom-2 left-3 text-[10px] font-mono tabular-nums text-zinc-500/80 pointer-events-none items-center gap-1.5">
            <Move className="w-3 h-3" />
            <span>Scroll: Zoom · I: Inverter · L: Lupa · 1–4: Q1–Q4 · 0: Reset</span>
          </div>
        </div>
      )}

      {/* Optional Bottom Dental Arch Bar */}
      {showOdontogramBar && !exam.isStl && (
        <DentalArchBottomBar
          findings={exam.findings}
          detectedTeeth={exam.detectedTeeth}
          dentitionType={exam.dentitionType}
          selectedTooth={selectedTooth}
          onSelectTooth={onSelectTooth}
        />
      )}
    </div>
  );
};
