import React, { useState, useEffect } from 'react';
import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  doc,
  updateDoc,
  getDoc,
  setDoc,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, auth, storage, handleFirestoreError, OperationType, moveToTrash } from '../../firebase';
import { Patient, Finance, Dentist } from '../../types';
import {
  Plus,
  Trash2,
  DollarSign,
  Calendar,
  CreditCard,
  Wallet,
  QrCode,
  ArrowRightLeft,
  Loader2,
  Upload,
  FileText,
  Edit2,
  CheckCircle2,
  Clock,
  Receipt,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ConfirmModal } from '../ConfirmModal';
import { useSync } from '../../context/SyncContext';
import { usePrint } from '../../context/PrintContext';
import { ReceiptPrint } from '../print/templates/ReceiptPrint';
import { formatDateBR } from '../../utils/printUtils';
import {
  calculateCardFeeBreakdown,
  extractPatientLegalPayer,
  isFinanceOverdue,
  isFinancePaid,
  stripUndefined,
  toLocalDateString,
} from '../../utils/financeUtils';
import { showToast } from '../../context/ToastContext';

const paymentMethodConfig: Record<
  string,
  { label: string; icon: React.ComponentType<any>; color: string; bg: string }
> = {
  money: {
    label: 'Dinheiro',
    icon: Wallet,
    color: 'text-emerald-600',
    bg: 'bg-emerald-50 dark:bg-emerald-500/10',
  },
  card: {
    label: 'Cartão',
    icon: CreditCard,
    color: 'text-blue-600',
    bg: 'bg-blue-50 dark:bg-blue-500/10',
  },
  credit_card: {
    label: 'Cartão Crédito',
    icon: CreditCard,
    color: 'text-blue-600',
    bg: 'bg-blue-50 dark:bg-blue-500/10',
  },
  debit_card: {
    label: 'Cartão Débito',
    icon: CreditCard,
    color: 'text-sky-600',
    bg: 'bg-sky-50 dark:bg-sky-500/10',
  },
  pix: {
    label: 'PIX',
    icon: QrCode,
    color: 'text-teal-600',
    bg: 'bg-teal-50 dark:bg-teal-500/10',
  },
  boleto: {
    label: 'Boleto',
    icon: Receipt,
    color: 'text-amber-600',
    bg: 'bg-amber-50 dark:bg-amber-500/10',
  },
  transfer: {
    label: 'Transferência',
    icon: ArrowRightLeft,
    color: 'text-indigo-600',
    bg: 'bg-indigo-50 dark:bg-indigo-500/10',
  },
  insurance: {
    label: 'Convênio',
    icon: ShieldCheck,
    color: 'text-violet-600',
    bg: 'bg-violet-50 dark:bg-violet-500/10',
  },
  other: {
    label: 'Outro',
    icon: DollarSign,
    color: 'text-zinc-600',
    bg: 'bg-zinc-50 dark:bg-zinc-500/10',
  },
};

export const PaymentsTab: React.FC<{ patient: Patient }> = ({ patient }) => {
  const [payments, setPayments] = useState<Finance[]>([]);
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [editingPayment, setEditingPayment] = useState<Finance | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const legalPayer = extractPatientLegalPayer(patient);

  const [formData, setFormData] = useState({
    amount: '',
    date: toLocalDateString(),
    dueDate: toLocalDateString(),
    description: 'Pagamento de tratamento',
    paymentMethod: 'pix' as NonNullable<Finance['paymentMethod']>,
    paymentStatus: 'pago' as 'pago' | 'pendente',
    payerName: legalPayer.payerName,
    payerCpf: legalPayer.payerCpf,
    feePercent: '',
    responsibleDentistId: patient.responsibleDentistId || '',
  });
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [paymentToDelete, setPaymentToDelete] = useState<string | null>(null);
  const { addSyncTask } = useSync();
  const { printDocument } = usePrint();

  useEffect(() => {
    if (!auth.currentUser) return;

    const q = query(
      collection(db, 'finances'),
      where('dentistId', '==', auth.currentUser.uid),
      where('patientId', '==', patient.id),
      where('type', '==', 'income')
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const data = snapshot.docs.map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data(),
        })) as Finance[];
        const sortedData = data.sort((a, b) =>
          toLocalDateString(b.dueDate || b.date).localeCompare(
            toLocalDateString(a.dueDate || a.date)
          )
        );
        setPayments(sortedData);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'finances');
      }
    );

    const unsubDentists = onSnapshot(
      query(collection(db, 'dentists'), where('dentistId', '==', auth.currentUser.uid)),
      snapshot => {
        const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Dentist));
        setDentists(list.sort((a, b) => a.name.localeCompare(b.name)));
      }
    );

    return () => {
      unsubscribe();
      unsubDentists();
    };
  }, [patient.id]);

  const resetForm = () => {
    const defaultPayer = extractPatientLegalPayer(patient);
    setFormData({
      amount: '',
      date: toLocalDateString(),
      dueDate: toLocalDateString(),
      description: 'Pagamento de tratamento',
      paymentMethod: 'pix',
      paymentStatus: 'pago',
      payerName: defaultPayer.payerName,
      payerCpf: defaultPayer.payerCpf,
      feePercent: '',
      responsibleDentistId: patient.responsibleDentistId || '',
    });
  };

  const handleEdit = (payment: Finance) => {
    setEditingPayment(payment);
    setFormData({
      amount: payment.amount.toString(),
      date: toLocalDateString(payment.paidAt || payment.date),
      dueDate: toLocalDateString(payment.dueDate || payment.date),
      description: payment.description,
      paymentMethod: payment.paymentMethod || 'pix',
      paymentStatus: payment.paymentStatus === 'pendente' ? 'pendente' : 'pago',
      payerName: payment.payerName || legalPayer.payerName,
      payerCpf: payment.payerCpf || legalPayer.payerCpf,
      feePercent: payment.feePercent !== undefined ? String(payment.feePercent) : '',
      responsibleDentistId: payment.responsibleDentistId || patient.responsibleDentistId || '',
    });
    setReceiptFile(null);
    setIsAdding(true);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;

    const amount = parseFloat(formData.amount.replace(',', '.'));
    if (isNaN(amount) || amount <= 0) return;

    setIsSaving(true);

    let receiptUrl = editingPayment?.receiptUrl || '';
    if (receiptFile) {
      try {
        const fileRef = ref(
          storage,
          `receipts/${auth.currentUser.uid}/${patient.id}/${Date.now()}_${receiptFile.name}`
        );
        await uploadBytes(fileRef, receiptFile);
        receiptUrl = await getDownloadURL(fileRef);
      } catch (error) {
        console.error('Error uploading receipt:', error);
      }
    }

    const isPaid = formData.paymentStatus === 'pago';
    const rawFeePct = parseFloat((formData.feePercent || '0').replace(',', '.')) || 0;
    const {
      grossAmount: safeAmount,
      feePercent: feePct,
      feeAmount: feeAmt,
      netAmount: netAmt,
    } = calculateCardFeeBreakdown(amount, rawFeePct);

    const paymentData = stripUndefined({
      dentistId: auth.currentUser.uid,
      patientId: patient.id,
      amount: safeAmount,
      grossAmount: safeAmount,
      feePercent: feePct,
      feeAmount: feeAmt,
      netAmount: netAmt,
      responsibleDentistId: formData.responsibleDentistId || null,
      date: formData.date,
      dueDate: isPaid ? formData.dueDate || formData.date : formData.dueDate || formData.date,
      paidAt: isPaid ? formData.date : null,
      description: formData.description,
      type: 'income' as const,
      category: editingPayment?.category || 'Procedimento Clínico',
      paymentMethod: formData.paymentMethod,
      paymentStatus: formData.paymentStatus,
      payerName: formData.payerName.trim() || null,
      payerCpf: formData.payerCpf.trim() || null,
      receiptUrl: receiptUrl || undefined,
    });

    let savePromise;
    if (editingPayment) {
      savePromise = updateDoc(doc(db, 'finances', editingPayment.id), {
        ...paymentData,
        updatedAt: new Date().toISOString(),
      }).catch(error => {
        handleFirestoreError(error, OperationType.UPDATE, `finances/${editingPayment.id}`);
      });
    } else {
      savePromise = addDoc(collection(db, 'finances'), {
        ...paymentData,
        createdAt: new Date().toISOString(),
      }).catch(error => {
        handleFirestoreError(error, OperationType.CREATE, 'finances');
      });
    }

    addSyncTask(savePromise);
    setIsSaving(false);
    setIsAdding(false);
    setEditingPayment(null);
    setReceiptFile(null);
    resetForm();
  };

  const handleMarkAsPaid = (payment: Finance) => {
    const todayYmd = toLocalDateString();
    const savePromise = updateDoc(doc(db, 'finances', payment.id), {
      paymentStatus: 'pago',
      paidAt: todayYmd,
      date: todayYmd,
      updatedAt: new Date().toISOString(),
    }).catch(error => {
      handleFirestoreError(error, OperationType.UPDATE, `finances/${payment.id}`);
    });
    addSyncTask(savePromise);
  };

  const handlePrintReceipt = async (payment: Finance) => {
    if (!isFinancePaid(payment)) {
      showToast('Este lançamento está pendente. Dê baixa como Pago antes de emitir o recibo.');
      return;
    }

    let receiptNum = payment.receiptNumber;
    if (!receiptNum && auth.currentUser) {
      try {
        const uid = auth.currentUser.uid;
        const currentYear = new Date().getFullYear();
        const settingsRef = doc(db, 'clinic_settings', uid);
        const snap = await getDoc(settingsRef);
        const data = snap.exists() ? snap.data() : {};
        const seq =
          data.receiptYear === currentYear && typeof data.nextReceiptNumber === 'number'
            ? data.nextReceiptNumber
            : 1;
        receiptNum = `REC-${currentYear}-${String(seq).padStart(4, '0')}`;
        await Promise.all([
          updateDoc(doc(db, 'finances', payment.id), {
            receiptNumber: receiptNum,
            updatedAt: new Date().toISOString(),
          }),
          setDoc(
            settingsRef,
            {
              dentistId: uid,
              receiptYear: currentYear,
              nextReceiptNumber: seq + 1,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          ),
        ]);
      } catch (err) {
        console.error('Erro ao gerar número sequencial de recibo:', err);
        receiptNum = `REC-${(payment.id || '').slice(0, 6).toUpperCase()}`;
      }
    }

    printDocument({
      orientation: 'portrait',
      documentTitle: `Recibo - ${patient.name}`,
      content: (
        <ReceiptPrint
          receiptNumber={receiptNum}
          patientName={patient.name}
          patientCpf={patient.cpf}
          payerName={payment.payerName || legalPayer.payerName || undefined}
          payerCpf={payment.payerCpf || legalPayer.payerCpf || undefined}
          amount={payment.amount}
          date={payment.paidAt || payment.date}
          description={payment.description}
          paymentMethod={payment.paymentMethod}
          twoCopies={true}
        />
      ),
    });
  };

  const handleDelete = async (id: string) => {
    setPaymentToDelete(id);
  };

  const confirmDelete = () => {
    if (!paymentToDelete) return;

    const deletePromise = moveToTrash('finances', paymentToDelete).catch(error => {
      console.error('Erro ao excluir pagamento:', error);
      handleFirestoreError(error, OperationType.DELETE, `finances/${paymentToDelete}`);
    });

    addSyncTask(deletePromise);
    setPaymentToDelete(null);
  };

  const totalPaid = payments
    .filter(p => isFinancePaid(p))
    .reduce((acc, p) => acc + p.amount, 0);
  const totalPending = payments
    .filter(p => !isFinancePaid(p))
    .reduce((acc, p) => acc + p.amount, 0);
  const totalOverdue = payments
    .filter(p => isFinanceOverdue(p))
    .reduce((acc, p) => acc + p.amount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-text-primary">Histórico Financeiro</h2>
          <div className="flex flex-wrap gap-4 mt-1">
            <p className="text-sm text-text-secondary">
              Total Pago:{' '}
              <span className="font-bold text-emerald-600">
                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                  totalPaid
                )}
              </span>
            </p>
            {totalPending > 0 && (
              <p className="text-sm text-text-secondary">
                A Receber:{' '}
                <span className="font-bold text-amber-600">
                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                    totalPending
                  )}
                </span>
              </p>
            )}
            {totalOverdue > 0 && (
              <p className="text-sm text-text-secondary">
                Em Atraso:{' '}
                <span className="font-bold text-red-600">
                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                    totalOverdue
                  )}
                </span>
              </p>
            )}
          </div>
        </div>
        <button
          onClick={() => {
            setEditingPayment(null);
            setReceiptFile(null);
            resetForm();
            setIsAdding(true);
          }}
          className="flex items-center gap-2 bg-indigo-600 text-white px-4 py-2 rounded-xl hover:bg-indigo-700 transition-colors shadow-sm font-bold"
        >
          <Plus className="w-5 h-5" />
          Registrar Pagamento
        </button>
      </div>

      <AnimatePresence>
        {isAdding && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="bg-surface p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm"
          >
            <form
              onSubmit={handleSavePayment}
              className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-end"
            >
              <div>
                <label className="block text-xs font-semibold text-text-secondary uppercase mb-2">
                  Valor (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  disabled={isSaving}
                  value={formData.amount}
                  onChange={e => setFormData(prev => ({ ...prev, amount: e.target.value }))}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                  placeholder="0,00"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-text-secondary uppercase mb-2">
                  Situação
                </label>
                <select
                  value={formData.paymentStatus}
                  disabled={isSaving}
                  onChange={e =>
                    setFormData(prev => ({
                      ...prev,
                      paymentStatus: e.target.value as 'pago' | 'pendente',
                    }))
                  }
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                >
                  <option value="pago">Pago</option>
                  <option value="pendente">Pendente (A Receber)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-text-secondary uppercase mb-2">
                  {formData.paymentStatus === 'pendente' ? 'Vencimento' : 'Data do Pagamento'}
                </label>
                <input
                  type="date"
                  required
                  disabled={isSaving}
                  value={
                    formData.paymentStatus === 'pendente' ? formData.dueDate : formData.date
                  }
                  onChange={e =>
                    setFormData(prev =>
                      prev.paymentStatus === 'pendente'
                        ? { ...prev, dueDate: e.target.value }
                        : { ...prev, date: e.target.value }
                    )
                  }
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-text-secondary uppercase mb-2">
                  Forma de Pagamento
                </label>
                <select
                  value={formData.paymentMethod}
                  disabled={isSaving}
                  onChange={e =>
                    setFormData(prev => ({ ...prev, paymentMethod: e.target.value as any }))
                  }
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                >
                  {Object.entries(paymentMethodConfig).map(([key, config]) => (
                    <option key={key} value={key}>
                      {config.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-text-secondary uppercase mb-2">
                  Descrição
                </label>
                <input
                  type="text"
                  disabled={isSaving}
                  value={formData.description}
                  onChange={e => setFormData(prev => ({ ...prev, description: e.target.value }))}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                  placeholder="Ex: Pagamento de tratamento"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-secondary uppercase mb-2">
                  Pagador (se ≠ paciente)
                </label>
                <input
                  type="text"
                  disabled={isSaving}
                  value={formData.payerName}
                  onChange={e => setFormData(prev => ({ ...prev, payerName: e.target.value }))}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                  placeholder="Nome do responsável"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-secondary uppercase mb-2">
                  CPF do Pagador
                </label>
                <input
                  type="text"
                  disabled={isSaving}
                  value={formData.payerCpf}
                  onChange={e => setFormData(prev => ({ ...prev, payerCpf: e.target.value }))}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                  placeholder="000.000.000-00"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-secondary uppercase mb-2">
                  Taxa Cartão (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  disabled={isSaving}
                  value={formData.feePercent}
                  onChange={e => setFormData(prev => ({ ...prev, feePercent: e.target.value }))}
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                  placeholder="0"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-secondary uppercase mb-2">
                  Dentista Executor
                </label>
                <select
                  value={formData.responsibleDentistId}
                  disabled={isSaving}
                  onChange={e =>
                    setFormData(prev => ({ ...prev, responsibleDentistId: e.target.value }))
                  }
                  className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none disabled:opacity-50"
                >
                  <option value="">Titular / Padrão</option>
                  {dentists.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2 lg:col-span-2">
                <label className="block text-xs font-semibold text-text-secondary uppercase mb-2">
                  Comprovante (Imagem ou PDF)
                </label>
                <label className="flex items-center gap-2 px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-dashed border-zinc-300 dark:border-zinc-700 rounded-xl cursor-pointer hover:border-indigo-500 transition-colors text-xs text-text-secondary">
                  <Upload className="w-4 h-4 text-indigo-500 shrink-0" />
                  <span className="truncate">
                    {receiptFile
                      ? receiptFile.name
                      : editingPayment?.receiptUrl
                      ? 'Substituir comprovante anexado'
                      : 'Anexar comprovante...'}
                  </span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    disabled={isSaving}
                    onChange={e => setReceiptFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="md:col-span-2 flex gap-2 justify-end">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => {
                    setIsAdding(false);
                    setEditingPayment(null);
                    setReceiptFile(null);
                  }}
                  className="px-4 py-2.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 rounded-xl hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors disabled:opacity-50 font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="bg-indigo-600 text-white px-6 py-2.5 rounded-xl hover:bg-indigo-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 font-bold"
                >
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  {isSaving ? 'Salvando...' : editingPayment ? 'Salvar' : 'Adicionar'}
                </button>
              </div>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="bg-surface rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface border-b border-zinc-200 dark:border-zinc-800">
                <th className="px-6 py-4 text-xs font-bold text-text-secondary uppercase tracking-wider">
                  Status
                </th>
                <th className="px-6 py-4 text-xs font-bold text-text-secondary uppercase tracking-wider">
                  Data / Venc.
                </th>
                <th className="px-6 py-4 text-xs font-bold text-text-secondary uppercase tracking-wider">
                  Descrição
                </th>
                <th className="px-6 py-4 text-xs font-bold text-text-secondary uppercase tracking-wider">
                  Método
                </th>
                <th className="px-6 py-4 text-xs font-bold text-text-secondary uppercase tracking-wider">
                  Valor
                </th>
                <th className="px-6 py-4 text-xs font-bold text-text-secondary uppercase tracking-wider text-right">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-text-secondary italic">
                    Nenhum registro financeiro.
                  </td>
                </tr>
              ) : (
                payments.map((payment) => {
                  const method =
                    paymentMethodConfig[payment.paymentMethod || 'other'] ||
                    paymentMethodConfig.other;
                  const isPending = !isFinancePaid(payment);
                  const overdue = isFinanceOverdue(payment);

                  return (
                    <motion.tr
                      key={payment.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className={`hover:bg-zinc-50 dark:hover:bg-zinc-900/30 transition-colors ${
                        isPending ? 'bg-zinc-50/30 dark:bg-zinc-900/10' : ''
                      }`}
                    >
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold uppercase tracking-normal ${
                            overdue
                              ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                              : isPending
                              ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                          }`}
                        >
                          {overdue ? 'Atrasado' : isPending ? 'Pendente' : 'Pago'}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2 text-sm text-text-primary font-medium">
                          {isPending ? (
                            <Clock className="w-4 h-4 text-amber-500" />
                          ) : (
                            <Calendar className="w-4 h-4 text-text-secondary" />
                          )}
                          {formatDateBR(
                            isPending ? payment.dueDate || payment.date : payment.paidAt || payment.date
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1">
                          <p
                            className={`text-sm font-bold ${
                              isPending ? 'text-text-secondary' : 'text-text-primary'
                            }`}
                          >
                            {payment.description}
                          </p>
                          {payment.receiptNumber && (
                            <span className="text-[10px] font-mono tabular-nums text-text-secondary">
                              {payment.receiptNumber}
                            </span>
                          )}
                          {payment.receiptUrl && (
                            <a
                              href={payment.receiptUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline"
                            >
                              <FileText className="w-3 h-3" /> Ver comprovante
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${method.bg} ${method.color}`}
                        >
                          <method.icon className="w-3.5 h-3.5" />
                          {method.label}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span
                          className={`text-sm font-semibold ${
                            overdue
                              ? 'text-red-600'
                              : isPending
                              ? 'text-amber-600'
                              : 'text-emerald-600'
                          }`}
                        >
                          {new Intl.NumberFormat('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          }).format(payment.amount)}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-2">
                          {isPending && (
                            <button
                              onClick={() => handleMarkAsPaid(payment)}
                              className="flex items-center gap-1.5 bg-emerald-600 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-700 transition-colors text-xs font-bold shadow-sm"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Baixar
                            </button>
                          )}
                          {!isPending && (
                            <button
                              onClick={() => handlePrintReceipt(payment)}
                              className="p-2 text-zinc-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 rounded-xl transition-colors"
                              title="Emitir Recibo"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => handleEdit(payment)}
                            className="p-2 text-zinc-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 rounded-xl transition-colors"
                            title="Editar"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDelete(payment.id)}
                            className="p-2 text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-colors"
                            title="Excluir"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        isOpen={!!paymentToDelete}
        title="Excluir Registro"
        message="Deseja excluir este registro financeiro? Ele será movido para a lixeira."
        onConfirm={confirmDelete}
        onCancel={() => setPaymentToDelete(null)}
        variant="danger"
      />
    </div>
  );
};
