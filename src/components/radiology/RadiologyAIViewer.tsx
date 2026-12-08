import React, { useState, useEffect, useRef } from 'react';
import {
  ALL_DENTAL_ELEMENTS,
  INITIAL_RADIOLOGY_EXAMS,
  RadiographicExam,
  RadiographicFinding,
  SuggestedTreatment,
} from '../../data/radiologyMockData';
import { RadiographyCanvasStage } from './RadiographyCanvasStage';
import {
  analyzeVisualExamWithAI,
  askAboutVisualExam,
  type ExamAnalysisProgress,
  getFindingVisualStyle,
  inspectToothWithZoomAI,
  refineExamContoursWithMasksAI,
  updateFindingOverlayFromBox2d,
} from '../../services/visualDiagnosticService';
import {
  analyzeStlBuffer,
  compressImageForAI,
  parseDicomToJpeg,
} from '../../utils/aiFileUtils';
import { collection, query, getDocs, doc, getDoc, updateDoc, where } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { usePrint } from '../../context/PrintContext';
import { ClinicalReportPrint } from '../print/templates/ClinicalReportPrint';
import {
  CheckCircle2,
  AlertCircle,
  FileText,
  X,
  Scan,
  Send,
  Loader2,
  User,
  Download,
  Printer,
  Sparkles,
  AlertTriangle,
  Plus,
  Check,
  Stethoscope,
  MessageSquare,
  Pencil,
  RefreshCw,
  ShieldCheck,
  ZoomIn,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useBreakpoint } from '../../hooks/useBreakpoint';

interface RadiologyAIViewerProps {
  exams?: RadiographicExam[];
  onExamsChange?: React.Dispatch<React.SetStateAction<RadiographicExam[]>>;
  selectedExamId?: string | null;
  onSelectExamId?: (id: string | null) => void;
  initialPatientId?: string | null;
  selectedModel?: string;
  onOpenReportModal?: (content: string, modeLabel: string) => void;
  onNavigateToPatient?: (patientId: string) => void;
  mobileTab?: 'canvas' | 'inspector';
  onMobileTabChange?: (tab: 'canvas' | 'inspector') => void;
  isInspectorOpen?: boolean;
  onToggleInspector?: () => void;
}

export const RadiologyAIViewer: React.FC<RadiologyAIViewerProps> = ({
  exams: controlledExams,
  onExamsChange,
  selectedExamId: controlledSelectedExamId,
  onSelectExamId,
  initialPatientId,
  selectedModel,
  onOpenReportModal,
  mobileTab: controlledMobileTab,
  onMobileTabChange,
  isInspectorOpen: controlledInspectorOpen,
  onToggleInspector,
}) => {
  const [internalExams, setInternalExams] = useState<RadiographicExam[]>(INITIAL_RADIOLOGY_EXAMS);
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(
    INITIAL_RADIOLOGY_EXAMS[0]?.id || null
  );

  const exams = controlledExams ?? internalExams;
  const setExams = onExamsChange ?? setInternalExams;
  const selectedExamId =
    controlledSelectedExamId !== undefined ? controlledSelectedExamId : internalSelectedId;
  const setSelectedExamId = onSelectExamId ?? setInternalSelectedId;

  const activeExam = exams.find((e) => e.id === selectedExamId) || exams[0] || null;

  const [selectedFinding, setSelectedFinding] = useState<RadiographicFinding | null>(
    activeExam?.findings?.[0] || null
  );
  const [selectedTooth, setSelectedTooth] = useState<number | null>(
    activeExam?.findings?.[0]?.toothNumber || null
  );
  const [isUploading, setIsUploading] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<ExamAnalysisProgress | null>(null);
  const [isBackgroundRefining, setIsBackgroundRefining] = useState(false);
  const [zoomingTargetId, setZoomingTargetId] = useState<string | null>(null);
  const [isRefiningContours, setIsRefiningContours] = useState(false);
  const analysisAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);
  const [addedTreatments, setAddedTreatments] = useState<Record<string, boolean>>({});
  const [addingTreatmentId, setAddingTreatmentId] = useState<string | null>(null);
  const [qaInput, setQaInput] = useState('');
  const [isAskingQa, setIsAskingQa] = useState(false);
  const [editingFindingId, setEditingFindingId] = useState<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      analysisAbortRef.current?.abort();
    };
  }, []);

  const [toastMessage, setToastMessage] = useState<{
    text: string;
    type: 'success' | 'info' | 'error';
  } | null>(null);
  const { isDesktop } = useBreakpoint();
  const { printDocument } = usePrint();
  const [internalMobileTab, setInternalMobileTab] = useState<'canvas' | 'inspector'>('canvas');
  const mobileTab = controlledMobileTab ?? internalMobileTab;
  const setMobileTab = onMobileTabChange ?? setInternalMobileTab;
  const [internalInspectorOpen] = useState(true);
  const isInspectorOpen = controlledInspectorOpen ?? internalInspectorOpen;
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const qaEndRef = useRef<HTMLDivElement>(null);

  const [patients, setPatients] = useState<{ id: string; name: string }[]>([
    { id: '', name: 'Sem paciente vinculado' },
  ]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>(initialPatientId || '');

  useEffect(() => {
    setEditingFindingId(null);
    if (activeExam) {
      setSelectedFinding(activeExam.findings?.[0] || null);
      setSelectedTooth(activeExam.findings?.[0]?.toothNumber || null);
    } else {
      setSelectedFinding(null);
      setSelectedTooth(null);
    }
  }, [activeExam?.id]);

  useEffect(() => {
    const fetchPatients = async () => {
      try {
        if (!auth.currentUser) return;
        const q = query(
          collection(db, 'patients'),
          where('dentistId', '==', auth.currentUser.uid)
        );
        const snap = await getDocs(q);
        if (!snap.empty) {
          const list = snap.docs
            .map((d) => ({
              id: d.id,
              name: `${d.data().name || 'Sem nome'}${d.data().cpf ? ` (${d.data().cpf})` : ''}`,
            }))
            .sort((a, b) => a.name.localeCompare(b.name));
          setPatients([{ id: '', name: 'Sem paciente vinculado' }, ...list]);
        }
      } catch (err) {
        console.warn('Could not load patients for Diagnóstico Visual:', err);
      }
    };
    fetchPatients();
  }, []);

  const showToast = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => {
      setToastMessage((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const handleSelectExam = (exam: RadiographicExam) => {
    setSelectedExamId(exam.id);
    if (exam.findings && exam.findings.length > 0) {
      setSelectedFinding(exam.findings[0]);
      setSelectedTooth(exam.findings[0].toothNumber || null);
    } else {
      setSelectedFinding(null);
      setSelectedTooth(null);
    }
  };

  const handleSelectFinding = (finding: RadiographicFinding) => {
    setSelectedFinding(finding);
    if (finding.toothNumber) {
      setSelectedTooth(finding.toothNumber);
    }
  };

  const handleSelectTooth = (toothNumber: number) => {
    setSelectedTooth(toothNumber);
    const findingForTooth = activeExam?.findings?.find((f) => f.toothNumber === toothNumber);
    if (findingForTooth) {
      setSelectedFinding(findingForTooth);
    }
  };

  const handleCancelAnalysis = () => {
    if (analysisAbortRef.current) {
      analysisAbortRef.current.abort();
      analysisAbortRef.current = null;
    }
    setIsUploading(false);
    setAnalysisProgress(null);
    setIsBackgroundRefining(false);
  };

  const attachBackgroundRefinement = (
    examId: string,
    bgPromise: Promise<RadiographicExam | null> | undefined,
    signal: AbortSignal
  ) => {
    if (!bgPromise) return;
    setIsBackgroundRefining(true);
    void bgPromise
      .then((refinedExam) => {
        if (!refinedExam || !isMountedRef.current || signal.aborted) return;
        const normalizedRefined = { ...refinedExam, id: examId };
        setExams((prev) =>
          prev.map((e) => (e.id === examId ? { ...normalizedRefined, qaHistory: e.qaHistory || [] } : e))
        );
        setSelectedFinding((prevSel) =>
          prevSel
            ? normalizedRefined.findings.find((f) => f.toothNumber === prevSel.toothNumber) ||
              normalizedRefined.findings[0] ||
              null
            : null
        );
        showToast('Verificação em zoom concluída!', 'success');
      })
      .finally(() => {
        if (isMountedRef.current) {
          setIsBackgroundRefining(false);
        }
      });
  };

  const handleUploadNewFile = async (file: File) => {
    analysisAbortRef.current?.abort();
    const controller = new AbortController();
    analysisAbortRef.current = controller;

    setIsUploading(true);
    setAnalysisProgress({
      stage: 'preprocessing',
      label: 'Preparando arquivo de exame...',
      stepIndex: 1,
      totalSteps: 3,
    });

    try {
      const lower = file.name.toLowerCase();
      const patientName =
        patients.find((p) => p.id === selectedPatientId)?.name || 'Sem paciente vinculado';

      let fileType: 'image' | 'dcm' | 'stl' = 'image';
      let dataUrl = '';
      let base64 = '';
      let stlSummary: string | undefined;

      if (lower.endsWith('.stl')) {
        fileType = 'stl';
        const stlRes = analyzeStlBuffer(await file.arrayBuffer(), file.name);
        base64 = stlRes.base64;
        stlSummary = stlRes.metadataSummary;
      } else if (lower.endsWith('.dcm')) {
        fileType = 'dcm';
        const jpeg = await parseDicomToJpeg(await file.arrayBuffer());
        dataUrl = jpeg.dataUrl;
        base64 = jpeg.base64;
      } else {
        const compressed = await compressImageForAI(file, 2048, 0.9);
        dataUrl = compressed.dataUrl;
        base64 = compressed.base64;
      }

      if (controller.signal.aborted) {
        showToast('Análise cancelada.', 'info');
        return;
      }

      let newExam: RadiographicExam;
      let fromCache = false;
      let backgroundRefinement: Promise<RadiographicExam | null> | undefined;
      try {
        const res = await analyzeVisualExamWithAI({
          fileType,
          dataUrl,
          base64,
          fileName: file.name,
          stlSummary,
          patientId: selectedPatientId,
          patientName,
          model: selectedModel,
          signal: controller.signal,
          onProgress: (prog) => {
            if (isMountedRef.current && !controller.signal.aborted) {
              setAnalysisProgress(prog);
            }
          },
        });
        newExam = res.exam;
        fromCache = Boolean(res.fromCache);
        backgroundRefinement = res.backgroundRefinement;
      } catch (aiErr: any) {
        if (aiErr?.name === 'AbortError' || controller.signal.aborted) {
          showToast('Análise cancelada.', 'info');
          return;
        }
        newExam = {
          id: `exam-${Date.now()}`,
          patientId: selectedPatientId,
          patientName,
          date: new Date().toLocaleDateString('pt-BR'),
          title: file.name.replace(/\.[^/.]+$/, '') || 'Exame Visual',
          modality: fileType === 'stl' ? 'escaneamento' : fileType === 'dcm' ? 'tomografia' : 'panoramica',
          modalityLabel:
            fileType === 'stl'
              ? 'Escaneamento 3D (STL)'
              : fileType === 'dcm'
                ? 'Tomografia / DICOM'
                : 'Imagem Clínica',
          imageUrl: dataUrl,
          imageBase64: fileType === 'stl' ? undefined : base64,
          isStl: fileType === 'stl',
          stlBase64: fileType === 'stl' ? base64 : undefined,
          stlSummary,
          isAiAnalyzed: false,
          aiError: aiErr?.message || 'Falha ao consultar a IA para este exame.',
          findingsCount: 0,
          criticalAlertsCount: 0,
          findings: [],
          clinicalSummary:
            'Não foi possível concluir a análise automática. Clique em "Reanalisar com IA" para tentar novamente.',
          qaHistory: [],
        };
      }

      setExams((prev) => [newExam, ...prev]);
      setSelectedExamId(newExam.id);
      if (newExam.findings.length > 0) {
        setSelectedFinding(newExam.findings[0]);
        setSelectedTooth(newExam.findings[0].toothNumber || null);
      } else {
        setSelectedFinding(null);
        setSelectedTooth(null);
      }

      if (newExam.isAiAnalyzed) {
        showToast(
          fromCache
            ? `${newExam.modalityLabel} carregado do cache local!`
            : `${newExam.modalityLabel} analisado com sucesso!`,
          'success'
        );
        attachBackgroundRefinement(newExam.id, backgroundRefinement, controller.signal);
      } else {
        showToast(newExam.aiError || 'Exame carregado, mas a análise IA falhou.', 'error');
      }

      if (!isDesktop) setMobileTab('canvas');
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        showToast('Análise cancelada.', 'info');
        return;
      }
      console.error('Erro no upload visual:', err);
      showToast(err?.message || 'Não foi possível processar o arquivo.', 'error');
    } finally {
      if (analysisAbortRef.current === controller) {
        analysisAbortRef.current = null;
      }
      setIsUploading(false);
      setAnalysisProgress(null);
    }
  };

  const handleRetryAnalysis = async (exam: RadiographicExam, overrideModel?: string) => {
    const base64 =
      exam.stlBase64 ||
      exam.imageBase64 ||
      (exam.imageUrl?.startsWith('data:image/') ? exam.imageUrl.split(',')[1] : '');
    if (!base64) return;

    analysisAbortRef.current?.abort();
    const controller = new AbortController();
    analysisAbortRef.current = controller;

    const targetModel = overrideModel || selectedModel;
    setIsUploading(true);
    setAnalysisProgress({
      stage: 'preprocessing',
      label:
        overrideModel === 'gemini-3.1-pro-preview' || overrideModel === 'gemini-2.5-pro'
          ? 'Reanalisando com Gemini Pro...'
          : 'Reanalisando exame com IA...',
      stepIndex: 1,
      totalSteps: 3,
    });
    try {
      const { exam: analyzed, backgroundRefinement } = await analyzeVisualExamWithAI({
        fileType: exam.isStl ? 'stl' : 'image',
        dataUrl: exam.imageUrl,
        base64,
        fileName: exam.title,
        stlSummary: exam.stlSummary,
        patientId: exam.patientId,
        patientName: exam.patientName,
        model: targetModel,
        bypassCache: true,
        signal: controller.signal,
        onProgress: (prog) => {
          if (isMountedRef.current && !controller.signal.aborted) {
            setAnalysisProgress(prog);
          }
        },
      });

      const updated: RadiographicExam = {
        ...analyzed,
        id: exam.id,
        qaHistory: exam.qaHistory || [],
      };
      setExams((prev) => prev.map((e) => (e.id === exam.id ? updated : e)));
      if (updated.findings.length > 0) {
        setSelectedFinding(updated.findings[0]);
        setSelectedTooth(updated.findings[0].toothNumber || null);
      } else {
        setSelectedFinding(null);
        setSelectedTooth(null);
      }
      showToast('Análise concluída!', 'success');
      attachBackgroundRefinement(exam.id, backgroundRefinement, controller.signal);
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        showToast('Reanálise cancelada.', 'info');
        return;
      }
      const msg = err?.message || 'Falha na reanálise.';
      setExams((prev) => prev.map((e) => (e.id === exam.id ? { ...e, aiError: msg } : e)));
      showToast(msg, 'error');
    } finally {
      if (analysisAbortRef.current === controller) {
        analysisAbortRef.current = null;
      }
      setIsUploading(false);
      setAnalysisProgress(null);
    }
  };

  const handleInspectToothZoom = async (
    finding?: RadiographicFinding | null,
    toothNum?: number | null
  ) => {
    if (!activeExam || activeExam.isStl) return;
    const targetKey = finding?.id || (toothNum ? `tooth-${toothNum}` : 'zoom');
    setZoomingTargetId(targetKey);
    try {
      const { exam: updatedExam, finding: nextFinding, summary } = await inspectToothWithZoomAI({
        exam: activeExam,
        findingId: finding?.id,
        toothNumber: toothNum ?? finding?.toothNumber,
        model: selectedModel,
      });
      setExams((prev) => prev.map((e) => (e.id === activeExam.id ? updatedExam : e)));
      if (nextFinding) {
        setSelectedFinding(nextFinding);
        if (nextFinding.toothNumber) setSelectedTooth(nextFinding.toothNumber);
      }
      showToast(summary, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Não foi possível executar o Zoom IA neste dente.', 'error');
    } finally {
      setZoomingTargetId(null);
    }
  };

  const handleRefineContours = async () => {
    if (!activeExam || activeExam.isStl || isRefiningContours || isUploading) return;
    setIsRefiningContours(true);
    showToast('Segmentando contornos anatômicos...', 'info');
    try {
      const { exam: updatedExam, masksCount } = await refineExamContoursWithMasksAI({
        exam: activeExam,
      });
      setExams((prev) => prev.map((e) => (e.id === activeExam.id ? updatedExam : e)));
      if (selectedFinding) {
        const refreshed = updatedExam.findings.find((f) => f.id === selectedFinding.id);
        if (refreshed) setSelectedFinding(refreshed);
      }
      showToast(
        masksCount > 0
          ? `Contornos refinados em ${masksCount} dentes!`
          : 'Análise de contornos concluída.',
        masksCount > 0 ? 'success' : 'info'
      );
    } catch (err: any) {
      showToast(err?.message || 'Não foi possível refinar os contornos.', 'error');
    } finally {
      setIsRefiningContours(false);
    }
  };

  const handleUpdateFindingBox = (
    findingId: string,
    newBox2d: [number, number, number, number]
  ) => {
    if (!activeExam) return;
    const examId = activeExam.id;
    let updatedSelected: RadiographicFinding | null = null;

    setExams((prev) =>
      prev.map((ex) => {
        if (ex.id !== examId) return ex;
        const nextFindings = ex.findings.map((f) => {
          if (f.id !== findingId) return f;
          const next = updateFindingOverlayFromBox2d(f, newBox2d);
          updatedSelected = next;
          return next;
        });
        return { ...ex, findings: nextFindings };
      })
    );

    if (updatedSelected && selectedFinding?.id === findingId) {
      setSelectedFinding(updatedSelected);
    }
  };

  const handleUpdateFindingMeta = (
    findingId: string,
    patch: { toothNumber?: number; type?: RadiographicFinding['type'] }
  ) => {
    if (!activeExam) return;
    const examId = activeExam.id;
    let updatedSelected: RadiographicFinding | null = null;

    setExams((prev) =>
      prev.map((ex) => {
        if (ex.id !== examId) return ex;
        const nextFindings = ex.findings.map((f) => {
          if (f.id !== findingId) return f;
          const nextTooth = patch.toothNumber !== undefined ? patch.toothNumber : f.toothNumber;
          const nextType = patch.type ?? f.type;
          const style = getFindingVisualStyle(nextType, f.severity);
          const next: RadiographicFinding = {
            ...f,
            toothNumber: nextTooth,
            structureName: nextTooth ? `Dente ${nextTooth}` : f.structureName,
            type: nextType,
            overlay: {
              ...f.overlay,
              strokeColor: style.strokeColor,
              fillColor: style.fillColor,
            },
            suggestedTreatments: f.suggestedTreatments.map((t) => ({
              ...t,
              tooth: nextTooth,
            })),
          };
          updatedSelected = next;
          return next;
        });

        // Keep detectedTeeth status in sync when edited
        const nextDetectedTeeth = (ex.detectedTeeth || []).map((dt) => {
          const matching = nextFindings.find((f) => f.toothNumber === dt.toothNumber);
          return matching ? { ...dt, status: matching.type } : { ...dt, status: 'healthy' as const };
        });

        return {
          ...ex,
          findings: nextFindings,
          detectedTeeth: nextDetectedTeeth,
        };
      })
    );

    if (updatedSelected && selectedFinding?.id === findingId) {
      setSelectedFinding(updatedSelected);
      if (patch.toothNumber) {
        setSelectedTooth(patch.toothNumber);
      }
    }
  };

  const handleAskExamQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeExam || !qaInput.trim() || isAskingQa) return;

    const question = qaInput.trim();
    setQaInput('');
    setIsAskingQa(true);

    const examId = activeExam.id;
    setExams((prev) =>
      prev.map((ex) =>
        ex.id === examId
          ? { ...ex, qaHistory: [...(ex.qaHistory || []), { role: 'user', text: question }] }
          : ex
      )
    );

    setTimeout(() => qaEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);

    try {
      const answer = await askAboutVisualExam(activeExam, question, selectedModel);
      setExams((prev) =>
        prev.map((ex) =>
          ex.id === examId
            ? { ...ex, qaHistory: [...(ex.qaHistory || []), { role: 'model', text: answer }] }
            : ex
        )
      );
      setTimeout(() => qaEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err: any) {
      showToast(err?.message || 'Erro ao responder pergunta sobre o exame.', 'error');
    } finally {
      setIsAskingQa(false);
    }
  };

  const handleAddToTreatmentPlan = async (treatment: SuggestedTreatment) => {
    if (!selectedPatientId) {
      showToast('Selecione um paciente no topo do painel para salvar no prontuário.', 'info');
      return;
    }

    setAddingTreatmentId(treatment.id);
    try {
      const patientRef = doc(db, 'patients', selectedPatientId);
      const patientSnap = await getDoc(patientRef);
      if (patientSnap.exists()) {
        const patientData = patientSnap.data();
        let proposals: any[] = [];
        if (patientData.treatmentProposals) {
          try {
            proposals = JSON.parse(patientData.treatmentProposals);
          } catch {
            proposals = [];
          }
        }

        const newProc = {
          id: `proc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: treatment.title,
          tooth: treatment.tooth ? String(treatment.tooth) : undefined,
          quantity: 1,
          unitPrice: treatment.estimatedValue || 0,
          totalPrice: treatment.estimatedValue || 0,
          status: 'não_realizado' as const,
          paymentStatus: 'pendente' as const,
        };

        const aiProposal = proposals.find(
          (p: any) =>
            p.category === 'Diagnóstico Visual' ||
            p.category === 'Radiologia IA' ||
            p.title?.includes('Diagnóstico Visual')
        );

        if (aiProposal) {
          aiProposal.procedures = [...(aiProposal.procedures || []), newProc];
          aiProposal.totalValue = (aiProposal.totalValue || 0) + newProc.totalPrice;
        } else {
          proposals.unshift({
            id: `prop_${Date.now()}`,
            title: 'Plano Sugerido por Diagnóstico Visual',
            category: 'Diagnóstico Visual',
            procedures: [newProc],
            totalValue: newProc.totalPrice,
            status: 'proposed',
            createdAt: new Date().toISOString(),
          });
        }

        await updateDoc(patientRef, {
          treatmentProposals: JSON.stringify(proposals),
          updatedAt: new Date().toISOString(),
        });

        setAddedTreatments((prev) => ({ ...prev, [treatment.id]: true }));
        showToast(`"${treatment.title}" adicionado ao prontuário do paciente!`, 'success');
      }
    } catch (err) {
      console.error('Erro ao adicionar procedimento ao plano:', err);
      showToast('Erro ao salvar no plano de tratamento.', 'error');
    } finally {
      setAddingTreatmentId(null);
    }
  };

  const handleExportExam = () => {
    if (!activeExam || activeExam.isStl || !activeExam.imageUrl) return;
    const link = document.createElement('a');
    link.href = activeExam.imageUrl;
    link.download = `diagnostico_${activeExam.id}.jpg`;
    link.click();
    showToast('Download da imagem iniciado.', 'info');
  };

  const handleGenerateReport = () => {
    if (!activeExam) return;
    const findingsText = activeExam.findings
      .map(
        (f) =>
          `- **${f.structureName}** (${f.label}): ${f.locationDesc}${
            f.anatomicalProximityAlert ? ` — *Alerta: ${f.anatomicalProximityAlert}*` : ''
          }`
      )
      .join('\n');

    const reportText =
      `### ${activeExam.title} (${activeExam.modalityLabel})\n\n` +
      `${activeExam.clinicalSummary}\n\n` +
      (findingsText ? `#### Achados Mapeados\n${findingsText}` : '');

    if (onOpenReportModal) {
      onOpenReportModal(reportText, activeExam.modalityLabel);
    } else {
      const selectedPat = patients.find((p) => p.id === selectedPatientId);
      printDocument({
        orientation: 'portrait',
        documentTitle: `Laudo Radiográfico - ${selectedPat?.name || 'Paciente'}`,
        content: (
          <ClinicalReportPrint
            patientName={selectedPat?.name || 'Paciente em Avaliação'}
            modality={activeExam.modalityLabel}
            reportContent={reportText}
            imageUrl={!activeExam.isStl ? activeExam.imageUrl : undefined}
          />
        ),
      });
    }
  };

  const inspectorPanel = (
    <div className="w-full lg:w-[380px] xl:w-[420px] bg-white dark:bg-zinc-900 border-l border-zinc-200 dark:border-zinc-800 flex flex-col h-full shrink-0 overflow-hidden">
      {/* Unified Inspector Header */}
      <div className="p-3.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/40 space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-indigo-500 shrink-0" />
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {activeExam ? activeExam.modalityLabel : 'Parecer Diagnóstico IA'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeExam && (
              <>
                {!activeExam.isStl && (
                  <>
                    <button
                      type="button"
                      onClick={handleRefineContours}
                      disabled={isUploading || isRefiningContours}
                      className="px-2 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                      title="Gerar contornos anatômicos pixel-a-pixel dos dentes"
                    >
                      <Scan className={`w-3 h-3 ${isRefiningContours ? 'animate-pulse text-indigo-500' : ''}`} />
                      <span>{isRefiningContours ? 'Refinando...' : 'Contornos'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRetryAnalysis(activeExam, 'gemini-3.1-pro-preview')}
                      disabled={isUploading}
                      className="px-2 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                      title="Reanalisar com Gemini 3.1 Pro (máxima precisão)"
                    >
                      <RefreshCw className={`w-3 h-3 ${isUploading ? 'animate-spin' : ''}`} />
                      <span>Pro</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportExam}
                      className="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                      title="Baixar imagem"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleGenerateReport}
                  className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                  title="Gerar Laudo PDF"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Laudo PDF</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Compact Patient Selector */}
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs">
          <User className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <select
            value={selectedPatientId}
            onChange={(e) => setSelectedPatientId(e.target.value)}
            className="bg-transparent text-zinc-800 dark:text-zinc-200 w-full focus:outline-none text-xs font-medium truncate cursor-pointer"
          >
            {patients.map((p) => (
              <option key={p.id} value={p.id} className="bg-white dark:bg-zinc-900">
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Scrollable Clinical Findings + Summary + Contextual Q&A */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 hide-scrollbar">
        {!activeExam ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10 text-zinc-400 dark:text-zinc-500">
            <Scan className="w-8 h-8 mb-3 opacity-40 text-indigo-500" />
            <p className="text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-1">
              Nenhum exame carregado
            </p>
            <p className="text-xs leading-relaxed">
              Envie uma radiografia, foto clínica ou escaneamento .STL ao lado para ver a classificação automática, achados e conversar sobre o caso.
            </p>
          </div>
        ) : (
          <>
            {/* Technical Summary */}
            <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  Síntese do Exame
                </span>
                <div className="flex items-center gap-1.5">
                  {activeExam.modelUsed && (
                    <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                      {activeExam.modelUsed === 'tier:pro' || activeExam.modelUsed.includes('pro')
                        ? 'Pro'
                        : activeExam.modelUsed === 'tier:lite' || activeExam.modelUsed.includes('lite')
                          ? 'Lite'
                          : activeExam.modelUsed === 'tier:balanced'
                            ? 'Flash'
                            : activeExam.modelUsed.includes('3.5')
                              ? '3.5 Flash'
                              : 'Flash'}
                    </span>
                  )}
                  {isBackgroundRefining && (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                      Refinando zoom
                    </span>
                  )}
                  {activeExam.wasRefined && (
                    <span
                      className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5"
                      title="Set-of-Mark FDI, alinhamento anatômico DP e verificação em zoom"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      Geometria validada
                    </span>
                  )}
                  {activeExam.detectedTeeth && activeExam.detectedTeeth.length > 0 && (
                    <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
                      {activeExam.detectedTeeth.length} dentes
                    </span>
                  )}
                  <span className="text-[10px] font-mono tabular-nums text-zinc-400">{activeExam.date}</span>
                </div>
              </div>
              <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                {activeExam.clinicalSummary}
              </p>
              {activeExam.stlSummary && (
                <p className="text-[11px] font-mono tabular-nums text-zinc-500 pt-1 border-t border-zinc-200/70 dark:border-zinc-800">
                  {activeExam.stlSummary}
                </p>
              )}
            </div>

            {/* Quick Zoom IA action for a selected healthy tooth without mapped findings */}
            {!activeExam.isStl &&
              selectedTooth &&
              !activeExam.findings.some((f) => f.toothNumber === selectedTooth) &&
              activeExam.detectedTeeth?.some((dt) => dt.toothNumber === selectedTooth) && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60">
                  <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                    Dente {selectedTooth} sem achados mapeados
                  </span>
                  <button
                    type="button"
                    onClick={() => handleInspectToothZoom(null, selectedTooth)}
                    disabled={zoomingTargetId === `tooth-${selectedTooth}` || isUploading}
                    className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {zoomingTargetId === `tooth-${selectedTooth}` ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <ZoomIn className="w-3 h-3" />
                    )}
                    <span>Zoom IA no #{selectedTooth}</span>
                  </button>
                </div>
              )}

            {/* Findings List */}
            {activeExam.findings.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Achados Mapeados ({activeExam.findings.length})
                  </span>
                  <span className="text-[10px] text-zinc-400">Clique para focar</span>
                </div>

                <div className="space-y-2">
                  {activeExam.findings.map((finding) => {
                    const isSel = selectedFinding?.id === finding.id;
                    const isEditingThis = editingFindingId === finding.id;
                    const visualStyle = getFindingVisualStyle(finding.type, finding.severity);
                    return (
                      <div
                        key={finding.id}
                        onClick={() => handleSelectFinding(finding)}
                        className={`p-3 rounded-2xl border transition-colors cursor-pointer space-y-2 ${
                          isSel
                            ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-400 dark:border-indigo-600 shadow-xs'
                            : 'bg-white dark:bg-zinc-950/40 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                {finding.structureName}
                              </span>
                              <span
                                className={`text-[9px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded-full ${visualStyle.badgeClass}`}
                              >
                                {visualStyle.labelPt}
                              </span>
                            </div>
                            <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 leading-snug mt-0.5">
                              {finding.label}
                            </h4>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {!activeExam.isStl && (finding.box2d || finding.toothNumber) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSelectFinding(finding);
                                  handleInspectToothZoom(finding, finding.toothNumber);
                                }}
                                disabled={zoomingTargetId === finding.id || isUploading}
                                className="px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                                title="Inspecionar este dente em alta ampliação com Zoom IA"
                              >
                                {zoomingTargetId === finding.id ? (
                                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                ) : (
                                  <ZoomIn className="w-2.5 h-2.5" />
                                )}
                                <span className="hidden sm:inline">Zoom IA</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectFinding(finding);
                                setEditingFindingId(isEditingThis ? null : finding.id);
                              }}
                              className={`p-1 rounded-md transition-colors cursor-pointer ${
                                isEditingThis
                                  ? 'bg-indigo-600 text-white'
                                  : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                              }`}
                              title="Editar dente FDI e categoria"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <span
                              className={`text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-full shrink-0 ${visualStyle.badgeClass}`}
                            >
                              {Math.round(finding.probability)}%
                            </span>
                          </div>
                        </div>

                        {isEditingThis && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="p-2 rounded-xl bg-white dark:bg-zinc-900 border border-indigo-300 dark:border-indigo-700 grid grid-cols-2 gap-2 text-[11px]"
                          >
                            <div>
                              <label className="block text-[9px] font-bold uppercase text-zinc-400 mb-0.5">
                                Dente FDI
                              </label>
                              <select
                                value={finding.toothNumber ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value ? Number(e.target.value) : undefined;
                                  handleUpdateFindingMeta(finding.id, { toothNumber: val });
                                }}
                                className="w-full px-2 py-1 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 font-mono tabular-nums"
                              >
                                <option value="">Estrutura</option>
                                {ALL_DENTAL_ELEMENTS.map((num) => (
                                  <option key={num} value={num}>
                                    Dente {num}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[9px] font-bold uppercase text-zinc-400 mb-0.5">
                                Categoria
                              </label>
                              <select
                                value={finding.type}
                                onChange={(e) =>
                                  handleUpdateFindingMeta(finding.id, {
                                    type: e.target.value as RadiographicFinding['type'],
                                  })
                                }
                                className="w-full px-2 py-1 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
                              >
                                <option value="caries">Cárie</option>
                                <option value="endodontic">Endodontia</option>
                                <option value="periapical">Periapical</option>
                                <option value="impacted">Incluso</option>
                                <option value="restoration">Restauração</option>
                                <option value="bone_loss">Perda Óssea</option>
                                <option value="missing">Ausente</option>
                                <option value="anatomical">Anatômico</option>
                                <option value="healthy">Hígido</option>
                              </select>
                            </div>
                          </div>
                        )}

                        {finding.locationDesc && (
                          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                            {finding.locationDesc}
                          </p>
                        )}

                        {finding.anatomicalProximityAlert && (
                          <div className="flex items-start gap-1.5 p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-[11px] text-amber-800 dark:text-amber-200">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                            <span>{finding.anatomicalProximityAlert}</span>
                          </div>
                        )}

                        {isSel && finding.suggestedTreatments.length > 0 && (
                          <div className="pt-2 border-t border-zinc-200/70 dark:border-zinc-800 space-y-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1">
                              <Stethoscope className="w-3 h-3 text-emerald-500" />
                              Condutas Sugeridas
                            </span>
                            {finding.suggestedTreatments.map((treat) => {
                              const isAdded = Boolean(addedTreatments[treat.id]);
                              const isAdding = addingTreatmentId === treat.id;
                              return (
                                <div
                                  key={treat.id}
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs"
                                >
                                  <div className="min-w-0">
                                    <p className="font-bold text-zinc-800 dark:text-zinc-200 truncate">
                                      {treat.title}
                                    </p>
                                    {treat.estimatedValue > 0 && (
                                      <p className="text-[10px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                                        {new Intl.NumberFormat('pt-BR', {
                                          style: 'currency',
                                          currency: 'BRL',
                                        }).format(treat.estimatedValue)}
                                      </p>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleAddToTreatmentPlan(treat)}
                                    disabled={isAdded || isAdding}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer ${
                                      isAdded
                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                        : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                    }`}
                                  >
                                    {isAdded ? (
                                      <>
                                        <Check className="w-3 h-3" /> Salvo
                                      </>
                                    ) : isAdding ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <>
                                        <Plus className="w-3 h-3" /> Prontuário
                                      </>
                                    )}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Contextual Exam Q&A Thread */}
            {(activeExam.qaHistory?.length || 0) > 0 && (
              <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                  <MessageSquare className="w-3 h-3 text-indigo-500" />
                  Discussão sobre o Exame
                </span>
                {activeExam.qaHistory!.map((msg, i) => (
                  <div
                    key={i}
                    className={
                      msg.role === 'user'
                        ? 'ml-6 p-2.5 px-3.5 rounded-2xl rounded-tr-sm bg-zinc-100 dark:bg-zinc-800 text-xs font-medium text-zinc-900 dark:text-zinc-100'
                        : 'text-xs text-zinc-800 dark:text-zinc-200 markdown-body'
                    }
                  >
                    {msg.role === 'user' ? (
                      msg.text
                    ) : (
                      <Markdown remarkPlugins={[remarkGfm]}>{msg.text}</Markdown>
                    )}
                  </div>
                ))}
                {isAskingQa && (
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                    <span>Analisando sua pergunta sobre o exame...</span>
                  </div>
                )}
                <div ref={qaEndRef} />
              </div>
            )}
          </>
        )}
      </div>

      {/* Contextual Question Input */}
      {activeExam && (
        <form
          onSubmit={handleAskExamQuestion}
          className="p-3 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shrink-0"
        >
          <div className="flex items-center gap-2 bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-full px-3.5 py-1.5 focus-within:ring-2 focus-within:ring-indigo-500/20 focus-within:border-indigo-500">
            <input
              type="text"
              value={qaInput}
              onChange={(e) => setQaInput(e.target.value)}
              placeholder="Pergunte algo sobre este exame..."
              disabled={isAskingQa}
              className="flex-1 bg-transparent text-xs text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none py-1"
            />
            <button
              type="submit"
              disabled={isAskingQa || !qaInput.trim()}
              className="w-7 h-7 rounded-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-35 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              aria-label="Enviar pergunta sobre o exame"
            >
              {isAskingQa ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );

  return (
    <div className="flex-1 flex flex-col lg:flex-row h-full min-w-0 bg-zinc-100 dark:bg-zinc-950 overflow-hidden relative">
      {/* Hidden Upload Input */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*,.dcm,.stl"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleUploadNewFile(f);
        }}
      />

      {/* Toast Feedback */}
      {toastMessage && (
        <div
          className={`fixed bottom-[calc(max(0.75rem,env(safe-area-inset-bottom,0px))+134px)] md:bottom-20 lg:bottom-16 right-4 lg:right-6 z-50 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border text-xs font-medium backdrop-blur-md animate-fade-in ${
            toastMessage.type === 'success'
              ? 'bg-emerald-50/95 dark:bg-emerald-950/95 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-500/40'
              : toastMessage.type === 'error'
                ? 'bg-rose-50/95 dark:bg-rose-950/95 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-500/40'
                : 'bg-white/95 dark:bg-zinc-900/95 text-indigo-800 dark:text-indigo-200 border-indigo-200 dark:border-indigo-500/40'
          }`}
        >
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="ml-2 text-zinc-400 hover:text-zinc-700 dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isDesktop ? (
        <>
          <RadiographyCanvasStage
            exams={exams}
            exam={activeExam}
            selectedFinding={selectedFinding}
            onSelectFinding={handleSelectFinding}
            selectedTooth={selectedTooth}
            onSelectTooth={handleSelectTooth}
            onSelectExam={handleSelectExam}
            onQuickUpload={() => uploadInputRef.current?.click()}
            onDropFile={handleUploadNewFile}
            onRetryAnalysis={handleRetryAnalysis}
            onUpdateFindingBox={handleUpdateFindingBox}
            isUploading={isUploading}
            analysisProgress={analysisProgress}
            isBackgroundRefining={isBackgroundRefining}
            onCancelAnalysis={handleCancelAnalysis}
          />
          <AnimatePresence initial={false}>
            {isInspectorOpen && (
              <motion.div
                key="visual-inspector-panel"
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 'auto', opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={{ type: 'spring', damping: 26, stiffness: 240 }}
                className="hidden lg:block h-full shrink-0 overflow-hidden"
              >
                {inspectorPanel}
              </motion.div>
            )}
          </AnimatePresence>
        </>
      ) : (
        <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden relative mobile-subdock-pad">
          <div className="flex-1 min-h-0 w-full overflow-hidden relative">
            {mobileTab === 'canvas' ? (
              <RadiographyCanvasStage
                exams={exams}
                exam={activeExam}
                selectedFinding={selectedFinding}
                onSelectFinding={handleSelectFinding}
                selectedTooth={selectedTooth}
                onSelectTooth={handleSelectTooth}
                onSelectExam={handleSelectExam}
                onQuickUpload={() => uploadInputRef.current?.click()}
                onDropFile={handleUploadNewFile}
                onRetryAnalysis={handleRetryAnalysis}
                onUpdateFindingBox={handleUpdateFindingBox}
                isUploading={isUploading}
                analysisProgress={analysisProgress}
                isBackgroundRefining={isBackgroundRefining}
                onCancelAnalysis={handleCancelAnalysis}
              />
            ) : (
              inspectorPanel
            )}
          </div>
        </div>
      )}
    </div>
  );
};
