import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Printer,
  FileText,
  CheckSquare,
  Square,
  ZoomIn,
  ZoomOut,
  Layers,
  Sliders,
  AlertTriangle,
  Stethoscope,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { Patient, DocumentTemplate } from '../../types';
import {
  PatientPrintView,
  CopiesMode,
  PrescriptionCategory,
} from './PatientPrintView';
import { StructuredAtestadoFields } from '../print/templates/CertificatePrint';
import { usePrint } from '../../context/PrintContext';
import { formatDateBR, parseSafeDate } from '../../utils/printUtils';

export type { CopiesMode };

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

const VALID_SECTIONS = new Set([
  'personal',
  'anamnesis',
  'odontogram',
  'periogram',
  'evolution',
  'treatment',
  'payments',
  'atestado',
  'comparecimento',
  'recomendacoes',
]);

export const PatientPrintModal: React.FC<PatientPrintModalProps> = ({
  isOpen,
  onClose,
  patient,
  preSelectedTab,
  customDocument,
}) => {
  const { printDocument, isPrinting } = usePrint();
  const [selectedSections, setSelectedSections] = useState<string[]>([]);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [selectedTemplates, setSelectedTemplates] = useState<string[]>([]);
  const [includeCustomDocument, setIncludeCustomDocument] = useState<boolean>(false);
  const [showDentistSignature, setShowDentistSignature] = useState(true);
  const [showPatientSignature, setShowPatientSignature] = useState(true);
  const [showClinicHeader, setShowClinicHeader] = useState(true);
  const [showLogo, setShowLogo] = useState(true);
  const [copiesMode, setCopiesMode] = useState<CopiesMode>('1via_paciente');
  const [prescriptionCategory, setPrescriptionCategory] =
    useState<PrescriptionCategory>('auto');
  const [selectedProposalId, setSelectedProposalId] = useState<string>('');
  const [selectedPeriogramId, setSelectedPeriogramId] = useState<string>('');
  const [atestadoFields, setAtestadoFields] = useState<StructuredAtestadoFields>({
    date: new Date().toISOString().split('T')[0],
    startTime: '',
    endTime: '',
    restDays: '',
    purpose: 'trabalho',
    cid: '',
    authorizeCid: false,
  });
  const [zoomLevel, setZoomLevel] = useState<number>(80);
  const [evolutions, setEvolutions] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);

  const proposalsList = useMemo(() => {
    if (!patient.treatmentProposals) return [];
    try {
      return JSON.parse(patient.treatmentProposals) as any[];
    } catch {
      return [];
    }
  }, [patient.treatmentProposals]);

  const periogramsList = useMemo(() => {
    if (patient.periograms) {
      try {
        return JSON.parse(patient.periograms) as any[];
      } catch {
        return [];
      }
    }
    return [];
  }, [patient.periograms]);

  // Reset state cleanly whenever modal opens or patient changes
  useEffect(() => {
    if (!isOpen) return;

    if (customDocument) {
      setSelectedSections([]);
      setSelectedTemplates([]);
      setIncludeCustomDocument(true);
      setCopiesMode(customDocument.numCopies === 2 ? '2vias_mesma_folha' : '1via_paciente');
    } else {
      setIncludeCustomDocument(false);
      setCopiesMode('1via_paciente');
      if (preSelectedTab && VALID_SECTIONS.has(preSelectedTab)) {
        setSelectedSections([preSelectedTab]);
      } else {
        setSelectedSections(['personal']);
      }
    }
    setPrescriptionCategory('auto');

    const defaultProposal =
      proposalsList.find((p) => p.status === 'selected') || proposalsList[0];
    setSelectedProposalId(defaultProposal?.id || '');
    setSelectedPeriogramId(periogramsList[0]?.id || '');
  }, [isOpen, patient.id, preSelectedTab, customDocument, proposalsList, periogramsList]);

  useEffect(() => {
    if (!auth.currentUser || !isOpen) return;

    const qTemplates = query(
      collection(db, 'documentTemplates'),
      where('dentistId', '==', auth.currentUser.uid)
    );
    const unsubTemplates = onSnapshot(qTemplates, (snapshot) => {
      const data = snapshot.docs.map(
        (doc) => ({ id: doc.id, ...doc.data() } as DocumentTemplate)
      );
      data.sort((a, b) => a.title.localeCompare(b.title));
      setTemplates(data);
    });

    const qEvolutions = query(
      collection(db, 'clinical_evolutions'),
      where('dentistId', '==', auth.currentUser.uid),
      where('patientId', '==', patient.id)
    );
    const unsubEvolutions = onSnapshot(qEvolutions, (snapshot) => {
      const data = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as any));
      data.sort((a, b) => {
        const dA = parseSafeDate(a.executionDate || a.createdAt)?.getTime() || 0;
        const dB = parseSafeDate(b.executionDate || b.createdAt)?.getTime() || 0;
        return dB - dA;
      });
      setEvolutions(data);
    });

    const qPayments = query(
      collection(db, 'finances'),
      where('dentistId', '==', auth.currentUser.uid),
      where('patientId', '==', patient.id),
      where('type', '==', 'income')
    );
    const unsubPayments = onSnapshot(qPayments, (snapshot) => {
      const data = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as any));
      data.sort((a, b) => {
        const dA = parseSafeDate(a.date)?.getTime() || 0;
        const dB = parseSafeDate(b.date)?.getTime() || 0;
        return dB - dA;
      });
      setPayments(data);
    });

    return () => {
      unsubTemplates();
      unsubEvolutions();
      unsubPayments();
    };
  }, [isOpen, patient.id]);

  const handleToggleSection = (sectionId: string) => {
    setSelectedSections((prev) =>
      prev.includes(sectionId) ? prev.filter((id) => id !== sectionId) : [...prev, sectionId]
    );
  };

  const handleToggleTemplate = (templateId: string) => {
    setSelectedTemplates((prev) =>
      prev.includes(templateId)
        ? prev.filter((id) => id !== templateId)
        : [...prev, templateId]
    );
  };

  const selectedTemplateObjects = useMemo(
    () => templates.filter((t) => selectedTemplates.includes(t.id)),
    [templates, selectedTemplates]
  );

  const hasPrescriptionSelected =
    (includeCustomDocument && customDocument?.type === 'prescription') ||
    selectedTemplateObjects.some((t) => t.type === 'prescription');

  const hasTwoUpEligibleSelected =
    hasPrescriptionSelected ||
    selectedSections.includes('recomendacoes') ||
    (includeCustomDocument && customDocument?.type === 'postop') ||
    selectedTemplateObjects.some((t) => t.type === 'postop');

  const hasPeriogramSelected = selectedSections.includes('periogram');
  const hasPortraitSectionsSelected =
    selectedSections.some((s) => s !== 'periogram' && s !== 'recomendacoes') ||
    (includeCustomDocument &&
      customDocument?.type !== 'prescription' &&
      customDocument?.type !== 'postop') ||
    selectedTemplateObjects.some((t) => t.type !== 'prescription' && t.type !== 'postop');

  const effectiveOrientation: 'portrait' | 'landscape' =
    (copiesMode === '2vias_mesma_folha' && hasTwoUpEligibleSelected) ||
    (hasPeriogramSelected && !hasPortraitSectionsSelected)
      ? 'landscape'
      : 'portrait';

  const hasMixedOrientationWarning =
    (hasPeriogramSelected && hasPortraitSectionsSelected) ||
    (copiesMode === '2vias_mesma_folha' && hasTwoUpEligibleSelected && hasPortraitSectionsSelected);

  const hasSelection =
    selectedSections.length > 0 || selectedTemplates.length > 0 || includeCustomDocument;

  const handlePrint = async () => {
    if (!hasSelection) return;
    await printDocument({
      orientation: effectiveOrientation,
      marginMm: effectiveOrientation === 'landscape' ? 10 : 12,
      documentTitle: `${customDocument?.title || 'Prontuário'} - ${patient.name}`,
      content: (
        <PatientPrintView
          patient={patient}
          selectedSections={selectedSections}
          selectedTemplates={selectedTemplateObjects}
          evolutions={evolutions}
          payments={payments}
          customDocument={includeCustomDocument ? customDocument : undefined}
          showDentistSignature={showDentistSignature}
          showPatientSignature={showPatientSignature}
          showClinicHeader={showClinicHeader}
          showLogo={showLogo}
          copiesMode={copiesMode}
          prescriptionCategory={prescriptionCategory}
          selectedProposalId={selectedProposalId}
          selectedPeriogramId={selectedPeriogramId}
          atestadoFields={atestadoFields}
        />
      ),
      onAfterPrint: onClose,
    });
  };

  const baseSections = [
    { id: 'personal', label: 'Dados Pessoais & Cadastrais' },
    { id: 'anamnesis', label: 'Anamnese Médica Odontológica' },
    { id: 'odontogram', label: 'Odontograma Clínico Completo' },
    { id: 'periogram', label: 'Periograma Clínico (Paisagem)' },
    { id: 'evolution', label: 'Evolução Clínica & Procedimentos' },
    { id: 'treatment', label: 'Plano de Tratamento / Orçamento' },
    { id: 'payments', label: 'Extrato Financeiro do Paciente' },
    { id: 'atestado', label: 'Atestado Odontológico Padrão' },
    { id: 'comparecimento', label: 'Declaração de Comparecimento' },
    { id: 'recomendacoes', label: 'Recomendações Pós-Operatórias' },
  ];

  return (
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
                    Central de Impressão & Visualização A4
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Paciente: <strong>{patient.name}</strong> · Orientação atual:{' '}
                    <strong>
                      {effectiveOrientation === 'landscape' ? 'A4 Paisagem' : 'A4 Retrato'}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="hidden sm:flex items-center bg-zinc-100 dark:bg-zinc-800 rounded-xl p-1 gap-1 text-xs">
                  <button
                    onClick={() => setZoomLevel(Math.max(50, zoomLevel - 10))}
                    className="p-1.5 hover:bg-white dark:hover:bg-zinc-700 rounded-lg text-zinc-600 dark:text-zinc-300"
                    title="Diminuir Zoom"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 font-mono tabular-nums font-medium text-text-primary">
                    {zoomLevel}%
                  </span>
                  <button
                    onClick={() => setZoomLevel(Math.min(120, zoomLevel + 10))}
                    className="p-1.5 hover:bg-white dark:hover:bg-zinc-700 rounded-lg text-zinc-600 dark:text-zinc-300"
                    title="Aumentar Zoom"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setZoomLevel(80)}
                    className="px-2 py-1 hover:bg-white dark:hover:bg-zinc-700 rounded-lg text-[11px] font-semibold text-indigo-600 dark:text-indigo-400"
                  >
                    Ajustar
                  </button>
                </div>

                <button
                  onClick={handlePrint}
                  disabled={!hasSelection || isPrinting}
                  className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-xl disabled:opacity-50 transition-colors text-sm font-bold shadow-md shadow-indigo-600/20 cursor-pointer"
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

            {/* Sidebar + Canvas */}
            <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
              {/* Left Sidebar */}
              <div className="w-full md:w-80 lg:w-96 bg-white dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 overflow-y-auto shrink-0 p-5 space-y-5">
                {hasMixedOrientationWarning && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-[11px] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Você combinou documentos de <strong>Paisagem</strong> (Periograma ou 2 Vias
                      na Mesma Folha) com documentos em <strong>Retrato</strong>. Para melhor
                      diagramação, imprima-os separadamente.
                    </span>
                  </div>
                )}

                {/* Seletor de Vias (para Receitas / Recomendações) */}
                {hasTwoUpEligibleSelected && (
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-indigo-600" /> Seletor de Vias
                    </label>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {[
                        { id: '1via_paciente', label: '1ª Via (Paciente)' },
                        { id: '1via_farmacia', label: '2ª Via (Farmácia / Clínica)' },
                        { id: '2vias_separadas', label: '2 Vias (A4 Separadas)' },
                        { id: '2vias_mesma_folha', label: '2 Vias na Mesma Folha (A4 Paisagem)' },
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          onClick={() => setCopiesMode(mode.id as CopiesMode)}
                          className={`p-2 rounded-xl border text-left transition-colors text-[11px] ${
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
                )}

                {/* Modalidade da Receita (ANVISA) */}
                {hasPrescriptionSelected && (
                  <div className="space-y-2 pt-3 border-t border-zinc-150 dark:border-zinc-800">
                    <label className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                      <Stethoscope className="w-3.5 h-3.5 text-indigo-600" /> Tipo de Receituário
                      (ANVISA)
                    </label>
                    <select
                      value={prescriptionCategory}
                      onChange={(e) =>
                        setPrescriptionCategory(e.target.value as PrescriptionCategory)
                      }
                      className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-medium text-text-primary outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="auto">Automático (detecta antibiótico/controlado)</option>
                      <option value="simples">Receituário Simples</option>
                      <option value="antimicrobiano">
                        Antimicrobiano (RDC 471/2021 — 10 dias)
                      </option>
                      <option value="controle_especial">
                        Controle Especial (Portaria 344/98 — Comprador/Fornecedor)
                      </option>
                    </select>
                  </div>
                )}

                {/* Campos rápidos para Atestado / Declaração padrão */}
                {(selectedSections.includes('atestado') ||
                  selectedSections.includes('comparecimento')) && (
                  <div className="space-y-2.5 pt-3 border-t border-zinc-150 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 p-3 rounded-xl">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 block">
                      Preenchimento Rápido do Atestado
                    </span>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <input
                        type="text"
                        placeholder="Início (ex: 14:00)"
                        value={atestadoFields.startTime || ''}
                        onChange={(e) =>
                          setAtestadoFields((p) => ({ ...p, startTime: e.target.value }))
                        }
                        className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Fim (ex: 15:30)"
                        value={atestadoFields.endTime || ''}
                        onChange={(e) =>
                          setAtestadoFields((p) => ({ ...p, endTime: e.target.value }))
                        }
                        className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    {selectedSections.includes('atestado') && (
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <input
                          type="text"
                          placeholder="Dias repouso (ex: 2)"
                          value={atestadoFields.restDays || ''}
                          onChange={(e) =>
                            setAtestadoFields((p) => ({ ...p, restDays: e.target.value }))
                          }
                          className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          placeholder="CID-10 (opcional)"
                          value={atestadoFields.cid || ''}
                          onChange={(e) =>
                            setAtestadoFields((p) => ({ ...p, cid: e.target.value }))
                          }
                          className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Seletor de Proposta de Tratamento */}
                {selectedSections.includes('treatment') && proposalsList.length > 1 && (
                  <div className="space-y-1.5 pt-3 border-t border-zinc-150 dark:border-zinc-800">
                    <label className="text-[10px] font-bold text-text-secondary uppercase tracking-wider block">
                      Proposta de Orçamento
                    </label>
                    <select
                      value={selectedProposalId}
                      onChange={(e) => setSelectedProposalId(e.target.value)}
                      className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs text-text-primary"
                    >
                      {proposalsList.map((prop) => (
                        <option key={prop.id} value={prop.id}>
                          {prop.title} {prop.status === 'selected' ? '(Aprovado)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Seletor de Data do Periograma */}
                {selectedSections.includes('periogram') && periogramsList.length > 1 && (
                  <div className="space-y-1.5 pt-3 border-t border-zinc-150 dark:border-zinc-800">
                    <label className="text-[10px] font-bold text-text-secondary uppercase tracking-wider block">
                      Data do Periograma
                    </label>
                    <select
                      value={selectedPeriogramId}
                      onChange={(e) => setSelectedPeriogramId(e.target.value)}
                      className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs text-text-primary"
                    >
                      {periogramsList.map((perio, i) => (
                        <option key={perio.id || i} value={perio.id}>
                          Exame de {formatDateBR(perio.date)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Configuração do Papel */}
                <div className="space-y-2 pt-3 border-t border-zinc-150 dark:border-zinc-800">
                  <label className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-indigo-600" /> Configuração do Papel
                  </label>

                  {[
                    {
                      state: showClinicHeader,
                      toggle: () => setShowClinicHeader(!showClinicHeader),
                      label: 'Exibir Timbrado da Clínica',
                    },
                    {
                      state: showLogo,
                      toggle: () => setShowLogo(!showLogo),
                      label: 'Exibir Logotipo no Timbre',
                    },
                    {
                      state: showDentistSignature,
                      toggle: () => setShowDentistSignature(!showDentistSignature),
                      label: 'Assinatura do Dentista (+ CRO)',
                    },
                    {
                      state: showPatientSignature,
                      toggle: () => setShowPatientSignature(!showPatientSignature),
                      label: 'Assinatura do Paciente (quando aplicável)',
                    },
                  ].map((item, idx) => (
                    <button
                      key={idx}
                      onClick={item.toggle}
                      className="flex items-center gap-2.5 w-full text-left p-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl transition-colors text-xs"
                    >
                      {item.state ? (
                        <CheckSquare className="w-4 h-4 text-indigo-600 shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-zinc-400 shrink-0" />
                      )}
                      <span className="font-medium text-text-primary">{item.label}</span>
                    </button>
                  ))}
                </div>

                {/* Seções Clínicas */}
                <div className="space-y-2 pt-3 border-t border-zinc-150 dark:border-zinc-800">
                  <label className="text-xs font-bold text-text-secondary uppercase tracking-wider block">
                    Seções do Prontuário:
                  </label>

                  {customDocument && (
                    <button
                      onClick={() => setIncludeCustomDocument(!includeCustomDocument)}
                      className={`flex items-start gap-2.5 w-full text-left p-3 rounded-xl border transition-colors ${
                        includeCustomDocument
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 shadow-sm'
                          : 'bg-zinc-50 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      <div className="mt-0.5">
                        {includeCustomDocument ? (
                          <CheckSquare className="w-4 h-4 text-indigo-600 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-zinc-400 shrink-0" />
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

                  <div className="space-y-1">
                    {baseSections.map((sec) => (
                      <button
                        key={sec.id}
                        onClick={() => handleToggleSection(sec.id)}
                        className="flex items-center gap-2.5 w-full text-left p-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl transition-colors text-xs"
                      >
                        {selectedSections.includes(sec.id) ? (
                          <CheckSquare className="w-4 h-4 text-indigo-600 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-zinc-400 shrink-0" />
                        )}
                        <span className="font-medium text-text-primary">{sec.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Modelos Salvos da Clínica */}
                {templates.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-zinc-150 dark:border-zinc-800">
                    <label className="text-xs font-bold text-text-secondary uppercase tracking-wider block">
                      Modelos Salvos da Clínica ({templates.length}):
                    </label>
                    <div className="space-y-1">
                      {templates.map((tpl) => (
                        <button
                          key={tpl.id}
                          onClick={() => handleToggleTemplate(tpl.id)}
                          className="flex items-center gap-2.5 w-full text-left p-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl transition-colors text-xs"
                        >
                          {selectedTemplates.includes(tpl.id) ? (
                            <CheckSquare className="w-4 h-4 text-indigo-600 shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-zinc-400 shrink-0" />
                          )}
                          <span className="font-medium text-text-primary truncate">
                            {tpl.title}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Preview Area */}
              <div className="flex-1 bg-zinc-300 dark:bg-zinc-950 overflow-auto p-4 sm:p-8 flex justify-center print-preview-container items-start">
                {hasSelection ? (
                  <div
                    className="transition-transform duration-200 origin-top flex flex-col items-center gap-4"
                    style={{ transform: `scale(${zoomLevel / 100})` }}
                  >
                    <PatientPrintView
                      patient={patient}
                      selectedSections={selectedSections}
                      selectedTemplates={selectedTemplateObjects}
                      evolutions={evolutions}
                      payments={payments}
                      customDocument={includeCustomDocument ? customDocument : undefined}
                      showDentistSignature={showDentistSignature}
                      showPatientSignature={showPatientSignature}
                      showClinicHeader={showClinicHeader}
                      showLogo={showLogo}
                      copiesMode={copiesMode}
                      prescriptionCategory={prescriptionCategory}
                      selectedProposalId={selectedProposalId}
                      selectedPeriogramId={selectedPeriogramId}
                      atestadoFields={atestadoFields}
                    />
                  </div>
                ) : (
                  <div className="bg-white w-[210mm] min-h-[297mm] flex flex-col items-center justify-center text-zinc-400 p-20 text-center shadow-xl border border-zinc-200 rounded-sm">
                    <FileText className="w-16 h-16 mb-4 opacity-20" />
                    <p className="text-base font-bold text-zinc-700">
                      Nenhum elemento selecionado
                    </p>
                    <p className="text-xs text-zinc-500 mt-1">
                      Selecione ao menos uma seção, modelo salvo ou documento atual na barra
                      lateral esquerda para pré-visualizar a folha A4.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
