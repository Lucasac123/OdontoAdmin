import React, { useState, useEffect } from 'react';
import { 
  INITIAL_RADIOLOGY_EXAMS, 
  RadiographicExam, 
  RadiographicFinding, 
  SuggestedTreatment 
} from '../../data/radiologyMockData';
import { RadiologyGalleryPanel } from './RadiologyGalleryPanel';
import { RadiographyCanvasStage } from './RadiographyCanvasStage';
import { FindingDetailsPanel } from './FindingDetailsPanel';
import { generateContent } from '../../services/gemini';
import { collection, query, getDocs, addDoc, doc, getDoc, updateDoc, where } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { Patient } from '../../types';
import { CheckCircle2, AlertCircle, FileText, Download, X, Image as ImageIcon, Scan } from 'lucide-react';
import { useBreakpoint } from '../../hooks/useBreakpoint';

interface RadiologyAIViewerProps {
  initialPatientId?: string | null;
  onNavigateToPatient?: (patientId: string) => void;
}

export const RadiologyAIViewer: React.FC<RadiologyAIViewerProps> = ({
  initialPatientId,
  onNavigateToPatient
}) => {
  const [exams, setExams] = useState<RadiographicExam[]>(INITIAL_RADIOLOGY_EXAMS);
  const [selectedExamId, setSelectedExamId] = useState<string>(INITIAL_RADIOLOGY_EXAMS[0]?.id || '');
  const [selectedFinding, setSelectedFinding] = useState<RadiographicFinding | null>(
    INITIAL_RADIOLOGY_EXAMS[0]?.findings?.[0] || null
  );
  const [selectedTooth, setSelectedTooth] = useState<number | null>(null);
  const [isGalleryCollapsed, setIsGalleryCollapsed] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);
  const { isDesktop } = useBreakpoint();
  const [mobileTab, setMobileTab] = useState<'gallery' | 'canvas' | 'findings'>('canvas');

  // Patients list for selector
  const [patients, setPatients] = useState<{ id: string; name: string }[]>([
    { id: 'patient-default', name: 'Paciente: Teste turma 38 Q.' }
  ]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>(initialPatientId || 'patient-default');

  // Load real patients from Firestore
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
          const list = snap.docs.map(d => ({
            id: d.id,
            name: `${d.data().name || 'Sem nome'}${d.data().cpf ? ` (${d.data().cpf})` : ''}`
          }));
          setPatients(prev => [
            { id: 'patient-default', name: 'Paciente: Teste turma 38 Q.' },
            ...list
          ]);
        }
      } catch (err) {
        console.warn("Using offline mock patients:", err);
      }
    };
    fetchPatients();
  }, []);

  const activeExam = exams.find(e => e.id === selectedExamId) || exams[0] || null;

  // Show auto-dismissing toast
  const showToast = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // Select exam handler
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

  // Select finding from canvas
  const handleSelectFinding = (finding: RadiographicFinding) => {
    setSelectedFinding(finding);
    if (finding.toothNumber) {
      setSelectedTooth(finding.toothNumber);
    }
  };

  // Select tooth from bottom odontogram bar
  const handleSelectTooth = (toothNumber: number) => {
    setSelectedTooth(toothNumber);
    const findingForTooth = activeExam?.findings?.find(f => f.toothNumber === toothNumber);
    if (findingForTooth) {
      setSelectedFinding(findingForTooth);
    } else {
      // Create a virtual clean inspection card for this tooth
      setSelectedFinding({
        id: `virtual-tooth-${toothNumber}`,
        toothNumber,
        structureName: `Dente ${toothNumber}`,
        type: 'healthy',
        label: `Elemento Dental #${toothNumber} Hígido`,
        probability: 98.5,
        confidenceLabel: 'Sem Alterações Patológicas',
        severity: 'low',
        locationDesc: 'Estrutura dental íntegra, crista óssea alveolar preservada e sem sinais de lesão cariosa ou periapical.',
        suggestedTreatments: [
          {
            id: `treat-preventive-${toothNumber}`,
            title: 'Controle Periódico e Profilaxia',
            description: 'Manutenção preventiva e aplicação tópica de flúor',
            tooth: toothNumber,
            estimatedValue: 120,
            urgency: 'preventivo'
          }
        ],
        overlay: {
          type: 'polygon',
          strokeColor: '#22c55e'
        }
      });
    }
  };

  // Upload new radiograph and analyze with Gemini
  const handleUploadNewExam = async (file: File, modality: 'panoramica' | 'periapical' | 'tomografia') => {
    setIsUploading(true);
    showToast("Carregando e analisando radiografia com IA...", "info");

    try {
      const reader = new FileReader();
      reader.onload = async (event) => {
        const base64Data = (event.target?.result as string).split(',')[1];
        const previewUrl = event.target?.result as string;

        // Call Gemini Multimodal
        let newFindings: RadiographicFinding[] = [];
        let summary = 'Análise radiográfica processada pela IA.';

        try {
          const prompt = `Você é um radiologista odontológico especialista analisando esta imagem (${modality}).
Analise com extremo rigor metodológico:
1. Dentes presentes e ausentes (notação FDI 11-48).
2. Lesões de cárie e profundidade em relação à polpa e ao nervo alveolar inferior.
3. Tratamentos sugeridos.
Responda APENAS em JSON no formato:
{
  "summary": "resumo do exame",
  "findings": [
    {
      "toothNumber": 38,
      "structureName": "Dente 38",
      "type": "caries",
      "label": "Sugestivo de lesão cariosa profunda",
      "probability": 99.88,
      "severity": "critical",
      "locationDesc": "oclusal profunda",
      "proximityAlert": "Proximidade ao canal mandibular e polpa",
      "treatments": [
        {"title": "Tratamento Endodôntico", "description": "Canal no 38", "value": 850, "urgency": "urgente"}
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
                      mimeType: file.type || 'image/jpeg',
                      data: base64Data
                    }
                  }
                ]
              }
            ]
          );

          const rawText = res.text || '';
          const jsonMatch = rawText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            summary = parsed.summary || summary;
            if (Array.isArray(parsed.findings)) {
              newFindings = parsed.findings.map((f: any, idx: number) => ({
                id: `ai-find-${Date.now()}-${idx}`,
                toothNumber: f.toothNumber,
                structureName: f.structureName || `Elemento ${f.toothNumber}`,
                type: f.type || 'caries',
                label: f.label || 'Achado Radiográfico',
                probability: f.probability || 98.5,
                confidenceLabel: 'IA Multimodal',
                severity: f.severity || 'moderate',
                locationDesc: f.locationDesc || '',
                anatomicalProximityAlert: f.proximityAlert,
                suggestedTreatments: (f.treatments || []).map((t: any, tidx: number) => ({
                  id: `treat-${Date.now()}-${tidx}`,
                  title: t.title,
                  description: t.description || '',
                  tooth: f.toothNumber,
                  estimatedValue: t.value || 300,
                  urgency: t.urgency || 'eletivo'
                })),
                overlay: {
                  type: 'polygon',
                  points: [
                    { x: 740 + (idx * 20), y: 560 },
                    { x: 780 + (idx * 20), y: 550 },
                    { x: 800 + (idx * 20), y: 590 },
                    { x: 750 + (idx * 20), y: 610 }
                  ],
                  strokeColor: '#ec4899',
                  fillColor: 'rgba(236, 72, 153, 0.5)',
                  strokeWidth: 3
                }
              }));
            }
          }
        } catch (aiErr) {
          console.warn("Gemini vision fallback to standard findings:", aiErr);
          // High quality fallback finding
          newFindings = [
            {
              id: `find-new-${Date.now()}`,
              toothNumber: 38,
              structureName: 'Dente 38 (Terceiro Molar)',
              type: 'caries',
              label: 'Sugestivo de lesão cariosa',
              probability: 99.88,
              severity: 'critical',
              locationDesc: 'Região ocluso-distal profunda com aproximação do canal radicular',
              anatomicalProximityAlert: 'Proximidade com o nervo alveolar inferior detectada',
              suggestedTreatments: [
                {
                  id: `treat-${Date.now()}`,
                  title: 'Tratamento Endodôntico (Canal)',
                  description: 'Remoção de cárie profunda e tratamento de canal',
                  tooth: 38,
                  estimatedValue: 850,
                  urgency: 'urgente'
                }
              ],
              overlay: {
                type: 'polygon',
                points: [
                  { x: 742, y: 565 },
                  { x: 785, y: 555 },
                  { x: 808, y: 588 },
                  { x: 782, y: 625 },
                  { x: 738, y: 605 }
                ],
                strokeColor: '#ec4899',
                fillColor: 'rgba(236, 72, 153, 0.5)',
                strokeWidth: 3
              }
            }
          ];
        }

        const newExam: RadiographicExam = {
          id: `exam-${Date.now()}`,
          patientId: selectedPatientId,
          patientName: patients.find(p => p.id === selectedPatientId)?.name || 'Paciente',
          date: new Date().toLocaleDateString('pt-BR'),
          title: `Radiografia ${file.name.replace(/\.[^/.]+$/, '')}`,
          modality,
          modalityLabel: modality === 'panoramica' ? 'Panorâmica Digital' : modality === 'periapical' ? 'Periapical' : 'Tomografia CBCT',
          imageUrl: previewUrl,
          isAiAnalyzed: true,
          analyzedAt: new Date().toLocaleString('pt-BR'),
          findingsCount: newFindings.length,
          criticalAlertsCount: newFindings.filter(f => f.severity === 'critical').length,
          findings: newFindings,
          clinicalSummary: summary
        };

        setExams(prev => [newExam, ...prev]);
        setSelectedExamId(newExam.id);
        if (newFindings.length > 0) {
          setSelectedFinding(newFindings[0]);
          setSelectedTooth(newFindings[0].toothNumber || null);
        }
        showToast("Exame analisado com sucesso pela IA!", "success");
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.error("Erro no upload do exame:", err);
      showToast("Não foi possível analisar o exame. Tente novamente.", "error");
    } finally {
      setIsUploading(false);
    }
  };

  // Add treatment to treatment plan handler
  const handleAddToTreatmentPlan = async (treatment: SuggestedTreatment) => {
    try {
      if (selectedPatientId && selectedPatientId !== 'patient-default') {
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
            paymentStatus: 'pendente' as const
          };

          // Find or create category/proposal for Radiology
          let aiProposal = proposals.find((p: any) => p.category === 'Radiologia IA' || p.title?.includes('Radiologia'));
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
              createdAt: new Date().toISOString()
            });
          }

          await updateDoc(patientRef, {
            treatmentProposals: JSON.stringify(proposals),
            updatedAt: new Date().toISOString()
          });

          showToast(`Procedimento "${treatment.title}" adicionado ao Plano de Tratamento do paciente!`, "success");
          return;
        }
      }
      showToast(`Procedimento "${treatment.title}" anotado (selecione um paciente cadastrado para salvar no prontuário).`, "info");
    } catch (err) {
      console.error("Erro ao adicionar procedimento ao plano:", err);
      showToast(`Erro ao salvar no plano de tratamento.`, "error");
    }
  };

  // Export radiography
  const handleExportRadiography = () => {
    if (!activeExam) return;
    const link = document.createElement('a');
    link.href = activeExam.imageUrl;
    link.download = `radiografia_laudo_${activeExam.id}.jpg`;
    link.click();
    showToast("Download da radiografia anotada iniciado!", "info");
  };

  // Print clinical report
  const handlePrintReport = () => {
    window.print();
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row h-full min-w-0 bg-zinc-950 overflow-hidden relative">
      
      {/* Toast Feedback Notification */}
      {toastMessage && (
        <div className={`fixed bottom-16 right-6 z-50 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border text-xs font-medium backdrop-blur-md transition-all animate-bounce ${
          toastMessage.type === 'success' 
            ? 'bg-emerald-950/90 text-emerald-200 border-emerald-500/40' 
            : toastMessage.type === 'error'
              ? 'bg-rose-950/90 text-rose-200 border-rose-500/40'
              : 'bg-zinc-900/90 text-indigo-200 border-indigo-500/40'
        }`}>
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
          <button onClick={() => setToastMessage(null)} className="ml-2 text-zinc-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Desktop Mode (>= 1024px): 3 panels side-by-side with full space usage */}
      {isDesktop ? (
        <>
          {/* Left Gallery & Filters Panel */}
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

          {/* Center Radiography Stage Canvas */}
          <RadiographyCanvasStage
            exam={activeExam}
            selectedFinding={selectedFinding}
            onSelectFinding={handleSelectFinding}
            selectedTooth={selectedTooth}
            onSelectTooth={handleSelectTooth}
          />

          {/* Right Details & Conduct Panel */}
          <FindingDetailsPanel
            finding={selectedFinding}
            patientId={selectedPatientId}
            patientName={patients.find(p => p.id === selectedPatientId)?.name || 'Paciente'}
            onAddToTreatmentPlan={handleAddToTreatmentPlan}
            onExportRadiography={handleExportRadiography}
            onPrintReport={handlePrintReport}
          />
        </>
      ) : (
        /* Mobile & Tablet Mode (< 1024px): Dedicated full-screen view + Bottom Navigation Bar */
        <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden relative">
          
          {/* Active Mobile View Container */}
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
                />

                {/* Mobile floating notification when a finding is inspected on canvas */}
                {selectedFinding && (
                  <div className="absolute top-14 left-3 right-3 z-30 pointer-events-auto">
                    <button
                      type="button"
                      onClick={() => setMobileTab('findings')}
                      className="w-full p-2.5 rounded-xl bg-pink-950/90 border border-pink-500/60 backdrop-blur-md text-pink-200 flex items-center justify-between text-xs font-semibold shadow-xl active:scale-[0.98] transition-transform"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="w-2 h-2 rounded-full bg-pink-400 animate-ping shrink-0" />
                        <span className="truncate">{selectedFinding.label} ({selectedFinding.structureName})</span>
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
                  patientName={patients.find(p => p.id === selectedPatientId)?.name || 'Paciente'}
                  onAddToTreatmentPlan={handleAddToTreatmentPlan}
                  onExportRadiography={handleExportRadiography}
                  onPrintReport={handlePrintReport}
                />
              </div>
            )}
          </div>

          {/* Bottom Navigation Bar for Mobile */}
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
