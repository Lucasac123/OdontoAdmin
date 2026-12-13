import React, { useEffect, useRef, useState } from 'react';
import { runOnnxFdiToothDetection } from '../../services/onnxDentalDetector';
import {
  CandidateFdiResult,
  FDI_CANDIDATE_TEST_STORAGE_KEY,
  isFdiCandidateTestEnabled,
  runCandidateFdiDetection,
} from '../../services/fdiCandidateTestService';

interface OverlayTooth {
  toothNumber: number;
  confidence: number;
  box2d: [number, number, number, number];
}

const formatMb = (bytes: number) =>
  bytes > 0
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB (${bytes.toLocaleString('pt-BR')} bytes)`
    : 'não informado';

const ToothImage: React.FC<{ src: string; teeth: OverlayTooth[]; accent: string }> = ({
  src,
  teeth,
  accent,
}) => (
  <div className="relative w-full bg-black rounded-lg overflow-hidden">
    <img src={src} alt="Panorâmica anonimizada" className="w-full h-auto block" />
    <div className="absolute inset-0 pointer-events-none">
      {teeth.map((t, i) => (
        <div
          key={`${t.toothNumber}-${i}`}
          className={`absolute border-2 ${accent}`}
          style={{
            left: `${t.box2d[1] / 10}%`,
            top: `${t.box2d[0] / 10}%`,
            width: `${Math.max(0, t.box2d[3] - t.box2d[1]) / 10}%`,
            height: `${Math.max(0, t.box2d[2] - t.box2d[0]) / 10}%`,
          }}
        >
          <span className="absolute -top-4 left-0 bg-black/75 text-white text-[9px] font-bold px-1 rounded whitespace-nowrap">
            {t.toothNumber} · {Math.round(t.confidence * 100)}%
          </span>
        </div>
      ))}
    </div>
  </div>
);

/**
 * Owner-only comparison screen (test mode, OFF by default).
 * Enable on this device with ?fdiCandidateTest=1 in the URL (or disable
 * with =0). Both models run locally in the browser; the image is never
 * sent to an external API. Experimental visual support only.
 */
export const FdiCandidateComparison: React.FC<{ imageUrl?: string | null }> = ({ imageUrl }) => {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [src, setSrc] = useState<string>('');
  const [currentTeeth, setCurrentTeeth] = useState<OverlayTooth[]>([]);
  const [currentMs, setCurrentMs] = useState(0);
  const [currentBytes, setCurrentBytes] = useState(0);
  const [candidate, setCandidate] = useState<CandidateFdiResult | null>(null);
  const [running, setRunning] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const param = new URLSearchParams(window.location.search).get('fdiCandidateTest');
      if (param === '1') localStorage.setItem(FDI_CANDIDATE_TEST_STORAGE_KEY, '1');
      if (param === '0') localStorage.removeItem(FDI_CANDIDATE_TEST_STORAGE_KEY);
    } catch {}
    setEnabled(isFdiCandidateTestEnabled());
  }, []);

  if (!enabled) return null;

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setSrc(String(reader.result || ''));
      setCurrentTeeth([]);
      setCandidate(null);
    };
    reader.readAsDataURL(file);
  };

  const handleRun = async () => {
    if (!src || running) return;
    setRunning(true);
    try {
      const current = await runOnnxFdiToothDetection({ dataUrl: src });
      setCurrentTeeth(current.teeth as OverlayTooth[]);
      setCurrentMs(current.elapsedMs);
      const head = await fetch('/models/dental-teeth-fdi.onnx', { method: 'HEAD' }).catch(() => null);
      setCurrentBytes(Number(head?.headers.get('content-length') || 0));
      const cand = await runCandidateFdiDetection(src);
      setCandidate(cand);
    } finally {
      setRunning(false);
    }
  };

  const disableTest = () => {
    try { localStorage.removeItem(FDI_CANDIDATE_TEST_STORAGE_KEY); } catch {}
    setEnabled(false);
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 left-4 z-50 px-3 py-2 rounded-xl bg-fuchsia-600 text-white text-xs font-bold shadow-lg"
      >
        Comparar FDI — teste (candidato AGPL)
      </button>
    );
  }
  return (
    <div className="fixed inset-0 z-[60] bg-black/70 flex items-start justify-center overflow-y-auto p-3">
      <div className="bg-white dark:bg-zinc-900 rounded-2xl max-w-6xl w-full p-4 space-y-3 my-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-bold text-text-primary">Comparação FDI — modelo atual × candidato (teste)</h2>
            <p className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold mt-1">
              Apoio visual experimental em teste. Não é diagnóstico, não substitui o dentista e pode dar falso positivo e falso negativo. Imagem fica só neste navegador — nada é enviado para API externa.
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={disableTest} className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold">Desligar teste neste aparelho</button>
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-1.5 rounded-lg bg-zinc-900 text-white text-xs font-bold">Fechar</button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => fileRef.current?.click()} className="px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-bold">
            Escolher panorâmica anonimizada
          </button>
          {imageUrl && (
            <button type="button" onClick={() => { setSrc(imageUrl); setCurrentTeeth([]); setCandidate(null); }} className="px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-bold">
              Usar imagem atual do exame
            </button>
          )}
          <button type="button" disabled={!src || running} onClick={handleRun} className="px-4 py-2 rounded-xl bg-fuchsia-600 disabled:opacity-50 text-white text-xs font-bold">
            {running ? 'Rodando os dois modelos…' : 'Rodar comparação'}
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => { handleFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>

        {!src && <p className="text-xs text-text-secondary">Escolha uma panorâmica anonimizada local para comparar. O modelo candidato só roda se o arquivo /test-models/waheed-fdi-seg-fp16.onnx existir neste aparelho (node scripts/download-fdi-candidate.mjs).</p>}

        {src && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <h3 className="font-bold text-sm">Modelo atual (padrão)</h3>
              <ToothImage src={src} teeth={currentTeeth} accent="border-emerald-400" />
              <p className="text-[11px] text-text-secondary">
                Dentes: <strong>{currentTeeth.length}</strong> · Tempo: <strong>{currentMs} ms</strong> · Arquivo do modelo: <strong>{formatMb(currentBytes)}</strong>
              </p>
              <p className="text-[11px]">{[...currentTeeth].sort((a, b) => a.toothNumber - b.toothNumber).map(t => t.toothNumber).join(', ') || '—'}</p>
            </div>
            <div className="space-y-2">
              <h3 className="font-bold text-sm">Candidato Waheed007 FDI-seg (teste, AGPL-3.0)</h3>
              <ToothImage src={src} teeth={candidate?.teeth || []} accent="border-fuchsia-400" />
              <p className="text-[11px] text-text-secondary">
                {candidate ? (
                  <>Dentes: <strong>{candidate.teeth.length}</strong> · Tempo: <strong>{candidate.elapsedMs} ms</strong> (carregar modelo: {candidate.modelLoadMs} ms) · Arquivo: <strong>{formatMb(candidate.modelBytes)}</strong></>
                ) : 'Ainda não rodado.'}
              </p>
              {candidate?.message && <p className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold">{candidate.message}</p>}
              <p className="text-[11px]">{[...(candidate?.teeth || [])].sort((a, b) => a.toothNumber - b.toothNumber).map(t => t.toothNumber).join(', ') || '—'}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
