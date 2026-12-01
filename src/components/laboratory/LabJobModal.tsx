import React, { useEffect, useState } from 'react';
import { addDoc, collection, doc, updateDoc } from 'firebase/firestore';
import { motion } from 'motion/react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  DollarSign,
  History,
  MessageCircle,
  Phone,
  ScanLine,
  Package,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../../firebase';
import { Finance, LabJob, LabJobStatus, LabJobStatusEvent, LabPartner, Patient } from '../../types';
import { useSync } from '../../context/SyncContext';
import { formatPhoneNumber } from '../../utils/phoneUtils';
import {
  addDaysToYMD,
  createLabExpenseInFinances,
  getTodayYMD,
  LAB_STATUS_ORDER,
  openWhatsAppWithMessage,
  PROSTHESIS_CATEGORIES,
  PROSTHESIS_MATERIALS,
  toDateInputValue,
  TRIAL_STAGES,
  VITA_SHADES,
} from '../../utils/labUtils';
import { showToast } from '../../context/ToastContext';

interface LabJobModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingJob: LabJob | null;
  patients?: Patient[];
  fixedPatient?: Patient;
  labPartners: LabPartner[];
  onOpenPartnersManager?: () => void;
}

interface LabJobFormState {
  patientId: string;
  patientName: string;
  patientPhone: string;
  labId: string;
  labName: string;
  labPhone: string;
  category: string;
  prosthesisType: string;
  teeth: string;
  material: string;
  shade: string;
  substrateShade: string;
  deliveryMethod: 'fisico' | 'digital';
  trialStage: string;
  sendDate: string;
  expectedDate: string;
  status: LabJobStatus;
  cost: number | '';
  paymentStatus: 'pendente' | 'pago';
  paymentMethod: NonNullable<Finance['paymentMethod']>;
  paidAt: string;
  notes: string;
  createExpenseInFinances: boolean;
}

const buildInitialForm = (
  editingJob: LabJob | null,
  fixedPatient?: Patient,
  labPartners: LabPartner[] = []
): LabJobFormState => {
  if (editingJob) {
    return {
      patientId: editingJob.patientId,
      patientName: editingJob.patientName,
      patientPhone: editingJob.patientPhone || fixedPatient?.phone || '',
      labId: editingJob.labId || '',
      labName: editingJob.labName,
      labPhone: editingJob.labPhone || '',
      category: editingJob.category || '',
      prosthesisType: editingJob.prosthesisType,
      teeth: editingJob.teeth || '',
      material: editingJob.material || '',
      shade: editingJob.shade || '',
      substrateShade: editingJob.substrateShade || '',
      deliveryMethod: editingJob.deliveryMethod || 'fisico',
      trialStage: editingJob.trialStage || '',
      sendDate: toDateInputValue(editingJob.sendDate) || getTodayYMD(),
      expectedDate: toDateInputValue(editingJob.expectedDate),
      status: editingJob.status,
      cost: editingJob.cost ?? '',
      paymentStatus: editingJob.paymentStatus || 'pendente',
      paymentMethod: editingJob.paymentMethod || 'pix',
      paidAt: toDateInputValue(editingJob.paidAt),
      notes: editingJob.notes || '',
      createExpenseInFinances: false,
    };
  }

  const defaultPartner = labPartners.length === 1 ? labPartners[0] : null;
  const today = getTodayYMD();
  const defaultExpected =
    defaultPartner && typeof defaultPartner.defaultTurnaroundDays === 'number'
      ? addDaysToYMD(today, defaultPartner.defaultTurnaroundDays)
      : '';

  return {
    patientId: fixedPatient?.id || '',
    patientName: fixedPatient?.name || '',
    patientPhone: fixedPatient?.phone || '',
    labId: defaultPartner?.id || '',
    labName: defaultPartner?.name || '',
    labPhone: defaultPartner?.phone || '',
    category: '',
    prosthesisType: '',
    teeth: '',
    material: '',
    shade: '',
    substrateShade: '',
    deliveryMethod: 'fisico',
    trialStage: '',
    sendDate: today,
    expectedDate: defaultExpected,
    status: 'Planejado',
    cost: '',
    paymentStatus: 'pendente',
    paymentMethod: 'pix',
    paidAt: '',
    notes: '',
    createExpenseInFinances: false,
  };
};

export const LabJobModal: React.FC<LabJobModalProps> = ({
  isOpen,
  onClose,
  editingJob,
  patients = [],
  fixedPatient,
  labPartners,
  onOpenPartnersManager,
}) => {
  const { addSyncTask } = useSync();
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState<LabJobFormState>(() =>
    buildInitialForm(editingJob, fixedPatient, labPartners)
  );

  useEffect(() => {
    if (isOpen) {
      setFormData(buildInitialForm(editingJob, fixedPatient, labPartners));
      setIsSaving(false);
    }
  }, [isOpen, editingJob, fixedPatient, labPartners]);

  if (!isOpen) return null;

  const handlePatientSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const patientId = e.target.value;
    const selected = patients.find((p) => p.id === patientId);
    setFormData((prev) => ({
      ...prev,
      patientId,
      patientName: selected?.name || '',
      patientPhone: selected?.phone || '',
    }));
  };

  const handlePartnerSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    if (!value) {
      setFormData((prev) => ({
        ...prev,
        labId: '',
      }));
      return;
    }
    const partner = labPartners.find((p) => p.id === value);
    if (!partner) return;

    setFormData((prev) => {
      const shouldFillExpected =
        (!editingJob || !prev.expectedDate) &&
        typeof partner.defaultTurnaroundDays === 'number';
      const nextExpected = shouldFillExpected
        ? addDaysToYMD(prev.sendDate || getTodayYMD(), partner.defaultTurnaroundDays!)
        : prev.expectedDate;

      return {
        ...prev,
        labId: partner.id,
        labName: partner.name,
        labPhone: partner.phone || prev.labPhone,
        expectedDate: nextExpected,
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || isSaving) return;
    if (!formData.patientId || !formData.labName.trim() || !formData.prosthesisType.trim()) return;

    setIsSaving(true);
    try {
      const uid = auth.currentUser.uid;
      const nowIso = new Date().toISOString();
      const todayYMD = getTodayYMD();
      const costNumber =
        formData.cost === '' || Number.isNaN(Number(formData.cost))
          ? 0
          : Math.max(0, Number(formData.cost));

      const existingHistory: LabJobStatusEvent[] = Array.isArray(editingJob?.statusHistory)
        ? editingJob!.statusHistory!
        : editingJob
        ? [{ status: editingJob.status, date: toDateInputValue(editingJob.sendDate) || todayYMD }]
        : [];

      const nextHistory: LabJobStatusEvent[] =
        !editingJob || editingJob.status !== formData.status
          ? [...existingHistory, { status: formData.status, date: nowIso }]
          : existingHistory;

      const jobData: Record<string, any> = {
        dentistId: uid,
        patientId: formData.patientId,
        patientName: formData.patientName,
        prosthesisType: formData.prosthesisType.trim(),
        labName: formData.labName.trim(),
        sendDate: formData.sendDate,
        expectedDate: formData.expectedDate,
        status: formData.status,
        statusHistory: nextHistory,
        cost: costNumber,
        paymentStatus: formData.paymentStatus,
        paymentMethod: formData.paymentMethod,
        deliveryMethod: formData.deliveryMethod,
        updatedAt: nowIso,
        createdAt: editingJob ? editingJob.createdAt : nowIso,
      };

      const optionalStrings: Array<[string, string]> = [
        ['patientPhone', formData.patientPhone.trim()],
        ['labId', formData.labId],
        ['labPhone', formData.labPhone.trim()],
        ['category', formData.category.trim()],
        ['teeth', formData.teeth.trim()],
        ['material', formData.material.trim()],
        ['shade', formData.shade.trim()],
        ['substrateShade', formData.substrateShade.trim()],
        ['trialStage', formData.trialStage.trim()],
        ['notes', formData.notes.trim()],
      ];

      for (const [key, val] of optionalStrings) {
        if (val) {
          jobData[key] = val;
        } else if (editingJob) {
          jobData[key] = '';
        }
      }

      if (formData.status === 'Recebido') {
        jobData.receivedDate = editingJob?.receivedDate || todayYMD;
      } else if (editingJob?.receivedDate) {
        jobData.receivedDate = editingJob.receivedDate;
      }

      if (formData.status === 'Instalado') {
        jobData.installedDate = editingJob?.installedDate || todayYMD;
        if (!jobData.receivedDate) {
          jobData.receivedDate = editingJob?.receivedDate || todayYMD;
        }
      } else if (editingJob?.installedDate) {
        jobData.installedDate = editingJob.installedDate;
      }

      if (formData.paymentStatus === 'pago') {
        jobData.paidAt = formData.paidAt || editingJob?.paidAt || todayYMD;
      } else if (editingJob?.paidAt) {
        jobData.paidAt = '';
      }

      if (editingJob?.financeId) {
        jobData.financeId = editingJob.financeId;
      } else if (formData.createExpenseInFinances && costNumber > 0) {
        const financeId = await createLabExpenseInFinances(
          {
            patientId: formData.patientId,
            patientName: formData.patientName,
            prosthesisType: formData.prosthesisType.trim(),
            labName: formData.labName.trim(),
            cost: costNumber,
            sendDate: formData.sendDate,
            paymentMethod: formData.paymentMethod,
            paymentStatus: formData.paymentStatus,
            paidAt: formData.paidAt || todayYMD,
          },
          uid
        );
        jobData.financeId = financeId;
      }

      const savePromise = editingJob
        ? updateDoc(doc(db, 'lab_jobs', editingJob.id), jobData)
        : addDoc(collection(db, 'lab_jobs'), jobData);

      savePromise.catch((error) => {
        console.error('Error saving lab job:', error);
        handleFirestoreError(
          error,
          editingJob ? OperationType.UPDATE : OperationType.CREATE,
          'lab_jobs'
        );
        showToast('Erro ao salvar trabalho de laboratório.');
      });

      addSyncTask(savePromise);
      onClose();
    } catch (err) {
      console.error('Error submitting lab job:', err);
      showToast('Erro ao processar salvamento do trabalho.');
    } finally {
      setIsSaving(false);
    }
  };

  const costValue = formData.cost === '' ? 0 : Number(formData.cost);

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-surface rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-text-primary">
              {editingJob ? 'Editar Trabalho Laboratorial' : 'Novo Trabalho de Laboratório'}
            </h2>
            <p className="text-xs text-text-secondary">
              Preencha os dados clínicos e técnicos para controle e impressão da OS.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-6 flex-1">
          {/* Seção 1: Paciente e Laboratório */}
          <div className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-normal text-indigo-600 dark:text-indigo-400">
              1. Paciente & Laboratório
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Paciente *
                </label>
                {fixedPatient ? (
                  <div className="w-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm font-semibold text-text-primary">
                    {fixedPatient.name}
                  </div>
                ) : (
                  <select
                    required
                    disabled={isSaving}
                    value={formData.patientId}
                    onChange={handlePatientSelect}
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                  >
                    <option value="">Selecione um paciente</option>
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-text-secondary uppercase">
                    Laboratório Parceiro
                  </label>
                  {onOpenPartnersManager && (
                    <button
                      type="button"
                      onClick={onOpenPartnersManager}
                      className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                    >
                      <Building2 size={11} /> Gerenciar
                    </button>
                  )}
                </div>
                <select
                  disabled={isSaving}
                  value={formData.labId}
                  onChange={handlePartnerSelect}
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                >
                  <option value="">Digitar outro / avulso</option>
                  {labPartners.map((partner) => (
                    <option key={partner.id} value={partner.id}>
                      {partner.name}
                      {typeof partner.defaultTurnaroundDays === 'number'
                        ? ` (${partner.defaultTurnaroundDays}d)`
                        : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Nome do Laboratório *
                </label>
                <input
                  type="text"
                  required
                  disabled={isSaving}
                  value={formData.labName}
                  onChange={(e) => setFormData({ ...formData, labName: e.target.value })}
                  placeholder="Nome do laboratório ou protético"
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Telefone do Protético / Laboratório
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                    <input
                      type="tel"
                      disabled={isSaving}
                      value={formData.labPhone}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          labPhone: formatPhoneNumber(e.target.value, '+55'),
                        })
                      }
                      placeholder="(00) 00000-0000"
                      className="w-full pl-10 pr-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                    />
                  </div>
                  {formData.labPhone && (
                    <button
                      type="button"
                      onClick={() => openWhatsAppWithMessage(formData.labPhone)}
                      className="flex items-center gap-1.5 px-3.5 py-2.5 bg-emerald-500 text-white rounded-xl hover:bg-emerald-600 transition-colors font-bold text-xs shrink-0"
                    >
                      <MessageCircle size={15} />
                      WhatsApp
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Seção 2: Ficha Técnica Odontológica */}
          <div className="space-y-4 pt-4 border-t border-zinc-200 dark:border-zinc-800">
            <h3 className="text-xs font-semibold uppercase tracking-normal text-indigo-600 dark:text-indigo-400">
              2. Ficha Técnica Odontológica
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Categoria
                </label>
                <select
                  disabled={isSaving}
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                >
                  <option value="">Selecione...</option>
                  {PROSTHESIS_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Descrição do Trabalho / Prótese *
                </label>
                <input
                  type="text"
                  required
                  disabled={isSaving}
                  value={formData.prosthesisType}
                  onChange={(e) => setFormData({ ...formData, prosthesisType: e.target.value })}
                  placeholder="Ex: Coroa E-max sobre implante dente 14"
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Dente(s) / Região
                </label>
                <input
                  type="text"
                  disabled={isSaving}
                  value={formData.teeth}
                  onChange={(e) => setFormData({ ...formData, teeth: e.target.value })}
                  placeholder="Ex: 11, 21 ou Sup."
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Material
                </label>
                <input
                  type="text"
                  list="lab-materials-list"
                  disabled={isSaving}
                  value={formData.material}
                  onChange={(e) => setFormData({ ...formData, material: e.target.value })}
                  placeholder="Ex: Zircônia"
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                />
                <datalist id="lab-materials-list">
                  {PROSTHESIS_MATERIALS.map((mat) => (
                    <option key={mat} value={mat} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Cor / Escala
                </label>
                <input
                  type="text"
                  list="lab-vita-shades"
                  disabled={isSaving}
                  value={formData.shade}
                  onChange={(e) => setFormData({ ...formData, shade: e.target.value })}
                  placeholder="Ex: A2, BL2"
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                />
                <datalist id="lab-vita-shades">
                  {VITA_SHADES.map((sh) => (
                    <option key={sh} value={sh} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Cor do Substrato
                </label>
                <input
                  type="text"
                  disabled={isSaving}
                  value={formData.substrateShade}
                  onChange={(e) => setFormData({ ...formData, substrateShade: e.target.value })}
                  placeholder="Ex: ND3 / A3.5"
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Modalidade de Envio
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, deliveryMethod: 'fisico' })}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold border transition-colors ${
                      formData.deliveryMethod === 'fisico'
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-zinc-50 dark:bg-zinc-900 text-text-secondary border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <Package size={14} /> Moldagem Física
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, deliveryMethod: 'digital' })}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold border transition-colors ${
                      formData.deliveryMethod === 'digital'
                        ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
                        : 'bg-zinc-50 dark:bg-zinc-900 text-text-secondary border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <ScanLine size={14} /> Digital (STL)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Etapa / Prova Atual
                </label>
                <input
                  type="text"
                  list="lab-trial-stages"
                  disabled={isSaving}
                  value={formData.trialStage}
                  onChange={(e) => setFormData({ ...formData, trialStage: e.target.value })}
                  placeholder="Ex: Prova de Cera / Definitivo"
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                />
                <datalist id="lab-trial-stages">
                  {TRIAL_STAGES.map((stage) => (
                    <option key={stage} value={stage} />
                  ))}
                </datalist>
              </div>
            </div>
          </div>

          {/* Seção 3: Prazos e Status */}
          <div className="space-y-4 pt-4 border-t border-zinc-200 dark:border-zinc-800">
            <h3 className="text-xs font-semibold uppercase tracking-normal text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
              <Calendar size={13} /> 3. Prazos & Andamento
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Data de Envio *
                </label>
                <input
                  type="date"
                  required
                  disabled={isSaving}
                  value={formData.sendDate}
                  onChange={(e) => setFormData({ ...formData, sendDate: e.target.value })}
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Previsão de Retorno *
                </label>
                <input
                  type="date"
                  required
                  disabled={isSaving}
                  value={formData.expectedDate}
                  onChange={(e) => setFormData({ ...formData, expectedDate: e.target.value })}
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Status
                </label>
                <select
                  disabled={isSaving}
                  value={formData.status}
                  onChange={(e) =>
                    setFormData({ ...formData, status: e.target.value as LabJobStatus })
                  }
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                >
                  {LAB_STATUS_ORDER.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Seção 4: Financeiro do Laboratório */}
          <div className="space-y-4 pt-4 border-t border-zinc-200 dark:border-zinc-800">
            <h3 className="text-xs font-semibold uppercase tracking-normal text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
              <DollarSign size={13} /> 4. Custo & Pagamento ao Protético
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Custo (R$)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={isSaving}
                  value={formData.cost}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      cost: e.target.value === '' ? '' : Number(e.target.value),
                    })
                  }
                  placeholder="0,00"
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Pagamento ao Lab
                </label>
                <select
                  disabled={isSaving}
                  value={formData.paymentStatus}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      paymentStatus: e.target.value as 'pendente' | 'pago',
                    })
                  }
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                >
                  <option value="pendente">Pendente</option>
                  <option value="pago">Pago</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Forma de Pagamento
                </label>
                <select
                  disabled={isSaving}
                  value={formData.paymentMethod}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      paymentMethod: e.target.value as NonNullable<Finance['paymentMethod']>,
                    })
                  }
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                >
                  <option value="pix">PIX</option>
                  <option value="transfer">Transferência / TED</option>
                  <option value="card">Cartão</option>
                  <option value="money">Dinheiro</option>
                  <option value="other">Outro / Boleto</option>
                </select>
              </div>
            </div>

            {editingJob?.financeId ? (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold border border-emerald-200 dark:border-emerald-500/30">
                <CheckCircle2 size={14} />
                Despesa já lançada no Financeiro
              </div>
            ) : (
              <label
                className={`flex items-center gap-2.5 text-xs ${
                  costValue > 0
                    ? 'text-text-primary cursor-pointer'
                    : 'text-text-secondary/60 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={isSaving || costValue <= 0}
                  checked={formData.createExpenseInFinances && costValue > 0}
                  onChange={(e) =>
                    setFormData({ ...formData, createExpenseInFinances: e.target.checked })
                  }
                  className="rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>
                  Lançar automaticamente como <strong>despesa no Financeiro</strong>
                  {costValue <= 0 ? ' (informe um custo maior que R$ 0)' : ''}
                </span>
              </label>
            )}
          </div>

          {/* Seção 5: Observações e Histórico */}
          <div className="space-y-4 pt-4 border-t border-zinc-200 dark:border-zinc-800">
            <div>
              <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                Observações Clínicas / Instruções ao Protético
              </label>
              <textarea
                disabled={isSaving}
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                rows={3}
                className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none resize-none disabled:opacity-50"
                placeholder="Mapa cromático, textura superficial, ponto de contato, tipo de pilar/munhão..."
              />
            </div>

            {editingJob?.statusHistory && editingJob.statusHistory.length > 0 && (
              <div className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-text-secondary flex items-center gap-1.5 mb-2">
                  <History size={13} /> Histórico de Etapas
                </p>
                <div className="flex flex-wrap gap-2">
                  {editingJob.statusHistory.map((ev, idx) => (
                    <span
                      key={`${ev.status}-${idx}`}
                      className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-text-secondary"
                    >
                      <strong className="text-text-primary">{ev.status}</strong>
                      <span>·</span>
                      <span>{new Date(ev.date).toLocaleDateString('pt-BR')}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="px-5 py-2.5 text-sm text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-7 py-2.5 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-colors text-sm font-bold shadow-md dark:shadow-none disabled:opacity-50"
            >
              {isSaving ? 'Salvando...' : editingJob ? 'Salvar Alterações' : 'Salvar Trabalho'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
};
