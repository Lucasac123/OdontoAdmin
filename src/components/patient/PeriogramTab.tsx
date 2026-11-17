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
  const [autoAdvance, setAutoAdvance] = useState<boolean>(true);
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
  const lastToothRef = useRef<number>(18);
  const lastSurfaceRef = useRef<'v' | 'p'>('v');
  const autoAdvanceRef = useRef(autoAdvance);
  const audioFeedbackModeRef = useRef(audioFeedbackMode);
  const lastSignatureRef = useRef<string>('');
  const lastSignatureTimeRef = useRef<number>(0);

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
    setRecentVoiceFeedback(isAuto ? `⚡ ${feedbackMsg}` : feedbackMsg);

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
      alert('Seu navegador não possui suporte à API de Reconhecimento de Voz. Recomendamos o uso do Google Chrome ou Microsoft Edge.');
      return;
    }

    try {
      // Explicit mic check and permission trigger
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(t => t.stop());
    } catch (e: any) {
      console.error('Microphone access denied', e);
      if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
        alert('Acesso ao microfone negado. Por favor, permita o microfone nas permissões do navegador.');
      } else {
        alert('Não foi possível inicializar o microfone. Verifique as configurações de áudio.');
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

      const rec = new SpeechRecognition();
      rec.lang = 'pt-BR';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onresult = (event: any) => {
        let interimText = '';
        let finalText = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          if (res.isFinal) {
            finalText += res[0].transcript + ' ';
          } else {
            interimText += res[0].transcript;
          }
        }

        const currentSpoken = (finalText || interimText).trim();
        if (currentSpoken) {
          setTranscript(currentSpoken);
        }

        if (finalText.trim()) {
          handleIncomingVoiceCommand(finalText.trim(), false);
        } else if (interimText.trim()) {
          // Instant interim match for immediate responsiveness with signature deduplication
          handleIncomingVoiceCommand(interimText.trim(), true);
        }
      };

      rec.onerror = (event: any) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          console.error('Speech recognition permission denied:', event.error);
          isListeningRef.current = false;
          setIsListening(false);
          alert('Permissão de microfone negada ou indisponível.');
        }
        // 'no-speech' is expected during silent examination pauses
      };

      rec.onend = () => {
        if (isListeningRef.current) {
          // Clean auto-restart on pause/silence timeout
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
  // Incoming Voice Command Dispatcher & Signature Deduplication
  // --------------------------------------------------------------------------
  const handleIncomingVoiceCommand = (text: string, isInterim: boolean) => {
    if (!text || !text.trim()) return;

    const currentTooth = lastToothRef.current;
    const currentSurface = lastSurfaceRef.current;

    const result = parseVoiceCommandLocally(text, currentTooth, currentSurface);
    if (!result) {
      if (!isInterim) {
        // Fallback or subtle error chime on final unrecognized speech
        playVoiceErrorChime();
      }
      return;
    }

    // Deduplication key: prevents same utterance from firing repeatedly in interim and final
    const opSignature = result.operations.map(o => `${o.field}:${o.index}:${o.value}`).join(';');
    const signature = `${result.actionType}-${result.recognizedTooth || currentTooth}-${result.targetSurface || currentSurface}-${opSignature}`;
    const now = Date.now();

    if (signature === lastSignatureRef.current && (now - lastSignatureTimeRef.current) < 2500) {
      return;
    }

    lastSignatureRef.current = signature;
    lastSignatureTimeRef.current = now;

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

          // Spoken short phrase (e.g. "3, 2, 3")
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

          // Auto-advance if 3 points were probed and autoAdvance is active
          if (autoAdvanceRef.current && result.autoAdvance) {
            setTimeout(() => {
              navigateNextTooth(true);
            }, 600);
          }
        }
        break;
      }
    }
  };

  // --------------------------------------------------------------------------
  // SVG Graphic Render
  // --------------------------------------------------------------------------
  const renderGraphic = (arch: number[], surface: 'v' | 'p', isUpper: boolean) => {
    const toothWidth = 40;
    const width = arch.length * toothWidth;
    const height = 140;
    const cejY = 70;
    const mmToPixel = 3;

    const mgPoints: [number, number][] = [];
    const psPoints: [number, number][] = [];

    arch.forEach((toothId, tIdx) => {
      const toothData = data[toothId]?.[surface];
      if (!toothData) return;

      [0, 1, 2].forEach(idx => {
        const x = tIdx * toothWidth + (idx * (toothWidth / 3)) + (toothWidth / 6);
        const mgVal = parseInt(toothData[idx]?.mg) || 0;
        const psVal = parseInt(toothData[idx]?.ps) || 0;

        let yMg = cejY;
        let yPs = cejY;

        if (isUpper) {
          yMg = cejY - (mgVal * mmToPixel);
          yPs = yMg - (psVal * mmToPixel);
        } else {
          yMg = cejY + (mgVal * mmToPixel);
          yPs = yMg + (psVal * mmToPixel);
        }

        mgPoints.push([x, yMg]);
        psPoints.push([x, yPs]);
      });
    });

    const getPathData = (points: [number, number][]) => {
      if (points.length === 0) return '';
      return 'M ' + points.map(p => `${p[0]},${p[1]}`).join(' L ');
    };

    const drawTooth = (x: number, y: number, toothId: number, isUpper: boolean) => {
      const isMolar = [16, 17, 18, 26, 27, 28, 36, 37, 38, 46, 47, 48].includes(toothId);
      const isPremolar = [14, 15, 24, 25, 34, 35, 44, 45].includes(toothId);
      const isCanine = [13, 23, 33, 43].includes(toothId);
      
      let paths: string[] = [];

      if (isUpper) {
        if (isMolar) {
          paths.push(`M ${x+8},${y} C ${x+6},${y+3}, ${x+4},${y+20}, ${x+8},${y+27} C ${x+10},${y+30}, ${x+13},${y+33}, ${x+14},${y+33} C ${x+16},${y+33}, ${x+18},${y+28}, ${x+20},${y+28} C ${x+22},${y+28}, ${x+24},${y+33}, ${x+26},${y+33} C ${x+27},${y+33}, ${x+30},${y+30}, ${x+32},${y+27} C ${x+36},${y+20}, ${x+34},${y+3}, ${x+32},${y} Z`);
          paths.push(`M ${x+8},${y} C ${x+5},${y-17}, ${x+2},${y-33}, ${x+10},${y-37} C ${x+12},${y-33}, ${x+15},${y-17}, ${x+17},${y-7} C ${x+17},${y-17}, ${x+18},${y-33}, ${x+20},${y-35} C ${x+22},${y-35}, ${x+23},${y-17}, ${x+24},${y-7} C ${x+25},${y-17}, ${x+28},${y-33}, ${x+30},${y-37} C ${x+38},${y-33}, ${x+35},${y-17}, ${x+32},${y} Z`);
        } else if (isPremolar) {
          paths.push(`M ${x+10},${y} C ${x+8},${y+3}, ${x+7},${y+18}, ${x+11},${y+22} C ${x+14},${y+26}, ${x+18},${y+30}, ${x+20},${y+30} C ${x+22},${y+30}, ${x+26},${y+26}, ${x+29},${y+22} C ${x+33},${y+18}, ${x+32},${y+3}, ${x+30},${y} Z`);
          paths.push(`M ${x+10},${y} C ${x+8},${y-17}, ${x+5},${y-30}, ${x+14},${y-33} C ${x+16},${y-29}, ${x+18},${y-17}, ${x+20},${y-7} C ${x+22},${y-17}, ${x+24},${y-29}, ${x+26},${y-33} C ${x+35},${y-30}, ${x+32},${y-17}, ${x+30},${y} Z`);
        } else if (isCanine) {
          paths.push(`M ${x+12},${y} C ${x+10},${y+7}, ${x+9},${y+23}, ${x+20},${y+36} C ${x+31},${y+23}, ${x+30},${y+7}, ${x+28},${y} Z`);
          paths.push(`M ${x+12},${y} C ${x+10},${y-13}, ${x+14},${y-39}, ${x+20},${y-42} C ${x+26},${y-39}, ${x+30},${y-13}, ${x+28},${y} Z`);
        } else {
          const isCentral = [11, 21].includes(toothId);
          if (isCentral) {
            paths.push(`M ${x+14},${y} C ${x+11},${y+5}, ${x+9},${y+30}, ${x+10},${y+34} Q ${x+20},${y+37} ${x+30},${y+34} C ${x+31},${y+30}, ${x+29},${y+5}, ${x+26},${y} Z`);
            paths.push(`M ${x+14},${y} C ${x+12},${y-15}, ${x+15},${y-35}, ${x+20},${y-37} C ${x+25},${y-35}, ${x+28},${y-15}, ${x+26},${y} Z`);
          } else {
            paths.push(`M ${x+13},${y} C ${x+11},${y+5}, ${x+10},${y+30}, ${x+11},${y+34} Q ${x+20},${y+37} ${x+29},${y+34} C ${x+30},${y+30}, ${x+29},${y+5}, ${x+27},${y} Z`);
            paths.push(`M ${x+13},${y} C ${x+11},${y-15}, ${x+15},${y-35}, ${x+20},${y-37} C ${x+25},${y-35}, ${x+29},${y-15}, ${x+27},${y} Z`);
          }
        }
      } else {
        if (isMolar) {
          paths.push(`M ${x+8},${y-3} C ${x+6},${y-6}, ${x+4},${y-20}, ${x+8},${y-27} C ${x+10},${y-30}, ${x+13},${y-33}, ${x+14},${y-33} C ${x+16},${y-33}, ${x+18},${y-28}, ${x+20},${y-28} C ${x+22},${y-28}, ${x+24},${y-33}, ${x+26},${y-33} C ${x+27},${y-33}, ${x+30},${y-30}, ${x+32},${y-27} C ${x+36},${y-20}, ${x+34},${y-6}, ${x+32},${y-3} Z`);
          paths.push(`M ${x+8},${y-3} C ${x+8},${y+9}, ${x+4},${y+31}, ${x+11},${y+39} C ${x+14},${y+39}, ${x+16},${y+23}, ${x+18},${y+10} C ${x+19},${y+10}, ${x+20},${y+23}, ${x+22},${y+39} C ${x+29},${y+39}, ${x+25},${y+9}, ${x+32},${y-3} Z`);
        } else if (isPremolar) {
          paths.push(`M ${x+10},${y-3} C ${x+8},${y-6}, ${x+7},${y-18}, ${x+11},${y-25} C ${x+14},${y-29}, ${x+18},${y-33}, ${x+20},${y-33} C ${x+22},${y-33}, ${x+26},${y-29}, ${x+29},${y-25} C ${x+33},${y-18}, ${x+32},${y-6}, ${x+30},${y-3} Z`);
          paths.push(`M ${x+10},${y-3} C ${x+10},${y+11}, ${x+14},${y+33}, ${x+20},${y+37} C ${x+26},${y+33}, ${x+30},${y+11}, ${x+30},${y-3} Z`);
        } else if (isCanine) {
          paths.push(`M ${x+12},${y-3} C ${x+10},${y-10}, ${x+9},${y-26}, ${x+20},${y-38} C ${x+31},${y-26}, ${x+30},${y-10}, ${x+28},${y-3} Z`);
          paths.push(`M ${x+12},${y-3} C ${x+10},${y+10}, ${x+14},${y+34}, ${x+20},${y+39} C ${x+26},${y+34}, ${x+30},${y+10}, ${x+28},${y-3} Z`);
        } else {
          const isCentral = [31, 41].includes(toothId);
          if (isCentral) {
            paths.push(`M ${x+14.5},${y-3} C ${x+13},${y-8}, ${x+10},${y-30}, ${x+12},${y-34} Q ${x+20},${y-36} ${x+28},${y-34} C ${x+30},${y-30}, ${x+27},${y-8}, ${x+25.5},${y-3} Z`);
            paths.push(`M ${x+14.5},${y-3} C ${x+13.5},${y+9}, ${x+15.5},${y+30}, ${x+20},${y+35} C ${x+24.5},${y+30}, ${x+26.5},${y+9}, ${x+25.5},${y-3} Z`);
          } else {
            paths.push(`M ${x+13.5},${y-3} C ${x+12},${y-8}, ${x+11},${y-30}, ${x+12.5},${y-34} Q ${x+20},${y-36} ${x+27.5},${y-34} C ${x+29},${y-30}, ${x+28},${y-8}, ${x+26.5},${y-3} Z`);
            paths.push(`M ${x+13.5},${y-3} C ${x+12.5},${y+9}, ${x+15},${y+30}, ${x+20},${y+35} C ${x+25},${y+30}, ${x+27.5},${y+9}, ${x+26.5},${y-3} Z`);
          }
        }
      }

      const isMissing = missingTeeth.has(toothId);
      const isFocused = focusedTooth === toothId;

      return (
        <g key={`tooth-${toothId}`} className={isMissing ? 'opacity-20 grayscale' : ''}>
          {isFocused && (
            <rect 
              x={x + 2} 
              y={cejY - 45} 
              width={toothWidth - 4} 
              height={90} 
              rx={6} 
              fill="#6366F1" 
              fillOpacity="0.12" 
              stroke="#6366F1" 
              strokeWidth="1.5" 
              strokeDasharray="2 2"
            />
          )}
          {paths.map((d, i) => (
            <path key={i} d={d} fill={isMissing ? "#F4F4F5" : isFocused ? "#EEF2FF" : "#FFFFFF"} stroke={isFocused ? "#6366F1" : isMissing ? "#D4D4D8" : "#94A3B8"} strokeWidth="1" />
          ))}
          {isMissing && (
            <g>
              <path d={`M ${x+5},${y-25} L ${x+35},${y+25} M ${x+35},${y-25} L ${x+5},${y+25}`} stroke="#EF4444" strokeWidth="2.5" strokeOpacity="0.6" strokeLinecap="round" />
            </g>
          )}
        </g>
      );
    };

    return (
      <div className="w-full my-4 border border-zinc-200 dark:border-zinc-800 rounded-lg bg-zinc-50 dark:bg-zinc-900/50 p-4 relative">
        <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMinYMin meet" className="drop-shadow-xs">
          {Array.from({ length: 21 }).map((_, i) => {
            const y = cejY - 30 + (i * mmToPixel * 2);
            return (
              <line 
                key={`grid-${i}`} 
                x1="0" 
                y1={y} 
                x2={width} 
                y2={y} 
                stroke={y === cejY ? "#CBD5E1" : "#E2E8F0"} 
                strokeWidth={y === cejY ? "2" : "0.5"} 
                strokeDasharray={y === cejY ? "none" : "2 2"} 
                className="dark:opacity-20"
              />
            );
          })}
          
          <g>
            {arch.map((id, tIdx) => drawTooth(tIdx * toothWidth, cejY, id, isUpper))}
          </g>

          {/* MG Line (Red) */}
          <path d={getPathData(mgPoints)} fill="none" stroke="#EF4444" strokeWidth="2.5" strokeLinejoin="round" />
          
          {/* PS Line (Blue/Teal) */}
          <path d={getPathData(psPoints)} fill="none" stroke="#0EA5E9" strokeWidth="2.5" strokeDasharray="3 3" strokeLinejoin="round" />

          {/* Fill between MG and PS lines */}
          {mgPoints.map((p, i) => (
            <line key={`fill-${i}`} x1={p[0]} y1={p[1]} x2={psPoints[i][0]} y2={psPoints[i][1]} stroke="#0EA5E9" strokeWidth="1.5" opacity="0.4" />
          ))}

          {/* Nodes */}
          {psPoints.map((p, i) => (
            <circle key={`node-ps-${i}`} cx={p[0]} cy={p[1]} r="2" fill="#0EA5E9" />
          ))}
          {mgPoints.map((p, i) => (
            <circle key={`node-mg-${i}`} cx={p[0]} cy={p[1]} r="2" fill="#EF4444" />
          ))}
        </svg>

        <div className="absolute top-2 right-4 flex gap-4 text-xs font-medium bg-white/80 dark:bg-zinc-800/80 px-2 py-1 rounded backdrop-blur-sm border border-zinc-200 dark:border-zinc-700">
          <div className="flex items-center gap-1">
            <div className="w-3 h-0.5 bg-red-500"></div>
            <span className="text-zinc-600 dark:text-zinc-300">Margem Gengival</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-0.5 bg-sky-500 border-t-2 border-dashed border-sky-500 box-border"></div>
            <span className="text-zinc-600 dark:text-zinc-300">Profund. Sondagem</span>
          </div>
        </div>
      </div>
    );
  };

  // --------------------------------------------------------------------------
  // Table Section Render
  // --------------------------------------------------------------------------
  const renderSection = (arch: number[], surface: 'v' | 'p', title: string, isUpper: boolean) => (
    <div className="mb-8 overflow-hidden">
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-semibold text-lg text-zinc-800 dark:text-zinc-200">{title}</h3>
        {activeSurface === surface && (
          <span className="text-xs px-2.5 py-0.5 rounded-full font-medium bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
            Face Ativa na Voz
          </span>
        )}
      </div>
      <div className="overflow-x-auto pb-4 scrollbar-thin scrollbar-thumb-zinc-300 dark:scrollbar-thumb-zinc-700">
        <div className="min-w-[850px]">
          {renderGraphic(arch, surface, isUpper)}
          <table className="min-w-full text-xs border-collapse">
            <tbody>
              {/* Tooth Header Row */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left w-24 bg-zinc-100 dark:bg-zinc-800 font-semibold">Dente</th>
                {arch.map(id => {
                  const isFocused = focusedTooth === id;
                  const isMissing = missingTeeth.has(id);
                  return (
                    <td 
                      key={`d-${id}`} 
                      colSpan={3} 
                      onClick={() => {
                        if (!isMissing) {
                          lastToothRef.current = id;
                          lastSurfaceRef.current = surface;
                          setFocusedTooth(id);
                          setActiveSurface(surface);
                          setRecentVoiceFeedback(`Dente ${id} (${surface === 'v' ? 'Vestibular' : 'Palatina/Lingual'}) selecionado`);
                          triggerAudioFeedback(playVoiceNavChime, `Dente ${id}`);
                        }
                      }}
                      className={`border border-zinc-200 dark:border-zinc-700 p-1 text-center font-bold relative cursor-pointer select-none transition-all duration-200 ${
                        isFocused 
                          ? 'bg-indigo-600 text-white ring-2 ring-indigo-500 scale-102 z-10 shadow-sm' 
                          : isMissing 
                          ? 'bg-zinc-200 text-zinc-400 dark:bg-zinc-800/50 dark:text-zinc-600' 
                          : 'bg-zinc-50 dark:bg-zinc-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                      }`}
                    >
                      <div className="flex items-center justify-center gap-1">
                        {isMissing && <span className="text-rose-500 text-[10px]">✕</span>}
                        {id}
                        {isFocused && (
                          <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping absolute top-0.5 right-0.5" />
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>

              {/* Mobility, Furcation & Implant (Rendered on Vestibular) */}
              {surface === 'v' && (
                <>
                  <tr>
                    <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">Mobilidade</th>
                    {arch.map(id => (
                      <td key={`m-${id}`} colSpan={3} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${focusedTooth === id ? 'bg-indigo-50/60 dark:bg-indigo-950/30' : missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                        <input type="text" className="w-full text-center bg-transparent outline-none font-mono font-medium" disabled={missingTeeth.has(id)} value={data[id]?.mob || ''} onChange={e => updateTooth(id, 'mob', e.target.value)} />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">Implante</th>
                    {arch.map(id => (
                      <td key={`i-${id}`} colSpan={3} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${focusedTooth === id ? 'bg-indigo-50/60 dark:bg-indigo-950/30' : missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                        <input type="checkbox" disabled={missingTeeth.has(id)} checked={data[id]?.imp || false} onChange={e => updateTooth(id, 'imp', e.target.checked)} />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">Furca</th>
                    {arch.map(id => (
                      <td key={`f-${id}`} colSpan={3} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${focusedTooth === id ? 'bg-indigo-50/60 dark:bg-indigo-950/30' : missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                        <input type="text" className="w-full text-center bg-transparent outline-none font-mono font-medium" disabled={missingTeeth.has(id)} value={data[id]?.furc || ''} onChange={e => updateTooth(id, 'furc', e.target.value)} />
                      </td>
                    ))}
                  </tr>
                </>
              )}

              {/* Bleeding (SS) */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">SS</th>
                {arch.map(id => [0, 1, 2].map(idx => (
                  <td key={`ss-${id}-${surface}-${idx}`} className={`relative border border-zinc-200 dark:border-zinc-700 p-0 text-center w-6 h-6 transition-colors ${focusedTooth === id ? 'ring-1 ring-indigo-300' : ''} ${missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : (data[id]?.[surface]?.[idx]?.ss ? 'bg-red-500' : focusedTooth === id ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : '')}`}>
                    {!missingTeeth.has(id) && (
                      <div className="flex items-center justify-center w-full h-full cursor-pointer" onClick={() => updateSite(id, surface, idx, 'ss', !data[id][surface][idx].ss)}>
                        {data[id]?.[surface]?.[idx]?.ss && <span className="w-2 h-2 rounded-full bg-white block"></span>}
                      </div>
                    )}
                  </td>
                )))}
              </tr>

              {/* Plaque (PL) */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">Placa</th>
                {arch.map(id => [0, 1, 2].map(idx => (
                  <td key={`pl-${id}-${surface}-${idx}`} className={`relative border border-zinc-200 dark:border-zinc-700 p-0 text-center w-6 h-6 transition-colors ${focusedTooth === id ? 'ring-1 ring-indigo-300' : ''} ${missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : (data[id]?.[surface]?.[idx]?.pl ? 'bg-blue-500' : focusedTooth === id ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : '')}`}>
                    {!missingTeeth.has(id) && (
                      <div className="flex items-center justify-center w-full h-full cursor-pointer" onClick={() => updateSite(id, surface, idx, 'pl', !data[id][surface][idx].pl)}>
                        {data[id]?.[surface]?.[idx]?.pl && <span className="w-2 h-2 rounded-full bg-white block"></span>}
                      </div>
                    )}
                  </td>
                )))}
              </tr>

              {/* Gingival Margin (MG) */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">MG</th>
                {arch.map(id => [0, 1, 2].map(idx => (
                  <td key={`mg-${id}-${surface}-${idx}`} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${focusedTooth === id ? 'bg-indigo-50/60 dark:bg-indigo-950/30 ring-1 ring-indigo-300' : missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                    <input type="text" className="w-full text-center bg-transparent outline-none p-0! m-0 text-xs font-mono font-medium" disabled={missingTeeth.has(id)} value={data[id]?.[surface]?.[idx]?.mg || ''} onChange={e => updateSite(id, surface, idx, 'mg', e.target.value)} />
                  </td>
                )))}
              </tr>

              {/* Probing Depth (PS) */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">PS</th>
                {arch.map(id => [0, 1, 2].map(idx => (
                  <td key={`ps-${id}-${surface}-${idx}`} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${focusedTooth === id ? 'bg-indigo-50/60 dark:bg-indigo-950/30 ring-1 ring-indigo-300' : missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                    <input type="text" className="w-full text-center bg-transparent outline-none p-0! m-0 text-xs font-mono font-semibold" disabled={missingTeeth.has(id)} value={data[id]?.[surface]?.[idx]?.ps || ''} onChange={e => updateSite(id, surface, idx, 'ps', e.target.value)} />
                  </td>
                )))}
              </tr>

            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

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
            className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all shadow-sm cursor-pointer ${
              isListening 
                ? 'bg-rose-600 hover:bg-rose-700 text-white ring-4 ring-rose-200 dark:ring-rose-950 animate-pulse' 
                : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-100 dark:shadow-none'
            }`}
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{isListening ? 'Parar Escuta' : 'Modo Escuta'}</span>
          </button>

          <button
            onClick={() => onOpenPrintModal?.({
              title: 'Periograma Periodontal',
              content: '',
              type: 'periogram'
            })}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 rounded-xl text-sm font-semibold transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir</span>
          </button>
          
          <button
            onClick={() => savePeriogram()}
            disabled={isSaving}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold transition-all shadow-sm shadow-emerald-200 dark:shadow-none disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? 'Salvando...' : 'Salvar'}</span>
          </button>
        </div>
      </div>

      {/* Clinical Voice Control Console (Visible when listening is active) */}
      {isListening && (
        <div className="bg-gradient-to-r from-indigo-50 via-sky-50 to-emerald-50 dark:from-indigo-950/40 dark:via-sky-950/30 dark:to-emerald-950/20 border-2 border-indigo-300 dark:border-indigo-800 p-4 sm:p-5 rounded-2xl flex flex-col gap-4 shadow-md transition-all">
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
                <span className="font-bold text-base font-mono text-indigo-700 dark:text-indigo-300">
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
              <p className="font-mono text-sm text-zinc-800 dark:text-zinc-200 min-h-[22px] flex items-center">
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
              <div className="bg-indigo-50 dark:bg-indigo-950/40 p-3 rounded-xl border border-indigo-200 dark:border-indigo-900/50">
                <span className="font-bold text-indigo-900 dark:text-indigo-200 block mb-1">
                  💡 Como funciona o fluxo clínico hands-free:
                </span>
                <p>
                  O assistente reconhece o padrão dental com zero latência. Você pode falar o número do dente, a face ou apenas a sequência de medidas (ex: <strong>"3 2 3"</strong>). Com o <em>Avanço Automático</em> ativado, ao ditar as 3 medidas o foco pula imediatamente para o próximo dente da arcada!
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 block">
                    📍 Seleção de Dente & Face
                  </span>
                  <ul className="list-disc list-inside space-y-1 text-zinc-600 dark:text-zinc-400">
                    <li><code>"Dente 16"</code> ou <code>"Dezesseis"</code></li>
                    <li><code>"Dente 21"</code> ou <code>"Vinte e um"</code></li>
                    <li><code>"Vestibular"</code> ou <code>"Palatina"</code></li>
                    <li><code>"Trocar face"</code> (alterna V/P)</li>
                  </ul>
                </div>

                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 block">
                    📏 Medidas de Sondagem (PS)
                  </span>
                  <ul className="list-disc list-inside space-y-1 text-zinc-600 dark:text-zinc-400">
                    <li><code>"3 2 3"</code> (preenche os 3 sítios)</li>
                    <li><code>"4 3 4"</code> ou <code>"quatro três quatro"</code></li>
                    <li><code>"Vestibular 3 2 3"</code></li>
                    <li><code>"Mesial 4"</code> ou <code>"Distal 3"</code></li>
                  </ul>
                </div>

                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 block">
                    🔴 Sangramento & Placa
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
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 block">
                    🔻 Margem Gengival / Recessão
                  </span>
                  <ul className="list-disc list-inside space-y-1 text-zinc-600 dark:text-zinc-400">
                    <li><code>"Margem 1 0 1"</code></li>
                    <li><code>"Recessão 2 1 2"</code></li>
                    <li><code>"Margem 1 0 1 profundidade 3 2 3"</code> (ambos juntos)</li>
                  </ul>
                </div>

                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 block">
                    🦷 Mobilidade, Furca & Implante
                  </span>
                  <ul className="list-disc list-inside space-y-1 text-zinc-600 dark:text-zinc-400">
                    <li><code>"Mobilidade 1"</code> ou <code>"grau 2"</code></li>
                    <li><code>"Sem mobilidade"</code></li>
                    <li><code>"Furca 1"</code> ou <code>"Furca grau 2"</code></li>
                    <li><code>"Implante"</code> / <code>"Sem implante"</code></li>
                  </ul>
                </div>

                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 block">
                    ⚡ Navegação & Controle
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

      {/* Main Odontological Periogram Content */}
      {Object.keys(data).length > 0 && (
        <div className="bg-white dark:bg-zinc-900 rounded-xl p-6 shadow-xs border border-zinc-200 dark:border-zinc-800">
          {renderSection(upperTeeth, 'v', 'Arcada Superior - Vestibular', true)}
          {renderSection(upperTeeth, 'p', 'Arcada Superior - Palatina', true)}
          {renderSection(lowerTeeth, 'p', 'Arcada Inferior - Lingual', false)}
          {renderSection(lowerTeeth, 'v', 'Arcada Inferior - Vestibular', false)}
        </div>
      )}

    </div>
  );
};
