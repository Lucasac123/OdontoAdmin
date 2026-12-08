import React, { useState, useEffect, useRef } from 'react';
import { Patient } from '../../types';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { 
  Save, 
  Mic, 
  MicOff, 
  AlertCircle, 
  Plus, 
  Printer, 
  Volume2, 
  VolumeX, 
  Sparkles, 
  ChevronRight, 
  ChevronLeft, 
  RotateCcw, 
  CheckCircle2, 
  HelpCircle, 
  Zap, 
  X,
  Volume1
} from 'lucide-react';
import { 
  parseVoiceCommandLocally, 
  playVoiceConfirmationChime, 
  playVoiceStartChime, 
  playVoiceErrorChime,
  playVoiceNavChime,
  speakVoiceFeedback,
  getNextClinicalTooth,
  getPrevClinicalTooth,
  PeriogramOperation,
  VoiceParseResult,
  UPPER_TEETH,
  LOWER_TEETH
} from '../../services/voicePeriogramParser';
import { showToast } from '../../context/ToastContext';
import { PeriogramChartSvg, PeriogramRulerSvg } from '../dental/PeriogramChartSvg';
import { hasToothFurcation } from '../dental/dentalAnatomyData';

interface SiteData {
  mg: string;
  ps: string;
  pl: boolean;
  ss: boolean;
}

interface ToothData {
  id: number;
  mob: string;
  imp: boolean;
  furc: string;
  v: [SiteData, SiteData, SiteData];
  p: [SiteData, SiteData, SiteData];
}

interface PeriogramRecord {
  id: string;
  date: string;
  data: { [key: number]: ToothData };
}

const defaultSite = (): SiteData => ({ mg: '', ps: '', pl: false, ss: false });
const defaultTooth = (id: number): ToothData => ({
  id,
  mob: '',
  imp: false,
  furc: '',
  v: [defaultSite(), defaultSite(), defaultSite()],
  p: [defaultSite(), defaultSite(), defaultSite()],
});

export const PeriogramTab = ({ patient, onOpenPrintModal }: { patient: Patient, onOpenPrintModal?: (doc?: any) => void }) => {
  const [isSaving, setIsSaving] = useState(false);
  const [data, setData] = useState<{ [key: number]: ToothData }>({});
  const [history, setHistory] = useState<PeriogramRecord[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);

  // Voice listening state
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [recentVoiceFeedback, setRecentVoiceFeedback] = useState<string | null>(null);
  const [focusedTooth, setFocusedTooth] = useState<number>(18);
  const [activeSurface, setActiveSurface] = useState<'v' | 'p'>('v');
  const [autoAdvance, setAutoAdvance] = useState<boolean>(false);
  const [audioFeedbackMode, setAudioFeedbackMode] = useState<'both' | 'chime' | 'speech' | 'muted'>('chime');
  const [showVoiceHelp, setShowVoiceHelp] = useState<boolean>(false);

  const upperTeeth = UPPER_TEETH;
  const lowerTeeth = LOWER_TEETH;

  const missingTeeth = React.useMemo(() => {
    const missing = new Set<number>();
    if (patient.odontogram) {
      try {
        const parsed = JSON.parse(patient.odontogram);
        Object.entries(parsed).forEach(([key, tooth]: [string, any]) => {
          const toothId = tooth?.id !== undefined ? Number(tooth.id) : Number(key);
          if (isNaN(toothId)) return;

          const status = (typeof tooth === 'string') ? tooth : (tooth?.status || 'healthy');
          const statuses = tooth?.statuses || [];
          
          if (
            status === 'missing' || 
            status === 'extracted' || 
            statuses.includes('missing') || 
            statuses.includes('extracted')
          ) {
            missing.add(toothId);
          }
        });
      } catch (e) {
        console.error('Error parsing odontogram', e);
      }
    }
    return missing;
  }, [patient.odontogram]);

  // Voice engine refs
  const recognitionRef = useRef<any>(null);
  const isListeningRef = useRef(false);
  const restartTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const autoAdvanceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const processedIndicesRef = useRef<Set<number>>(new Set());
  const lastToothRef = useRef<number>(18);
  const lastSurfaceRef = useRef<'v' | 'p'>('v');
  const autoAdvanceRef = useRef(autoAdvance);
  const audioFeedbackModeRef = useRef(audioFeedbackMode);

  useEffect(() => {
    autoAdvanceRef.current = autoAdvance;
  }, [autoAdvance]);

  useEffect(() => {
    audioFeedbackModeRef.current = audioFeedbackMode;
  }, [audioFeedbackMode]);

  useEffect(() => {
    lastToothRef.current = focusedTooth;
  }, [focusedTooth]);

  useEffect(() => {
    lastSurfaceRef.current = activeSurface;
  }, [activeSurface]);

  useEffect(() => {
    let loadedHistory: PeriogramRecord[] = [];
    if (patient.periograms) {
      try {
        loadedHistory = JSON.parse(patient.periograms);
        loadedHistory.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      } catch (e) {
        console.error('Error parsing periograms', e);
      }
    } else if (patient.periogram) {
      try {
        const parsed = JSON.parse(patient.periogram);
        loadedHistory = [{
          id: 'legacy-' + Date.now(),
          date: patient.updatedAt || patient.createdAt,
          data: parsed
        }];
      } catch (e) {
        console.error('Error parsing legacy periogram', e);
      }
    }

    setHistory(loadedHistory);

    if (loadedHistory.length > 0) {
      const targetId = selectedRecordId && loadedHistory.some(r => r.id === selectedRecordId) ? selectedRecordId : loadedHistory[0].id;
      setSelectedRecordId(targetId);
      setData(loadedHistory.find(r => r.id === targetId)?.data || newData());
    } else {
      initData();
    }
  }, [patient.periograms, patient.periogram, patient.createdAt, patient.updatedAt]);

  const newData = () => {
    const nd: { [key: number]: ToothData } = {};
    [...upperTeeth, ...lowerTeeth].forEach(id => { nd[id] = defaultTooth(id); });
    return nd;
  };

  const initData = () => {
    setData(newData());
    setSelectedRecordId(null);
  };

  const dataRef = useRef(data);
  const historyRef = useRef(history);
  const selectedRecordIdRef = useRef(selectedRecordId);
  const initialDataStrRef = useRef('');

  useEffect(() => {
    dataRef.current = data;
    historyRef.current = history;
    selectedRecordIdRef.current = selectedRecordId;
    
    if (!initialDataStrRef.current && Object.keys(data).length > 0) {
      initialDataStrRef.current = JSON.stringify(data);
    }
  }, [data, history, selectedRecordId]);

  useEffect(() => {
    return () => {
      // Cleanup speech recognition on unmount
      stopListening();

      if (Object.keys(dataRef.current).length > 0) {
        const currentRecord = selectedRecordIdRef.current ? historyRef.current.find(r => r.id === selectedRecordIdRef.current) : null;
        const baseDataStr = currentRecord ? JSON.stringify(currentRecord.data) : initialDataStrRef.current;
        
        if (JSON.stringify(dataRef.current) !== baseDataStr) {
          savePeriogram(true, dataRef.current);
        }
      }
    };
  }, []);

  const savePeriogram = async (silent = false, customData?: { [key: number]: ToothData }) => {
    const dataToSave = customData || data;
    if (Object.keys(dataToSave).length === 0) return;
    
    if (!silent) setIsSaving(true);
    try {
      const now = new Date().toISOString();
      const currentId = selectedRecordId || Date.now().toString();
      
      const newRecord: PeriogramRecord = {
        id: currentId,
        date: selectedRecordId ? (history.find(h => h.id === currentId)?.date || now) : now,
        data: dataToSave
      };

      const otherRecords = history.filter(r => r.id !== currentId);
      const newHistory = [newRecord, ...otherRecords].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

      const patientRef = doc(db, 'patients', patient.id);
      await updateDoc(patientRef, {
        periograms: JSON.stringify(newHistory),
        periogram: JSON.stringify(newHistory[0].data),
        updatedAt: now,
      });

      if (!selectedRecordId) {
        setSelectedRecordId(currentId);
      }
      initialDataStrRef.current = JSON.stringify(dataToSave);
    } catch (error) {
      if (!silent) handleFirestoreError(error as any, OperationType.UPDATE, 'patients');
    } finally {
      if (!silent) setIsSaving(false);
    }
  };

  const switchRecord = (id: string) => {
    if (id === 'new') {
      initData();
    } else {
      const rec = history.find(r => r.id === id);
      if (rec) {
        setSelectedRecordId(rec.id);
        setData(rec.data);
      }
    }
  };

  const updateSite = (tooth: number, surface: 'v' | 'p', index: number, field: keyof SiteData, value: string | boolean) => {
    setData(prev => {
      const currentTooth = prev[tooth] || defaultTooth(tooth);
      const newSurfaceArray = [...currentTooth[surface]];
      newSurfaceArray[index] = { ...newSurfaceArray[index], [field]: value };
      return { 
        ...prev, 
        [tooth]: { 
          ...currentTooth, 
          [surface]: newSurfaceArray as any 
        } 
      };
    });
  };

  const updateTooth = (tooth: number, field: keyof ToothData, value: string | boolean) => {
    if (field === 'furc' && !hasToothFurcation(tooth)) return;
    setData(prev => ({
      ...prev,
      [tooth]: { ...(prev[tooth] || defaultTooth(tooth)), [field]: value }
    }));
  };

  const applyOperations = (operations: PeriogramOperation[]) => {
    setData(prev => {
      const updated = { ...prev };
      for (const op of operations) {
        if (!op.tooth) continue;
        if (op.field === 'furc' && !hasToothFurcation(op.tooth)) continue;
        const currentTooth = updated[op.tooth] || defaultTooth(op.tooth);

        if (op.field === 'mob' || op.field === 'imp' || op.field === 'furc') {
          updated[op.tooth] = {
            ...currentTooth,
            [op.field]: op.value
          };
        } else if (op.surface && op.index !== undefined) {
          const newSurface = [...currentTooth[op.surface]];
          newSurface[op.index] = {
            ...newSurface[op.index],
            [op.field]: op.value
          };
          updated[op.tooth] = {
            ...currentTooth,
            [op.surface]: newSurface as any
          };
        }
      }
      return updated;
    });
  };

  // --------------------------------------------------------------------------
  // Audio Feedback Dispatcher
  // --------------------------------------------------------------------------
  const triggerAudioFeedback = (chimeFn: () => void, spokenText?: string) => {
    const mode = audioFeedbackModeRef.current;
    if (mode === 'muted') return;

    if (mode === 'chime' || mode === 'both') {
      chimeFn();
    }

    if ((mode === 'speech' || mode === 'both') && spokenText) {
      speakVoiceFeedback(spokenText);
    }
  };

  // --------------------------------------------------------------------------
  // Navigation Helpers (Next / Prev / Toggle Face)
  // --------------------------------------------------------------------------
  const navigateNextTooth = (isAuto = false) => {
    const currentTooth = lastToothRef.current || 18;
    const currentSurface = lastSurfaceRef.current || 'v';
    const { nextTooth, nextSurface } = getNextClinicalTooth(currentTooth, currentSurface, missingTeeth);

    lastToothRef.current = nextTooth;
    setFocusedTooth(nextTooth);

    if (nextSurface !== currentSurface) {
      lastSurfaceRef.current = nextSurface;
      setActiveSurface(nextSurface);
    }

    const surfaceLabel = nextSurface === 'v' ? 'Vestibular' : 'Palatina/Lingual';
    const feedbackMsg = `Dente ${nextTooth} (${surfaceLabel})`;
    setRecentVoiceFeedback(isAuto ? `Auto · ${feedbackMsg}` : feedbackMsg);

    triggerAudioFeedback(
      playVoiceNavChime,
      `Dente ${nextTooth}`
    );
  };

  const navigatePrevTooth = () => {
    const currentTooth = lastToothRef.current || 18;
    const currentSurface = lastSurfaceRef.current || 'v';
    const { prevTooth, prevSurface } = getPrevClinicalTooth(currentTooth, currentSurface, missingTeeth);

    lastToothRef.current = prevTooth;
    setFocusedTooth(prevTooth);

    if (prevSurface !== currentSurface) {
      lastSurfaceRef.current = prevSurface;
      setActiveSurface(prevSurface);
    }

    const surfaceLabel = prevSurface === 'v' ? 'Vestibular' : 'Palatina/Lingual';
    const feedbackMsg = `Dente ${prevTooth} (${surfaceLabel})`;
    setRecentVoiceFeedback(feedbackMsg);

    triggerAudioFeedback(
      playVoiceNavChime,
      `Dente ${prevTooth}`
    );
  };

  const toggleCurrentSurface = () => {
    const nextSurf = lastSurfaceRef.current === 'v' ? 'p' : 'v';
    lastSurfaceRef.current = nextSurf;
    setActiveSurface(nextSurf);
    const label = nextSurf === 'v' ? 'Vestibular' : 'Palatina/Lingual';
    setRecentVoiceFeedback(`Face alternada para ${label}`);
    triggerAudioFeedback(playVoiceNavChime, label);
  };

  // --------------------------------------------------------------------------
  // Voice Recognition Engine
  // --------------------------------------------------------------------------
  const startListening = async () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showToast('Seu navegador não possui suporte à API de Reconhecimento de Voz. Recomendamos o uso do Google Chrome ou Microsoft Edge.');
      return;
    }

    try {
      // Explicit mic check and permission trigger
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(t => t.stop());
    } catch (e: any) {
      console.error('Microphone access denied', e);
      if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
        showToast('Acesso ao microfone negado. Por favor, permita o microfone nas permissões do navegador.');
      } else {
        showToast('Não foi possível inicializar o microfone. Verifique as configurações de áudio.');
      }
      return;
    }

    isListeningRef.current = true;
    setIsListening(true);
    setTranscript('');
    playVoiceStartChime();

    // Default to first non-missing upper tooth if not already set
    if (!lastToothRef.current || missingTeeth.has(lastToothRef.current)) {
      const firstUpper = upperTeeth.find(t => !missingTeeth.has(t)) || 18;
      lastToothRef.current = firstUpper;
      setFocusedTooth(firstUpper);
    }

    startRecognitionSession();
  };

  const startRecognitionSession = () => {
    if (!isListeningRef.current) return;

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    try {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onstart = null;
          recognitionRef.current.onresult = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.onend = null;
          recognitionRef.current.abort();
        } catch (e) {}
        recognitionRef.current = null;
      }

      processedIndicesRef.current.clear();

      const rec = new SpeechRecognition();
      rec.lang = 'pt-BR';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onresult = (event: any) => {
        let interimText = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          if (res.isFinal) {
            // Process finalized phrases once and only once
            if (!processedIndicesRef.current.has(i)) {
              processedIndicesRef.current.add(i);
              const chunk = res[0].transcript.trim();
              if (chunk) {
                handleIncomingVoiceCommand(chunk);
              }
            }
          } else {
            interimText += res[0].transcript + ' ';
          }
        }

        const currentSpoken = interimText.trim();
        if (currentSpoken) {
          setTranscript(currentSpoken);
        }
      };

      rec.onerror = (event: any) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          console.error('Speech recognition permission denied:', event.error);
          isListeningRef.current = false;
          setIsListening(false);
          showToast('Permissão de microfone negada ou indisponível.');
        }
      };

      rec.onend = () => {
        if (isListeningRef.current) {
          if (restartTimeoutRef.current) clearTimeout(restartTimeoutRef.current);
          restartTimeoutRef.current = setTimeout(() => {
            if (isListeningRef.current) {
              startRecognitionSession();
            }
          }, 150);
        } else {
          setIsListening(false);
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch (e) {
      console.warn('SpeechRecognition start error:', e);
      if (isListeningRef.current) {
        restartTimeoutRef.current = setTimeout(() => {
          if (isListeningRef.current) startRecognitionSession();
        }, 500);
      }
    }
  };

  const stopListening = () => {
    isListeningRef.current = false;
    setIsListening(false);
    if (restartTimeoutRef.current) clearTimeout(restartTimeoutRef.current);
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    processedIndicesRef.current.clear();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onstart = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch (e) {}
      recognitionRef.current = null;
    }
    setTranscript('');
  };

  const toggleListen = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  };

  // --------------------------------------------------------------------------
  // Incoming Voice Command Dispatcher (Runs strictly on finalized speech)
  // --------------------------------------------------------------------------
  const handleIncomingVoiceCommand = (text: string) => {
    if (!text || !text.trim()) return;

    // Clear interim transcript on confirmed command
    setTranscript('');

    // Cancel any pending auto-advance timer if a new command arrives
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    const currentTooth = lastToothRef.current;
    const currentSurface = lastSurfaceRef.current;

    const result = parseVoiceCommandLocally(text, currentTooth, currentSurface);
    if (!result) {
      playVoiceErrorChime();
      return;
    }

    executeVoiceAction(result);
  };

  const executeVoiceAction = (result: VoiceParseResult) => {
    setRecentVoiceFeedback(result.summaryText);

    switch (result.actionType) {
      case 'set_tooth': {
        if (result.recognizedTooth) {
          lastToothRef.current = result.recognizedTooth;
          setFocusedTooth(result.recognizedTooth);
          if (result.targetSurface) {
            lastSurfaceRef.current = result.targetSurface;
            setActiveSurface(result.targetSurface);
          }
          triggerAudioFeedback(
            playVoiceNavChime,
            `Dente ${result.recognizedTooth}`
          );
        }
        break;
      }

      case 'set_surface': {
        if (result.targetSurface) {
          lastSurfaceRef.current = result.targetSurface;
          setActiveSurface(result.targetSurface);
          triggerAudioFeedback(
            playVoiceNavChime,
            result.targetSurface === 'v' ? 'Vestibular' : 'Palatina'
          );
        }
        break;
      }

      case 'toggle_surface': {
        toggleCurrentSurface();
        break;
      }

      case 'next_tooth': {
        navigateNextTooth(false);
        break;
      }

      case 'prev_tooth': {
        navigatePrevTooth();
        break;
      }

      case 'clear_tooth': {
        const tooth = lastToothRef.current;
        if (tooth) {
          setData(prev => ({
            ...prev,
            [tooth]: defaultTooth(tooth)
          }));
          triggerAudioFeedback(
            playVoiceConfirmationChime,
            `Dente ${tooth} limpo`
          );
        }
        break;
      }

      case 'save_periogram': {
        savePeriogram();
        triggerAudioFeedback(
          playVoiceConfirmationChime,
          'Periograma salvo'
        );
        break;
      }

      case 'apply_data': {
        if (result.operations.length > 0) {
          applyOperations(result.operations);

          if (result.recognizedTooth && result.recognizedTooth !== lastToothRef.current) {
            lastToothRef.current = result.recognizedTooth;
            setFocusedTooth(result.recognizedTooth);
          }
          if (result.targetSurface && result.targetSurface !== lastSurfaceRef.current) {
            lastSurfaceRef.current = result.targetSurface;
            setActiveSurface(result.targetSurface);
          }

          const psOps = result.operations.filter(o => o.field === 'ps');
          let spoken = '';
          if (psOps.length === 3) {
            spoken = `${psOps.map(o => o.value).join(', ')}`;
          } else {
            spoken = result.summaryText;
          }

          triggerAudioFeedback(
            playVoiceConfirmationChime,
            spoken
          );

          // Auto-advance ONLY if enabled AND 3 probing points were dictated
          if (autoAdvanceRef.current && result.autoAdvance) {
            autoAdvanceTimerRef.current = setTimeout(() => {
              navigateNextTooth(true);
            }, 700);
          }
        }
        break;
      }
    }
  };

  // --------------------------------------------------------------------------
  // Berna Periodontal Summary Metrics (Live)
  // --------------------------------------------------------------------------
  const summary = React.useMemo(() => {
    let evaluatedTeeth = 0;
    let totalSites = 0;
    let ssCount = 0;
    let plCount = 0;
    let psSum = 0;
    let psCount = 0;
    let nicSum = 0;
    let nicCount = 0;
    let ps4Plus = 0;

    [...upperTeeth, ...lowerTeeth].forEach((id) => {
      if (missingTeeth.has(id)) return;
      const t = data[id];
      if (!t) return;
      evaluatedTeeth++;
      (['v', 'p'] as const).forEach((surface) => {
        [0, 1, 2].forEach((idx) => {
          const site = t[surface]?.[idx];
          if (!site) return;
          totalSites++;
          if (site.ss) ssCount++;
          if (site.pl) plCount++;
          const psVal = parseFloat(String(site.ps ?? '').replace(',', '.'));
          if (!Number.isNaN(psVal)) {
            psSum += psVal;
            psCount++;
            if (psVal >= 4) ps4Plus++;
            const mgVal = parseFloat(String(site.mg ?? '0').replace(',', '.'));
            const validMg = Number.isNaN(mgVal) ? 0 : mgVal;
            nicSum += psVal + validMg;
            nicCount++;
          }
        });
      });
    });

    return {
      evaluatedTeeth,
      meanPs: psCount > 0 ? (psSum / psCount).toFixed(1) : '—',
      meanNic: nicCount > 0 ? (nicSum / nicCount).toFixed(1) : '—',
      plPct: totalSites > 0 ? Math.round((plCount / totalSites) * 100) : 0,
      bopPct: totalSites > 0 ? Math.round((ssCount / totalSites) * 100) : 0,
      ps4Plus,
    };
  }, [data, missingTeeth, upperTeeth, lowerTeeth]);

  const handleSelectToothSurface = (id: number, surface: 'v' | 'p') => {
    if (missingTeeth.has(id)) return;
    lastToothRef.current = id;
    lastSurfaceRef.current = surface;
    setFocusedTooth(id);
    setActiveSurface(surface);
    setRecentVoiceFeedback(
      `Dente ${id} (${surface === 'v' ? 'Vestibular' : 'Palatina/Lingual'}) selecionado`
    );
    triggerAudioFeedback(playVoiceNavChime, `Dente ${id}`);
  };

  // --------------------------------------------------------------------------
  // Berna Paired Arch Table & Graphic Renderer
  // --------------------------------------------------------------------------
  const renderTableRows = (
    arch: number[],
    surface: 'v' | 'p',
    order: 'top' | 'bottom'
  ) => {
    const midlineIdx = 7; // índice do 11 e 41 (borda direita = linha média)
    const midlineCls = (idx: number) =>
      idx === midlineIdx ? 'border-r-2 border-r-zinc-500 dark:border-r-zinc-400' : '';

    const toothHeaderRow = (
      <tr key="tooth-header">
        <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left bg-zinc-100 dark:bg-zinc-800 font-semibold text-[11px]">
          Dente
        </th>
        {arch.map((id, tIdx) => {
          const isFocused = focusedTooth === id && activeSurface === surface;
          const isMissing = missingTeeth.has(id);
          return (
            <td
              key={`d-${surface}-${id}`}
              colSpan={3}
              onClick={() => handleSelectToothSurface(id, surface)}
              className={`border border-zinc-200 dark:border-zinc-700 p-1 text-center font-bold relative cursor-pointer select-none transition-colors duration-150 ${midlineCls(tIdx)} ${
                isFocused
                  ? 'bg-indigo-600 text-white ring-2 ring-indigo-500 z-10 shadow-xs'
                  : isMissing
                  ? 'bg-zinc-200 text-zinc-400 dark:bg-zinc-800/50 dark:text-zinc-600'
                  : 'bg-zinc-50 dark:bg-zinc-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
              }`}
            >
              <div className="flex items-center justify-center gap-0.5">
                {isMissing && <span className="text-rose-500 text-[10px]">✕</span>}
                {id}
                {isFocused && (
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping absolute top-0.5 right-0.5" />
                )}
              </div>
            </td>
          );
        })}
        <td className="p-0 border-0 bg-transparent" />
      </tr>
    );

    const clinicalMetaRows =
      surface === 'v'
        ? [
            <tr key="mob">
              <th className="border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-left text-[11px] font-medium bg-zinc-50/70 dark:bg-zinc-800/40">
                Mobilidade
              </th>
              {arch.map((id, tIdx) => (
                <td
                  key={`m-${id}`}
                  colSpan={3}
                  className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${midlineCls(tIdx)} ${
                    focusedTooth === id
                      ? 'bg-indigo-50/60 dark:bg-indigo-950/30'
                      : missingTeeth.has(id)
                      ? 'bg-zinc-100 dark:bg-zinc-800/30'
                      : ''
                  }`}
                >
                  <input
                    type="text"
                    className="w-full text-center bg-transparent outline-none font-mono tabular-nums font-medium text-[11px]"
                    disabled={missingTeeth.has(id)}
                    value={data[id]?.mob || ''}
                    onChange={(e) => updateTooth(id, 'mob', e.target.value)}
                  />
                </td>
              ))}
              <td className="p-0 border-0 bg-transparent" />
            </tr>,
            <tr key="imp">
              <th className="border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-left text-[11px] font-medium bg-zinc-50/70 dark:bg-zinc-800/40">
                Implante
              </th>
              {arch.map((id, tIdx) => (
                <td
                  key={`i-${id}`}
                  colSpan={3}
                  className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${midlineCls(tIdx)} ${
                    focusedTooth === id
                      ? 'bg-indigo-50/60 dark:bg-indigo-950/30'
                      : missingTeeth.has(id)
                      ? 'bg-zinc-100 dark:bg-zinc-800/30'
                      : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={missingTeeth.has(id)}
                    checked={data[id]?.imp || false}
                    onChange={(e) => updateTooth(id, 'imp', e.target.checked)}
                  />
                </td>
              ))}
              <td className="p-0 border-0 bg-transparent" />
            </tr>,
            <tr key="furc">
              <th className="border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-left text-[11px] font-medium bg-zinc-50/70 dark:bg-zinc-800/40">
                Furca
              </th>
              {arch.map((id, tIdx) => {
                const canFurcate = hasToothFurcation(id);
                const isMissing = missingTeeth.has(id);
                return (
                  <td
                    key={`f-${id}`}
                    colSpan={3}
                    className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${midlineCls(tIdx)} ${
                      !canFurcate
                        ? 'bg-zinc-100/80 dark:bg-zinc-800/40 text-zinc-400 dark:text-zinc-600 select-none text-[10px] font-mono'
                        : focusedTooth === id
                        ? 'bg-indigo-50/60 dark:bg-indigo-950/30'
                        : isMissing
                        ? 'bg-zinc-100 dark:bg-zinc-800/30'
                        : ''
                    }`}
                  >
                    {canFurcate ? (
                      <input
                        type="text"
                        className="w-full text-center bg-transparent outline-none font-mono tabular-nums font-medium text-[11px]"
                        disabled={isMissing}
                        value={data[id]?.furc || ''}
                        onChange={(e) => updateTooth(id, 'furc', e.target.value)}
                      />
                    ) : (
                      '----'
                    )}
                  </td>
                );
              })}
              <td className="p-0 border-0 bg-transparent" />
            </tr>,
          ]
        : [];

    const ssRow = (
      <tr key="ss">
        <th className="border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-left text-[11px] font-medium bg-zinc-50/70 dark:bg-zinc-800/40">
          Sangr. (SS)
        </th>
        {arch.map((id, tIdx) =>
          [0, 1, 2].map((idx) => (
            <td
              key={`ss-${id}-${surface}-${idx}`}
              className={`relative border border-zinc-200 dark:border-zinc-700 p-0 text-center h-5 transition-colors ${
                idx === 2 ? midlineCls(tIdx) : ''
              } ${focusedTooth === id && activeSurface === surface ? 'ring-1 ring-indigo-300' : ''} ${
                missingTeeth.has(id)
                  ? 'bg-zinc-100 dark:bg-zinc-800/30'
                  : data[id]?.[surface]?.[idx]?.ss
                  ? 'bg-rose-500'
                  : focusedTooth === id && activeSurface === surface
                  ? 'bg-indigo-50/40 dark:bg-indigo-950/20'
                  : ''
              }`}
            >
              {!missingTeeth.has(id) && (
                <div
                  className="flex items-center justify-center w-full h-full cursor-pointer"
                  onClick={() => updateSite(id, surface, idx, 'ss', !data[id][surface][idx].ss)}
                >
                  {data[id]?.[surface]?.[idx]?.ss && (
                    <span className="w-1.5 h-1.5 rounded-full bg-white block" />
                  )}
                </div>
              )}
            </td>
          ))
        )}
        <td className="p-0 border-0 bg-transparent" />
      </tr>
    );

    const plRow = (
      <tr key="pl">
        <th className="border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-left text-[11px] font-medium bg-zinc-50/70 dark:bg-zinc-800/40">
          Placa (IP)
        </th>
        {arch.map((id, tIdx) =>
          [0, 1, 2].map((idx) => (
            <td
              key={`pl-${id}-${surface}-${idx}`}
              className={`relative border border-zinc-200 dark:border-zinc-700 p-0 text-center h-5 transition-colors ${
                idx === 2 ? midlineCls(tIdx) : ''
              } ${focusedTooth === id && activeSurface === surface ? 'ring-1 ring-indigo-300' : ''} ${
                missingTeeth.has(id)
                  ? 'bg-zinc-100 dark:bg-zinc-800/30'
                  : data[id]?.[surface]?.[idx]?.pl
                  ? 'bg-sky-500'
                  : focusedTooth === id && activeSurface === surface
                  ? 'bg-indigo-50/40 dark:bg-indigo-950/20'
                  : ''
              }`}
            >
              {!missingTeeth.has(id) && (
                <div
                  className="flex items-center justify-center w-full h-full cursor-pointer"
                  onClick={() => updateSite(id, surface, idx, 'pl', !data[id][surface][idx].pl)}
                >
                  {data[id]?.[surface]?.[idx]?.pl && (
                    <span className="w-1.5 h-1.5 rounded-xs bg-white block" />
                  )}
                </div>
              )}
            </td>
          ))
        )}
        <td className="p-0 border-0 bg-transparent" />
      </tr>
    );

    const mgRow = (
      <tr key="mg">
        <th className="border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-left text-[11px] font-medium bg-zinc-50/70 dark:bg-zinc-800/40">
          MG (mm)
        </th>
        {arch.map((id, tIdx) =>
          [0, 1, 2].map((idx) => (
            <td
              key={`mg-${id}-${surface}-${idx}`}
              className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${
                idx === 2 ? midlineCls(tIdx) : ''
              } ${
                focusedTooth === id && activeSurface === surface
                  ? 'bg-indigo-50/60 dark:bg-indigo-950/30 ring-1 ring-indigo-300'
                  : missingTeeth.has(id)
                  ? 'bg-zinc-100 dark:bg-zinc-800/30'
                  : ''
              }`}
            >
              <input
                type="text"
                className="w-full text-center bg-transparent outline-none p-0! m-0 text-[11px] font-mono tabular-nums font-medium"
                disabled={missingTeeth.has(id)}
                value={data[id]?.[surface]?.[idx]?.mg || ''}
                onChange={(e) => updateSite(id, surface, idx, 'mg', e.target.value)}
              />
            </td>
          ))
        )}
        <td className="p-0 border-0 bg-transparent" />
      </tr>
    );

    const psRow = (
      <tr key="ps">
        <th className="border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-left text-[11px] font-medium bg-zinc-50/70 dark:bg-zinc-800/40">
          PS (mm)
        </th>
        {arch.map((id, tIdx) =>
          [0, 1, 2].map((idx) => {
            const rawVal = data[id]?.[surface]?.[idx]?.ps || '';
            const numVal = parseFloat(String(rawVal).replace(',', '.'));
            const isDeep = !Number.isNaN(numVal) && numVal >= 4;
            return (
              <td
                key={`ps-${id}-${surface}-${idx}`}
                className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${
                  idx === 2 ? midlineCls(tIdx) : ''
                } ${
                  focusedTooth === id && activeSurface === surface
                    ? 'bg-indigo-50/60 dark:bg-indigo-950/30 ring-1 ring-indigo-300'
                    : missingTeeth.has(id)
                    ? 'bg-zinc-100 dark:bg-zinc-800/30'
                    : ''
                }`}
              >
                <input
                  type="text"
                  className={`w-full text-center bg-transparent outline-none p-0! m-0 text-[11px] font-mono tabular-nums font-semibold ${
                    isDeep ? 'text-rose-600 dark:text-rose-400 font-bold' : ''
                  }`}
                  disabled={missingTeeth.has(id)}
                  value={rawVal}
                  onChange={(e) => updateSite(id, surface, idx, 'ps', e.target.value)}
                />
              </td>
            );
          })
        )}
        <td className="p-0 border-0 bg-transparent" />
      </tr>
    );

    const orderedRows =
      order === 'top'
        ? [toothHeaderRow, ...clinicalMetaRows, ssRow, plRow, mgRow, psRow]
        : [mgRow, psRow, plRow, ssRow, ...[...clinicalMetaRows].reverse(), toothHeaderRow];

    return (
      <table className="w-full text-xs border-collapse table-fixed">
        <colgroup>
          <col className="w-24" />
          {arch.map((id) => (
            <React.Fragment key={`col-${id}`}>
              <col />
              <col />
              <col />
            </React.Fragment>
          ))}
          <col className="w-6" />
        </colgroup>
        <tbody>{orderedRows}</tbody>
      </table>
    );
  };

  const renderBernaArchBlock = (arch: number[], isUpper: boolean) => {
    const topLabel = isUpper ? 'Vestibular' : 'Lingual';
    const bottomLabel = isUpper ? 'Palatina' : 'Vestibular';
    const topSurface: 'v' | 'p' = isUpper ? 'v' : 'p';
    const bottomSurface: 'v' | 'p' = isUpper ? 'p' : 'v';

    return (
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-bold text-base text-zinc-800 dark:text-zinc-200 tracking-tight">
            {isUpper ? 'Arcada Superior (18–28)' : 'Arcada Inferior (48–38)'}
          </h3>
          <span className="text-[11px] px-2.5 py-0.5 rounded-full font-medium bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
            Face ativa: {activeSurface === 'v' ? 'Vestibular' : isUpper ? 'Palatina' : 'Lingual'}
          </span>
        </div>

        <div className="overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-zinc-300 dark:scrollbar-thumb-zinc-700">
          <div className="min-w-[880px] space-y-1">
            {/* Tabela Superior da Arcada */}
            {renderTableRows(arch, topSurface, 'top')}

            {/* Gráfico Pareado Padrão Berna (alinhado 1:1 às colunas da tabela) */}
            <div className="flex items-stretch w-full border border-zinc-200 dark:border-zinc-800 rounded-lg bg-zinc-50/70 dark:bg-zinc-900/40 py-1">
              <div className="w-24 shrink-0 flex flex-col justify-around px-2 border-r border-zinc-200 dark:border-zinc-800 select-none">
                <div className="space-y-0.5">
                  <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 block">
                    {topLabel}
                  </span>
                  {activeSurface === topSurface && focusedTooth && arch.includes(focusedTooth) && (
                    <span className="inline-block text-[9px] font-semibold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      Foco Voz
                    </span>
                  )}
                </div>
                <div className="space-y-0.5">
                  <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 block">
                    {bottomLabel}
                  </span>
                  {activeSurface === bottomSurface && focusedTooth && arch.includes(focusedTooth) && (
                    <span className="inline-block text-[9px] font-semibold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      Foco Voz
                    </span>
                  )}
                </div>
              </div>

              <div className="flex-1 min-w-0">
                <PeriogramChartSvg
                  arch={arch}
                  isUpper={isUpper}
                  data={data}
                  missingTeeth={missingTeeth}
                  focusedTooth={focusedTooth}
                  activeSurface={activeSurface}
                  svgPrefix={`perio-tab-${isUpper ? 'upper' : 'lower'}`}
                  onSelectToothSurface={handleSelectToothSurface}
                />
              </div>

              <div className="w-6 shrink-0 border-l border-zinc-200/70 dark:border-zinc-800 flex items-center">
                <PeriogramRulerSvg isUpper={isUpper} />
              </div>
            </div>

            {/* Tabela Inferior da Arcada */}
            {renderTableRows(arch, bottomSurface, 'bottom')}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 w-full sm:w-auto">
          <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-50 whitespace-nowrap">Periograma</h2>
          <div className="flex items-center gap-2 w-full sm:w-64">
            <select
              value={selectedRecordId === null ? 'new' : selectedRecordId}
              onChange={e => switchRecord(e.target.value)}
              className="bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 text-sm rounded-lg focus:ring-indigo-500 focus:border-indigo-500 block w-full p-2"
            >
              {history.map(r => (
                <option key={r.id} value={r.id}>
                  {new Date(r.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </option>
              ))}
              <option disabled>──────────</option>
              <option value="new">+ Novo Periograma</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <button
            onClick={toggleListen}
            className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-colors shadow-sm cursor-pointer ${
              isListening 
                ? 'bg-rose-600 hover:bg-rose-700 text-white ring-4 ring-rose-200 dark:ring-rose-950 animate-pulse' 
                : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-100 dark:shadow-none'
            }`}
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{isListening ? 'Parar Escuta' : 'Modo Escuta'}</span>
          </button>

          <button
            onClick={() => onOpenPrintModal?.()}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 rounded-xl text-sm font-semibold transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir</span>
          </button>
          
          <button
            onClick={() => savePeriogram()}
            disabled={isSaving}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold transition-colors shadow-sm shadow-emerald-200 dark:shadow-none disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? 'Salvando...' : 'Salvar'}</span>
          </button>
        </div>
      </div>

      {/* Clinical Voice Control Console (Visible when listening is active) */}
      {isListening && (
        <div className="bg-surface-raised border border-accent/30 p-4 sm:p-5 rounded-xl flex flex-col gap-4 transition-colors">
          {/* Header Row: Status, Current Tooth & Surface, Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-200/80 dark:border-indigo-900/60 pb-3">
            <div className="flex items-center gap-3">
              <span className="relative flex h-3.5 w-3.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-rose-500"></span>
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm sm:text-base text-zinc-900 dark:text-zinc-100">
                    Escuta Clínica Hands-Free
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
                    Ao Vivo
                  </span>
                </div>
                <span className="text-xs text-zinc-500 dark:text-zinc-400 hidden sm:inline">
                  Fale as medidas diretamente (ex: "3 2 3", "Sangramento", "Próximo")
                </span>
              </div>
            </div>

            {/* Focused Tooth & Quick Navigation */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center bg-white dark:bg-zinc-800 border border-indigo-200 dark:border-indigo-700 rounded-xl px-3 py-1.5 shadow-xs">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 mr-2">Dente atual:</span>
                <span className="font-bold text-base font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                  {focusedTooth}
                </span>
                <span className="mx-2 text-zinc-300 dark:text-zinc-600">|</span>
                <button
                  onClick={toggleCurrentSurface}
                  className="text-xs font-semibold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 cursor-pointer transition-colors"
                  title="Clique para alternar face"
                >
                  {activeSurface === 'v' ? 'Vestibular' : 'Palatina/Lingual'} ⇄
                </button>
              </div>

              {/* Prev / Next Buttons */}
              <div className="flex items-center gap-1">
                <button
                  onClick={navigatePrevTooth}
                  className="p-1.5 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 cursor-pointer"
                  title="Dente anterior"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => navigateNextTooth(false)}
                  className="p-1.5 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 cursor-pointer"
                  title="Próximo dente"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Real-time Transcription & Last Feedback */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="bg-white/90 dark:bg-zinc-800/90 rounded-xl p-3 border border-indigo-100 dark:border-zinc-700">
              <span className="text-zinc-500 dark:text-zinc-400 block font-semibold mb-1">
                Transcrição em Tempo Real:
              </span>
              <p className="font-mono tabular-nums text-sm text-zinc-800 dark:text-zinc-200 min-h-[22px] flex items-center">
                {transcript ? (
                  <span className="text-indigo-600 dark:text-indigo-400 font-bold">"{transcript}"</span>
                ) : (
                  <span className="text-zinc-400 italic">Aguardando comando de voz...</span>
                )}
              </p>
            </div>

            <div className="bg-white/90 dark:bg-zinc-800/90 rounded-xl p-3 border border-indigo-100 dark:border-zinc-700 flex flex-col justify-between">
              <span className="text-zinc-500 dark:text-zinc-400 block font-semibold mb-1">
                Última Ação Confirmada:
              </span>
              <div className="flex items-center gap-2 min-h-[22px]">
                {recentVoiceFeedback ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                    <span className="font-semibold text-emerald-800 dark:text-emerald-300 truncate">
                      {recentVoiceFeedback}
                    </span>
                  </>
                ) : (
                  <span className="text-zinc-400 italic">Nenhuma ação recente</span>
                )}
              </div>
            </div>
          </div>

          {/* Clinical Options Bar (Auto-Advance, Audio Feedback, Voice Help) */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-indigo-200/60 dark:border-indigo-950/40 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              {/* Auto Advance Toggle */}
              <label className="flex items-center gap-2 cursor-pointer select-none font-medium text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={autoAdvance}
                  onChange={e => setAutoAdvance(e.target.checked)}
                  className="rounded text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                />
                <span className="flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  <span>Avanço automático (ao falar 3 medidas)</span>
                </span>
              </label>

              {/* Audio Feedback Mode */}
              <div className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                <span>Feedback Sonoro:</span>
                <select
                  value={audioFeedbackMode}
                  onChange={e => setAudioFeedbackMode(e.target.value as any)}
                  className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs rounded-lg px-2 py-1 outline-none"
                >
                  <option value="chime">Bip sonoro</option>
                  <option value="speech">Voz sintetizada</option>
                  <option value="both">Bip + Voz</option>
                  <option value="muted">Silencioso</option>
                </select>
              </div>
            </div>

            {/* Help Button */}
            <button
              onClick={() => setShowVoiceHelp(true)}
              className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 font-semibold cursor-pointer"
            >
              <HelpCircle className="w-4 h-4" />
              <span>Ver Comandos de Voz</span>
            </button>
          </div>
        </div>
      )}

      {/* Voice Commands Cheat Sheet Modal */}
      {showVoiceHelp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <Mic className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Guia Rápido de Comandos de Voz do Periograma
                </h3>
              </div>
              <button
                onClick={() => setShowVoiceHelp(false)}
                className="p-1 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs sm:text-sm text-zinc-700 dark:text-zinc-300">
              <div className="bg-surface-raised p-3 rounded-xl border border-border-subtle">
                <span className="font-semibold text-text-primary block mb-1">
                  Como funciona o fluxo clínico hands-free
                </span>
                <p>
                  O assistente reconhece o padrão dental com baixa latência. Você pode falar o número do dente, a face ou apenas a sequência de medidas (ex: <strong>"3 2 3"</strong>). Com o avanço automático ativado, ao ditar as 3 medidas o foco passa para o próximo dente da arcada.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Seleção de dente e face
                  </span>
                  <ul className="list-disc list-inside space-y-1 text-zinc-600 dark:text-zinc-400">
                    <li><code>"Dente 16"</code> ou <code>"Dezesseis"</code></li>
                    <li><code>"Dente 21"</code> ou <code>"Vinte e um"</code></li>
                    <li><code>"Vestibular"</code> ou <code>"Palatina"</code></li>
                    <li><code>"Trocar face"</code> (alterna V/P)</li>
                  </ul>
                </div>

                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Medidas de sondagem (PS)
                  </span>
                  <ul className="list-disc list-inside space-y-1 text-zinc-600 dark:text-zinc-400">
                    <li><code>"3 2 3"</code> (preenche os 3 sítios)</li>
                    <li><code>"4 3 4"</code> ou <code>"quatro três quatro"</code></li>
                    <li><code>"Vestibular 3 2 3"</code></li>
                    <li><code>"Mesial 4"</code> ou <code>"Distal 3"</code></li>
                  </ul>
                </div>

                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Sangramento e placa
                  </span>
                  <ul className="list-disc list-inside space-y-1 text-zinc-600 dark:text-zinc-400">
                    <li><code>"Sangramento"</code> ou <code>"Sangrou"</code></li>
                    <li><code>"Sangramento na mesial"</code></li>
                    <li><code>"Sangramento em todos"</code></li>
                    <li><code>"Sem sangramento"</code></li>
                    <li><code>"Placa"</code> / <code>"Sem placa"</code></li>
                  </ul>
                </div>

                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Margem gengival / Recessão
                  </span>
                  <ul className="list-disc list-inside space-y-1 text-zinc-600 dark:text-zinc-400">
                    <li><code>"Margem 1 0 1"</code></li>
                    <li><code>"Recessão 2 1 2"</code></li>
                    <li><code>"Margem 1 0 1 profundidade 3 2 3"</code> (ambos juntos)</li>
                  </ul>
                </div>

                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Mobilidade, furca e implante
                  </span>
                  <ul className="list-disc list-inside space-y-1 text-zinc-600 dark:text-zinc-400">
                    <li><code>"Mobilidade 1"</code> ou <code>"grau 2"</code></li>
                    <li><code>"Sem mobilidade"</code></li>
                    <li><code>"Furca 1"</code> ou <code>"Furca grau 2"</code></li>
                    <li><code>"Implante"</code> / <code>"Sem implante"</code></li>
                  </ul>
                </div>

                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Navegação e controle
                  </span>
                  <ul className="list-disc list-inside space-y-1 text-zinc-600 dark:text-zinc-400">
                    <li><code>"Próximo"</code> ou <code>"Avançar"</code></li>
                    <li><code>"Anterior"</code> ou <code>"Voltar"</code></li>
                    <li><code>"Limpar dente"</code> (apaga medidas do dente)</li>
                    <li><code>"Salvar"</code> (salva o periograma)</li>
                  </ul>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setShowVoiceHelp(false)}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold cursor-pointer"
              >
                Entendi, voltar ao periograma
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Odontological Periogram Content (Berna Standard) */}
      {Object.keys(data).length > 0 && (
        <div className="bg-white dark:bg-zinc-900 rounded-xl p-5 sm:p-6 shadow-xs border border-zinc-200 dark:border-zinc-800 space-y-6">
          {renderBernaArchBlock(upperTeeth, true)}

          {/* Barra Central de Resumo Periodontal (Padrão Berna) */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">Dentes avaliados: </span>
                <strong className="font-mono text-zinc-900 dark:text-zinc-100">{summary.evaluatedTeeth}</strong>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">Média PS: </span>
                <strong className="font-mono text-zinc-900 dark:text-zinc-100">{summary.meanPs} mm</strong>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">Média NIC: </span>
                <strong className="font-mono text-zinc-900 dark:text-zinc-100">{summary.meanNic} mm</strong>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">Placa: </span>
                <strong className="font-mono text-sky-700 dark:text-sky-400">{summary.plPct}%</strong>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">Sangramento (BOP): </span>
                <strong className="font-mono text-rose-700 dark:text-rose-400">{summary.bopPct}%</strong>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">Sítios PS ≥ 4 mm: </span>
                <strong className="font-mono text-amber-700 dark:text-amber-400">{summary.ps4Plus}</strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-red-600 inline-block" /> MG
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-blue-700 inline-block" /> PS
              </span>
              <span>Furca: ○ I · ◐ II · ● III</span>
            </div>
          </div>

          {renderBernaArchBlock(lowerTeeth, false)}
        </div>
      )}

    </div>
  );
};
