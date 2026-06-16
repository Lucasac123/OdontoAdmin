import React, { useState, useEffect, useRef } from 'react';
import { Patient } from '../../types';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { Save, Mic, MicOff, AlertCircle, Plus, Printer } from 'lucide-react';
import { generateContent } from '../../services/gemini';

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

  const toggleListen = () => {
    if (isListening) {
      intentionallyStoppedRef.current = true;
      recognitionRef.current?.stop();
      setIsListening(false);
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
    }, 2500); // Increased debounce to reduce number of requests
  };

  const startListening = async () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      alert('Seu navegador não suporta reconhecimento de voz.');
      return;
    }

    try {
      // First, explicitly request microphone access to trigger the prompt only now.
      // This ensures we have permission before initializing SpeechRecognition.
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
      
      if (fTrans) {
         previousFinalsRef.current += fTrans;
      }
      const newFullText = previousFinalsRef.current + iTrans;
      
      setTranscript(newFullText);
      enqueueVoiceProcessing(newFullText);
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
        try {
          recognition.start();
        } catch (e) {
          setIsListening(false);
        }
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

Importante sobre transcrição de voz e análise:
- O texto conterá falhas (ex: "digito vestibular" = disto-vestibular, "metro vestibular" = mesio-vestibular, "médio" = mesial, "centro" = vestibular/centro). Corrija.
- Se o dentista disser APENAS "vestibular", "lingual" ou "palatina", trata-se estritamente do index CENTRO (1).
- Se o dentista disser "mesio-vestibular", "disto-vestibular", "mesio-lingual", "disto-palatina", VOCÊ DEVE SEPARAR a face (surface: 'v' ou 'p') e mapear a posição (M / D / Centro) para o INDEX EXATO, em vez de assumir tudo no mesmo index!

**MUITO IMPORTANTE SOBRE O INDEX (posição visual de 0 a 2):**
O index 0 é esquerda, 1 é centro, 2 é direita daquele dente.
Para dentes do QUADRANTE 1 (18 a 11) e QUADRANTE 4 (48 a 41):
- Distal (disto-...) = index 0
- Centro (só vestibular/palatina) = index 1
- Mesial (mesio-...) = index 2

Para dentes do QUADRANTE 2 (21 a 28) e QUADRANTE 3 (31 a 38):
- Mesial (mesio-...) = index 0
- Centro (só vestibular/palatina) = index 1
- Distal (disto-...) = index 2

Se o dentista falar 3 números de vez (ex: "margem 1 2 1"), aplique nos índices 0, 1 e 2 respectivamente.

Por exemplo, "Dente 16 mesio-vestibular margem zero profundidade três" (O 16 é Quad 1, mesial = index 2)
JSON: { "operations": [ {"tooth": 16, "surface": "v", "index": 2, "field": "mg", "value": "0"}, {"tooth": 16, "surface": "v", "index": 2, "field": "ps", "value": "3"} ] }
"Dente 21 vestibular profundidade 2" (O 21 é Quad 2, vestibular 'solto' = index 1 = centro)
JSON: { "operations": [ {"tooth": 21, "surface": "v", "index": 1, "field": "ps", "value": "2"} ] }

Apenas responda JSON:`;

      let operations = [];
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

      for (const op of operations) {
        if (op.tooth) lastToothRef.current = op.tooth;
        
        if (op.field === 'mob' || op.field === 'imp' || op.field === 'furc') {
            updateTooth(op.tooth, op.field, op.value);
        } else {
            updateSite(op.tooth, op.surface, op.index, op.field, op.value);
        }
      }

    } catch (e: any) {
       console.error('Error processing voice command', e);
       alert('Ocorreu um problema ao processar seu comando por voz. Verifique sua conexão com a internet ou sua chave de API nas Configurações.');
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
                  <td key={`d-${id}`} colSpan={3} className={`border border-zinc-200 dark:border-zinc-700 p-1 text-center font-bold relative ${missingTeeth.has(id) ? 'bg-zinc-200 text-zinc-400 dark:bg-zinc-800/50 dark:text-zinc-600' : 'bg-zinc-50 dark:bg-zinc-800'}`}>
                    <div className="flex items-center justify-center gap-1">
                      {missingTeeth.has(id) && <span className="text-rose-500 text-[10px]">✕</span>}
                      {id}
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
                      <td key={`m-${id}`} colSpan={3} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center ${missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                        <input type="text" className="w-full text-center bg-transparent outline-none" disabled={missingTeeth.has(id)} value={data[id]?.mob || ''} onChange={e => updateTooth(id, 'mob', e.target.value)} />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">Implante</th>
                    {arch.map(id => (
                      <td key={`i-${id}`} colSpan={3} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center ${missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                        <input type="checkbox" disabled={missingTeeth.has(id)} checked={data[id]?.imp || false} onChange={e => updateTooth(id, 'imp', e.target.checked)} />
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">Furca</th>
                    {arch.map(id => (
                      <td key={`f-${id}`} colSpan={3} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center ${missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                        <input type="text" className="w-full text-center bg-transparent outline-none" disabled={missingTeeth.has(id)} value={data[id]?.furc || ''} onChange={e => updateTooth(id, 'furc', e.target.value)} />
                      </td>
                    ))}
                  </tr>
                 </>
              )}

              {/* SS */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">SS</th>
                {arch.map(id => [0, 1, 2].map(idx => (
                  <td key={`ss-${id}-${surface}-${idx}`} className={`relative border border-zinc-200 dark:border-zinc-700 p-0 text-center w-6 h-6 ${missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : (data[id]?.[surface]?.[idx]?.ss ? 'bg-red-500' : '')}`}>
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
                  <td key={`pl-${id}-${surface}-${idx}`} className={`relative border border-zinc-200 dark:border-zinc-700 p-0 text-center w-6 h-6 ${missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : (data[id]?.[surface]?.[idx]?.pl ? 'bg-blue-500' : '')}`}>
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
                  <td key={`mg-${id}-${surface}-${idx}`} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center ${missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                    <input type="text" className="w-full text-center bg-transparent outline-none p-0! m-0 text-xs" disabled={missingTeeth.has(id)} value={data[id]?.[surface]?.[idx]?.mg || ''} onChange={e => updateSite(id, surface, idx, 'mg', e.target.value)} />
                  </td>
                )))}
              </tr>

              {/* PS */}
              <tr>
                <th className="border border-zinc-200 dark:border-zinc-700 p-1 text-left">PS</th>
                 {arch.map(id => [0, 1, 2].map(idx => (
                  <td key={`ps-${id}-${surface}-${idx}`} className={`border border-zinc-200 dark:border-zinc-700 p-0 text-center ${missingTeeth.has(id) ? 'bg-zinc-100 dark:bg-zinc-800/30' : ''}`}>
                    <input type="text" className="w-full text-center bg-transparent outline-none p-0! m-0 text-xs" disabled={missingTeeth.has(id)} value={data[id]?.[surface]?.[idx]?.ps || ''} onChange={e => updateSite(id, surface, idx, 'ps', e.target.value)} />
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
            className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
              isListening ? 'bg-red-500 text-white hover:bg-red-600' : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-400'
            }`}
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{isListening ? 'Parar' : 'Escutar'}</span>
          </button>
          <button
            onClick={() => onOpenPrintModal?.({
              title: 'Periograma Periodontal',
              content: '',
              type: 'periogram'
            })}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-xl text-sm font-medium transition-colors"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir</span>
          </button>
          <button
            onClick={() => savePeriogram()}
            disabled={isSaving}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-medium transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? 'Salvando...' : 'Salvar'}</span>
          </button>
        </div>
      </div>

       {isListening && (
        <div className="bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 p-4 rounded-xl flex flex-col gap-2 relative overflow-hidden">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            <div className="text-sm">
              <span className="font-semibold">Reconhecimento de Voz:</span> 
              <p>Fale as medidas pausadamente. Exemplo: <b>"Dente 16 disto-vestibular margem zero profundidade três"</b>. A Inteligência Artificial irá processar o texto e preencher automaticamente.</p>
              <div className="mt-2 text-xs opacity-80 min-h-[40px] max-w-full italic overflow-hidden text-clip whitespace-normal w-full">
                {transcript || "Ouvindo..."}
              </div>
            </div>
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

    </div>
  );
};
