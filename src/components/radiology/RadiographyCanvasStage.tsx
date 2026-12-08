import React, { useState, useRef, useEffect } from 'react';
import { RadiographicExam, RadiographicFinding } from '../../data/radiologyMockData';
import type { ExamAnalysisProgress } from '../../services/visualDiagnosticService';
import { SVGSegmentationLayer } from './SVGSegmentationLayer';
import { DentalArchBottomBar } from './DentalArchBottomBar';
import { STLStageViewer } from './STLStageViewer';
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
  onUpdateFindingBox?: (findingId: string, newBox2d: [number, number, number, number]) => void;
  isUploading?: boolean;
  analysisProgress?: ExamAnalysisProgress | null;
  isBackgroundRefining?: boolean;
  onCancelAnalysis?: () => void;
}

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
  onUpdateFindingBox,
  isUploading = false,
  analysisProgress = null,
  isBackgroundRefining = false,
  onCancelAnalysis,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [imageSize, setImageSize] = useState<{ width: number; height: number }>({
    width: 1000,
    height: 500,
  });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isFileDragging, setIsFileDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  // Negatoscope image filters
  const [isInverted, setIsInverted] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(112);
  const [overlayOpacity, setOverlayOpacity] = useState(0.9);
  const [showFilterControls, setShowFilterControls] = useState(false);
  const [showOdontogramBar, setShowOdontogramBar] = useState(false);
  const [showToothMap, setShowToothMap] = useState(true);
  const [isEditMode, setIsEditMode] = useState(false);

  const [visibleLayers, setVisibleLayers] = useState({
    caries: true,
    nerve: true,
    bone: true,
    teeth: true,
  });

  const [hoveredFindingId, setHoveredFindingId] = useState<string | null>(null);
  const prevToothExamIdRef = useRef<string | null>(null);
  const prevFindingExamIdRef = useRef<string | null>(null);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setIsEditMode(false);
    const imgEl = imgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth && imgEl.naturalHeight) {
      setImageSize({ width: imgEl.naturalWidth, height: imgEl.naturalHeight });
    }
    const hasToothFindings = Boolean(exam?.findings?.some((f) => typeof f.toothNumber === 'number'));
    const hasDetectedTeeth = Boolean(exam?.detectedTeeth && exam.detectedTeeth.length > 0);
    setShowOdontogramBar(Boolean(exam && !exam.isStl && (hasToothFindings || hasDetectedTeeth)));
    setShowToothMap(hasDetectedTeeth);
  }, [exam?.id, exam?.imageUrl]);

  const focusOnNormPoint = (cx: number, cy: number) => {
    const targetZoom =
      exam?.modality === 'radiodontica'
        ? 2.2
        : exam?.modality === 'periapical'
          ? 1.3
          : 1.6;
    const imgW = imgRef.current?.clientWidth || 700;
    const imgH = imgRef.current?.clientHeight || 360;
    setZoom(targetZoom);
    setPan({
      x: (0.5 - cx / 1000) * imgW * targetZoom,
      y: (0.5 - cy / 1000) * imgH * targetZoom,
    });
  };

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

  const handleWheel = (e: React.WheelEvent) => {
    if (exam.isStl) return;
    e.preventDefault();
    const zoomDelta = e.deltaY < 0 ? 0.15 : -0.15;
    setZoom((prev) => Math.min(Math.max(prev + zoomDelta, 0.7), 3.5));
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (exam.isStl) return;
    if (e.button === 0) {
      setIsDragging(true);
      setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging) {
      setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (exam.isStl) return;
    if (e.touches.length === 1) {
      setIsDragging(true);
      setDragStart({ x: e.touches[0].clientX - pan.x, y: e.touches[0].clientY - pan.y });
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (isDragging && e.touches.length === 1) {
      setPan({ x: e.touches[0].clientX - dragStart.x, y: e.touches[0].clientY - dragStart.y });
    }
  };

  const handleTouchEnd = () => setIsDragging(false);

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setBrightness(100);
    setContrast(112);
    setIsInverted(false);
  };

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
      <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        {/* Left: Exam Title + Auto-detected Modality + Multi-exam switcher */}
        <div className="flex flex-col gap-1.5 pointer-events-auto max-w-full">
          <div className="bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md px-3 py-1.5 rounded-full border border-zinc-200 dark:border-zinc-800 flex items-center gap-2 shadow-lg min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                exam.aiError ? 'bg-rose-500 dark:bg-rose-400' : exam.isAiAnalyzed ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-amber-500 dark:bg-amber-400'
              }`}
            />
            <span className="text-xs font-bold text-zinc-800 dark:text-zinc-100 truncate max-w-[120px] sm:max-w-[200px]">
              {exam.title}
            </span>
            <span className="text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-500/30 shrink-0">
              {exam.modalityLabel}
            </span>
          </div>

          {/* Compact Exam Switcher Strip when multiple exams exist */}
          {exams.length > 1 && onSelectExam && (
            <div className="flex items-center gap-1.5 overflow-x-auto max-w-[85vw] sm:max-w-[420px] hide-scrollbar py-0.5">
              {exams.map((item) => {
                const isActive = item.id === exam.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectExam(item)}
                    className={`flex items-center gap-1.5 px-2 py-1 rounded-full border text-[10px] font-semibold transition-colors shrink-0 cursor-pointer backdrop-blur-md ${
                      isActive
                        ? 'bg-indigo-600/95 border-indigo-500 dark:border-indigo-400 text-white shadow-md'
                        : 'bg-white/85 dark:bg-zinc-900/80 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-600'
                    }`}
                  >
                    {item.isStl ? (
                      <Cuboid className="w-3 h-3 shrink-0" />
                    ) : (
                      <img
                        src={item.imageUrl}
                        alt=""
                        className="w-4 h-4 rounded-full object-cover bg-black shrink-0"
                      />
                    )}
                    <span className="truncate max-w-[88px]">{item.title}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Minimalist Floating Controls Pill */}
        <div className="pointer-events-auto flex items-center gap-1 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md p-1 rounded-full border border-zinc-200 dark:border-zinc-800 shadow-lg">
          {!exam.isStl && (
            <>
              <button
                type="button"
                onClick={() => setZoom((prev) => Math.min(prev + 0.2, 3.5))}
                className="p-1.5 rounded-full text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Aproximar Zoom"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <span className="text-[10px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 px-1 min-w-[34px] text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((prev) => Math.max(prev - 0.2, 0.7))}
                className="p-1.5 rounded-full text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Afastar Zoom"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                className="p-1.5 rounded-full text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Redefinir visualização"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <div className="w-px h-4 bg-zinc-200 dark:bg-zinc-700/80 mx-0.5" />

              <button
                type="button"
                onClick={() => setIsInverted(!isInverted)}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  isInverted
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
                title="Inverter negatoscópio"
              >
                <Contrast className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setShowFilterControls(!showFilterControls)}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  showFilterControls
                    ? 'bg-indigo-50 dark:bg-zinc-800 text-indigo-600 dark:text-indigo-400'
                    : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
                title="Brilho, contraste e camadas IA"
              >
                <Sliders className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setShowOdontogramBar((v) => !v)}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  showOdontogramBar
                    ? 'bg-emerald-50 dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400'
                    : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
                title="Alternar régua dental FDI"
              >
                <Stethoscope className="w-4 h-4" />
              </button>

              {exam.detectedTeeth && exam.detectedTeeth.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowToothMap((v) => !v)}
                  className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                    showToothMap
                      ? 'bg-indigo-50 dark:bg-zinc-800 text-indigo-600 dark:text-indigo-400'
                      : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                  title="Alternar mapa de numeração FDI sobre os dentes"
                >
                  <Hash className="w-4 h-4" />
                </button>
              )}

              {exam.findings.length > 0 && onUpdateFindingBox && (
                <button
                  type="button"
                  onClick={() => setIsEditMode((v) => !v)}
                  className={`px-2 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                    isEditMode
                      ? 'bg-amber-500 text-zinc-950 font-bold'
                      : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                  title="Ajustar manualmente a delimitação do achado selecionado"
                >
                  <Crosshair className="w-3.5 h-3.5" />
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
              className="px-2.5 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 ml-0.5"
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

      {/* Live Step Progress & Cancel Banner */}
      {isUploading && (
        <div className="absolute top-16 left-4 right-4 z-30 max-w-md mx-auto bg-white/95 dark:bg-zinc-900/95 border border-indigo-200 dark:border-indigo-500/40 backdrop-blur-md px-4 py-2.5 rounded-2xl shadow-xl space-y-1.5">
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

      {/* Honest AI Error Banner */}
      {exam.aiError && (
        <div className="absolute top-16 left-4 right-4 z-20 max-w-xl mx-auto bg-rose-50/95 dark:bg-rose-950/90 border border-rose-200 dark:border-rose-500/50 backdrop-blur-md text-rose-800 dark:text-rose-100 px-4 py-2.5 rounded-xl shadow-xl flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="flex-1 min-w-[180px] font-medium">
            Análise IA indisponível: {exam.aiError}
          </span>
          {onRetryAnalysis && (
            <button
              type="button"
              onClick={() => onRetryAnalysis(exam)}
              disabled={isUploading}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              {isUploading ? 'Analisando...' : 'Reanalisar com IA'}
            </button>
          )}
        </div>
      )}

      {/* Filter & Layer Customizer Popover */}
      {showFilterControls && !exam.isStl && (
        <div className="absolute top-16 right-4 z-30 w-72 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-zinc-200 dark:border-zinc-800 p-4 rounded-2xl shadow-2xl space-y-3.5 text-xs text-zinc-700 dark:text-zinc-200">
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

      {/* Main Viewport: 3D STL Stage or 2D Radiograph / Clinical Photo Stage */}
      {exam.isStl && exam.stlBase64 ? (
        <div className="flex-1 relative overflow-hidden">
          <STLStageViewer base64={exam.stlBase64} label={exam.modalityLabel} />
        </div>
      ) : (
        <div
          ref={containerRef}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className={`flex-1 relative overflow-hidden flex items-center justify-center ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
              transition: isDragging ? 'none' : 'transform 0.15s ease-out',
            }}
            className="inline-block relative leading-none"
          >
            <img
              ref={imgRef}
              src={exam.imageUrl}
              alt={exam.title}
              draggable={false}
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth && img.naturalHeight) {
                  setImageSize({ width: img.naturalWidth, height: img.naturalHeight });
                }
              }}
              style={{
                filter: `brightness(${brightness}%) contrast(${contrast}%) ${
                  isInverted ? 'invert(1)' : ''
                }`,
              }}
              className="block w-auto h-auto max-h-[calc(100vh-220px)] max-w-[calc(100vw-460px)] lg:max-w-full rounded-lg shadow-xl dark:shadow-2xl ring-1 ring-black/10 dark:ring-white/5 pointer-events-none select-none"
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
              selectedTooth={selectedTooth}
              onSelectTooth={onSelectTooth}
              isEditMode={isEditMode}
              onUpdateFindingBox={onUpdateFindingBox}
            />
          </div>

          {isEditMode && (
            <div className="absolute bottom-2 right-3 bg-amber-500/95 text-zinc-950 px-3 py-1 rounded-full text-[11px] font-bold shadow-lg pointer-events-none">
              Modo ajuste: arraste a marcação selecionada ou os cantos para reposicionar
            </div>
          )}

          {!isUploading && isBackgroundRefining && (
            <div className="absolute bottom-2 right-3 bg-zinc-900/90 dark:bg-zinc-800/95 text-zinc-100 border border-indigo-500/40 px-3 py-1 rounded-full text-[11px] font-medium shadow-lg pointer-events-none flex items-center gap-1.5 backdrop-blur-md">
              <Loader2 className="w-3 h-3 animate-spin text-indigo-400" />
              <span>Refinando zoom em segundo plano...</span>
            </div>
          )}

          <div className="absolute bottom-2 left-3 text-[10px] font-mono tabular-nums text-zinc-500/80 pointer-events-none flex items-center gap-1.5">
            <Move className="w-3 h-3" />
            <span>Scroll: Zoom · Arraste: Mover</span>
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
