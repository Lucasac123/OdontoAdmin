import React, { useState, useRef, useEffect } from 'react';
import { RadiographicExam, RadiographicFinding } from '../../data/radiologyMockData';
import { SVGSegmentationLayer } from './SVGSegmentationLayer';
import { DentalArchBottomBar } from './DentalArchBottomBar';
import { 
  ZoomIn, ZoomOut, RotateCcw, Eye, EyeOff, Sliders, 
  Sun, Contrast, Layers, Maximize2, Move, Scan, Upload
} from 'lucide-react';

interface RadiographyCanvasStageProps {
  exam?: RadiographicExam | null;
  selectedFinding: RadiographicFinding | null;
  onSelectFinding: (finding: RadiographicFinding) => void;
  selectedTooth: number | null;
  onSelectTooth: (toothNumber: number) => void;
  onQuickUpload?: () => void;
  onRetryAnalysis?: (exam: RadiographicExam) => void;
  isUploading?: boolean;
}

export const RadiographyCanvasStage: React.FC<RadiographyCanvasStageProps> = ({
  exam,
  selectedFinding,
  onSelectFinding,
  selectedTooth,
  onSelectTooth,
  onQuickUpload,
  onRetryAnalysis,
  isUploading = false
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  // Negatoscope image filters
  const [isInverted, setIsInverted] = useState(false);
  const [brightness, setBrightness] = useState(100); // 100%
  const [contrast, setContrast] = useState(115); // 115%
  const [overlayOpacity, setOverlayOpacity] = useState(0.85);
  const [showFilterControls, setShowFilterControls] = useState(false);

  // Layer toggles
  const [visibleLayers, setVisibleLayers] = useState({
    caries: true,
    nerve: true,
    bone: true,
    teeth: true
  });

  const [hoveredFindingId, setHoveredFindingId] = useState<string | null>(null);

  // Reset zoom & pan when exam changes
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [exam?.id]);

  // Center/focus on tooth when selected
  useEffect(() => {
    if (selectedTooth && exam?.findings) {
      const toothFinding = exam.findings.find(f => f.toothNumber === selectedTooth);
      if (toothFinding && toothFinding.overlay.points && toothFinding.overlay.points[0]) {
        // Center around normalized coordinate
        const pt = toothFinding.overlay.points[0];
        // Zoom in a bit and pan towards that tooth
        setZoom(1.35);
        setPan({
          x: (500 - pt.x) * 0.8,
          y: (500 - pt.y) * 0.8
        });
      }
    }
  }, [selectedTooth, exam?.findings]);

  if (!exam) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center h-full bg-zinc-950 text-zinc-400 p-8 text-center select-none border-x border-zinc-900">
        <div className="w-16 h-16 rounded-3xl bg-zinc-900/80 border border-zinc-800 flex items-center justify-center text-zinc-500 mb-4 shadow-inner">
          <Scan className="w-8 h-8 text-indigo-400" />
        </div>
        <h3 className="text-base font-bold text-zinc-200 mb-1">
          Nenhum Exame Radiográfico Selecionado
        </h3>
        <p className="text-xs text-zinc-400 max-w-sm mb-6 leading-relaxed">
          Envie uma radiografia (Panorâmica, Periapical, Tomografia ou arquivo DICOM .dcm) para carregar no negatoscópio e gerar o diagnóstico assistido por IA.
        </p>
        {onQuickUpload && (
          <button
            type="button"
            onClick={onQuickUpload}
            disabled={isUploading}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-2 shadow-lg transition-all cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-4 h-4" />
            <span>{isUploading ? 'Analisando radiografia...' : '+ Enviar Radiografia'}</span>
          </button>
        )}
      </div>
    );
  }

  // Mouse wheel zoom
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const zoomDelta = e.deltaY < 0 ? 0.15 : -0.15;
    setZoom(prev => Math.min(Math.max(prev + zoomDelta, 0.7), 3.5));
  };

  // Pan dragging
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 0) { // Left click
      setIsDragging(true);
      setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging) {
      setPan({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y
      });
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      setIsDragging(true);
      setDragStart({ x: e.touches[0].clientX - pan.x, y: e.touches[0].clientY - pan.y });
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (isDragging && e.touches.length === 1) {
      setPan({
        x: e.touches[0].clientX - dragStart.x,
        y: e.touches[0].clientY - dragStart.y
      });
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setBrightness(100);
    setContrast(115);
    setIsInverted(false);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-zinc-950 overflow-hidden relative select-none">
      
      {/* Top Floating Controls Bar */}
      <div className="absolute top-2 sm:top-3 left-2 sm:left-4 right-2 sm:right-4 z-20 flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 pointer-events-none">
        
        {/* Exam Title & Modality Tag */}
        <div className="pointer-events-auto bg-zinc-900/90 backdrop-blur-md px-2.5 sm:px-3.5 py-1.5 rounded-xl border border-zinc-800 flex items-center gap-1.5 sm:gap-2.5 shadow-lg min-w-0 max-w-[60%] sm:max-w-none">
          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
          <span className="text-xs font-bold text-zinc-100 truncate max-w-[110px] sm:max-w-[220px]">
            {exam.title}
          </span>
          <span className="text-[10px] font-mono uppercase bg-zinc-800 text-zinc-300 px-1.5 sm:px-2 py-0.5 rounded-md border border-zinc-700 shrink-0">
            {exam.modalityLabel}
          </span>
          <span className="hidden sm:inline text-[10px] text-zinc-400 font-mono">
            {exam.date}
          </span>
        </div>

        {/* Action Controls Toolbar */}
        <div className="pointer-events-auto flex items-center gap-1.5 bg-zinc-900/90 backdrop-blur-md p-1 rounded-xl border border-zinc-800 shadow-lg">
          
          {/* Zoom controls */}
          <button
            type="button"
            onClick={() => setZoom(prev => Math.min(prev + 0.2, 3.5))}
            className="p-1.5 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors"
            title="Aproximar Zoom (+)"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <span className="text-[10px] font-mono text-zinc-400 px-1 min-w-[34px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom(prev => Math.max(prev - 0.2, 0.7))}
            className="p-1.5 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors"
            title="Afastar Zoom (-)"
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleResetView}
            className="p-1.5 rounded-lg text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors"
            title="Redefinir visualização"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <div className="w-px h-4 bg-zinc-700/80 mx-0.5" />

          {/* Invert Negative/Positive */}
          <button
            type="button"
            onClick={() => setIsInverted(!isInverted)}
            className={`p-1.5 rounded-lg transition-colors flex items-center gap-1 text-xs ${
              isInverted 
                ? 'bg-indigo-600 text-white' 
                : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
            }`}
            title="Inverter escala de cinza (Negatoscópio)"
          >
            <Contrast className="w-4 h-4" />
            <span className="hidden sm:inline text-[10px] font-mono font-bold">
              {isInverted ? 'Positivo' : 'Negativo'}
            </span>
          </button>

          {/* Toggle Negatoscope Sliders Modal */}
          <button
            type="button"
            onClick={() => setShowFilterControls(!showFilterControls)}
            className={`p-1.5 rounded-lg transition-colors ${
              showFilterControls 
                ? 'bg-zinc-800 text-indigo-400 border border-zinc-700' 
                : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
            }`}
            title="Ajustes de imagem (Brilho/Contraste/Camadas)"
          >
            <Sliders className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Honest AI Error Banner when exam analysis failed */}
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

      {/* Floating Filter & Layer Customizer Dropdown */}
      {showFilterControls && (
        <div className="absolute top-16 right-4 z-30 w-72 bg-zinc-900/95 backdrop-blur-md border border-zinc-800 p-4 rounded-xl shadow-2xl space-y-3.5 text-xs text-zinc-200">
          <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
            <span className="font-bold text-zinc-100 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-indigo-400" /> Ajustes Radiográficos
            </span>
            <button
              onClick={() => setShowFilterControls(false)}
              className="text-zinc-400 hover:text-white text-xs"
            >
              Fechar
            </button>
          </div>

          {/* Brightness */}
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-400 font-mono">
              <span className="flex items-center gap-1"><Sun className="w-3 h-3" /> Brilho</span>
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

          {/* Contrast */}
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-400 font-mono">
              <span className="flex items-center gap-1"><Contrast className="w-3 h-3" /> Contraste</span>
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

          {/* Overlay Opacity */}
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-400 font-mono">
              <span className="flex items-center gap-1"><Layers className="w-3 h-3" /> Opacidade das Máscaras IA</span>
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

          {/* Layer Visibility Toggles */}
          <div className="pt-2 border-t border-zinc-800 space-y-1.5">
            <span className="text-[10px] font-mono uppercase text-zinc-400 font-bold block">
              Camadas Anatômicas & Patologias
            </span>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={visibleLayers.caries}
                  onChange={(e) => setVisibleLayers(v => ({ ...v, caries: e.target.checked }))}
                  className="rounded text-pink-500 focus:ring-0 bg-zinc-800 border-zinc-700"
                />
                <span className="text-pink-300">Cáries & Lesões</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={visibleLayers.nerve}
                  onChange={(e) => setVisibleLayers(v => ({ ...v, nerve: e.target.checked }))}
                  className="rounded text-emerald-500 focus:ring-0 bg-zinc-800 border-zinc-700"
                />
                <span className="text-emerald-300">N. Alveolar</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={visibleLayers.bone}
                  onChange={(e) => setVisibleLayers(v => ({ ...v, bone: e.target.checked }))}
                  className="rounded text-cyan-500 focus:ring-0 bg-zinc-800 border-zinc-700"
                />
                <span className="text-cyan-300">Contorno Ósseo</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={visibleLayers.teeth}
                  onChange={(e) => setVisibleLayers(v => ({ ...v, teeth: e.target.checked }))}
                  className="rounded text-purple-500 focus:ring-0 bg-zinc-800 border-zinc-700"
                />
                <span className="text-purple-300">Dentes & Raízes</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Main Canvas Viewport Area */}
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
            transition: isDragging ? 'none' : 'transform 0.15s ease-out'
          }}
          className="relative max-w-full max-h-full flex items-center justify-center"
        >
          {/* Base Radiograph Image with Canvas Filters */}
          <img
            src={exam.imageUrl}
            alt={exam.title}
            draggable={false}
            style={{
              filter: `brightness(${brightness}%) contrast(${contrast}%) ${isInverted ? 'invert(1)' : ''}`,
            }}
            className="max-h-[calc(100vh-230px)] max-w-[92vw] object-contain rounded-md shadow-2xl pointer-events-none"
          />

          {/* SVG Overlays Layer */}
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

        {/* Zoom Hint / Drag Notice */}
        <div className="absolute bottom-2 left-3 text-[10px] font-mono text-zinc-500/70 pointer-events-none flex items-center gap-1.5">
          <Move className="w-3 h-3" />
          <span>Arraste para mover · Role o mouse para zoom · Clique nas marcações</span>
        </div>
      </div>

      {/* Bottom Odontogram Arch Bar */}
      <DentalArchBottomBar
        findings={exam.findings}
        selectedTooth={selectedTooth}
        onSelectTooth={onSelectTooth}
      />
    </div>
  );
};
