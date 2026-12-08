import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RadiographicExam, RadiographicFinding } from '../../data/radiologyMockData';
import {
  ArrowLeftRight,
  Columns2,
  Eye,
  EyeOff,
  GitCompare,
  Move,
  RotateCcw,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export interface LongitudinalCompareModalProps {
  isOpen: boolean;
  onClose: () => void;
  exams: RadiographicExam[];
  initialExamAId?: string | null;
  initialExamBId?: string | null;
}

type CompareMode = 'side-by-side' | 'curtain';

interface FindingDiffResult {
  gained: RadiographicFinding[];
  resolved: RadiographicFinding[];
  persistent: RadiographicFinding[];
}

function isClinicalFinding(f: RadiographicFinding): boolean {
  const anyF = f as RadiographicFinding & { verificationStatus?: string; isRejected?: boolean };
  if (anyF.verificationStatus === 'rejected' || anyF.isRejected) return false;
  return f.type !== 'healthy' && f.type !== 'anatomical';
}

function findingKey(f: RadiographicFinding): string {
  const target = typeof f.toothNumber === 'number' ? `T${f.toothNumber}` : f.structureName.trim().toLowerCase();
  return `${target}::${f.type}`;
}

function computeFindingsDiff(
  examA: RadiographicExam | null,
  examB: RadiographicExam | null
): FindingDiffResult {
  const listA = (examA?.findings || []).filter(isClinicalFinding);
  const listB = (examB?.findings || []).filter(isClinicalFinding);

  const mapA = new Map<string, RadiographicFinding>();
  const mapB = new Map<string, RadiographicFinding>();
  for (const f of listA) {
    const k = findingKey(f);
    if (!mapA.has(k)) mapA.set(k, f);
  }
  for (const f of listB) {
    const k = findingKey(f);
    if (!mapB.has(k)) mapB.set(k, f);
  }

  const gained: RadiographicFinding[] = [];
  const resolved: RadiographicFinding[] = [];
  const persistent: RadiographicFinding[] = [];

  for (const [k, f] of mapB.entries()) {
    if (mapA.has(k)) {
      persistent.push(f);
    } else {
      gained.push(f);
    }
  }
  for (const [k, f] of mapA.entries()) {
    if (!mapB.has(k)) {
      resolved.push(f);
    }
  }

  return { gained, resolved, persistent };
}

function resolveExamSrc(exam: RadiographicExam | null): string {
  if (!exam) return '';
  return exam.imageUrl || exam.imageBase64 || '';
}

function renderFindingBoxes(findings: RadiographicFinding[], showOverlays: boolean) {
  if (!showOverlays) return null;
  const visible = findings.filter((f) => {
    const anyF = f as RadiographicFinding & { verificationStatus?: string; isRejected?: boolean };
    return anyF.verificationStatus !== 'rejected' && !anyF.isRejected && f.type !== 'healthy';
  });

  return (
    <svg
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full pointer-events-none"
    >
      {visible.map((f) => {
        const stroke = f.overlay?.strokeColor || '#f43f5e';
        if (f.overlay?.points && f.overlay.points.length > 2) {
          const pts = f.overlay.points.map((p) => `${p.x},${p.y}`).join(' ');
          return (
            <polygon
              key={f.id}
              points={pts}
              fill={f.overlay.fillColor || 'rgba(244, 63, 94, 0.16)'}
              stroke={stroke}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          );
        }
        if (f.box2d) {
          const [ymin, xmin, ymax, xmax] = f.box2d;
          return (
            <rect
              key={f.id}
              x={xmin}
              y={ymin}
              width={Math.max(4, xmax - xmin)}
              height={Math.max(4, ymax - ymin)}
              rx={6}
              fill={f.overlay?.fillColor || 'rgba(244, 63, 94, 0.16)'}
              stroke={stroke}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          );
        }
        return null;
      })}
    </svg>
  );
}

export const LongitudinalCompareModal: React.FC<LongitudinalCompareModalProps> = ({
  isOpen,
  onClose,
  exams,
  initialExamAId,
  initialExamBId,
}) => {
  const comparableExams = useMemo(
    () => exams.filter((e) => !e.isStl && Boolean(e.imageUrl || e.imageBase64)),
    [exams]
  );

  const [examAId, setExamAId] = useState<string>('');
  const [examBId, setExamBId] = useState<string>('');
  const [mode, setMode] = useState<CompareMode>('curtain');
  const [curtainPct, setCurtainPct] = useState<number>(50);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [isDraggingCurtain, setIsDraggingCurtain] = useState<boolean>(false);
  const [showOverlays, setShowOverlays] = useState<boolean>(true);
  const [showDiffPopover, setShowDiffPopover] = useState<boolean>(false);

  const panStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const curtainStageRef = useRef<HTMLDivElement>(null);

  // Initialize default Exam A & Exam B when modal opens
  useEffect(() => {
    if (!isOpen) return;
    if (comparableExams.length === 0) {
      setExamAId('');
      setExamBId('');
      return;
    }

    const sorted = [...comparableExams].sort((a, b) => a.date.localeCompare(b.date));
    const defaultA =
      (initialExamAId && comparableExams.some((e) => e.id === initialExamAId)
        ? initialExamAId
        : sorted[0]?.id) || '';
    const defaultB =
      (initialExamBId && comparableExams.some((e) => e.id === initialExamBId)
        ? initialExamBId
        : sorted[sorted.length - 1]?.id) || defaultA;

    setExamAId(defaultA);
    setExamBId(defaultB);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setCurtainPct(50);
    setShowDiffPopover(false);
  }, [isOpen, comparableExams, initialExamAId, initialExamBId]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  // Curtain drag tracking on window
  useEffect(() => {
    if (!isDraggingCurtain) return;
    const updateFromClientX = (clientX: number) => {
      const el = curtainStageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
      setCurtainPct(pct);
    };

    const onPointerMove = (e: PointerEvent) => updateFromClientX(e.clientX);
    const onPointerUp = () => setIsDraggingCurtain(false);

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [isDraggingCurtain]);

  const examA = useMemo(
    () => comparableExams.find((e) => e.id === examAId) || null,
    [comparableExams, examAId]
  );
  const examB = useMemo(
    () => comparableExams.find((e) => e.id === examBId) || null,
    [comparableExams, examBId]
  );

  const diff = useMemo(() => computeFindingsDiff(examA, examB), [examA, examB]);

  if (!isOpen) return null;

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    setZoom((prev) => Math.max(1, Math.min(3, Number((prev + delta).toFixed(2)))));
  };

  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsPanning(true);
    panStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  };

  const handleStageMouseMove = (e: React.MouseEvent) => {
    if (!isPanning) return;
    setPan({
      x: e.clientX - panStartRef.current.x,
      y: e.clientY - panStartRef.current.y,
    });
  };

  const handleStageMouseUp = () => setIsPanning(false);

  const handleResetTransform = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleSwapExams = () => {
    setExamAId(examBId);
    setExamBId(examAId);
  };

  const transformStyle: React.CSSProperties = {
    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
    transformOrigin: 'center center',
    transition: isPanning ? 'none' : 'transform 0.12s ease-out',
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl h-[92vh] bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-zinc-100"
      >
        {/* Top Control Bar */}
        <div className="px-4 py-3 border-b border-zinc-800 bg-zinc-900/90 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300">
              <GitCompare className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white leading-tight">
                Comparação Longitudinal de Exames
              </h2>
              <p className="text-[11px] text-zinc-400">
                Zoom e pan sincronizados · Evolução clínica entre datas
              </p>
            </div>
          </div>

          {/* Mode Toggle + Quick Diff Pill */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Quick Diff Pill */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowDiffPopover((v) => !v)}
                className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-800/90 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-semibold cursor-pointer transition-colors"
              >
                <span className="text-amber-300">+{diff.gained.length} novos</span>
                <span className="text-zinc-600">·</span>
                <span className="text-emerald-300">-{diff.resolved.length} resolvidos</span>
                <span className="text-zinc-600">·</span>
                <span className="text-zinc-300">{diff.persistent.length} mantidos</span>
              </button>

              {showDiffPopover && (
                <div className="absolute right-0 mt-2 w-80 max-h-72 overflow-y-auto bg-zinc-900 border border-zinc-700 rounded-2xl p-3 shadow-2xl z-40 text-xs space-y-2.5">
                  <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                    <span className="font-bold text-zinc-100">Diferencial A → B</span>
                    <button
                      type="button"
                      onClick={() => setShowDiffPopover(false)}
                      className="text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div>
                    <p className="text-[10px] font-bold uppercase text-amber-400 mb-1">
                      Novos no Exame B ({diff.gained.length})
                    </p>
                    {diff.gained.length === 0 ? (
                      <p className="text-[11px] text-zinc-500">Nenhum achado novo.</p>
                    ) : (
                      <ul className="space-y-1">
                        {diff.gained.map((f) => (
                          <li key={`g-${f.id}`} className="text-[11px] text-zinc-200 flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                            <span>
                              {f.toothNumber ? `Dente ${f.toothNumber}: ` : ''}
                              {f.label}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <p className="text-[10px] font-bold uppercase text-emerald-400 mb-1">
                      Resolvidos desde Exame A ({diff.resolved.length})
                    </p>
                    {diff.resolved.length === 0 ? (
                      <p className="text-[11px] text-zinc-500">Nenhum achado resolvido.</p>
                    ) : (
                      <ul className="space-y-1">
                        {diff.resolved.map((f) => (
                          <li key={`r-${f.id}`} className="text-[11px] text-zinc-200 flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                            <span>
                              {f.toothNumber ? `Dente ${f.toothNumber}: ` : ''}
                              {f.label}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center rounded-full bg-zinc-800 p-0.5 border border-zinc-700">
              <button
                type="button"
                onClick={() => setMode('curtain')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                  mode === 'curtain'
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Cortina</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('side-by-side')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                  mode === 'side-by-side'
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>Lado a Lado</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowOverlays((v) => !v)}
              title="Mostrar/ocultar marcações de achados IA"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-semibold cursor-pointer transition-colors ${
                showOverlays
                  ? 'bg-pink-500/20 border-pink-500/50 text-pink-200'
                  : 'bg-zinc-800 border-zinc-700 text-zinc-400'
              }`}
            >
              {showOverlays ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">Achados</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar comparação"
              className="p-1.5 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Exam Selector & Synced Zoom Toolbar */}
        <div className="px-4 py-2.5 border-b border-zinc-800/80 bg-zinc-900/50 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="flex items-center gap-1.5 flex-1 min-w-[180px] max-w-xs">
              <span className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 font-bold text-[10px] shrink-0">
                EXAME A
              </span>
              <select
                value={examAId}
                onChange={(e) => setExamAId(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-zinc-100 focus:outline-none focus:border-indigo-500"
              >
                {comparableExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.date} · {ex.title}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleSwapExams}
              title="Inverter Exame A e Exame B"
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
            </button>

            <div className="flex items-center gap-1.5 flex-1 min-w-[180px] max-w-xs">
              <span className="px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 font-bold text-[10px] shrink-0">
                EXAME B
              </span>
              <select
                value={examBId}
                onChange={(e) => setExamBId(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-zinc-100 focus:outline-none focus:border-indigo-500"
              >
                {comparableExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.date} · {ex.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Synchronized Zoom Controls (1x - 3x) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
              className="p-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
              title="Reduzir zoom"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-24 accent-indigo-500 h-1.5 bg-zinc-800 rounded-lg cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              className="p-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
              title="Aumentar zoom"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono tabular-nums text-[11px] text-zinc-300 w-10 text-center">
              {zoom.toFixed(1)}×
            </span>
            <button
              type="button"
              onClick={handleResetTransform}
              title="Resetar zoom e posição"
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Comparison Viewport */}
        {comparableExams.length === 0 || !examA || !examB ? (
          <div className="flex-1 flex flex-col items-center justify-center text-zinc-400 p-8 text-center">
            <GitCompare className="w-10 h-10 mb-3 opacity-40" />
            <p className="text-sm font-semibold text-zinc-200">Nenhum exame 2D disponível para comparação</p>
            <p className="text-xs text-zinc-500 mt-1">
              Envie ao menos uma radiografia ou fotografia clínica para utilizar a comparação longitudinal.
            </p>
          </div>
        ) : mode === 'side-by-side' ? (
          <div
            onWheel={handleWheel}
            onMouseDown={handleStageMouseDown}
            onMouseMove={handleStageMouseMove}
            onMouseUp={handleStageMouseUp}
            onMouseLeave={handleStageMouseUp}
            className={`flex-1 grid grid-cols-1 md:grid-cols-2 gap-2 p-3 overflow-hidden select-none ${
              isPanning ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            {[
              { tag: 'EXAME A', badgeClass: 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40', item: examA },
              { tag: 'EXAME B', badgeClass: 'bg-indigo-500/20 text-indigo-200 border-indigo-500/40', item: examB },
            ].map(({ tag, badgeClass, item }) => (
              <div
                key={`${tag}-${item.id}`}
                className="relative bg-black rounded-xl border border-zinc-800 overflow-hidden flex items-center justify-center"
              >
                <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-950/85 border border-zinc-700/80 backdrop-blur-md text-[10px]">
                  <span className={`px-1.5 py-0.5 rounded border font-bold ${badgeClass}`}>{tag}</span>
                  <span className="font-semibold text-zinc-100">{item.date}</span>
                  <span className="text-zinc-400 truncate max-w-[140px]">{item.title}</span>
                </div>

                <div style={transformStyle} className="relative inline-block max-w-full max-h-full">
                  <img
                    src={resolveExamSrc(item)}
                    alt={item.title}
                    draggable={false}
                    className="block max-h-[68vh] w-auto h-auto object-contain pointer-events-none"
                  />
                  {renderFindingBoxes(item.findings || [], showOverlays)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          /* Cortina Deslizante (Curtain Slider) */
          <div className="flex-1 flex flex-col p-3 overflow-hidden gap-2">
            <div
              ref={curtainStageRef}
              onWheel={handleWheel}
              onMouseDown={handleStageMouseDown}
              onMouseMove={handleStageMouseMove}
              onMouseUp={handleStageMouseUp}
              onMouseLeave={handleStageMouseUp}
              className={`relative flex-1 bg-black rounded-xl border border-zinc-800 overflow-hidden flex items-center justify-center select-none ${
                isPanning ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              {/* Top Labels */}
              <div className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded-full bg-zinc-950/85 border border-cyan-500/40 text-cyan-200 text-[11px] font-semibold backdrop-blur-md pointer-events-none">
                A: {examA.date} · {examA.title}
              </div>
              <div className="absolute top-3 right-3 z-20 px-2.5 py-1 rounded-full bg-zinc-950/85 border border-indigo-500/40 text-indigo-200 text-[11px] font-semibold backdrop-blur-md pointer-events-none">
                B: {examB.date} · {examB.title}
              </div>

              {/* Base Layer: Exam B (Right side of curtain) */}
              <div
                style={transformStyle}
                className="relative inline-block max-w-full max-h-full pointer-events-none"
              >
                <img
                  src={resolveExamSrc(examB)}
                  alt={examB.title}
                  draggable={false}
                  className="block max-h-[68vh] w-auto h-auto object-contain"
                />
                {renderFindingBoxes(examB.findings || [], showOverlays)}
              </div>

              {/* Clipped Top Layer: Exam A (Left side of curtain: 0 -> curtainPct%) */}
              <div
                style={{
                  clipPath: `inset(0 ${100 - curtainPct}% 0 0)`,
                }}
                className="absolute inset-0 flex items-center justify-center pointer-events-none"
              >
                <div style={transformStyle} className="relative inline-block max-w-full max-h-full">
                  <img
                    src={resolveExamSrc(examA)}
                    alt={examA.title}
                    draggable={false}
                    className="block max-h-[68vh] w-auto h-auto object-contain"
                  />
                  {renderFindingBoxes(examA.findings || [], showOverlays)}
                </div>
              </div>

              {/* Interactive Draggable Curtain Divider */}
              <div
                style={{ left: `${curtainPct}%` }}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setIsDraggingCurtain(true);
                }}
                className="absolute inset-y-0 -translate-x-1/2 z-30 w-6 flex items-center justify-center cursor-ew-resize group"
              >
                <div className="w-0.5 h-full bg-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.85)]" />
                <div className="absolute w-8 h-8 rounded-full bg-zinc-950 border-2 border-cyan-400 text-cyan-300 shadow-xl flex items-center justify-center group-hover:scale-110 transition-transform">
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </div>
              </div>

              <div className="absolute bottom-2.5 left-3 z-20 px-2 py-0.5 rounded-full bg-zinc-950/80 text-[10px] text-zinc-400 font-mono flex items-center gap-1.5 pointer-events-none">
                <Move className="w-3 h-3" />
                <span>Scroll: Zoom ({zoom.toFixed(1)}×) · Arraste imagem: Pan · Arraste cortina: Comparar</span>
              </div>
            </div>

            {/* Accessible Curtain Range Bar */}
            <div className="flex items-center gap-3 px-2 text-[11px] text-zinc-400">
              <span className="text-cyan-300 font-semibold shrink-0">Exame A</span>
              <input
                type="range"
                min={0}
                max={100}
                step={0.5}
                value={curtainPct}
                onChange={(e) => setCurtainPct(Number(e.target.value))}
                className="flex-1 accent-cyan-400 h-1.5 bg-zinc-800 rounded-lg cursor-pointer"
              />
              <span className="font-mono tabular-nums text-zinc-300 w-10 text-center">
                {Math.round(curtainPct)}%
              </span>
              <span className="text-indigo-300 font-semibold shrink-0">Exame B</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
