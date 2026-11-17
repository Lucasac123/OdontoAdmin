import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  X, Printer, FileText, CheckSquare, Square, 
  ZoomIn, ZoomOut, Maximize2, Layers, Sliders, Check, Sparkles
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { collection, query, where, onSnapshot, orderBy } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { Patient, DocumentTemplate } from '../../types';
import { PatientPrintView } from './PatientPrintView';

export type CopiesMode = '1via_paciente' | '1via_farmacia' | '2vias_separadas' | '2vias_mesma_folha';

interface PatientPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  patient: Patient;
  preSelectedTab?: string;
  customDocument?: {
    title: string;
    content: string;
    type: string;
    numCopies?: number;
  };
}

export const PatientPrintModal: React.FC<PatientPrintModalProps> = ({ 
  isOpen, 
  onClose, 
  patient,
  preSelectedTab,
  customDocument
}) => {
  const [selectedSections, setSelectedSections] = useState<string[]>([]);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [selectedTemplates, setSelectedTemplates] = useState<string[]>([]);
  const [includeCustomDocument, setIncludeCustomDocument] = useState<boolean>(false);
  const [showDentistSignature, setShowDentistSignature] = useState(true);
  const [showPatientSignature, setShowPatientSignature] = useState(true);
  const [showClinicHeader, setShowClinicHeader] = useState(true);
  const [copiesMode, setCopiesMode] = useState<CopiesMode>('1via_paciente');
  const [zoomLevel, setZoomLevel] = useState<number>(85); // %
  const [isPrinting, setIsPrinting] = useState(false);
  const [evolutions, setEvolutions] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);

  useEffect(() => {
    if (isOpen) {
      if (preSelectedTab && !selectedSections.includes(preSelectedTab)) {
        setSelectedSections([preSelectedTab]);
      }
      if (customDocument) {
        setIncludeCustomDocument(true);
        if (customDocument.numCopies === 2) {
          setCopiesMode('2vias_mesma_folha');
        }
      }
    }
  }, [preSelectedTab, customDocument, isOpen]);

  useEffect(() => {
    if (!auth.currentUser || !isOpen) return;

    // Fetch document templates
    const qTemplates = query(
      collection(db, 'documentTemplates'),
      where('dentistId', '==', auth.currentUser.uid)
    );
    
    const unsubTemplates = onSnapshot(qTemplates, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as DocumentTemplate));
      data.sort((a, b) => a.title.localeCompare(b.title));
      setTemplates(data);
    });

    // Fetch evolutions for this patient
    const qEvolutions = query(
      collection(db, 'clinical_evolutions'),
      where('dentistId', '==', auth.currentUser.uid),
      where('patientId', '==', patient.id)
    );

    const unsubEvolutions = onSnapshot(qEvolutions, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
      data.sort((a, b) => {
        const timeA = a.executionDate ? new Date(a.executionDate).getTime() : (a.createdAt?.seconds ? a.createdAt.seconds * 1000 : 0);
        const timeB = b.executionDate ? new Date(b.executionDate).getTime() : (b.createdAt?.seconds ? b.createdAt.seconds * 1000 : 0);
        return timeB - timeA;
      });
      setEvolutions(data);
    });

    // Fetch payments
    const qPayments = query(
      collection(db, 'finances'),
      where('dentistId', '==', auth.currentUser.uid),
      where('patientId', '==', patient.id),
      where('type', '==', 'income')
    );

    const unsubPayments = onSnapshot(qPayments, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
      data.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setPayments(data);
    });

    return () => {
      unsubTemplates();
      unsubEvolutions();
      unsubPayments();
    };
  }, [isOpen, patient.id]);

  const handleToggleSection = (sectionId: string) => {
    setSelectedSections(prev => 
      prev.includes(sectionId) 
        ? prev.filter(id => id !== sectionId)
        : [...prev, sectionId]
    );
  };

  const handleToggleTemplate = (templateId: string) => {
    setSelectedTemplates(prev => 
      prev.includes(templateId) 
        ? prev.filter(id => id !== templateId)
        : [...prev, templateId]
    );
  };

  const handlePrint = () => {
    setIsPrinting(true);
    
    const wasDarkMode = document.documentElement.classList.contains('dark');
    if (wasDarkMode) {
      document.documentElement.classList.remove('dark');
    }
    
    document.body.classList.add('is-unified-printing');

    const isLandscape = copiesMode === '2vias_mesma_folha';

    const styleEl = document.createElement('style');
    styleEl.id = 'dynamic-print-page-style';
    
    if (isLandscape) {
      styleEl.innerHTML = `
        @page {
          size: A4 landscape !important;
          margin: 8mm 8mm 8mm 8mm !important;
        }
      `;
    } else {
      styleEl.innerHTML = `
        @page {
          size: A4 portrait !important;
          margin: 12mm 12mm 12mm 12mm !important;
        }
      `;
    }
    document.head.appendChild(styleEl);
    
    setTimeout(() => {
      window.print();
      
      document.body.classList.remove('is-unified-printing');
      const dynamicStyle = document.getElementById('dynamic-print-page-style');
      if (dynamicStyle) {
        dynamicStyle.remove();
      }
      if (wasDarkMode) {
        document.documentElement.classList.add('dark');
      }
      setIsPrinting(false);
      onClose();
    }, 450);
  };

  const baseSections = [
    { id: 'personal', label: 'Dados Pessoais & Cadastrais' },
    { id: 'anamnesis', label: 'Anamnese Médica Odontológica' },
    { id: 'odontogram', label: 'Odontograma Completo' },
    { id: 'periogram', label: 'Periograma Clínico' },
    { id: 'evolution', label: 'Evolução Clínica & Procedimentos' },
    { id: 'treatment', label: 'Plano de Tratamento / Orçamento' },
    { id: 'payments', label: 'Extrato Financeiro do Paciente' },
    { id: 'atestado', label: 'Atestado Odontológico Padrão' },
    { id: 'recomendacoes', label: 'Recomendações Pós-Operatórias' },
  ];

  return (
    <>
      <AnimatePresence>
        {isOpen && (
          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-2 sm:p-4 no-print backdrop-blur-sm"
          >
            <motion.div 
              initial={{ scale: 0.96, y: 15 }} 
              animate={{ scale: 1, y: 0 }} 
              exit={{ scale: 0.96, y: 15 }}
              className="bg-zinc-100 dark:bg-zinc-900 rounded-3xl w-full max-w-7xl h-[94vh] flex flex-col overflow-hidden shadow-2xl ring-1 ring-white/10"
            >
              {/* Top Navigation Bar */}
              <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap justify-between items-center bg-white dark:bg-zinc-900 shrink-0 gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                    <Printer className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
                      Central de Impressão & Visualização A4 Real
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Paciente: <strong>{patient.name}</strong> | Proporção exata de folha A4 (210 x 297 mm)
                    </p>
                  </div>
                </div>

                {/* Right controls: Zoom & Print */}
                <div className="flex items-center gap-3">
                  {/* Zoom controls */}
                  <div className="hidden sm:flex items-center bg-zinc-100 dark:bg-zinc-800 rounded-xl p-1 gap-1 text-xs">
                    <button
                      onClick={() => setZoomLevel(Math.max(50, zoomLevel - 10))}
                      className="p-1.5 hover:bg-white dark:hover:bg-zinc-700 rounded-lg text-zinc-600 dark:text-zinc-300"
                      title="Diminuir Zoom"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-2 font-mono font-medium text-text-primary">{zoomLevel}%</span>
                    <button
                      onClick={() => setZoomLevel(Math.min(120, zoomLevel + 10))}
                      className="p-1.5 hover:bg-white dark:hover:bg-zinc-700 rounded-lg text-zinc-600 dark:text-zinc-300"
                      title="Aumentar Zoom"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setZoomLevel(85)}
                      className="px-2 py-1 hover:bg-white dark:hover:bg-zinc-700 rounded-lg text-[11px] font-semibold text-indigo-600 dark:text-indigo-400"
                    >
                      Ajustar
                    </button>
                  </div>

                  <button 
                    onClick={handlePrint}
                    disabled={(selectedSections.length === 0 && selectedTemplates.length === 0 && !includeCustomDocument) || isPrinting}
                    className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-xl disabled:opacity-50 transition-colors text-sm font-bold shadow-md shadow-indigo-600/20"
                  >
                    <Printer className="w-4 h-4" />
                    <span>{isPrinting ? 'Preparando...' : 'Imprimir / Salvar PDF'}</span>
                  </button>

                  <button 
                    onClick={onClose} 
                    className="p-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              
              {/* Main Content Area: Sidebar + Real Sheet Canvas */}
              <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
                {/* Left Sidebar: Controls & Options */}
                <div className="w-full md:w-80 lg:w-96 bg-white dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 overflow-y-auto shrink-0 p-5 space-y-6">
                  {/* Seletor de Vias */}
                  <div className="space-y-2.5">
                    <label className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-indigo-600" /> Seletor de Vias
                    </label>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {[
                        { id: '1via_paciente', label: '1ª Via (Paciente)' },
                        { id: '1via_farmacia', label: '2ª Via (Farmácia/Arquivo)' },
                        { id: '2vias_separadas', label: '2 Vias (Páginas A4 Separadas)' },
                        { id: '2vias_mesma_folha', label: '2 Vias na Mesma Folha (A4 Dividida)' }
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          onClick={() => setCopiesMode(mode.id as CopiesMode)}
                          className={`p-2.5 rounded-xl border text-left transition-all ${
                            copiesMode === mode.id
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-600 text-indigo-700 dark:text-indigo-300 font-bold shadow-sm'
                              : 'bg-surface border-zinc-200 dark:border-zinc-800 text-text-secondary hover:text-text-primary'
                          }`}
                        >
                          <span className="block leading-tight">{mode.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Header & Signatures Settings */}
                  <div className="space-y-3 pt-3 border-t border-zinc-150 dark:border-zinc-800">
                    <label className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-indigo-600" /> Configuração do Papel
                    </label>
                    
                    <button
                      onClick={() => setShowClinicHeader(!showClinicHeader)}
                      className="flex items-center gap-2.5 w-full text-left p-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl transition-colors text-xs"
                    >
                      {showClinicHeader ? (
                        <CheckSquare className="w-4 h-4 text-indigo-600 flex-shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-zinc-400 flex-shrink-0" />
                      )}
                      <span className="font-medium text-text-primary">Exibir Timbrado da Clínica no Topo</span>
                    </button>

                    <button
                      onClick={() => setShowDentistSignature(!showDentistSignature)}
                      className="flex items-center gap-2.5 w-full text-left p-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl transition-colors text-xs"
                    >
                      {showDentistSignature ? (
                        <CheckSquare className="w-4 h-4 text-indigo-600 flex-shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-zinc-400 flex-shrink-0" />
                      )}
                      <span className="font-medium text-text-primary">Campo de Assinatura do Dentista</span>
                    </button>

                    <button
                      onClick={() => setShowPatientSignature(!showPatientSignature)}
                      className="flex items-center gap-2.5 w-full text-left p-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl transition-colors text-xs"
                    >
                      {showPatientSignature ? (
                        <CheckSquare className="w-4 h-4 text-indigo-600 flex-shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-zinc-400 flex-shrink-0" />
                      )}
                      <span className="font-medium text-text-primary">Campo de Assinatura do Paciente</span>
                    </button>
                  </div>

                  {/* Document Elements Selector */}
                  <div className="space-y-3 pt-3 border-t border-zinc-150 dark:border-zinc-800">
                    <label className="text-xs font-bold text-text-secondary uppercase tracking-wider block">
                      Seções Clínicas a Incluir:
                    </label>

                    {/* Active custom document from current tab */}
                    {customDocument && (
                      <button
                        onClick={() => setIncludeCustomDocument(!includeCustomDocument)}
                        className={`flex items-start gap-2.5 w-full text-left p-3 rounded-xl border transition-all ${
                          includeCustomDocument
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 shadow-sm'
                            : 'bg-zinc-50 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        <div className="mt-0.5">
                          {includeCustomDocument ? (
                            <CheckSquare className="w-4 h-4 text-indigo-600 flex-shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-zinc-400 flex-shrink-0" />
                          )}
                        </div>
                        <div>
                          <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200 block">
                            {customDocument.title}
                          </span>
                          <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold uppercase block">
                            Documento Atual da Aba
                          </span>
                        </div>
                      </button>
                    )}

                    <div className="space-y-1.5">
                      {baseSections.map((sec) => (
                        <button
                          key={sec.id}
                          onClick={() => handleToggleSection(sec.id)}
                          className="flex items-center gap-2.5 w-full text-left p-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl transition-colors text-xs"
                        >
                          {selectedSections.includes(sec.id) ? (
                            <CheckSquare className="w-4 h-4 text-indigo-600 flex-shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-zinc-400 flex-shrink-0" />
                          )}
                          <span className="font-medium text-text-primary">{sec.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right Preview Area: Real A4 Canvas */}
                <div className="flex-1 bg-zinc-300 dark:bg-zinc-950 overflow-y-auto p-4 sm:p-8 flex justify-center print-preview-container items-start">
                  {(selectedSections.length > 0 || selectedTemplates.length > 0 || includeCustomDocument) ? (
                    <div 
                      className="transition-transform duration-200 origin-top flex flex-col items-center gap-6"
                      style={{ transform: `scale(${zoomLevel / 100})` }}
                    >
                      <PatientPrintView 
                        patient={patient}
                        selectedSections={selectedSections}
                        selectedTemplates={templates.filter(t => selectedTemplates.includes(t.id))}
                        evolutions={evolutions}
                        payments={payments}
                        customDocument={includeCustomDocument ? customDocument : undefined}
                        showDentistSignature={showDentistSignature}
                        showPatientSignature={showPatientSignature}
                        showClinicHeader={showClinicHeader}
                        copiesMode={copiesMode}
                      />
                    </div>
                  ) : (
                    <div className="bg-white w-[210mm] h-[297mm] flex flex-col items-center justify-center text-zinc-400 p-20 text-center shadow-xl border border-zinc-200 rounded-sm">
                      <FileText className="w-16 h-16 mb-4 opacity-20" />
                      <p className="text-base font-bold text-zinc-700">Nenhum elemento selecionado</p>
                      <p className="text-xs text-zinc-500 mt-1">
                        Selecione ao menos uma seção ou o documento atual na barra lateral esquerda para pré-visualizar a folha A4.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Portal for native window.print() */}
      {isOpen && createPortal(
        <div className="unified-print-only">
          <PatientPrintView 
            patient={patient}
            selectedSections={selectedSections}
            selectedTemplates={templates.filter(t => selectedTemplates.includes(t.id))}
            evolutions={evolutions}
            payments={payments}
            customDocument={includeCustomDocument ? customDocument : undefined}
            showDentistSignature={showDentistSignature}
            showPatientSignature={showPatientSignature}
            showClinicHeader={showClinicHeader}
            copiesMode={copiesMode}
          />
        </div>,
        document.body
      )}
    </>
  );
};
