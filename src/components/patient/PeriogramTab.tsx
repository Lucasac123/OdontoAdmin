import React, { useState, useEffect, useRef } from 'react';
import { Patient } from '../../types';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { Save, Mic, MicOff, AlertCircle, Plus, Printer, Sparkles, Volume2 } from 'lucide-react';
import { generateContent } from '../../services/gemini';
import { 
  parseVoiceCommandLocally, 
  playVoiceConfirmationChime, 
  playVoiceStartChime, 
  playVoiceErrorChime,
  PeriogramOperation 
} from '../../services/voicePeriogramParser';
import { extractFindingsFromPeriogram, ClinicalFindingItem } from '../../services/clinicalSyncService';
import { ClinicalSyncModal } from './ClinicalSyncModal';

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
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const recognitionRef = useRef<any>(null);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [syncFindings, setSyncFindings] = useState<ClinicalFindingItem[]>([]);
  const [recentVoiceFeedback, setRecentVoiceFeedback] = useState<string | null>(null);
  const [highlightedTooth, setHighlightedTooth] = useState<number | null>(null);

  const upperTeeth = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
  const lowerTeeth = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

  const missingTeeth = React.useMemo(() => {
    const missing = new Set<number>();
    if (patient.odontogram) {
      try {
        const parsed = JSON.parse(patient.odontogram);
        Object.entries(parsed).forEach(([key, tooth]: [string, any]) => {
          const toothId = tooth?.id !== undefined ? Number(tooth.id) : Number(key);
          if (isNaN(toothId)) return;

          // Check for missing/extracted in various formats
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

  const previousFinalsRef = useRef('');
  const lastProcessedTextRef = useRef('');
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const intentionallyStoppedRef = useRef(false);
  const lastToothRef = useRef<number | null>(null);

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
      // Keep selected logic or take freshest
      setSelectedRecordId(prev => prev && loadedHistory.some(r => r.id === prev) ? prev : loadedHistory[0].id);
      setData(prev => {
        const targetId = selectedRecordId && loadedHistory.some(r => r.id === selectedRecordId) ? selectedRecordId : loadedHistory[0].id;
        return loadedHistory.find(r => r.id === targetId)?.data || newData();
      });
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
    
    // Track the initial data of the current selection to detect changes
    if (!initialDataStrRef.current && Object.keys(data).length > 0) {
        initialDataStrRef.current = JSON.stringify(data);
    }
  }, [data, history, selectedRecordId]);

  useEffect(() => {
    return () => {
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
        periogram: JSON.stringify(newHistory[0].data), // sync latest for backward compat if needed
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
      const newTooth = { ...prev[tooth] };
      const newSurfaceArray = [...newTooth[surface]];
      newSurfaceArray[index] = { ...newSurfaceArray[index], [field]: value };
      newTooth[surface] = newSurfaceArray as any;
      return { ...prev, [tooth]: newTooth };
    });
  };

  const updateTooth = (tooth: number, field: keyof ToothData, value: string | boolean) => {
    setData(prev => ({
      ...prev,
      [tooth]: { ...prev[tooth], [field]: value }
    }));
  };

  const applyOperations = (operations: PeriogramOperation[]) => {
    setData(prev => {
      const updated = { ...prev };
      for (const op of operations) {
        if (!op.tooth) continue;
        lastToothRef.current = op.tooth;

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

  const toggleListen = () => {
    if (isListening) {
      intentionallyStoppedRef.current = true;
      recognitionRef.current?.stop();
      setIsListening(false);
      setRecentVoiceFeedback(null);
    } else {
      intentionallyStoppedRef.current = false;
      startListening();
    }
  };

  const enqueueVoiceProcessing = (fullText: string) => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      const textToProcess = fullText.slice(lastProcessedTextRef.current.length).trim();
      if (textToProcess) {
        processVoiceCommand(textToProcess);
        lastProcessedTextRef.current = fullText;
      }
    }, 1500); // Shorter debounce with local parser taking precedence
  };

  const startListening = async () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      alert('Seu navegador não suporta reconhecimento de voz.');
      return;
    }

    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e: any) {
      console.error('Microphone access denied', e);
      if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
        alert('Acesso ao microfone negado. Por favor, permita o acesso para usar os comandos de voz.');
      } else {
        alert('Não foi possível acessar o microfone. Verifique suas configurações.');
      }
      return;
    }
    
    setTranscript('');
    previousFinalsRef.current = '';
    lastProcessedTextRef.current = '';
    playVoiceStartChime();

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = 'pt-BR';
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event: any) => {
      let fTrans = '';
      let iTrans = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
           fTrans += event.results[i][0].transcript.toLowerCase() + ' ';
        } else {
           iTrans += event.results[i][0].transcript.toLowerCase();
        }
      }

      const activeChunk = (fTrans || iTrans).trim();
      if (!activeChunk) return;
      setTranscript(activeChunk);

      // 1. Instant 0ms local parse attempt
      const localResult = parseVoiceCommandLocally(activeChunk, lastToothRef.current);
      if (localResult && localResult.operations.length > 0) {
        applyOperations(localResult.operations);
        playVoiceConfirmationChime();
        if (localResult.recognizedTooth) {
          lastToothRef.current = localResult.recognizedTooth;
          setHighlightedTooth(localResult.recognizedTooth);
          setTimeout(() => setHighlightedTooth(null), 1800);
        }
        setRecentVoiceFeedback(localResult.summaryText);
        previousFinalsRef.current = '';
        lastProcessedTextRef.current = '';
        return;
      }

      // 2. If final phrase and local parse couldn't recognize, queue for AI router fallback
      if (fTrans) {
        previousFinalsRef.current += fTrans;
        enqueueVoiceProcessing(previousFinalsRef.current);
      }
    };

    recognition.onerror = (event: any) => {
      console.error('Speech recognition error', event.error);
      if (event.error === 'not-allowed') {
        intentionallyStoppedRef.current = true;
        setIsListening(false);
      }
    };

    recognition.onend = () => {
      if (!intentionallyStoppedRef.current) {
        // Continuous auto-restart on silence or browser drop
        setTimeout(() => {
          if (!intentionallyStoppedRef.current && recognitionRef.current) {
            try {
              recognition.start();
            } catch (e) {
              console.warn("SpeechRecognition auto-restart:", e);
            }
          }
        }, 150);
      } else {
        setIsListening(false);
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  };

  const processVoiceCommand = async (text: string) => {
    if (!text.trim()) return;
    
    try {
      const promptText = `Você é um assistente odontológico que escuta os comandos do dentista para preencher o periograma.
O último dente trabalhado (contexto) foi o: ${lastToothRef.current || 'Nenhum'}. Se o dentista falar medidas mas NÃO Falar um novo número de dente, aplique essas medidas a este dente de contexto (tooth: ${lastToothRef.current}).
O dentista acabou de dizer: "${text}".

Sua tarefa é analisar o que o dentista disse e retornar as instruções de preenchimento. Retorne APENAS um objeto JSON válido, sem MD formatting, com a chave "operations" contendo um array de operações.
Campos válidos (field): 'mg' (string), 'ps' (string), 'pl' (boolean), 'ss' (boolean), 'mob' (string), 'imp' (boolean), 'furc' (string).
'surface' pode ser 'v' (vestibular) ou 'p' (palatina/lingual/palatino).
'tooth' é o número do dente.

Importante sobre o index (0 a 2):
Quad 1 (18-11) e Quad 4 (48-41): Distal=0, Centro=1, Mesial=2.
Quad 2 (21-28) e Quad 3 (31-38): Mesial=0, Centro=1, Distal=2.
Apenas responda JSON:`;

      let operations: PeriogramOperation[] = [];
      const groqApiKey = localStorage.getItem('odontoadmin_groq_api_key');
      const openaiApiKey = localStorage.getItem('odontoadmin_openai_api_key');
      const deepseekApiKey = localStorage.getItem('odontoadmin_deepseek_api_key');
      const customApiKey = localStorage.getItem('odontoadmin_custom_gemini_api_key');
      const anthropicApiKey = localStorage.getItem('odontoadmin_anthropic_api_key');

      const apiKeys = {
        groq: groqApiKey || '',
        openai: openaiApiKey || '',
        deepseek: deepseekApiKey || '',
        anthropic: anthropicApiKey || '',
        gemini: customApiKey || 'default'
      };

      const providersPriority = [];
      if (groqApiKey) providersPriority.push('groq');
      if (openaiApiKey) providersPriority.push('openai');
      if (deepseekApiKey) providersPriority.push('deepseek');
      if (anthropicApiKey) providersPriority.push('anthropic');
      providersPriority.push('gemini');

      const { generateContentRouterStream } = await import('../../services/aiRouter');
      const mappedMessages = [{ role: 'user', parts: [{ text: promptText }] }];
      const stream = generateContentRouterStream(providersPriority, apiKeys, mappedMessages, undefined, undefined);

      let fullRepliedText = '';
      for await (const chunk of stream) {
        if (chunk.text) {
          fullRepliedText += chunk.text;
        }
      }

      const cleanedText = fullRepliedText.replace(/```(?:json)?\n?([\s\S]*?)```/, '$1').replace(/^```json\n|```$/gm, '').trim();
      const parsed = JSON.parse(cleanedText);
      operations = parsed.operations ? parsed.operations : parsed;

      if (operations.length > 0) {
        applyOperations(operations);
        playVoiceConfirmationChime();
        if (lastToothRef.current) {
          setHighlightedTooth(lastToothRef.current);
          setTimeout(() => setHighlightedTooth(null), 1800);
        }
        setRecentVoiceFeedback(`Dente ${lastToothRef.current || 'atual'}: Atualizado via IA`);
      } else {
        playVoiceErrorChime();
      }

    } catch (e: any) {
       console.error('Error processing voice command with AI', e);
       playVoiceErrorChime();
    }
  };

  const renderGraphic = (arch: number[], surface: 'v' | 'p', isUpper: boolean) => {
    // Canvas settings
    const toothWidth = 40;
    const width = arch.length * toothWidth;
    const height = 140;
    const cejY = 70; // Cementoenamel junction Y
    const mmToPixel = 3; // 1mm = 3 pixels

    // Calculate lines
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
          // Upper teeth: root is UP (-Y)
          // Positive MG (recession) goes apical -> UP (-Y)
          yMg = cejY - (mgVal * mmToPixel);
          // Pocket depth (PS) goes apical from MG -> UP (-Y)
          yPs = yMg - (psVal * mmToPixel);
        } else {
          // Lower teeth: root is DOWN (+Y)
          // Positive MG (recession) goes apical -> DOWN (+Y)
          yMg = cejY + (mgVal * mmToPixel);
          // Pocket depth (PS) goes apical from MG -> DOWN (+Y)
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
      const isCanine = [13, 23, 33, 43, 53, 63, 73, 83].includes(toothId);
      
      let paths = [];

      if (isUpper) {
          if (isMolar) {
              paths.push(`M ${x+8},${y} C ${x+6},${y+3}, ${x+4},${y+20}, ${x+8},${y+27} C ${x+10},${y+30}, ${x+13},${y+33}, ${x+14},${y+33} C ${x+16},${y+33}, ${x+18},${y+28}, ${x+20},${y+28} C ${x+22},${y+28}, ${x+24},${y+33}, ${x+26},${y+33} C ${x+27},${y+33}, ${x+30},${y+30}, ${x+32},${y+27} C ${x+36},${y+20}, ${x+34},${y+3}, ${x+32},${y} Z`); // Odontogram-style Crown
              paths.push(`M ${x+8},${y} C ${x+5},${y-17}, ${x+2},${y-33}, ${x+10},${y-37} C ${x+12},${y-33}, ${x+15},${y-17}, ${x+17},${y-7} C ${x+17},${y-17}, ${x+18},${y-33}, ${x+20},${y-35} C ${x+22},${y-35}, ${x+23},${y-17}, ${x+24},${y-7} C ${x+25},${y-17}, ${x+28},${y-33}, ${x+30},${y-37} C ${x+38},${y-33}, ${x+35},${y-17}, ${x+32},${y} Z`); // Odontogram-style Root
          } else if (isPremolar) {
              paths.push(`M ${x+10},${y} C ${x+8},${y+3}, ${x+7},${y+18}, ${x+11},${y+22} C ${x+14},${y+26}, ${x+18},${y+30}, ${x+20},${y+30} C ${x+22},${y+30}, ${x+26},${y+26}, ${x+29},${y+22} C ${x+33},${y+18}, ${x+32},${y+3}, ${x+30},${y} Z`); // Odontogram-style Crown
              paths.push(`M ${x+10},${y} C ${x+8},${y-17}, ${x+5},${y-30}, ${x+14},${y-33} C ${x+16},${y-29}, ${x+18},${y-17}, ${x+20},${y-7} C ${x+22},${y-17}, ${x+24},${y-29}, ${x+26},${y-33} C ${x+35},${y-30}, ${x+32},${y-17}, ${x+30},${y} Z`); // Odontogram-style Root
          } else if (isCanine) {
              paths.push(`M ${x+12},${y} C ${x+10},${y+7}, ${x+9},${y+23}, ${x+20},${y+36} C ${x+31},${y+23}, ${x+30},${y+7}, ${x+28},${y} Z`); // Odontogram-style Crown
              paths.push(`M ${x+12},${y} C ${x+10},${y-13}, ${x+14},${y-39}, ${x+20},${y-42} C ${x+26},${y-39}, ${x+30},${y-13}, ${x+28},${y} Z`); // Odontogram-style Root
          } else { // Incisor
              const isCentral = [11, 21, 31, 41, 51, 61, 71, 81].includes(toothId);
              if (isCentral) {
                  paths.push(`M ${x+14},${y} C ${x+11},${y+5}, ${x+9},${y+30}, ${x+10},${y+34} Q ${x+20},${y+37} ${x+30},${y+34} C ${x+31},${y+30}, ${x+29},${y+5}, ${x+26},${y} Z`); // Odontogram-style Crown
                  paths.push(`M ${x+14},${y} C ${x+12},${y-15}, ${x+15},${y-35}, ${x+20},${y-37} C ${x+25},${y-35}, ${x+28},${y-15}, ${x+26},${y} Z`); // Odontogram-style Root
              } else { // Lateral
                  paths.push(`M ${x+13},${y} C ${x+11},${y+5}, ${x+10},${y+30}, ${x+11},${y+34} Q ${x+20},${y+37} ${x+29},${y+34} C ${x+30},${y+30}, ${x+29},${y+5}, ${x+27},${y} Z`); // Odontogram-style Crown
                  paths.push(`M ${x+13},${y} C ${x+11},${y-15}, ${x+15},${y-35}, ${x+20},${y-37} C ${x+25},${y-35}, ${x+29},${y-15}, ${x+27},${y} Z`); // Odontogram-style Root
              }
          }
      } else {
          // Lower
          if (isMolar) {
              paths.push(`M ${x+8},${y-3} C ${x+6},${y-6}, ${x+4},${y-20}, ${x+8},${y-27} C ${x+10},${y-30}, ${x+13},${y-33}, ${x+14},${y-33} C ${x+16},${y-33}, ${x+18},${y-28}, ${x+20},${y-28} C ${x+22},${y-28}, ${x+24},${y-33}, ${x+26},${y-33} C ${x+27},${y-33}, ${x+30},${y-30}, ${x+32},${y-27} C ${x+36},${y-20}, ${x+34},${y-6}, ${x+32},${y-3} Z`); // Odontogram-style Crown
              paths.push(`M ${x+8},${y-3} C ${x+8},${y+9}, ${x+4},${y+31}, ${x+11},${y+39} C ${x+14},${y+39}, ${x+16},${y+23}, ${x+18},${y+10} C ${x+19},${y+10}, ${x+20},${y+23}, ${x+22},${y+39} C ${x+29},${y+39}, ${x+25},${y+9}, ${x+32},${y-3} Z`); // Odontogram-style Root
          } else if (isPremolar) {
              paths.push(`M ${x+10},${y-3} C ${x+8},${y-6}, ${x+7},${y-18}, ${x+11},${y-25} C ${x+14},${y-29}, ${x+18},${y-33}, ${x+20},${y-33} C ${x+22},${y-33}, ${x+26},${y-29}, ${x+29},${y-25} C ${x+33},${y-18}, ${x+32},${y-6}, ${x+30},${y-3} Z`); // Odontogram-style Crown
              paths.push(`M ${x+10},${y-3} C ${x+10},${y+11}, ${x+14},${y+33}, ${x+20},${y+37} C ${x+26},${y+33}, ${x+30},${y+11}, ${x+30},${y-3} Z`); // Odontogram-style Root
          } else if (isCanine) {
              paths.push(`M ${x+12},${y-3} C ${x+10},${y-10}, ${x+9},${y-26}, ${x+20},${y-38} C ${x+31},${y-26}, ${x+30},${y-10}, ${x+28},${y-3} Z`); // Odontogram-style Crown
              paths.push(`M ${x+12},${y-3} C ${x+10},${y+10}, ${x+14},${y+34}, ${x+20},${y+39} C ${x+26},${y+34}, ${x+30},${y+10}, ${x+28},${y-3} Z`); // Odontogram-style Root
          } else { // Incisor
              const isCentral = [11, 21, 31, 41, 51, 61, 71, 81].includes(toothId);
              if (isCentral) {
                  paths.push(`M ${x+14.5},${y-3} C ${x+13},${y-8}, ${x+10},${y-30}, ${x+12},${y-34} Q ${x+20},${y-36} ${x+28},${y-34} C ${x+30},${y-30}, ${x+27},${y-8}, ${x+25.5},${y-3} Z`); // Odontogram-style Crown
                  paths.push(`M ${x+14.5},${y-3} C ${x+13.5},${y+9}, ${x+15.5},${y+30}, ${x+20},${y+35} C ${x+24.5},${y+30}, ${x+26.5},${y+9}, ${x+25.5},${y-3} Z`); // Odontogram-style Root
              } else { // Lateral
                  paths.push(`M ${x+13.5},${y-3} C ${x+12},${y-8}, ${x+11},${y-30}, ${x+12.5},${y-34} Q ${x+20},${y-36} ${x+27.5},${y-34} C ${x+29},${y-30}, ${x+28},${y-8}, ${x+26.5},${y-3} Z`); // Odontogram-style Crown
                  paths.push(`M ${x+13.5},${y-3} C ${x+12.5},${y+9}, ${x+15},${y+30}, ${x+20},${y+35} C ${x+25},${y+30}, ${x+27.5},${y+9}, ${x+26.5},${y-3} Z`); // Odontogram-style Root
              }
          }
      }
      const isMissing = missingTeeth.has(toothId);

      return (
        <g key={`tooth-${toothId}`} className={isMissing ? 'opacity-20 grayscale' : ''}>
          {paths.map((d, i) => (
            <path key={i} d={d} fill={isMissing ? "#F4F4F5" : "#FFFFFF"} stroke={isMissing ? "#D4D4D8" : "#94A3B8"} strokeWidth="1" />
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
        <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMinYMin meet" className="drop-shadow-sm">
          {/* Horizontal Grid lines 2mm spacing */}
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
          
          {/* Teeth Base Shapes */}
          <g>
            {arch.map((id, tIdx) => drawTooth(tIdx * toothWidth, cejY, id, isUpper))}
          </g>

          {/* MG Line (Red) */}
          <path d={getPathData(mgPoints)} fill="none" stroke="#EF4444" strokeWidth="2.5" strokeLinejoin="round" />
          
          {/* PS Line (Blue/Teal) */}
          <path d={getPathData(psPoints)} fill="none" stroke="#0EA5E9" strokeWidth="2.5" strokeDasharray="3 3" strokeLinejoin="round" />

          {/* Fill between MG and PS lines if we wanted to show area, but a simple line graph is standard */}
          {mgPoints.map((p, i) => (
             <line key={`fill-${i}`} x1={p[0]} y1={p[1]} x2={psPoints[i][0]} y2={psPoints[i][1]} stroke="#0EA5E9" strokeWidth="1.5" opacity="0.4" />
          ))}

          {/* Nodes for PS */}
          {psPoints.map((p, i) => (
            <circle key={`node-ps-${i}`} cx={p[0]} cy={p[1]} r="2" fill="#0EA5E9" />
          ))}
          {/* Nodes for MG */}
          {mgPoints.map((p, i) => (
            <circle key={`node-mg-${i}`} cx={p[0]} cy={p[1]} r="2" fill="#EF4444" />
          ))}
        </svg>

        {/* Legend */}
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

  const renderSection = (arch: number[], surface: 'v' | 'p', title: string, isUpper: boolean) => (
    <div className="mb-8 overflow-hidden">
      <h3 className="font-semibold text-lg mb-2 text-zinc-800 dark:text-zinc-200">{title}</h3>
      <div className="overflow-x-auto pb-4 scrollbar-thin scrollbar-thumb-zinc-300 dark:scrollbar-thumb-zinc-700">
        <div className="min-w-[850px]">
          {renderGraphic(arch, surface, isUpper)}
          <table className="min-w-full text-xs border-collapse">
            <tbody>
              {/* Numbers */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left w-24">Dente</th>
                {arch.map(id => (
                  <td 
                    key={`d-${id}`} 
                    colSpan={3} 
                    onClick={() => {
                      if (!missingTeeth.has(id)) {
                        lastToothRef.current = id;
                        setHighlightedTooth(id);
                      }
                    }}
                    className={`border border-zinc-200 dark:border-zinc-700 p-1 text-center font-bold relative cursor-pointer select-none transition-all duration-200 ${
                      highlightedTooth === id 
                        ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-200 ring-2 ring-emerald-500 scale-105 z-10 shadow-sm animate-pulse' 
                        : missingTeeth.has(id) 
                        ? 'bg-zinc-200 text-zinc-400 dark:bg-zinc-800/50 dark:text-zinc-600' 
                        : 'bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-750'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1">
                      {missingTeeth.has(id) && <span className="text-rose-500 text-[10px]">✕</span>}
                      {id}
                      {highlightedTooth === id && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping absolute top-0.5 right-0.5" />
                      )}
                    </div>
                  </td>
                ))}
              </tr>

              {/* Mob / Imp / Furc ONLY ON VESTIBULAR (or specified logic) */}
              {surface === 'v' && (
                 <>
                   <tr>
                    <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">Mobilidade</th>
                    {arch.map(id => (
                      <td key={`m-${id}`} colSpan={3} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${highlightedTooth === id ? 'bg-emerald-50/60 dark:bg-emerald-950/40 ring-1 ring-emerald-400/50' : missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                        <input type="text" className="w-full text-center bg-transparent outline-none font-mono font-medium" disabled={missingTeeth.has(id)} value={data[id]?.mob || ''} onChange={e => updateTooth(id, 'mob', e.target.value)} />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">Implante</th>
                    {arch.map(id => (
                      <td key={`i-${id}`} colSpan={3} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${highlightedTooth === id ? 'bg-emerald-50/60 dark:bg-emerald-950/40 ring-1 ring-emerald-400/50' : missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                        <input type="checkbox" disabled={missingTeeth.has(id)} checked={data[id]?.imp || false} onChange={e => updateTooth(id, 'imp', e.target.checked)} />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">Furca</th>
                    {arch.map(id => (
                      <td key={`f-${id}`} colSpan={3} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${highlightedTooth === id ? 'bg-emerald-50/60 dark:bg-emerald-950/40 ring-1 ring-emerald-400/50' : missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                        <input type="text" className="w-full text-center bg-transparent outline-none font-mono font-medium" disabled={missingTeeth.has(id)} value={data[id]?.furc || ''} onChange={e => updateTooth(id, 'furc', e.target.value)} />
                      </td>
                    ))}
                  </tr>
                 </>
              )}

              {/* SS */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">SS</th>
                {arch.map(id => [0, 1, 2].map(idx => (
                  <td key={`ss-${id}-${surface}-${idx}`} className={`relative border border-zinc-200 dark:border-zinc-700 p-0 text-center w-6 h-6 transition-colors ${highlightedTooth === id ? 'ring-1 ring-emerald-300' : ''} ${missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : (data[id]?.[surface]?.[idx]?.ss ? 'bg-red-500' : highlightedTooth === id ? 'bg-emerald-50/40 dark:bg-emerald-950/30' : '')}`}>
                    {!missingTeeth.has(id) && (
                      <div className="flex items-center justify-center w-full h-full cursor-pointer" onClick={() => updateSite(id, surface, idx, 'ss', !data[id][surface][idx].ss)}>
                        {data[id]?.[surface]?.[idx]?.ss && <span className="w-2 h-2 rounded-full bg-white block"></span>}
                      </div>
                    )}
                  </td>
                )))}
              </tr>

              {/* Placa */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">Placa</th>
                 {arch.map(id => [0, 1, 2].map(idx => (
                  <td key={`pl-${id}-${surface}-${idx}`} className={`relative border border-zinc-200 dark:border-zinc-700 p-0 text-center w-6 h-6 transition-colors ${highlightedTooth === id ? 'ring-1 ring-emerald-300' : ''} ${missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : (data[id]?.[surface]?.[idx]?.pl ? 'bg-blue-500' : highlightedTooth === id ? 'bg-emerald-50/40 dark:bg-emerald-950/30' : '')}`}>
                    {!missingTeeth.has(id) && (
                      <div className="flex items-center justify-center w-full h-full cursor-pointer" onClick={() => updateSite(id, surface, idx, 'pl', !data[id][surface][idx].pl)}>
                        {data[id]?.[surface]?.[idx]?.pl && <span className="w-2 h-2 rounded-full bg-white block"></span>}
                      </div>
                    )}
                  </td>
                )))}
              </tr>

              {/* MG */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">MG</th>
                {arch.map(id => [0, 1, 2].map(idx => (
                  <td key={`mg-${id}-${surface}-${idx}`} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${highlightedTooth === id ? 'bg-emerald-50/60 dark:bg-emerald-950/30 ring-1 ring-emerald-300' : missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                    <input type="text" className="w-full text-center bg-transparent outline-none p-0! m-0 text-xs font-mono font-medium" disabled={missingTeeth.has(id)} value={data[id]?.[surface]?.[idx]?.mg || ''} onChange={e => updateSite(id, surface, idx, 'mg', e.target.value)} />
                  </td>
                )))}
              </tr>

              {/* PS */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">PS</th>
                 {arch.map(id => [0, 1, 2].map(idx => (
                  <td key={`ps-${id}-${surface}-${idx}`} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center transition-colors ${highlightedTooth === id ? 'bg-emerald-50/60 dark:bg-emerald-950/30 ring-1 ring-emerald-300' : missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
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
            className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all shadow-xs cursor-pointer ${
              isListening 
                ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-200 dark:shadow-none animate-pulse' 
                : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/50'
            }`}
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{isListening ? 'Parar Escuta' : 'Modo Escuta'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const findings = extractFindingsFromPeriogram(data);
              setSyncFindings(findings);
              setIsSyncModalOpen(true);
            }}
            className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-sm font-semibold transition-all shadow-xs cursor-pointer"
            title="Gerar procedimentos no Plano de Tratamento e registrar na Evolução Clínica a partir dos achados periodontais"
          >
            <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Integrar à Ficha</span>
          </button>

          <button
            onClick={() => onOpenPrintModal?.({
              title: 'Periograma Periodontal',
              content: '',
              type: 'periogram'
            })}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 rounded-xl text-sm font-semibold transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir</span>
          </button>
          
          <button
            onClick={() => savePeriogram()}
            disabled={isSaving}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold transition-all shadow-sm shadow-indigo-200 dark:shadow-none disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? 'Salvando...' : 'Salvar'}</span>
          </button>
        </div>
      </div>

      {/* Floating / Banner de Telemetria de Voz Hands-Free */}
      {isListening && (
        <div className="bg-gradient-to-r from-rose-50 via-red-50 to-amber-50 dark:from-rose-950/30 dark:via-red-950/20 dark:to-zinc-900/60 border border-rose-200 dark:border-rose-900/50 p-4 rounded-2xl flex flex-col gap-3 shadow-md">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200/60 dark:border-rose-900/40 pb-2.5">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500"></span>
              </span>
              <span className="font-bold text-sm text-rose-800 dark:text-rose-300">
                Escuta Clínica Ativa (Hands-Free)
              </span>
              <span className="hidden sm:inline-block text-[11px] font-mono px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300">
                0ms Local + Fallback IA
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-zinc-600 dark:text-zinc-400">Dente em foco:</span>
              <span className="font-mono font-bold px-2.5 py-0.5 rounded-lg bg-white dark:bg-zinc-800 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300">
                {lastToothRef.current ? `Dente ${lastToothRef.current}` : 'Fale o dente (ex: Dente 16)'}
              </span>
              <span className="flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono" title="Feedback sonoro ativo via Web Audio API">
                <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Bip ON</span>
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
            <div className="flex-1 min-w-0">
              <span className="text-zinc-500 dark:text-zinc-400 block font-medium mb-1">
                Transcrição em tempo real:
              </span>
              <p className="font-mono text-zinc-800 dark:text-zinc-200 bg-white/70 dark:bg-zinc-800/70 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700/60 truncate max-w-full">
                {transcript || 'Aguardando ditado... (ex: "Dente 16 vestibular quatro três quatro sangramento")'}
              </p>
            </div>

            {recentVoiceFeedback && (
              <div className="flex-shrink-0 bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800/80 flex items-center gap-1.5 font-medium">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{recentVoiceFeedback}</span>
              </div>
            )}
          </div>

          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex flex-wrap gap-2 pt-1 border-t border-rose-100 dark:border-rose-950/40">
            <span className="font-semibold text-zinc-600 dark:text-zinc-300">Dica rápida:</span>
            <span>"Dente 16 vestibular 4 3 4"</span>
            <span>•</span>
            <span>"Palatina margem 1 profundidade 3"</span>
            <span>•</span>
            <span>"Sangramento"</span>
            <span>•</span>
            <span>"Placa"</span>
            <span>•</span>
            <span>"Mobilidade grau 1"</span>
          </div>
        </div>
      )}

      {Object.keys(data).length > 0 && (
        <div className="bg-white dark:bg-zinc-900 rounded-xl p-6 shadow-sm border border-zinc-200 dark:border-zinc-800">
          {renderSection(upperTeeth, 'v', 'Arcada Superior - Vestibular', true)}
          {renderSection(upperTeeth, 'p', 'Arcada Superior - Palatina', true)}
          {renderSection(lowerTeeth, 'p', 'Arcada Inferior - Lingual', false)}
          {renderSection(lowerTeeth, 'v', 'Arcada Inferior - Vestibular', false)}
        </div>
      )}

      {/* Modal de Integração Clínica do Periograma (Plano de Tratamento + Evolução) */}
      <ClinicalSyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        patient={patient}
        findings={syncFindings}
        sourceTitle="Periograma"
        onSuccess={() => {
          // Salva automaticamente o periograma após gerar proposta se desejar
          savePeriogram();
        }}
      />
    </div>
  );
};
