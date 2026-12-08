import React, { useState, useEffect, useRef } from 'react';
import { doc, updateDoc, collection, query, where, onSnapshot } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, auth } from '../../firebase';
import { Patient, FileRecord } from '../../types';
import { Save, Loader2, Info, ChevronRight, AlertCircle, CheckCircle2, BrainCircuit, Activity, XCircle, CheckCircle, Copy, Sparkles, Wand2, Image as ImageIcon } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { generateContent } from '../../services/gemini';
import { useSync } from '../../context/SyncContext';
import Markdown from 'react-markdown';
import { getPeriodontalRiskMap } from '../../services/clinicalSyncService';
import { FaceKey, isUpperArch } from '../dental/dentalAnatomyData';
import { OdontogramArchSvg, OdontogramToothState } from '../dental/OdontogramArchSvg';
import { AnatomicalFaceSelector, ToothStatus } from '../dental/RealisticToothSvg';

type ToothState = OdontogramToothState & { id: number; notes: string };

const statusConfig: Record<ToothStatus, { label: string; color: string; bg: string; border: string }> = {
  healthy: { label: 'Saudável', color: 'text-zinc-500 dark:text-zinc-400', bg: 'bg-white dark:bg-zinc-800', border: 'border-zinc-200 dark:border-zinc-700' },
  caries: { label: 'Cárie', color: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-500', border: 'border-rose-600' },
  restored: { label: 'Restaurado', color: 'text-cyan-600 dark:text-cyan-400', bg: 'bg-cyan-500', border: 'border-cyan-600' },
  extracted: { label: 'Extraído', color: 'text-zinc-900 dark:text-zinc-100', bg: 'bg-zinc-900 dark:bg-black', border: 'border-zinc-950' },
  missing: { label: 'Ausente', color: 'text-zinc-400', bg: 'bg-zinc-300 dark:bg-zinc-600', border: 'border-zinc-400' },
  implant: { label: 'Implante', color: 'text-teal-600 dark:text-teal-400', bg: 'bg-teal-500', border: 'border-teal-600' },
  endo: { label: 'Endodontia', color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500', border: 'border-violet-600' },
  periodontia: { label: 'Periodontia', color: 'text-rose-600 dark:text-rose-450', bg: 'bg-rose-500', border: 'border-rose-600' },
  protese: { label: 'Prótese', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500', border: 'border-amber-600' },
  faceta: { label: 'Faceta', color: 'text-blue-500 dark:text-blue-400', bg: 'bg-blue-400', border: 'border-blue-500' },
  onlay: { label: 'Onlay', color: 'text-indigo-600 dark:text-indigo-400', bg: 'bg-indigo-500', border: 'border-indigo-600' },
  inlay: { label: 'Inlay', color: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-500', border: 'border-purple-600' },
  pino: { label: 'Pinos Intraradiculares', color: 'text-amber-500 dark:text-amber-400', bg: 'bg-amber-500', border: 'border-amber-500' }
};

export const OdontogramTab = ({ patient }: { patient: Patient }) => {
  const adultTeeth = [
    [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28],
    [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]
  ];

  const pediatricTeeth = [
    [55, 54, 53, 52, 51, 61, 62, 63, 64, 65],
    [85, 84, 83, 82, 81, 71, 72, 73, 74, 75]
  ];

  const getArchTeeth = (toothId: number, mode: 'adult' | 'pediatric'): number[] => {
    const archSubset = mode === 'adult' ? adultTeeth : pediatricTeeth;
    if (archSubset[0].includes(toothId)) {
      return archSubset[0];
    } else if (archSubset[1].includes(toothId)) {
      return archSubset[1];
    }
    return [];
  };

  const [odontogramMode, setOdontogramMode] = useState<'adult' | 'pediatric'>('adult');
  const [teethState, setTeethState] = useState<Record<number, ToothState>>({});
  const [selectedTooth, setSelectedTooth] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isHybridMode, setIsHybridMode] = useState(false);
  const { addSyncTask } = useSync();

  // Compute Periodontal risk map from patient.periograms or patient.periogram
  const periodontalRiskMap = React.useMemo(() => {
    let periogramData: Record<number, any> = {};
    if (patient.periograms) {
      try {
        const hist = JSON.parse(patient.periograms);
        if (Array.isArray(hist) && hist.length > 0) {
          periogramData = hist[0].data || {};
        }
      } catch (e) {}
    } else if (patient.periogram) {
      try {
        periogramData = JSON.parse(patient.periogram);
      } catch (e) {}
    }
    return getPeriodontalRiskMap(periogramData);
  }, [patient.periograms, patient.periogram]);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 640 && isHybridMode) {
        setIsHybridMode(false);
      }
    };
    // Run once on mount
    handleResize();
    
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isHybridMode]);

  useEffect(() => {
    if (patient.odontogram) {
      try {
        setTeethState(JSON.parse(patient.odontogram));
      } catch (e) {
        console.error("Failed to parse odontogram", e);
      }
    }
  }, [patient.odontogram]);

  useEffect(() => {
    if (!auth.currentUser) return;

    const q = query(
      collection(db, 'files'),
      where('patientId', '==', patient.id),
      where('dentistId', '==', auth.currentUser.uid)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as FileRecord));
      setFiles(data.filter(f => f.type === 'intraoral' || f.type === 'xray'));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'files'));

    return () => unsubscribe();
  }, [patient.id]);

  const analyzeTooth = async (toothId: number) => {
    setIsAnalyzing(true);
    setAiAnalysis(null);
    
    try {
      const getToothStatusLabel = (status: string) => {
        const map: Record<string, string> = {
          healthy: 'Hígido (Saudável)',
          missing: 'Ausente',
          extracted: 'Extraído',
          implant: 'Implante Dentário',
          protese: 'Prótese',
          faceta: 'Faceta Estética',
          onlay: 'Restauração Onlay',
          inlay: 'Restauração Inlay',
          pino: 'Pino Intraradicular',
          endo: 'Tratamento Endodôntico (Canal)',
          caries: 'Lesão de Cárie Ativa',
          restored: 'Restaurado',
          periodontia: 'Comprometimento Periodontal'
        };
        return map[status] || status;
      };

      const tooth = teethState[toothId];
      let toothContext = `Mapeamento FDI do Dente ${toothId}:\n`;
      if (tooth) {
        const activeConds = tooth.statuses && tooth.statuses.length > 0 ? tooth.statuses : [tooth.status || 'healthy'];
        toothContext += `- Condições Clínicas Mapeadas: ${activeConds.map(getToothStatusLabel).join(', ')}\n`;
        
        if (tooth.faces) {
          const activeFaces = Object.entries(tooth.faces)
            .filter(([_, active]) => active)
            .map(([face]) => face);
          if (activeFaces.length > 0) {
            toothContext += `- Faces Dentárias Afetadas: ${activeFaces.join(', ')}\n`;
          }
        }
        
        if (tooth.notes) {
          toothContext += `- Anotações do Dentista: "${tooth.notes}"\n`;
        }
      } else {
        toothContext += `- Dente hígido ou sem alterações mapeadas no prontuário.\n`;
      }

      const prompt = `Como assistente odontológico clínico de alta competência, analise os achados do Dente FDI ${toothId} para o paciente ${patient.name}:\n\n${toothContext}\nForneça uma análise de diagnóstico hipotético preliminar, considerações de prognóstico para a saúde bucal geral e sugestões de conduta clínica apropriada para o dentista. Seja direto, estruturado e use tom acadêmico profissional.`;

      const { text } = await generateContent(
        'gemini-2.5-flash',
        [{ role: 'user', parts: [{ text: prompt }] }],
        {
          systemInstruction: "Você é um co-piloto odontológico avançado. Auxilie o dentista na elaboração de planejamentos clínicos baseando-se nos dados do odontograma."
        }
      );
      
      setAiAnalysis(`*(Análise IA)*\n\n${text}`);
    } catch (error) {
      console.error('AI analysis error', error);
      setAiAnalysis('Erro ao realizar a análise clínica.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Analysis is now triggered manually by the user
  useEffect(() => {
    if (selectedTooth) {
      setAiAnalysis(null);
    }
  }, [selectedTooth]);

  const teethStateRef = useRef(teethState);
  const initialTeethStateRef = useRef(patient.odontogram || '');

  useEffect(() => {
    teethStateRef.current = teethState;
  }, [teethState]);

  useEffect(() => {
    return () => {
      const currentStateStr = JSON.stringify(teethStateRef.current);
      if (initialTeethStateRef.current !== currentStateStr) {
        handleSave(true, teethStateRef.current);
      }
    };
  }, []);

  const handleSave = (silent = false, customTeethState?: Record<number, ToothState>) => {
    const dataToSave = customTeethState || teethState;
    const savePromise = updateDoc(doc(db, 'patients', patient.id), {
      odontogram: JSON.stringify(dataToSave),
      updatedAt: new Date().toISOString()
    }).then(() => {
      if (!silent) {
        setShowSuccess(true);
        setTimeout(() => setShowSuccess(false), 3000);
      }
    }).catch(error => {
      if (!silent) handleFirestoreError(error, OperationType.UPDATE, `patients/${patient.id}`);
    });
    
    addSyncTask(savePromise);
    initialTeethStateRef.current = JSON.stringify(dataToSave);
  };

  const handleToothClick = (id: number) => {
    setSelectedTooth(id);
    if (!teethState[id]) {
      setTeethState(prev => ({ ...prev, [id]: { id, status: 'healthy', notes: '' } }));
    }
  };

  const toggleToothStatus = (targetStatus: ToothStatus) => {
    if (selectedTooth) {
      setTeethState(prev => {
        const current = prev[selectedTooth] || { id: selectedTooth, status: 'healthy', notes: '' };
        let currentStatuses = current.statuses && current.statuses.length > 0
          ? [...current.statuses]
          : [current.status || 'healthy'];

        const exclusiveStatuses: ToothStatus[] = ['healthy', 'missing', 'extracted'];

        if (exclusiveStatuses.includes(targetStatus)) {
          // Exclusive condition replaces everything
          currentStatuses = [targetStatus];
        } else {
          // Remove exclusive conditions if adding diagnostic additions
          currentStatuses = currentStatuses.filter(s => !exclusiveStatuses.includes(s));

          if (currentStatuses.includes(targetStatus)) {
            // Toggle off
            currentStatuses = currentStatuses.filter(s => s !== targetStatus);
            if (currentStatuses.length === 0) {
              currentStatuses = ['healthy'];
            }
          } else {
            // Toggle on
            currentStatuses.push(targetStatus);
          }
        }

        // Determine primary status from current list (for backward compatibility)
        const priorityOrder: ToothStatus[] = [
          'missing', 'extracted', 'implant', 'protese', 'faceta', 'onlay', 'inlay', 'pino', 'endo', 'caries', 'restored', 'periodontia'
        ];
        let primaryStatus: ToothStatus = 'healthy';
        for (const cond of priorityOrder) {
          if (currentStatuses.includes(cond)) {
            primaryStatus = cond;
            break;
          }
        }

        const nextState = { ...prev };
        const wasTotal = current.status === 'protese' && current.proteseType === 'total';
        const isTotalNow = primaryStatus === 'protese' && current.proteseType === 'total';

        if (wasTotal && !isTotalNow) {
          const arch = getArchTeeth(selectedTooth, odontogramMode);
          arch.forEach(toothId => {
            if (nextState[toothId]?.proteseType === 'total') {
              nextState[toothId] = {
                id: toothId,
                status: 'healthy',
                statuses: ['healthy'],
                notes: nextState[toothId]?.notes || '',
                faces: { V: false, M: false, D: false, O: false, P: false, L: false },
                linkedTeeth: []
              };
            }
          });
        }

        nextState[selectedTooth] = {
          ...current,
          status: primaryStatus,
          statuses: currentStatuses,
          faces: current.faces || { V: false, M: false, D: false, O: false, P: false, L: false }
        };

        return nextState;
      });
    }
  };

  const updateToothStatus = (status: ToothStatus) => {
    if (selectedTooth) {
      setTeethState(prev => {
        const wasTotal = prev[selectedTooth]?.status === 'protese' && prev[selectedTooth]?.proteseType === 'total';
        const nextState = { ...prev };

        if (wasTotal && status !== 'protese') {
          const arch = getArchTeeth(selectedTooth, odontogramMode);
          arch.forEach(toothId => {
            if (nextState[toothId]?.proteseType === 'total') {
              nextState[toothId] = {
                id: toothId,
                status: 'healthy',
                statuses: ['healthy'],
                notes: nextState[toothId]?.notes || '',
                faces: { V: false, M: false, D: false, O: false, P: false, L: false },
                linkedTeeth: []
              };
            }
          });
        }

        const exclusiveStatuses: ToothStatus[] = ['healthy', 'missing', 'extracted'];
        let nextStatuses: ToothStatus[] = [];
        
        if (exclusiveStatuses.includes(status)) {
          nextStatuses = [status];
        } else {
          const currentStatuses = prev[selectedTooth]?.statuses || [prev[selectedTooth]?.status || 'healthy'];
          nextStatuses = currentStatuses.filter(s => !exclusiveStatuses.includes(s));
          if (!nextStatuses.includes(status)) {
            nextStatuses.push(status);
          }
        }

        nextState[selectedTooth] = { 
          ...nextState[selectedTooth], 
          status,
          statuses: nextStatuses,
          faces: nextState[selectedTooth]?.faces || { V: false, M: false, D: false, O: false, P: false, L: false }
        };
        return nextState;
      });
    }
  };

  const updateToothProteseType = (proteseType: 'provisorio' | 'coroa_unitaria' | 'ponte' | 'ppr' | 'total' | 'sobre_implante') => {
    if (selectedTooth) {
      setTeethState(prev => {
        if (proteseType === 'total') {
          const arch = getArchTeeth(selectedTooth, odontogramMode);
          const nextState = { ...prev };
          arch.forEach((toothId, idx) => {
            const linkedTeeth = idx < arch.length - 1 ? [arch[idx + 1]] : [];
            nextState[toothId] = {
              id: toothId,
              status: 'protese',
              proteseType: 'total',
              linkedTeeth,
              notes: prev[toothId]?.notes || '',
              faces: prev[toothId]?.faces || { V: false, M: false, D: false, O: false, P: false, L: false }
            };
          });
          return nextState;
        } else {
          const wasTotal = prev[selectedTooth]?.proteseType === 'total';
          const nextState = { ...prev };

          if (wasTotal) {
            const arch = getArchTeeth(selectedTooth, odontogramMode);
            arch.forEach(toothId => {
              if (nextState[toothId]?.proteseType === 'total') {
                nextState[toothId] = {
                  id: toothId,
                  status: 'healthy',
                  notes: nextState[toothId]?.notes || '',
                  faces: { V: false, M: false, D: false, O: false, P: false, L: false },
                  linkedTeeth: []
                };
              }
            });
          }

          nextState[selectedTooth] = {
            ...prev[selectedTooth],
            status: 'protese',
            proteseType,
            linkedTeeth: prev[selectedTooth]?.linkedTeeth || []
          };
          return nextState;
        }
      });
    }
  };

  const toggleLinkTooth = (targetId: number) => {
    if (selectedTooth) {
      if (isUpperArch(selectedTooth) !== isUpperArch(targetId)) return; // Guarantee only teeth on the same arch can be linked
      setTeethState(prev => {
        const current = prev[selectedTooth] || { id: selectedTooth, status: 'protese', notes: '', faces: { V: false, M: false, D: false, O: false, P: false, L: false }, linkedTeeth: [] };
        const linked = current.linkedTeeth || [];
        const isLinked = linked.includes(targetId);
        
        const newLinked = isLinked 
          ? linked.filter(t => t !== targetId)
          : [...linked, targetId];
          
        return {
          ...prev,
          [selectedTooth]: {
            ...current,
            linkedTeeth: newLinked
          }
        };
      });
    }
  };

  const toggleFaceForTooth = (toothId: number, face: FaceKey) => {
    setTeethState(prev => {
      const current = prev[toothId] || { id: toothId, status: 'healthy', notes: '', faces: { V: false, M: false, D: false, O: false, P: false, L: false } };
      const faces = current.faces || { V: false, M: false, D: false, O: false, P: false, L: false };
      return {
        ...prev,
        [toothId]: {
          ...current,
          faces: {
            ...faces,
            [face]: !faces[face]
          }
        }
      };
    });
  };

  const toggleFace = (face: FaceKey) => {
    if (selectedTooth) {
      toggleFaceForTooth(selectedTooth, face);
    }
  };

  const updateToothNotes = (notes: string) => {
    if (selectedTooth) {
      setTeethState(prev => ({
        ...prev,
        [selectedTooth]: { ...prev[selectedTooth], notes }
      }));
    }
  };

  const copyAnalysisToNotes = () => {
    if (aiAnalysis && selectedTooth) {
      const currentNotes = teethState[selectedTooth]?.notes || '';
      const newNotes = currentNotes 
        ? `${currentNotes}\n\n---\nSugestão IA:\n${aiAnalysis}`
        : `Sugestão IA:\n${aiAnalysis}`;
      updateToothNotes(newNotes);
    }
  };

  const renderArch = (teeth: number[][]) => (
    <OdontogramArchSvg
      teeth={teeth}
      teethState={teethState}
      selectedTooth={selectedTooth}
      periodontalRiskMap={periodontalRiskMap}
      svgPrefix="odontogram-tab"
      onSelectTooth={handleToothClick}
      onToggleFace={toggleFaceForTooth}
    />
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-surface p-4 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 bg-indigo-100 dark:bg-indigo-900/30 rounded-xl flex items-center justify-center">
            <Activity className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-text-primary">Odontograma Interativo</h2>
            <p className="text-xs text-text-secondary">Selecione os dentes para registrar condições.</p>
          </div>
        </div>
        
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="flex bg-zinc-100 dark:bg-zinc-800 p-1 rounded-xl flex-1 sm:flex-none">
            <button
              onClick={() => setOdontogramMode('adult')}
              className={`flex-1 sm:flex-none px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${odontogramMode === 'adult' ? 'bg-white dark:bg-zinc-700 text-indigo-600 dark:text-indigo-400 shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
            >
              ADULTO
            </button>
            <button
              onClick={() => setOdontogramMode('pediatric')}
              className={`flex-1 sm:flex-none px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${odontogramMode === 'pediatric' ? 'bg-white dark:bg-zinc-700 text-indigo-600 dark:text-indigo-400 shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}
            >
              INFANTIL
            </button>
          </div>

          <button 
            onClick={() => handleSave()}
            className="flex items-center justify-center gap-2 bg-indigo-600 text-white px-5 py-2.5 rounded-xl hover:bg-indigo-700 disabled:opacity-50 transition-colors shadow-sm shadow-indigo-200 dark:shadow-none text-sm font-bold cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span className="hidden sm:inline">Salvar</span>
          </button>
        </div>
      </div>

      <AnimatePresence>
        {showSuccess && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-4 py-3 rounded-2xl border border-emerald-100 dark:border-emerald-500/20 text-sm font-medium"
          >
            <CheckCircle2 className="w-4 h-4" />
            Alterações salvas com sucesso no prontuário!
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
        <div className="xl:col-span-3 bg-surface p-6 sm:p-10 rounded-[2.5rem] border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-x-auto">
          <div className="min-w-[700px] lg:min-w-0">
            {odontogramMode === 'adult' ? renderArch(adultTeeth) : renderArch(pediatricTeeth)}
          </div>
          
          <div className="mt-10 flex flex-wrap justify-center gap-x-8 gap-y-4 border-t border-zinc-100 dark:border-zinc-800 pt-8">
            {Object.entries(statusConfig).map(([key, config]) => (
              <div key={key} className="flex items-center gap-2.5 group cursor-default">
                <div className={`w-4 h-4 rounded-full ${config.bg} border border-zinc-200 dark:border-zinc-700 shadow-sm group-hover:scale-110 transition-transform`} />
                <span className="text-[11px] font-bold text-text-secondary uppercase tracking-wider">{config.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="xl:col-span-1">
          <AnimatePresence mode="wait">
            {selectedTooth ? (
              <motion.div
                key={selectedTooth}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 p-6 shadow-sm h-full flex flex-col"
              >
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h3 className="text-2xl font-bold text-text-primary">Dente {selectedTooth}</h3>
                    <p className="text-sm text-text-secondary">
                      {selectedTooth <= 28 && selectedTooth >= 11 ? 'Arcada Superior' : 'Arcada Inferior'}
                    </p>
                  </div>
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${statusConfig[teethState[selectedTooth]?.status || 'healthy'].bg}`}>
                    <span className="text-white font-bold">{selectedTooth}</span>
                  </div>
                </div>

                <div className="space-y-6 flex-1">
                  <div>
                    <label className="block text-sm font-semibold text-text-primary mb-3">Status Clínico Principal</label>
                    <select
                      value={teethState[selectedTooth]?.status || 'healthy'}
                      onChange={(e) => updateToothStatus(e.target.value as ToothStatus)}
                      className="w-full bg-surface border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-3 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none transition-colors"
                    >
                      {(Object.keys(statusConfig) as ToothStatus[]).map(status => (
                        <option key={status} value={status}>
                          {statusConfig[status].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Co-existing statuses selections */}
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-bold text-text-secondary uppercase tracking-normal mb-3">
                      <span>Condições Coexistentes</span>
                      <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-normal normal-case italic">(Selecione múltiplas)</span>
                    </label>
                    <div className="flex flex-wrap gap-2 p-3 bg-zinc-50 dark:bg-zinc-850/60 rounded-2xl border border-zinc-200/60 dark:border-zinc-800/80">
                      {(Object.keys(statusConfig) as ToothStatus[]).map(statusKey => {
                        const isSelectedStatus = (teethState[selectedTooth]?.statuses || [teethState[selectedTooth]?.status || 'healthy']).includes(statusKey);
                        const config = statusConfig[statusKey];
                        
                        return (
                          <button
                            key={statusKey}
                            type="button"
                            onClick={() => toggleToothStatus(statusKey)}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors border cursor-pointer ${
                              isSelectedStatus
                                ? `${config.bg} text-white ${config.border} shadow-sm scale-102`
                                : 'bg-white dark:bg-zinc-805 text-text-secondary border-zinc-200 dark:border-zinc-700/60 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${isSelectedStatus ? 'bg-white' : config.bg || 'bg-zinc-300'}`} />
                            {config.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Prosthesis Type and Linking controls */}
                  {(teethState[selectedTooth]?.statuses || [teethState[selectedTooth]?.status]).includes('protese') && (
                    <div className="space-y-4 p-4 bg-zinc-50 dark:bg-zinc-900/40 rounded-3xl border border-zinc-200 dark:border-zinc-800">
                      <div>
                        <label className="block text-xs font-semibold tracking-wider text-text-secondary uppercase mb-2">Tipo de Prótese</label>
                        <select
                          value={teethState[selectedTooth]?.proteseType || 'coroa_unitaria'}
                          onChange={(e) => updateToothProteseType(e.target.value as any)}
                          className="w-full bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700/80 rounded-xl px-3 py-2 text-xs text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                        >
                          <option value="provisorio">Provisório</option>
                          <option value="coroa_unitaria">Coroa Unitária Definitiva</option>
                          <option value="ponte">Ponte de Múltiplos Elementos</option>
                          <option value="ppr">Prótese Parcial Removível (PPR)</option>
                          <option value="total">Prótese Total (Dentadura)</option>
                          <option value="sobre_implante">Prótese Sobre Implante</option>
                        </select>
                      </div>

                      {/* Linking Teeth Grid */}
                      {['provisorio', 'ponte', 'ppr', 'sobre_implante'].includes(teethState[selectedTooth]?.proteseType || '') && (
                        <div className="space-y-2">
                          <label className="block text-[10px] font-semibold tracking-normal text-text-secondary uppercase">Linkar com Outros Dentes</label>
                          <p className="text-[10px] text-text-secondary">Selecione os dentes para criar a conexão da prótese:</p>
                          
                          <div className="max-h-36 overflow-y-auto border border-zinc-200 dark:border-zinc-700/85 rounded-xl p-2 bg-white dark:bg-zinc-800 text-xs">
                            <div className="grid grid-cols-6 gap-1">
                              {(odontogramMode === 'adult' 
                                ? [...adultTeeth[0], ...adultTeeth[1]].sort() 
                                : [...pediatricTeeth[0], ...pediatricTeeth[1]].sort()
                              ).filter(tId => isUpperArch(tId) === isUpperArch(selectedTooth))
                              .map(tId => {
                                if (tId === selectedTooth) return null;
                                const isLinked = (teethState[selectedTooth]?.linkedTeeth || []).includes(tId);
                                return (
                                  <button
                                    key={tId}
                                    type="button"
                                    onClick={() => toggleLinkTooth(tId)}
                                    className={`py-1 rounded-md text-[10px] font-bold transition-colors border ${isLinked ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm' : 'bg-zinc-50 dark:bg-zinc-850 hover:bg-zinc-100 dark:hover:bg-zinc-750 text-text-primary border-zinc-200 dark:border-zinc-700'}`}
                                  >
                                    {tId}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}

                      {teethState[selectedTooth]?.proteseType === 'total' && (
                        <div className="space-y-1 p-3 bg-indigo-50/70 dark:bg-indigo-950/20 text-indigo-700 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900/30 rounded-2xl text-[11px]">
                          <p className="font-bold font-sans">Prótese Total (Dentadura)</p>
                          <p className="opacity-90 font-sans leading-relaxed">No caso de dentadura, o maxilar inteiro (superior ou inferior) é substituído. O sistema conecta e sinaliza todos os dentes dessa arcada automaticamente.</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Select affected Tooth Faces if Caries or Restored is in statuses list */}
                  {(((teethState[selectedTooth]?.statuses || [teethState[selectedTooth]?.status]).includes('caries')) || 
                    ((teethState[selectedTooth]?.statuses || [teethState[selectedTooth]?.status]).includes('restored'))) && (
                    <AnatomicalFaceSelector
                      id={selectedTooth}
                      status={
                        (teethState[selectedTooth]?.statuses || []).includes('caries') 
                          ? 'caries' 
                          : 'restored'
                      }
                      faces={teethState[selectedTooth]?.faces || { V: false, M: false, D: false, O: false, P: false, L: false }}
                      onToggle={toggleFace}
                    />
                  )}

                  <div>
                    <label className="block text-sm font-semibold text-text-primary mb-2">Observações do Dente</label>
                    <textarea
                      value={teethState[selectedTooth]?.notes || ''}
                      onChange={(e) => updateToothNotes(e.target.value)}
                      placeholder="Descreva o estado, tratamentos realizados ou planejados para este dente..."
                      className="w-full bg-surface border border-zinc-200 dark:border-zinc-700 rounded-2xl p-4 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 resize-none h-40 transition-colors"
                    />
                  </div>
                  
                  {/* AI Analysis Section */}
                  <div className="flex flex-col gap-3 mt-2">
                    <div className="flex items-center justify-between px-2 py-1">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-100 dark:shadow-none">
                          <Sparkles className="w-4.5 h-4.5" />
                        </div>
                        <div>
                          <h4 className="font-bold text-sm text-text-primary tracking-tight">Análise Inteligente</h4>
                          <p className="text-[10px] text-text-secondary font-medium uppercase tracking-wider">Powered by Gemma 4 E2B (Local)</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {aiAnalysis && !isAnalyzing && (
                          <button
                            onClick={copyAnalysisToNotes}
                            className="flex items-center gap-2 px-3.5 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition-colors active:scale-95 shadow-sm"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                            <span>Aplicar</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="bg-surface-raised rounded-2xl border border-border-subtle overflow-hidden">
                      <div className="p-5">
                        {isAnalyzing ? (
                          <div className="flex flex-col items-center justify-center py-8 text-center space-y-3">
                            <Loader2 className="w-8 h-8 animate-spin text-accent" strokeWidth={1.5} />
                            <div className="space-y-1">
                              <p className="text-xs font-semibold text-text-primary">Processando</p>
                              <p className="text-xs text-text-secondary">Analisando padrões clínicos</p>
                            </div>
                          </div>
                        ) : aiAnalysis ? (
                          <div className="prose dark:prose-invert prose-sm max-w-none prose-p:leading-relaxed prose-p:text-zinc-600 dark:prose-p:text-zinc-400 prose-strong:text-indigo-600 dark:prose-strong:text-indigo-400 prose-headings:text-text-primary prose-headings:font-bold">
                            <Markdown>{aiAnalysis}</Markdown>
                          </div>
                        ) : files.length > 0 ? (
                          <div className="flex flex-col items-center justify-center py-8 text-center space-y-5">
                            <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                              <BrainCircuit className="w-8 h-8" />
                            </div>
                            <div className="space-y-4">
                              <div className="space-y-1">
                                <p className="text-sm font-bold text-text-primary">Pronto para Analisar</p>
                                <p className="text-[10px] text-text-secondary font-medium uppercase tracking-wider">Imagens detectadas no prontuário</p>
                              </div>
                              <button
                                onClick={() => selectedTooth && analyzeTooth(selectedTooth)}
                                className="flex items-center gap-2 px-6 py-3 bg-indigo-600 text-white rounded-2xl text-xs font-semibold uppercase tracking-normal hover:bg-indigo-700 transition-colors shadow-md shadow-indigo-100 dark:shadow-none active:scale-95"
                              >
                                <Sparkles className="w-4 h-4" />
                                Iniciar Análise
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center py-8 text-center space-y-3 opacity-60">
                            <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-400">
                              <ImageIcon className="w-6 h-6" />
                            </div>
                            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-normal">Sem imagens para análise</p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                
                <div className="mt-6 pt-6 border-t border-zinc-100 dark:border-zinc-800">
                  <div className="flex items-start gap-3 p-3 bg-amber-50 dark:bg-amber-500/5 rounded-2xl border border-amber-100 dark:border-amber-500/10">
                    <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <p className="text-xs text-amber-800 dark:text-amber-400 leading-relaxed">
                      Lembre-se de salvar as alterações para atualizar o prontuário permanente do paciente.
                    </p>
                  </div>
                </div>
              </motion.div>
            ) : (
              <div className="bg-surface rounded-3xl border-2 border-dashed border-zinc-200 dark:border-zinc-800 p-12 h-full flex flex-col items-center justify-center text-center">
                <div className="w-16 h-16 bg-surface rounded-2xl shadow-sm flex items-center justify-center mb-4">
                  <Info className="w-8 h-8 text-zinc-400" />
                </div>
                <h4 className="text-lg font-semibold text-text-primary mb-2">Selecione um Dente</h4>
                <p className="text-sm text-text-secondary max-w-[200px]">
                  Clique em qualquer dente no odontograma para visualizar detalhes ou editar o status.
                </p>
                <div className="mt-8 flex items-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                  <span>Aguardando seleção</span>
                  <motion.div
                    animate={{ x: [0, 5, 0] }}
                    transition={{ repeat: Infinity, duration: 1.5 }}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </motion.div>
                </div>
              </div>
            )}
          </AnimatePresence>
        </div>
      </div>

    </div>
  );
};
