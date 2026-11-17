import React, { useState, useRef, useEffect } from 'react';
import { Patient, Dentist } from '../../types';
import { 
  FileSignature, Printer, Search, CheckCircle2, 
  RotateCcw, Save, ShieldCheck, PenTool, Check, 
  Sparkles, FileText, Calendar, UserCheck, AlertCircle
} from 'lucide-react';
import { doc, updateDoc, onSnapshot } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { useSync } from '../../context/SyncContext';
import { CONSENT_TEMPLATES, ConsentTemplate } from '../../data/consentTemplates';
import { PrintHeader } from '../print/PrintHeader';
import { PrintFooter } from '../print/PrintFooter';

export const ConsentFormsTab = ({ 
  patient,
  onOpenPrintModal
}: { 
  patient: Patient;
  onOpenPrintModal?: (customDocument?: { title: string; content: string; type: string }) => void;
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('tcle-geral');
  const [customText, setCustomText] = useState('');
  const [dentist, setDentist] = useState<Dentist | null>(null);
  const [teethInput, setTeethInput] = useState('');
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showSignaturePad, setShowSignaturePad] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const { addSyncTask } = useSync();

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

  // Generate initial template text
  useEffect(() => {
    const template = CONSENT_TEMPLATES.find(t => t.id === selectedTemplateId) || CONSENT_TEMPLATES[0];
    const generated = template.generateText(
      patient.name,
      patient.cpf || '',
      patient.rg || '',
      dentist?.name || '',
      'Clínica OdontoCloud',
      teethInput
    );
    setCustomText(generated);
  }, [selectedTemplateId, patient.name, patient.cpf, patient.rg, dentist?.name, teethInput]);

  const activeTemplate = CONSENT_TEMPLATES.find(t => t.id === selectedTemplateId) || CONSENT_TEMPLATES[0];

  const handlePrint = () => {
    if (onOpenPrintModal) {
      onOpenPrintModal({
        title: activeTemplate.title,
        content: customText,
        type: 'tcle'
      });
    } else {
      window.print();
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
      updatedAt: new Date().toISOString()
    }).catch(err => {
      handleFirestoreError(err, OperationType.UPDATE, `patients/${patient.id}`);
    }).finally(() => {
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
                <span>Termos de Consentimento (TCLE)</span>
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
              <span>Explorar Protocolos de TCLE</span>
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
              {activeTemplate.title}
            </span>
            <p className="text-xs text-text-secondary">{activeTemplate.shortDesc}</p>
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
          {/* Left Column: Quick Template list */}
          <div className="lg:col-span-1 space-y-2">
            <span className="text-xs font-bold text-text-secondary uppercase tracking-wider block px-1">
              Modelos Frequentes:
            </span>
            <div className="space-y-1.5">
              {CONSENT_TEMPLATES.map((tmpl) => (
                <button
                  key={tmpl.id}
                  onClick={() => setSelectedTemplateId(tmpl.id)}
                  className={`w-full text-left p-3 rounded-xl border text-xs font-medium transition-all ${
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

          {/* Right Column: Editable TCLE Document */}
          <div className="lg:col-span-3">
            <div className="bg-surface rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6 shadow-sm space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-150 dark:border-zinc-800 pb-2">
                <span className="text-xs font-bold text-text-secondary uppercase">
                  Texto do Termo Editável
                </span>
                <span className="text-[11px] text-zinc-400">
                  Você pode personalizar livremente o texto antes de imprimir ou assinar.
                </span>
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

      {/* Explorer Modal for TCLEs */}
      {showSearchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-text-primary flex items-center gap-2">
                <Search className="w-5 h-5 text-indigo-600" />
                Catálogo de Termos de Consentimento (TCLE)
              </h3>
              <button onClick={() => setShowSearchModal(false)} className="text-zinc-400 hover:text-zinc-600">✕</button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {CONSENT_TEMPLATES.map((tmpl) => (
                <div
                  key={tmpl.id}
                  onClick={() => {
                    setSelectedTemplateId(tmpl.id);
                    setShowSearchModal(false);
                  }}
                  className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:border-indigo-500 cursor-pointer transition-colors bg-zinc-50 dark:bg-zinc-800/40 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-text-primary">{tmpl.title}</span>
                    <span className="text-xs px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold">{tmpl.category}</span>
                  </div>
                  <p className="text-xs text-text-secondary">{tmpl.shortDesc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Native Print View */}
      <div className="print-only" style={{ maxWidth: '800px', margin: '0 auto' }}>
        <div style={{ 
          pageBreakAfter: 'always', 
          breakAfter: 'page', 
          minHeight: '29.7cm',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative'
        }}>
          <PrintHeader
            title={activeTemplate.title}
            subtitle="Termo de Consentimento Informado e Esclarecido"
            patientName={patient.name}
            patientCpf={patient.cpf}
            patientDob={patient.dob ? new Date(patient.dob).toLocaleDateString('pt-BR') : undefined}
          />
          <div style={{ 
            flex: 1,
            fontFamily: '"Crimson Pro", serif', 
            fontSize: '15px', 
            lineHeight: '1.8', 
            color: '#18181b', 
            whiteSpace: 'pre-wrap', 
            textAlign: 'justify', 
            padding: '20px 0'
          }}>
            {customText}
          </div>

          {patient.tcleSignatureUrl && (
            <div style={{ textAlign: 'center', marginBottom: '20px' }}>
              <p style={{ fontSize: '10px', textTransform: 'uppercase', color: '#71717a', margin: '0 0 6px' }}>Assinatura Digital Coletada:</p>
              <img src={patient.tcleSignatureUrl} alt="Assinatura" style={{ maxHeight: '60px', margin: '0 auto' }} />
              {patient.tcleSignedAt && (
                <p style={{ fontSize: '9px', color: '#a1a1aa', margin: '4px 0 0' }}>Data: {new Date(patient.tcleSignedAt).toLocaleString('pt-BR')}</p>
              )}
            </div>
          )}

          <PrintFooter signatureType="both" patientName={patient.name} />
        </div>
      </div>
    </>
  );
};
