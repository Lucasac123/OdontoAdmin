import React, { useState, useRef, useEffect } from 'react';
import { Patient, Dentist, DocumentTemplate } from '../../types';
import {
  FileSignature,
  Printer,
  Search,
  CheckCircle2,
  RotateCcw,
  Save,
  ShieldCheck,
  PenTool,
  Check,
  Copy,
  MessageCircle,
  Trash2,
  Loader2,
} from 'lucide-react';
import {
  doc,
  updateDoc,
  onSnapshot,
  collection,
  query,
  where,
  addDoc,
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType, moveToTrash } from '../../firebase';
import { useSync } from '../../context/SyncContext';
import { CONSENT_TEMPLATES } from '../../data/consentTemplates';
import { useClinicProfile } from '../../hooks/useClinicProfile';
import { usePrint } from '../../context/PrintContext';
import { ConsentTermPrint } from '../print/templates/ConsentTermPrint';
import { ConsentTermsModal } from './ConsentTermsModal';
import { ConfirmModal } from '../ConfirmModal';
import { buildWhatsAppUrl } from '../../services/protocolSearchService';

export const ConsentFormsTab = ({
  patient,
  onOpenPrintModal,
}: {
  patient: Patient;
  onOpenPrintModal?: (customDocument?: { title: string; content: string; type: string }) => void;
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>('tcle-geral');
  const [customTermMeta, setCustomTermMeta] = useState<{
    title: string;
    shortDesc: string;
    savedId?: string;
  } | null>(null);
  const [customText, setCustomText] = useState('');
  const [dentist, setDentist] = useState<Dentist | null>(null);
  const [teethInput, setTeethInput] = useState('');
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showSignaturePad, setShowSignaturePad] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Saved terms (Meus Termos)
  const [savedTerms, setSavedTerms] = useState<DocumentTemplate[]>([]);
  const [saveTermTitle, setSaveTermTitle] = useState('');
  const [isSavingTerm, setIsSavingTerm] = useState(false);
  const [termToDelete, setTermToDelete] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState(false);

  const { addSyncTask } = useSync();
  const clinicProfile = useClinicProfile();
  const { printDocument } = usePrint();

  // Signature canvas refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  // Fetch responsible dentist if any
  useEffect(() => {
    if (!patient.responsibleDentistId) {
      setDentist(null);
      return;
    }
    const unsub = onSnapshot(doc(db, 'dentists', patient.responsibleDentistId), (snap) => {
      if (snap.exists()) {
        setDentist({ id: snap.id, ...snap.data() } as Dentist);
      }
    });
    return () => unsub();
  }, [patient.responsibleDentistId]);

  // Fetch saved terms (type: 'tcle') from Firestore
  useEffect(() => {
    if (!auth.currentUser) return;

    const q = query(
      collection(db, 'documentTemplates'),
      where('dentistId', '==', auth.currentUser.uid),
      where('type', '==', 'tcle')
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const data = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as DocumentTemplate));
        data.sort((a, b) => a.title.localeCompare(b.title));
        setSavedTerms(data);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'documentTemplates')
    );

    return () => unsubscribe();
  }, []);

  // Generate built-in template text ONLY when a built-in template is active
  useEffect(() => {
    if (!selectedTemplateId) return;
    const template = CONSENT_TEMPLATES.find((t) => t.id === selectedTemplateId) || CONSENT_TEMPLATES[0];
    const generated = template.generateText(
      patient.name,
      patient.cpf || '',
      patient.rg || '',
      dentist?.name || clinicProfile.dentistName || '',
      clinicProfile.clinicName || '',
      teethInput
    );
    setCustomText(generated);
  }, [
    selectedTemplateId,
    patient.name,
    patient.cpf,
    patient.rg,
    dentist?.name,
    clinicProfile.dentistName,
    clinicProfile.clinicName,
    teethInput,
  ]);

  const activeBuiltInTemplate =
    CONSENT_TEMPLATES.find((t) => t.id === selectedTemplateId) || CONSENT_TEMPLATES[0];
  const activeTitle = customTermMeta?.title || activeBuiltInTemplate.title;
  const activeShortDesc = customTermMeta?.shortDesc || activeBuiltInTemplate.shortDesc;

  const handleSelectBuiltIn = (templateId: string) => {
    setCustomTermMeta(null);
    setSelectedTemplateId(templateId);
  };

  const handleSelectCustomTerm = (term: {
    title: string;
    shortDesc: string;
    content: string;
    savedId?: string;
  }) => {
    setSelectedTemplateId(null);
    setCustomTermMeta({
      title: term.title,
      shortDesc: term.shortDesc,
      savedId: term.savedId,
    });
    setCustomText(term.content);
  };

  const handleSaveTerm = async (title: string, content: string) => {
    if (!auth.currentUser || !title.trim() || !content.trim()) return;
    const savePromise = addDoc(collection(db, 'documentTemplates'), {
      dentistId: auth.currentUser.uid,
      title: title.trim(),
      type: 'tcle',
      content,
      createdAt: new Date().toISOString(),
    });
    addSyncTask(savePromise);
    await savePromise;
  };

  const handleSaveCurrentTerm = async () => {
    if (!saveTermTitle.trim() || !customText.trim() || isSavingTerm) return;
    setIsSavingTerm(true);
    try {
      await handleSaveTerm(saveTermTitle, customText);
      setSaveTermTitle('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'documentTemplates');
    } finally {
      setIsSavingTerm(false);
    }
  };

  const handleConfirmDeleteTerm = async () => {
    if (!termToDelete) return;
    try {
      const deletePromise = moveToTrash('documentTemplates', termToDelete);
      addSyncTask(deletePromise);
      await deletePromise;
      if (customTermMeta?.savedId === termToDelete) {
        setCustomTermMeta(null);
        setSelectedTemplateId('tcle-geral');
      }
      setTermToDelete(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `documentTemplates/${termToDelete}`);
    }
  };

  const handleCopyText = () => {
    navigator.clipboard.writeText(customText);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2000);
  };

  const handleSendWhatsApp = () => {
    window.open(buildWhatsAppUrl(patient.phone, customText), '_blank', 'noopener,noreferrer');
  };

  const handlePrint = () => {
    if (onOpenPrintModal) {
      onOpenPrintModal({
        title: activeTitle,
        content: customText,
        type: 'tcle',
      });
    } else {
      printDocument({
        orientation: 'portrait',
        documentTitle: `${activeTitle} - ${patient.name}`,
        content: (
          <ConsentTermPrint
            patient={patient}
            title={activeTitle}
            content={customText}
          />
        ),
      });
    }
  };

  // Canvas Drawing Methods
  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;

    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
    setHasDrawn(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const handleSaveSignature = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasDrawn) return;

    const signatureDataUrl = canvas.toDataURL('image/png');
    setIsSaving(true);

    const savePromise = updateDoc(doc(db, 'patients', patient.id), {
      tcleStatus: 'assinado',
      tcleSignedAt: new Date().toISOString(),
      tcleSignatureUrl: signatureDataUrl,
      updatedAt: new Date().toISOString(),
    })
      .catch((err) => {
        handleFirestoreError(err, OperationType.UPDATE, `patients/${patient.id}`);
      })
      .finally(() => {
        setIsSaving(false);
        setShowSignaturePad(false);
      });

    addSyncTask(savePromise);
  };

  return (
    <>
      <div className="space-y-6 no-print">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-zinc-50 dark:bg-zinc-800/40 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base sm:text-lg font-bold text-text-primary flex items-center gap-2">
                <FileSignature className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>Termos</span>
              </h2>
              {patient.tcleStatus === 'assinado' ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 whitespace-nowrap shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Assinado Digitalmente</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 whitespace-nowrap shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                  <span>Pendente de Assinatura</span>
                </span>
              )}
            </div>
            <p className="text-xs text-text-secondary mt-1">
              Modelos jurídicos adaptados para cada procedimento com preenchimento automático das partes e assinatura digital na tela.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              onClick={() => setShowSearchModal(true)}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-3.5 py-2 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl hover:bg-indigo-100 dark:hover:bg-indigo-500/20 transition-colors text-sm font-semibold shadow-sm"
            >
              <Search className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Termos</span>
            </button>

            <button
              onClick={() => setShowSignaturePad(true)}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold transition-colors shadow-sm"
            >
              <PenTool className="w-4 h-4" />
              <span>Coletar Assinatura</span>
            </button>

            <button
              onClick={handlePrint}
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-sm font-bold transition-colors shadow-sm"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir A4</span>
            </button>
          </div>
        </div>

        {/* Teeth Input & Selected Template Info */}
        <div className="bg-surface p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-text-secondary uppercase tracking-wider block">
              Modelo Ativo:
            </span>
            <span className="text-base font-bold text-text-primary flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-indigo-600" />
              {activeTitle}
            </span>
            <p className="text-xs text-text-secondary">{activeShortDesc}</p>
          </div>

          <div className="w-full md:w-72">
            <label className="block text-xs font-semibold text-text-secondary mb-1">
              Dentes / Região Envolvida (Opcional):
            </label>
            <input
              type="text"
              value={teethInput}
              onChange={(e) => setTeethInput(e.target.value)}
              placeholder="Ex: 18, 28, 38, 48 ou Arcada Superior"
              className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>
        </div>

        {/* Main Editor & Signature Status */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          {/* Left Column: Save + Saved + Quick Template list */}
          <div className="lg:col-span-1 space-y-4">
            {/* Save current term */}
            <div className="p-3 bg-surface rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-2">
              <span className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block">
                Salvar como Meu Termo
              </span>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={saveTermTitle}
                  onChange={(e) => setSaveTermTitle(e.target.value)}
                  placeholder="Nome do termo..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveCurrentTerm}
                  disabled={!saveTermTitle.trim() || !customText.trim() || isSavingTerm}
                  className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50 flex items-center justify-center shrink-0"
                  title="Salvar texto atual em Meus Termos"
                >
                  {isSavingTerm ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* Saved custom terms */}
            {savedTerms.length > 0 && (
              <div className="space-y-2">
                <span className="text-xs font-bold text-text-secondary uppercase tracking-wider block px-1">
                  Meus Termos:
                </span>
                <div className="space-y-1.5">
                  {savedTerms.map((tmpl) => {
                    const isActiveSaved = customTermMeta?.savedId === tmpl.id;
                    return (
                      <div
                        key={tmpl.id}
                        className={`flex items-center justify-between gap-1.5 p-2.5 rounded-xl border text-xs transition-colors group ${
                          isActiveSaved
                            ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 text-indigo-700 dark:text-indigo-300 font-bold shadow-sm'
                            : 'bg-surface border-zinc-200 dark:border-zinc-800 text-text-primary hover:border-zinc-300'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            handleSelectCustomTerm({
                              title: tmpl.title,
                              shortDesc: 'Modelo personalizado salvo em Meus Termos',
                              content: tmpl.content,
                              savedId: tmpl.id,
                            })
                          }
                          className="flex-1 text-left min-w-0"
                        >
                          <span className="block truncate font-medium">{tmpl.title}</span>
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 block mt-0.5">
                            Salvo
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTermToDelete(tmpl.id)}
                          className="p-1 text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-colors shrink-0"
                          title="Excluir termo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quick Template list */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-text-secondary uppercase tracking-wider block px-1">
                Modelos Frequentes:
              </span>
              <div className="space-y-1.5">
                {CONSENT_TEMPLATES.map((tmpl) => (
                  <button
                    key={tmpl.id}
                    onClick={() => handleSelectBuiltIn(tmpl.id)}
                    className={`w-full text-left p-3 rounded-xl border text-xs font-medium transition-colors ${
                      selectedTemplateId === tmpl.id
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 text-indigo-700 dark:text-indigo-300 font-bold shadow-sm'
                        : 'bg-surface border-zinc-200 dark:border-zinc-800 text-text-primary hover:border-zinc-300'
                    }`}
                  >
                    <span className="block truncate">{tmpl.title}</span>
                    <span className="text-[11px] text-text-secondary block mt-0.5">{tmpl.category}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Display Saved Signature if already captured */}
            {patient.tcleSignatureUrl && (
              <div className="mt-4 p-3 bg-white dark:bg-zinc-800/80 rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-2">
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Assinatura Registrada
                </span>
                <div className="bg-white p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 flex justify-center">
                  <img
                    src={patient.tcleSignatureUrl}
                    alt="Assinatura do Paciente"
                    className="max-h-20 object-contain"
                  />
                </div>
                {patient.tcleSignedAt && (
                  <p className="text-[10px] text-zinc-400 text-center">
                    Data: {new Date(patient.tcleSignedAt).toLocaleString('pt-BR')}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right Column: Editable Term Document */}
          <div className="lg:col-span-3">
            <div className="bg-surface rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-150 dark:border-zinc-800 pb-2">
                <div>
                  <span className="text-xs font-bold text-text-secondary uppercase block">
                    Texto do Termo Editável
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    Você pode personalizar livremente o texto antes de imprimir ou assinar.
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyText}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-text-primary hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
                    title="Copiar texto do termo"
                  >
                    {copiedText ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedText ? 'Copiado!' : 'Copiar'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSendWhatsApp}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                    title={patient.phone ? `Enviar por WhatsApp (${patient.phone})` : 'Abrir WhatsApp com o texto'}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </button>
                </div>
              </div>
              <textarea
                value={customText}
                onChange={(e) => setCustomText(e.target.value)}
                className="w-full h-[520px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 text-text-primary focus:ring-2 focus:ring-indigo-500 resize-none font-sans text-sm leading-relaxed outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Signature Modal */}
      {showSignaturePad && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-2xl max-w-lg w-full space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PenTool className="w-5 h-5 text-indigo-600" />
                <h3 className="font-bold text-text-primary text-base">Coleta de Assinatura Digital</h3>
              </div>
              <button
                onClick={() => setShowSignaturePad(false)}
                className="text-zinc-400 hover:text-zinc-600"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-text-secondary">
              Peça ao paciente ou responsável legal para assinar dentro do quadro abaixo (usando o dedo ou caneta touch):
            </p>

            <div className="border-2 border-dashed border-zinc-300 dark:border-zinc-700 rounded-2xl overflow-hidden bg-white">
              <canvas
                ref={canvasRef}
                width={450}
                height={180}
                onMouseDown={startDrawing}
                onMouseMove={draw}
                onMouseUp={stopDrawing}
                onMouseLeave={stopDrawing}
                onTouchStart={startDrawing}
                onTouchMove={draw}
                onTouchEnd={stopDrawing}
                className="w-full h-44 cursor-crosshair touch-none"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={clearCanvas}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 rounded-xl transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Limpar</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSignaturePad(false)}
                  className="px-4 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-700"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveSignature}
                  disabled={!hasDrawn || isSaving}
                  className="flex items-center gap-1.5 px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50 shadow-sm"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSaving ? 'Salvando...' : 'Confirmar e Arquivar'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Terms Library & Online Search Modal */}
      <ConsentTermsModal
        isOpen={showSearchModal}
        onClose={() => setShowSearchModal(false)}
        patient={patient}
        dentistName={dentist?.name || clinicProfile.dentistName || ''}
        clinicName={clinicProfile.clinicName || ''}
        teethInput={teethInput}
        savedTerms={savedTerms}
        onSelectBuiltIn={handleSelectBuiltIn}
        onSelectCustomTerm={handleSelectCustomTerm}
        onSaveTerm={handleSaveTerm}
        onDeleteSavedTerm={(id) => setTermToDelete(id)}
      />

      <ConfirmModal
        isOpen={Boolean(termToDelete)}
        onCancel={() => setTermToDelete(null)}
        onConfirm={handleConfirmDeleteTerm}
        title="Excluir Termo"
        message="Tem certeza que deseja excluir este termo salvo? Ele será movido para a lixeira."
      />
    </>
  );
};
