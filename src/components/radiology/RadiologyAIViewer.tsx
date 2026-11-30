import React, { useState, useEffect, useRef } from 'react';
import {
  INITIAL_RADIOLOGY_EXAMS,
  RadiographicExam,
  RadiographicFinding,
  SuggestedTreatment,
} from '../../data/radiologyMockData';
import { RadiologyGalleryPanel } from './RadiologyGalleryPanel';
import { RadiographyCanvasStage } from './RadiographyCanvasStage';
import { FindingDetailsPanel } from './FindingDetailsPanel';
import { generateContent } from '../../services/gemini';
import { compressImageForAI, parseDicomToJpeg } from '../../utils/aiFileUtils';
import { collection, query, getDocs, doc, getDoc, updateDoc, where } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { CheckCircle2, AlertCircle, FileText, X, Image as ImageIcon, Scan } from 'lucide-react';
import { useBreakpoint } from '../../hooks/useBreakpoint';

interface RadiologyAIViewerProps {
  initialPatientId?: string | null;
  onNavigateToPatient?: (patientId: string) => void;
}

function box2dToPolygon(box2d: unknown): { x: number; y: number }[] | null {
  if (!Array.isArray(box2d) || box2d.length !== 4) return null;
  const [ymin, xmin, ymax, xmax] = box2d.map((n) => Number(n));
  if ([ymin, xmin, ymax, xmax].some((n) => Number.isNaN(n))) return null;
  const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
  const y1 = clamp(ymin);
  const x1 = clamp(xmin);
  const y2 = clamp(ymax);
  const x2 = clamp(xmax);
  if (x2 <= x1 || y2 <= y1) return null;
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
}

export const RadiologyAIViewer: React.FC<RadiologyAIViewerProps> = ({
  initialPatientId,
}) => {
  const [exams, setExams] = useState<RadiographicExam[]>(INITIAL_RADIOLOGY_EXAMS);
  const [selectedExamId, setSelectedExamId] = useState<string>(
    INITIAL_RADIOLOGY_EXAMS[0]?.id || ''
  );
  const [selectedFinding, setSelectedFinding] = useState<RadiographicFinding | null>(
    INITIAL_RADIOLOGY_EXAMS[0]?.findings?.[0] || null
  );
  const [selectedTooth, setSelectedTooth] = useState<number | null>(null);
  const [isGalleryCollapsed, setIsGalleryCollapsed] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [toastMessage, setToastMessage] = useState<{
    text: string;
    type: 'success' | 'info' | 'error';
  } | null>(null);
  const { isDesktop } = useBreakpoint();
  const [mobileTab, setMobileTab] = useState<'gallery' | 'canvas' | 'findings'>('canvas');
  const quickUploadInputRef = useRef<HTMLInputElement>(null);

  const [patients, setPatients] = useState<{ id: string; name: string }[]>([
    { id: '', name: 'Sem paciente vinculado' },
  ]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>(initialPatientId || '');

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
        console.warn('Could not load patients for RadiologyAIViewer:', err);
      }
    };
    fetchPatients();
  }, []);

  const activeExam = exams.find((e) => e.id === selectedExamId) || exams[0] || null;

  const showToast = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => {
      setToastMessage((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const handleSelectExam = (exam: RadiographicExam) => {
    setSelectedExamId(exam.id);
    if (exam?.findings && exam.findings.length > 0) {
      setSelectedFinding(exam.findings[0]);
      setSelectedTooth(exam.findings[0].toothNumber || null);
    } else {
      setSelectedFinding(null);
      setSelectedTooth(null);
    }
    if (!isDesktop) {
      setMobileTab('canvas');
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
    } else {
      setSelectedFinding({
        id: `virtual-tooth-${toothNumber}`,
        toothNumber,
        structureName: `Dente ${toothNumber}`,
        type: 'healthy',
        label: `Elemento Dental #${toothNumber}`,
        probability: 0,
        confidenceLabel: 'Sem Achados Registrados',
        severity: 'low',
        locationDesc:
          'Nenhuma alteração patológica apontada pela IA neste elemento. Realize inspeção visual direta no negatoscópio.',
        suggestedTreatments: [],
        overlay: {
          type: 'polygon',
          strokeColor: '#22c55e',
        },
      });
    }
  };

  const analyzeImageWithGemini = async (
    base64Data: string,
    modality: 'panoramica' | 'periapical' | 'tomografia'
  ): Promise<{ summary: string; findings: RadiographicFinding[] }> => {
    const prompt = `Você é um radiologista odontológico especialista analisando esta imagem (${modality}).
Analise com rigor metodológico:
1. Dentes presentes, ausentes, inclusos ou com alterações (notação FDI 11-48).
2. Lesões cariosas, rarefações periapicais, perda óssea alveolar e relações anatômicas.
3. Para cada achado localizado na imagem, forneça box_2d no formato [ymin, xmin, ymax, xmax] normalizado de 0 a 1000. Se não for possível delimitar exatamente, omita box_2d.
4. Sugira tratamentos objetivos.

Responda APENAS com JSON válido seguindo exatamente esta estrutura:
{
  "summary": "resumo clínico conciso do exame",
  "findings": [
    {
      "toothNumber": 38,
      "structureName": "Dente 38",
      "type": "caries",
      "label": "Sugestivo de lesão cariosa profunda",
      "probability": 92,
      "severity": "high",
      "locationDesc": "Descrição anatômica objetiva do achado",
      "proximityAlert": "Opcional: alerta se próximo ao canal mandibular, seio maxilar ou câmara pulpar",
      "box_2d": [520, 710, 620, 790],
      "treatments": [
        { "title": "Nome do tratamento", "description": "Conduta clínica", "value": 450, "urgency": "urgente" }
      ]
    }
  ]
}`;

    const res = await generateContent(
      'gemini-2.5-flash',
      [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: 'image/jpeg',
                data: base64Data,
              },
            },
          ],
        },
      ],
      { responseMimeType: 'application/json' }
    );

    const rawText = res.text || '';
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('A IA retornou uma resposta fora do formato JSON esperado.');
    }

    const parsed = JSON.parse(jsonMatch[0]);
    const summary = parsed.summary || 'Análise radiográfica concluída.';
    const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : [];

    const findings: RadiographicFinding[] = rawFindings.map((f: any, idx: number) => {
      const polygonPoints = box2dToPolygon(f.box_2d);
      const isCritical = f.severity === 'critical' || f.severity === 'high';
      const strokeColor = isCritical ? '#ec4899' : '#6366f1';
      const fillColor = isCritical ? 'rgba(236, 72, 153, 0.25)' : 'rgba(99, 102, 241, 0.2)';

      return {
        id: `ai-find-${Date.now()}-${idx}`,
        toothNumber: typeof f.toothNumber === 'number' ? f.toothNumber : undefined,
        structureName: f.structureName || (f.toothNumber ? `Dente ${f.toothNumber}` : `Achado ${idx + 1}`),
        type: f.type || 'caries',
        label: f.label || 'Achado Radiográfico',
        probability: Number(f.probability) || 85,
        confidenceLabel: 'IA Multimodal',
        severity: f.severity || 'moderate',
        locationDesc: f.locationDesc || '',
        anatomicalProximityAlert: f.proximityAlert || undefined,
        suggestedTreatments: Array.isArray(f.treatments)
          ? f.treatments.map((t: any, tidx: number) => ({
              id: `treat-${Date.now()}-${idx}-${tidx}`,
              title: t.title || 'Avaliação Clínica',
              description: t.description || '',
              tooth: typeof f.toothNumber === 'number' ? f.toothNumber : undefined,
              estimatedValue: Number(t.value) || 0,
              urgency: t.urgency || 'eletivo',
            }))
          : [],
        overlay: polygonPoints
          ? {
              type: 'polygon',
              points: polygonPoints,
              strokeColor,
              fillColor,
              strokeWidth: 3,
            }
          : {
              type: 'polygon',
              strokeColor,
            },
      };
    });

    return { summary, findings };
  };

  const handleUploadNewExam = async (
    file: File,
    modality: 'panoramica' | 'periapical' | 'tomografia'
  ) => {
    setIsUploading(true);
    showToast('Processando e analisando radiografia com IA...', 'info');

    try {
      const isDicom = file.name.toLowerCase().endsWith('.dcm');
      const compressed = isDicom
        ? await parseDicomToJpeg(await file.arrayBuffer())
        : await compressImageForAI(file, 1600, 0.85);

      let newFindings: RadiographicFinding[] = [];
      let summary = '';
      let aiError: string | null = null;
      let isAiAnalyzed = false;

      try {
        const analysis = await analyzeImageWithGemini(compressed.base64, modality);
        newFindings = analysis.findings;
        summary = analysis.summary;
        isAiAnalyzed = true;
      } catch (aiErr: any) {
        console.error('Radiology AI analysis error:', aiErr);
        aiError = aiErr?.message || 'Falha ao consultar a IA para esta radiografia.';
        summary = 'Não foi possível concluir a análise automática. Use "Reanalisar com IA" para tentar novamente.';
      }

      const newExam: RadiographicExam = {
        id: `exam-${Date.now()}`,
        patientId: selectedPatientId,
        patientName:
          patients.find((p) => p.id === selectedPatientId)?.name || 'Sem paciente vinculado',
        date: new Date().toLocaleDateString('pt-BR'),
        title: `Radiografia ${file.name.replace(/\.[^/.]+$/, '')}`,
        modality,
        modalityLabel:
          modality === 'panoramica'
            ? 'Panorâmica'
            : modality === 'periapical'
              ? 'Periapical'
              : 'Tomografia CBCT',
        imageUrl: compressed.dataUrl,
        imageBase64: compressed.base64,
        isAiAnalyzed,
        aiError,
        analyzedAt: isAiAnalyzed ? new Date().toLocaleString('pt-BR') : undefined,
        findingsCount: newFindings.length,
        criticalAlertsCount: newFindings.filter((f) => f.severity === 'critical').length,
        findings: newFindings,
        clinicalSummary: summary,
      };

      setExams((prev) => [newExam, ...prev]);
      setSelectedExamId(newExam.id);
      if (newFindings.length > 0) {
        setSelectedFinding(newFindings[0]);
        setSelectedTooth(newFindings[0].toothNumber || null);
      } else {
        setSelectedFinding(null);
        setSelectedTooth(null);
      }

      if (isAiAnalyzed) {
        showToast('Radiografia analisada com sucesso pela IA!', 'success');
      } else {
        showToast(aiError || 'Exame carregado, mas a análise IA falhou.', 'error');
      }

      if (!isDesktop) {
        setMobileTab('canvas');
      }
    } catch (err: any) {
      console.error('Erro ao processar arquivo radiográfico:', err);
      showToast(err?.message || 'Não foi possível abrir o arquivo de imagem.', 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleRetryAnalysis = async (exam: RadiographicExam) => {
    const base64 = exam.imageBase64 || exam.imageUrl.split(',')[1];
    if (!base64) return;

    setIsUploading(true);
    showToast('Reanalisando radiografia com IA...', 'info');
    try {
      const modality =
        exam.modality === 'periapical' || exam.modality === 'tomografia'
          ? exam.modality
          : 'panoramica';
      const analysis = await analyzeImageWithGemini(base64, modality);

      const updatedExam: RadiographicExam = {
        ...exam,
        isAiAnalyzed: true,
        aiError: null,
        analyzedAt: new Date().toLocaleString('pt-BR'),
        findings: analysis.findings,
        findingsCount: analysis.findings.length,
        criticalAlertsCount: analysis.findings.filter((f) => f.severity === 'critical').length,
        clinicalSummary: analysis.summary,
      };

      setExams((prev) => prev.map((e) => (e.id === exam.id ? updatedExam : e)));
      if (analysis.findings.length > 0) {
        setSelectedFinding(analysis.findings[0]);
        setSelectedTooth(analysis.findings[0].toothNumber || null);
      }
      showToast('Análise radiográfica concluída!', 'success');
    } catch (err: any) {
      const msg = err?.message || 'Falha na reanálise.';
      setExams((prev) => prev.map((e) => (e.id === exam.id ? { ...e, aiError: msg } : e)));
      showToast(msg, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleAddToTreatmentPlan = async (treatment: SuggestedTreatment) => {
    try {
      if (selectedPatientId) {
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
            (p: any) => p.category === 'Radiologia IA' || p.title?.includes('Radiologia')
          );
          if (aiProposal) {
            aiProposal.procedures = [...(aiProposal.procedures || []), newProc];
            aiProposal.totalValue = (aiProposal.totalValue || 0) + newProc.totalPrice;
          } else {
            proposals.unshift({
              id: `prop_${Date.now()}`,
              title: 'Plano Sugerido por Radiologia IA',
              category: 'Radiologia IA',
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

          showToast(
            `Procedimento "${treatment.title}" adicionado ao Plano de Tratamento!`,
            'success'
          );
          return;
        }
      }
      showToast('Selecione um paciente na galeria lateral para salvar no prontuário.', 'info');
    } catch (err) {
      console.error('Erro ao adicionar procedimento ao plano:', err);
      showToast('Erro ao salvar no plano de tratamento.', 'error');
    }
  };

  const handleExportRadiography = () => {
    if (!activeExam) return;
    const link = document.createElement('a');
    link.href = activeExam.imageUrl;
    link.download = `radiografia_${activeExam.id}.jpg`;
    link.click();
    showToast('Download da radiografia iniciado.', 'info');
  };

  const handlePrintReport = () => {
    window.print();
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row h-full min-w-0 bg-zinc-950 overflow-hidden relative">
      {/* Hidden input for Quick Upload CTA in empty canvas */}
      <input
        ref={quickUploadInputRef}
        type="file"
        accept="image/*,.dcm"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleUploadNewExam(f, 'panoramica');
        }}
      />

      {/* Clean Toast Feedback */}
      {toastMessage && (
        <div
          className={`fixed bottom-16 right-6 z-50 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border text-xs font-medium backdrop-blur-md animate-fade-in ${
            toastMessage.type === 'success'
              ? 'bg-emerald-950/95 text-emerald-200 border-emerald-500/40'
              : toastMessage.type === 'error'
                ? 'bg-rose-950/95 text-rose-200 border-rose-500/40'
                : 'bg-zinc-900/95 text-indigo-200 border-indigo-500/40'
          }`}
        >
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="ml-2 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {isDesktop ? (
        <>
          <RadiologyGalleryPanel
            exams={exams}
            selectedExamId={selectedExamId}
            onSelectExam={handleSelectExam}
            onUploadNewExam={handleUploadNewExam}
            isUploading={isUploading}
            patientsList={patients}
            selectedPatientId={selectedPatientId}
            onSelectPatient={setSelectedPatientId}
            isCollapsed={isGalleryCollapsed}
            onToggleCollapse={() => setIsGalleryCollapsed(!isGalleryCollapsed)}
          />

          <RadiographyCanvasStage
            exam={activeExam}
            selectedFinding={selectedFinding}
            onSelectFinding={handleSelectFinding}
            selectedTooth={selectedTooth}
            onSelectTooth={handleSelectTooth}
            onQuickUpload={() => quickUploadInputRef.current?.click()}
            onRetryAnalysis={handleRetryAnalysis}
            isUploading={isUploading}
          />

          <FindingDetailsPanel
            finding={selectedFinding}
            patientId={selectedPatientId}
            patientName={
              patients.find((p) => p.id === selectedPatientId)?.name || 'Sem paciente vinculado'
            }
            onAddToTreatmentPlan={handleAddToTreatmentPlan}
            onExportRadiography={handleExportRadiography}
            onPrintReport={handlePrintReport}
          />
        </>
      ) : (
        <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden relative">
          <div className="flex-1 min-h-0 w-full overflow-hidden relative">
            {mobileTab === 'gallery' && (
              <div className="w-full h-full overflow-y-auto">
                <RadiologyGalleryPanel
                  exams={exams}
                  selectedExamId={selectedExamId}
                  onSelectExam={handleSelectExam}
                  onUploadNewExam={handleUploadNewExam}
                  isUploading={isUploading}
                  patientsList={patients}
                  selectedPatientId={selectedPatientId}
                  onSelectPatient={setSelectedPatientId}
                  isCollapsed={false}
                />
              </div>
            )}

            {mobileTab === 'canvas' && (
              <div className="w-full h-full relative overflow-hidden flex flex-col">
                <RadiographyCanvasStage
                  exam={activeExam}
                  selectedFinding={selectedFinding}
                  onSelectFinding={handleSelectFinding}
                  selectedTooth={selectedTooth}
                  onSelectTooth={handleSelectTooth}
                  onQuickUpload={() => quickUploadInputRef.current?.click()}
                  onRetryAnalysis={handleRetryAnalysis}
                  isUploading={isUploading}
                />

                {selectedFinding && (
                  <div className="absolute top-14 left-3 right-3 z-30 pointer-events-auto">
                    <button
                      type="button"
                      onClick={() => setMobileTab('findings')}
                      className="w-full p-2.5 rounded-xl bg-pink-950/90 border border-pink-500/60 backdrop-blur-md text-pink-200 flex items-center justify-between text-xs font-semibold shadow-xl"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="w-2 h-2 rounded-full bg-pink-400 shrink-0" />
                        <span className="truncate">
                          {selectedFinding.label} ({selectedFinding.structureName})
                        </span>
                      </div>
                      <span className="text-[11px] font-bold text-pink-300 underline shrink-0 ml-2">
                        Ver Laudo →
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {mobileTab === 'findings' && (
              <div className="w-full h-full overflow-y-auto">
                <FindingDetailsPanel
                  finding={selectedFinding}
                  patientId={selectedPatientId}
                  patientName={
                    patients.find((p) => p.id === selectedPatientId)?.name ||
                    'Sem paciente vinculado'
                  }
                  onAddToTreatmentPlan={handleAddToTreatmentPlan}
                  onExportRadiography={handleExportRadiography}
                  onPrintReport={handlePrintReport}
                />
              </div>
            )}
          </div>

          <div className="h-14 bg-zinc-900 border-t border-zinc-800 grid grid-cols-3 shrink-0 z-40 select-none">
            <button
              type="button"
              onClick={() => setMobileTab('gallery')}
              className={`flex flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-all relative cursor-pointer ${
                mobileTab === 'gallery'
                  ? 'text-pink-400 bg-zinc-800/60 font-bold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <div className="relative">
                <ImageIcon className="w-4 h-4" />
                <span className="absolute -top-1 -right-2 text-[9px] font-mono px-1 rounded-full bg-zinc-700 text-zinc-300">
                  {exams.length}
                </span>
              </div>
              <span className="text-[11px]">Galeria</span>
              {mobileTab === 'gallery' && (
                <div className="absolute top-0 left-0 right-0 h-0.5 bg-pink-500" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileTab('canvas')}
              className={`flex flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-all relative cursor-pointer ${
                mobileTab === 'canvas'
                  ? 'text-pink-400 bg-zinc-800/60 font-bold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Scan className="w-4 h-4 text-pink-500" />
              <span className="text-[11px]">Negatoscópio</span>
              {mobileTab === 'canvas' && (
                <div className="absolute top-0 left-0 right-0 h-0.5 bg-pink-500" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileTab('findings')}
              className={`flex flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-all relative cursor-pointer ${
                mobileTab === 'findings'
                  ? 'text-pink-400 bg-zinc-800/60 font-bold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <div className="relative">
                <FileText className="w-4 h-4" />
                {activeExam?.findings && activeExam.findings.length > 0 && (
                  <span className="absolute -top-1 -right-2 text-[9px] font-mono px-1 rounded-full bg-pink-600 text-white">
                    {activeExam.findings.length}
                  </span>
                )}
              </div>
              <span className="text-[11px]">Laudo IA</span>
              {mobileTab === 'findings' && (
                <div className="absolute top-0 left-0 right-0 h-0.5 bg-pink-500" />
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
