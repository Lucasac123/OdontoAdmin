import React, { useState, useRef, useEffect } from 'react';
import { RadiographicExam, RadiographicFinding } from '../../data/radiologyMockData';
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
  isUploading?: boolean;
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
  isUploading = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isFileDragging, setIsFileDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  // Negatoscope image filters
  const [isInverted, setIsInverted] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(112);
  const [overlayOpacity, setOverlayOpacity] = useState(0.85);
  const [showFilterControls, setShowFilterControls] = useState(false);
  const [showOdontogramBar, setShowOdontogramBar] = useState(false);

  const [visibleLayers, setVisibleLayers] = useState({
    caries: true,
    nerve: true,
    bone: true,
    teeth: true,
  });

  const [hoveredFindingId, setHoveredFindingId] = useState<string | null>(null);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    const hasToothFindings = Boolean(exam?.findings?.some((f) => typeof f.toothNumber === 'number'));
    setShowOdontogramBar(Boolean(exam && !exam.isStl && hasToothFindings));
  }, [exam?.id]);

  useEffect(() => {
    if (selectedTooth && exam?.findings) {
      const toothFinding = exam.findings.find((f) => f.toothNumber === selectedTooth);
      if (toothFinding && toothFinding.overlay.points && toothFinding.overlay.points[0]) {
        const pt = toothFinding.overlay.points[0];
        setZoom(1.35);
        setPan({
          x: (500 - pt.x) * 0.65,
          y: (500 - pt.y) * 0.65,
        });
      }
    }
  }, [selectedTooth, exam?.findings]);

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
        className={`flex-1 flex flex-col items-center justify-center h-full bg-zinc-950 text-zinc-300 p-6 sm:p-10 text-center select-none relative transition-colors ${
          isFileDragging ? 'bg-indigo-950/30 ring-2 ring-inset ring-indigo-500' : ''
        }`}
      >
        <div className="max-w-md w-full border border-dashed border-zinc-800 hover:border-indigo-500/60 rounded-3xl p-8 sm:p-10 bg-zinc-900/40 flex flex-col items-center transition-colors">
          <div className="w-16 h-16 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 mb-5 shadow-inner">
            {isUploading ? <Loader2 className="w-8 h-8 animate-spin" /> : <Scan className="w-8 h-8" />}
          </div>

          <h3 className="text-base sm:text-lg font-extrabold text-zinc-100 mb-2">
            {isUploading ? 'Analisando exame com IA...' : 'Diagnóstico Visual Inteligente'}
          </h3>
          <p className="text-xs sm:text-sm text-zinc-400 mb-6 leading-relaxed">
            Arraste ou envie uma radiografia, fotografia intraoral/extraoral, DICOM (.dcm) ou escaneamento 3D (.stl). A IA identifica o tipo de exame automaticamente.
          </p>

          {onQuickUpload && (
            <button
              type="button"
              onClick={onQuickUpload}
              disabled={isUploading}
              className="px-5 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-lg transition-all cursor-pointer disabled:opacity-50"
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
      className="flex-1 flex flex-col h-full bg-zinc-950 overflow-hidden relative select-none"
    >
      {/* Drag overlay */}
      {isFileDragging && (
        <div className="absolute inset-0 z-40 bg-indigo-600/20 backdrop-blur-xs border-2 border-dashed border-indigo-400 flex items-center justify-center pointer-events-none">
          <div className="bg-zinc-900 border border-indigo-500/40 px-5 py-3 rounded-2xl text-xs font-bold text-zinc-100 shadow-2xl">
            Solte para adicionar novo exame ao Diagnóstico Visual
          </div>
        </div>
      )}

      {/* Top Floating Pill Toolbar */}
      <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        {/* Left: Exam Title + Auto-detected Modality + Multi-exam switcher */}
        <div className="flex flex-col gap-1.5 pointer-events-auto max-w-full">
          <div className="bg-zinc-900/90 backdrop-blur-md px-3 py-1.5 rounded-full border border-zinc-800 flex items-center gap-2 shadow-lg min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                exam.aiError ? 'bg-rose-400' : exam.isAiAnalyzed ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <span className="text-xs font-bold text-zinc-100 truncate max-w-[120px] sm:max-w-[200px]">
              {exam.title}
            </span>
            <span className="text-[10px] font-semibold bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-500/30 shrink-0">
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
                    className={`flex items-center gap-1.5 px-2 py-1 rounded-full border text-[10px] font-semibold transition-all shrink-0 cursor-pointer backdrop-blur-md ${
                      isActive
                        ? 'bg-indigo-600/90 border-indigo-400 text-white shadow-md'
                        : 'bg-zinc-900/80 border-zinc-800 text-zinc-300 hover:border-zinc-600'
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
        <div className="pointer-events-auto flex items-center gap-1 bg-zinc-900/90 backdrop-blur-md p-1 rounded-full border border-zinc-800 shadow-lg">
          {!exam.isStl && (
            <>
              <button
                type="button"
                onClick={() => setZoom((prev) => Math.min(prev + 0.2, 3.5))}
                className="p-1.5 rounded-full text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Aproximar Zoom"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <span className="text-[10px] font-mono text-zinc-400 px-1 min-w-[34px] text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((prev) => Math.max(prev - 0.2, 0.7))}
                className="p-1.5 rounded-full text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Afastar Zoom"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                className="p-1.5 rounded-full text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Redefinir visualização"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <div className="w-px h-4 bg-zinc-700/80 mx-0.5" />

              <button
                type="button"
                onClick={() => setIsInverted(!isInverted)}
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  isInverted
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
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
                    ? 'bg-zinc-800 text-indigo-400'
                    : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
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
                    ? 'bg-zinc-800 text-emerald-400'
                    : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
                }`}
                title="Alternar régua dental FDI"
              >
                <Stethoscope className="w-4 h-4" />
              </button>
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

      {/* Honest AI Error Banner */}
      {exam.aiError && (
        <div className="absolute top-16 left-4 right-4 z-20 max-w-xl mx-auto bg-rose-950/90 border border-rose-500/50 backdrop-blur-md text-rose-100 px-4 py-2.5 rounded-xl shadow-xl flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="flex-1 min-w-[180px] font-medium">
            ⚠️ Análise IA indisponível: {exam.aiError}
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
        <div className="absolute top-16 right-4 z-30 w-72 bg-zinc-900/95 backdrop-blur-md border border-zinc-800 p-4 rounded-2xl shadow-2xl space-y-3.5 text-xs text-zinc-200">
          <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
            <span className="font-bold text-zinc-100 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-indigo-400" /> Ajustes Visuais
            </span>
            <button
              type="button"
              onClick={() => setShowFilterControls(false)}
              className="text-zinc-400 hover:text-white text-xs cursor-pointer"
            >
              Fechar
            </button>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-400 font-mono">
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
              className="w-full accent-indigo-500 h-1.5 bg-zinc-800 rounded-lg"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-400 font-mono">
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
              className="w-full accent-indigo-500 h-1.5 bg-zinc-800 rounded-lg"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-400 font-mono">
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
              className="w-full accent-pink-500 h-1.5 bg-zinc-800 rounded-lg"
            />
          </div>

          <div className="pt-2 border-t border-zinc-800 space-y-1.5">
            <span className="text-[10px] font-mono uppercase text-zinc-400 font-bold block">
              Camadas Anatômicas
            </span>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={visibleLayers.caries}
                  onChange={(e) => setVisibleLayers((v) => ({ ...v, caries: e.target.checked }))}
                  className="rounded text-pink-500 focus:ring-0 bg-zinc-800 border-zinc-700"
                />
                <span className="text-pink-300">Lesões / Cáries</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={visibleLayers.nerve}
                  onChange={(e) => setVisibleLayers((v) => ({ ...v, nerve: e.target.checked }))}
                  className="rounded text-emerald-500 focus:ring-0 bg-zinc-800 border-zinc-700"
                />
                <span className="text-emerald-300">Estruturas</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={visibleLayers.bone}
                  onChange={(e) => setVisibleLayers((v) => ({ ...v, bone: e.target.checked }))}
                  className="rounded text-cyan-500 focus:ring-0 bg-zinc-800 border-zinc-700"
                />
                <span className="text-cyan-300">Tecido Ósseo</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={visibleLayers.teeth}
                  onChange={(e) => setVisibleLayers((v) => ({ ...v, teeth: e.target.checked }))}
                  className="rounded text-purple-500 focus:ring-0 bg-zinc-800 border-zinc-700"
                />
                <span className="text-purple-300">Dentes</span>
              </label>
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
            className="relative max-w-full max-h-full flex items-center justify-center"
          >
            <img
              src={exam.imageUrl}
              alt={exam.title}
              draggable={false}
              style={{
                filter: `brightness(${brightness}%) contrast(${contrast}%) ${
                  isInverted ? 'invert(1)' : ''
                }`,
              }}
              className="max-h-[calc(100vh-220px)] max-w-full object-contain rounded-lg shadow-2xl pointer-events-none"
            />

            <SVGSegmentationLayer
              findings={exam.findings}
              selectedFindingId={selectedFinding?.id || null}
              hoveredFindingId={hoveredFindingId}
              onSelectFinding={onSelectFinding}
              onHoverFinding={setHoveredFindingId}
              visibleLayers={visibleLayers}
              overlayOpacity={overlayOpacity}
            />
          </div>

          <div className="absolute bottom-2 left-3 text-[10px] font-mono text-zinc-500/80 pointer-events-none flex items-center gap-1.5">
            <Move className="w-3 h-3" />
            <span>Scroll: Zoom · Arraste: Mover</span>
          </div>
        </div>
      )}

      {/* Optional Bottom Dental Arch Bar */}
      {showOdontogramBar && !exam.isStl && (
        <DentalArchBottomBar
          findings={exam.findings}
          selectedTooth={selectedTooth}
          onSelectTooth={onSelectTooth}
        />
      )}
    </div>
  );
};
