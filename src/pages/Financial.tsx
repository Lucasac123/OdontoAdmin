import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  doc,
  updateDoc,
  getDocs,
  setDoc,
  getDoc,
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType, moveToTrash } from '../firebase';
import { Finance, Dentist, SplitCategory, FixedExpense, CommissionMode } from '../types';
import {
  Plus,
  Trash2,
  DollarSign,
  TrendingUp,
  TrendingDown,
  PieChart,
  Edit2,
  Check,
  X,
  BarChart as BarChartIcon,
  User,
  Camera,
  AlertTriangle,
  Building,
  Zap,
  Calendar,
  CheckCircle2,
  XCircle,
  Printer,
  FileText,
  Download,
  Clock,
  MessageCircle,
  CalendarPlus,
  Layers,
  Loader2,
} from 'lucide-react';
import { AddFinanceForm, AddFinanceFormState } from '../components/patient/AddFinanceForm';
import { DentistRepasseCard } from '../components/financial/DentistRepasseCard';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { ConfirmModal } from '../components/ConfirmModal';
import { motion } from 'motion/react';
import { useSync } from '../context/SyncContext';
import { useAuth } from '../context/AuthContext';
import { usePrint } from '../context/PrintContext';
import { ReceiptPrint } from '../components/print/templates/ReceiptPrint';
import { TaxReportPrint } from '../components/print/templates/TaxReportPrint';
import {
  CommissionReportItem,
  CommissionReportPrint,
} from '../components/print/templates/CommissionReportPrint';
import { formatDateBR, translatePaymentMethod } from '../utils/printUtils';
import {
  calculateMoMChange,
  extractPatientLegalPayer,
  FINANCE_EXPENSE_CATEGORIES,
  FINANCE_INCOME_CATEGORIES,
  getFinanceCashMonth,
  getFinanceDueMonth,
  getPreviousYearMonth,
  getYearMonth,
  isFinanceOverdue,
  isFinancePaid,
  stripUndefined,
  toLocalDateString,
} from '../utils/financeUtils';
import { scanInvoiceWithAI } from '../utils/invoiceScanner';
import { showToast } from '../context/ToastContext';
import {
  buildPaidPeriodSummary,
  DEFAULT_FISCAL_SETTINGS,
  FISCAL_REGIME_FIELDS,
  FISCAL_REGIME_OPTIONS,
  FiscalSettings,
  getFiscalAvailability,
  listUnclassifiedFinances,
} from '../utils/fiscalReportUtils';
import {
  calculateDentistPoolInfo,
  calculateDentistRepasseSummary,
  clampPercent,
  getDentistDistributionPercentage,
  getPaidRepasseByDentistInMonth,
  isValidCommissionMode,
  roundCurrency,
} from '../utils/repasseUtils';

const DEFAULT_SPLITS: SplitCategory[] = [
  { id: '1', name: 'Dentista', percentage: 50 },
  { id: '2', name: 'Clínica', percentage: 30 },
  { id: '3', name: 'Laboratório', percentage: 20 },
];

const VARIABLE_EXPENSE_CATEGORIES = new Set([
  'Materiais Odontológicos',
  'Laboratório / Prótese',
  'Repasse / Comissões',
]);

interface PatientLookup {
  name: string;
  cpf?: string;
  phone?: string;
  responsibleDentistId?: string;
  payerName?: string;
  payerCpf?: string;
}

const createEmptyFinanceForm = (): AddFinanceFormState => {
  const today = toLocalDateString();
  return {
    description: '',
    amount: '',
    type: 'income',
    date: today,
    dueDate: today,
    patientId: '',
    paymentMethod: 'pix',
    paymentStatus: 'pago',
    category: FINANCE_INCOME_CATEGORIES[0],
    payerName: '',
    payerCpf: '',
    feePercent: '0',
    responsibleDentistId: '',
  };
};

export const Financial: React.FC = () => {
  const [finances, setFinances] = useState<Finance[]>([]);
  const [patients, setPatients] = useState<Record<string, PatientLookup>>({});
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpense[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [editingFinance, setEditingFinance] = useState<Finance | null>(null);
  const [newFinance, setNewFinance] = useState<AddFinanceFormState>(createEmptyFinanceForm);
  const [financeToDelete, setFinanceToDelete] = useState<Finance | null>(null);
  const [isScanningInvoice, setIsScanningInvoice] = useState(false);
  const [isGeneratingFixed, setIsGeneratingFixed] = useState(false);
  const [settlingDentistId, setSettlingDentistId] = useState<string | null>(null);

  // Persisted percentage splits & commission mode
  const [splits, setSplits] = useState<SplitCategory[]>(DEFAULT_SPLITS);
  const [commissionMode, setCommissionMode] = useState<CommissionMode>('production');
  const dentistSaveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const [isAddingSplit, setIsAddingSplit] = useState(false);
  const [newSplit, setNewSplit] = useState({ name: '', percentage: '' as number | '' });
  const [editingSplitId, setEditingSplitId] = useState<string | null>(null);
  const [editSplitData, setEditSplitData] = useState({ name: '', percentage: '' as number | '' });

  const [filter, setFilter] = useState<'all' | 'income' | 'expense' | 'pending' | 'overdue'>('all');
  const [selectedMonth, setSelectedMonth] = useState(() => toLocalDateString().substring(0, 7));
  const [valuationMode, setValuationMode] = useState<'monthly' | 'yearly'>('monthly');
  const { addSyncTask } = useSync();
  const { user } = useAuth();
  const { printDocument } = usePrint();

  const [inventoryValue, setInventoryValue] = useState(0);
  const [inventoryAssetsValue, setInventoryAssetsValue] = useState(0);
  const [fiscalSettings, setFiscalSettings] = useState<FiscalSettings>(DEFAULT_FISCAL_SETTINGS);
  const [assetsValue, setAssetsValue] = useState(0);
  const [valuationStartDate, setValuationStartDate] = useState<string | null>(null);
  const [valuationMultiple, setValuationMultiple] = useState<number>(2.5);
  const [isEditingAssets, setIsEditingAssets] = useState(false);
  const [isEditingValuationDate, setIsEditingValuationDate] = useState(false);
  const [isEditingMultiple, setIsEditingMultiple] = useState(false);
  const [tempAssetsValue, setTempAssetsValue] = useState('');
  const [tempValuationDate, setTempValuationDate] = useState('');
  const [tempMultiple, setTempMultiple] = useState('2.5');
  const [dentists, setDentists] = useState<Dentist[]>([]);

  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;
    let legacyChecked = false;

    const q = query(collection(db, 'finances'), where('dentistId', '==', uid));
    const unsubscribe = onSnapshot(
      q,
      snapshot => {
        const data = snapshot.docs.map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data(),
        })) as Finance[];
        data.sort((a, b) =>
          toLocalDateString(b.paidAt || b.dueDate || b.date).localeCompare(
            toLocalDateString(a.paidAt || a.dueDate || a.date)
          )
        );
        setFinances(data);
      },
      error => handleFirestoreError(error, OperationType.LIST, 'finances')
    );

    const patientsQuery = query(collection(db, 'patients'), where('dentistId', '==', uid));
    const unsubscribePatients = onSnapshot(patientsQuery, snapshot => {
      const map: Record<string, PatientLookup> = {};
      snapshot.docs.forEach(docSnap => {
        const data = docSnap.data();
        const legal = extractPatientLegalPayer(data);
        map[docSnap.id] = {
          name: data.name,
          cpf: data.cpf,
          phone: data.phone,
          responsibleDentistId: data.responsibleDentistId,
          payerName: legal.payerName,
          payerCpf: legal.payerCpf,
        };
      });
      setPatients(map);
    });

    const fixedQuery = query(collection(db, 'fixed_expenses'), where('dentistId', '==', uid));
    const unsubscribeFixed = onSnapshot(fixedQuery, snapshot => {
      setFixedExpenses(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as FixedExpense)));
    });

    const invQuery = query(collection(db, 'inventory'), where('dentistId', '==', uid));
    const unsubscribeInv = onSnapshot(invQuery, snapshot => {
      let consumo = 0;
      let patrimonio = 0;
      snapshot.docs.forEach(docSnap => {
        const item = docSnap.data();
        if (item.quantity && item.price) {
          const cat = (item.category || '').normalize('NFC').trim();
          const isPatrimonio =
            cat === 'Patrimônio' ||
            cat.toLowerCase().includes('patrim') ||
            cat === 'Patrimonio' ||
            cat.toLowerCase().includes('maquin');
          if (isPatrimonio) {
            patrimonio += item.quantity * item.price;
          } else {
            consumo += item.quantity * item.price;
          }
        }
      });
      setInventoryValue(consumo);
      setInventoryAssetsValue(patrimonio);
    });

    const settingsRef = doc(db, 'clinic_settings', uid);
    const unsubscribeSettings = onSnapshot(settingsRef, async docSnap => {
      const data = docSnap.exists() ? docSnap.data() : {};
      setAssetsValue(Number(data.assetsValue || 0));
      if (data.fiscalSettings && typeof data.fiscalSettings === 'object') {
        setFiscalSettings({ ...DEFAULT_FISCAL_SETTINGS, ...data.fiscalSettings });
      }
      setValuationStartDate(data.valuationStartDate || null);
      setValuationMultiple(
        typeof data.valuationMultiple === 'number' && data.valuationMultiple >= 0
          ? data.valuationMultiple
          : 2.5
      );
      if (isValidCommissionMode(data.commissionMode)) {
        setCommissionMode(data.commissionMode);
      }
      if (Array.isArray(data.splits) && data.splits.length > 0) {
        setSplits(data.splits);
      }

      if (
        !legacyChecked &&
        data.assetsValue === undefined &&
        data.valuationStartDate === undefined
      ) {
        legacyChecked = true;
        try {
          const legacySnap = await getDocs(
            query(collection(db, 'clinicSettings'), where('dentistId', '==', uid))
          );
          if (!legacySnap.empty) {
            const legacy = legacySnap.docs[0].data();
            if (legacy.assetsValue !== undefined || legacy.valuationStartDate !== undefined) {
              await setDoc(
                settingsRef,
                stripUndefined({
                  dentistId: uid,
                  assetsValue: legacy.assetsValue,
                  valuationStartDate: legacy.valuationStartDate,
                  updatedAt: new Date().toISOString(),
                }),
                { merge: true }
              );
            }
          }
        } catch (err) {
          console.warn('Migração de clinicSettings ignorada:', err);
        }
      }
    });

    const dentistsQuery = query(collection(db, 'dentists'), where('dentistId', '==', uid));
    const unsubscribeDentists = onSnapshot(dentistsQuery, snapshot => {
      const docs = snapshot.docs.map(docSnap => ({
        id: docSnap.id,
        ...docSnap.data(),
      })) as Dentist[];
      setDentists(docs.sort((a, b) => a.name.localeCompare(b.name)));
    });

    return () => {
      unsubscribe();
      unsubscribePatients();
      unsubscribeFixed();
      unsubscribeInv();
      unsubscribeSettings();
      unsubscribeDentists();
      Object.values(dentistSaveTimersRef.current).forEach(clearTimeout);
      dentistSaveTimersRef.current = {};
    };
  }, [user?.uid]);

  const saveClinicSettingsPatch = (patch: Record<string, any>) => {
    if (!auth.currentUser) return;
    const uid = auth.currentUser.uid;
    const promise = setDoc(
      doc(db, 'clinic_settings', uid),
      stripUndefined({
        dentistId: uid,
        ...patch,
        updatedAt: new Date().toISOString(),
      }),
      { merge: true }
    ).catch(error => {
      console.error('Error saving clinic_settings:', error);
    });
    addSyncTask(promise);
  };

  const persistSplits = (updatedSplits: SplitCategory[]) => {
    setSplits(updatedSplits);
    saveClinicSettingsPatch({ splits: updatedSplits });
  };

  const handleSaveAssets = () => {
    const val = parseFloat(tempAssetsValue);
    if (isNaN(val)) return;
    saveClinicSettingsPatch({ assetsValue: val });
    setIsEditingAssets(false);
  };

  const handleSaveValuationDate = () => {
    saveClinicSettingsPatch({ valuationStartDate: tempValuationDate });
    setIsEditingValuationDate(false);
  };

  const handleSaveMultiple = () => {
    const val = parseFloat(tempMultiple);
    if (isNaN(val) || val < 0) return;
    saveClinicSettingsPatch({ valuationMultiple: val });
    setIsEditingMultiple(false);
  };

  const handleScanInvoice = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsScanningInvoice(true);
    try {
      const scanned = await scanInvoiceWithAI(file);
      setEditingFinance(null);
      setNewFinance({
        ...createEmptyFinanceForm(),
        type: scanned.type,
        description: scanned.description,
        amount: scanned.amount > 0 ? String(scanned.amount) : '',
        date: scanned.dueDate,
        dueDate: scanned.dueDate,
        paymentStatus: 'pendente',
        category: scanned.category,
      });
      setIsAdding(true);
    } catch (err: any) {
      showToast(err?.message || 'Não foi possível ler a imagem. Insira os dados manualmente.');
    } finally {
      setIsScanningInvoice(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleOpenEdit = (finance: Finance) => {
    setEditingFinance(finance);
    const patientObj = finance.patientId ? patients[finance.patientId] : undefined;
    setNewFinance({
      description: finance.description,
      amount: String(finance.amount),
      type: finance.type,
      date: toLocalDateString(finance.paidAt || finance.date),
      dueDate: toLocalDateString(finance.dueDate || finance.date),
      patientId: finance.patientId || '',
      paymentMethod: finance.paymentMethod || 'pix',
      paymentStatus: finance.paymentStatus === 'pendente' ? 'pendente' : 'pago',
      category:
        finance.category ||
        (finance.type === 'income'
          ? FINANCE_INCOME_CATEGORIES[0]
          : FINANCE_EXPENSE_CATEGORIES[0]),
      payerName: finance.payerName || patientObj?.payerName || '',
      payerCpf: finance.payerCpf || patientObj?.payerCpf || '',
      feePercent: finance.feePercent !== undefined ? String(finance.feePercent) : '0',
      responsibleDentistId:
        finance.responsibleDentistId || patientObj?.responsibleDentistId || '',
    });
    setIsAdding(true);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || !newFinance.description || !newFinance.amount) return;
    const parsedAmount = parseFloat(newFinance.amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) return;

    const isPaid = newFinance.paymentStatus === 'pago';
    const feePct =
      newFinance.type === 'income'
        ? Math.max(0, parseFloat(newFinance.feePercent || '0') || 0)
        : 0;
    const feeAmt = Number(((parsedAmount * feePct) / 100).toFixed(2));
    const netAmt = Number((parsedAmount - feeAmt).toFixed(2));

    const payload = stripUndefined({
      dentistId: auth.currentUser.uid,
      patientId:
        newFinance.type === 'income' ? newFinance.patientId || null : null,
      responsibleDentistId:
        newFinance.type === 'income' ? newFinance.responsibleDentistId || null : null,
      description: newFinance.description.trim(),
      amount: parsedAmount,
      grossAmount: newFinance.type === 'income' ? parsedAmount : undefined,
      feePercent: newFinance.type === 'income' ? feePct : undefined,
      feeAmount: newFinance.type === 'income' ? feeAmt : undefined,
      netAmount: newFinance.type === 'income' ? netAmt : undefined,
      type: newFinance.type,
      category: newFinance.category,
      paymentMethod: newFinance.paymentMethod,
      paymentStatus: newFinance.paymentStatus,
      date: newFinance.date,
      dueDate: isPaid
        ? newFinance.dueDate || newFinance.date
        : newFinance.dueDate || newFinance.date,
      paidAt: isPaid ? newFinance.date : null,
      payerName:
        newFinance.type === 'income' && newFinance.payerName.trim()
          ? newFinance.payerName.trim()
          : null,
      payerCpf:
        newFinance.type === 'income' && newFinance.payerCpf.trim()
          ? newFinance.payerCpf.trim()
          : null,
      percentages: newFinance.type === 'income' ? JSON.stringify(splits) : null,
    });

    let savePromise;
    if (editingFinance) {
      savePromise = updateDoc(doc(db, 'finances', editingFinance.id), {
        ...payload,
        updatedAt: new Date().toISOString(),
      }).catch(error => {
        handleFirestoreError(error, OperationType.UPDATE, `finances/${editingFinance.id}`);
      });
    } else {
      savePromise = addDoc(collection(db, 'finances'), {
        ...payload,
        createdAt: new Date().toISOString(),
      }).catch(error => {
        handleFirestoreError(error, OperationType.CREATE, 'finances');
      });
    }

    addSyncTask(savePromise);
    setIsAdding(false);
    setEditingFinance(null);
    setNewFinance(createEmptyFinanceForm());
  };

  const togglePaymentStatus = async (finance: Finance) => {
    if (!auth.currentUser) return;
    const willBePaid = !isFinancePaid(finance);
    const todayYmd = toLocalDateString();
    const updatePromise = updateDoc(
      doc(db, 'finances', finance.id),
      stripUndefined({
        paymentStatus: willBePaid ? 'pago' : 'pendente',
        paidAt: willBePaid ? todayYmd : null,
        date: willBePaid ? todayYmd : finance.dueDate || finance.date,
        updatedAt: new Date().toISOString(),
      })
    ).catch(error =>
      handleFirestoreError(error, OperationType.UPDATE, `finances/${finance.id}`)
    );
    addSyncTask(updatePromise);
  };

  const handleDelete = async (finance: Finance) => {
    setFinanceToDelete(finance);
  };

  const confirmDelete = () => {
    if (!financeToDelete) return;
    const deletePromise = moveToTrash('finances', financeToDelete.id, financeToDelete).catch(
      error => {
        console.error('Erro ao excluir lançamento:', error);
        handleFirestoreError(error, OperationType.DELETE, `finances/${financeToDelete.id}`);
      }
    );
    addSyncTask(deletePromise);
    setFinanceToDelete(null);
  };

  const handleSendWhatsAppCharge = (finance: Finance) => {
    const patientObj = finance.patientId ? patients[finance.patientId] : undefined;
    if (!patientObj?.phone) {
      showToast('Este paciente não possui telefone cadastrado.');
      return;
    }
    const cleaned = patientObj.phone.replace(/\D/g, '');
    const phone = cleaned.startsWith('55') ? cleaned : `55${cleaned}`;
    const valueBRL = new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(finance.amount);
    const dueStr = formatDateBR(finance.dueDate || finance.date);
    const msg = `Olá, ${patientObj.name}! Passando para lembrar com carinho do vencimento (${dueStr}) referente a "${finance.description}" no valor de ${valueBRL}. Caso já tenha efetuado o pagamento, por favor desconsidere esta mensagem.`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  // --- Recurring Monthly Fixed Expenses Generation ---
  const pendingMonthlyFixedExpenses = useMemo(() => {
    return fixedExpenses.filter(exp => {
      if (exp.periodicity !== 'monthly') return false;
      const avg = (exp.minValue + exp.maxValue) / 2;
      if (avg <= 0) return false;
      const alreadyExists = finances.some(
        f => f.fixedExpenseId === exp.id && getFinanceDueMonth(f) === selectedMonth
      );
      return !alreadyExists;
    });
  }, [fixedExpenses, finances, selectedMonth]);

  const handleGenerateMonthlyFixedExpenses = async () => {
    if (!auth.currentUser || pendingMonthlyFixedExpenses.length === 0) return;
    setIsGeneratingFixed(true);
    try {
      const uid = auth.currentUser.uid;
      const dueYmd = `${selectedMonth}-10`;
      const promises = pendingMonthlyFixedExpenses.map(exp => {
        const avg = Number(((exp.minValue + exp.maxValue) / 2).toFixed(2));
        return addDoc(
          collection(db, 'finances'),
          stripUndefined({
            dentistId: uid,
            fixedExpenseId: exp.id,
            description: `${exp.name} (Mensal)`,
            amount: avg,
            type: 'expense' as const,
            category:
              exp.costType === 'variable'
                ? 'Energia / Água / Internet'
                : 'Aluguel / Condomínio',
            paymentStatus: 'pendente',
            paymentMethod: 'boleto',
            date: dueYmd,
            dueDate: dueYmd,
            paidAt: null,
            createdAt: new Date().toISOString(),
          })
        );
      });
      await Promise.all(promises);
    } catch (err) {
      console.error('Erro ao gerar despesas fixas do mês:', err);
      showToast('Erro ao gerar contas fixas do mês.');
    } finally {
      setIsGeneratingFixed(false);
    }
  };

  const handlePrintTaxReceipt = async (finance: Finance) => {
    if (!isFinancePaid(finance)) {
      showToast('Este lançamento ainda está pendente. Marque como Pago antes de emitir o recibo.');
      return;
    }

    const patientObj = finance.patientId ? patients[finance.patientId] : undefined;
    const patientName = patientObj?.name || 'Paciente não identificado';
    const patientCpf = patientObj?.cpf;

    let receiptNum = finance.receiptNumber;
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
          updateDoc(doc(db, 'finances', finance.id), {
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
        console.error('Erro ao gerar número de recibo:', err);
        receiptNum = `REC-${(finance.id || '').slice(0, 6).toUpperCase()}`;
      }
    }

    printDocument({
      orientation: 'portrait',
      documentTitle: `Recibo IR - ${patientName}`,
      content: (
        <ReceiptPrint
          receiptNumber={receiptNum}
          patientName={patientName}
          patientCpf={patientCpf}
          payerName={finance.payerName || patientObj?.payerName}
          payerCpf={finance.payerCpf || patientObj?.payerCpf}
          amount={finance.amount}
          date={finance.paidAt || finance.date}
          description={finance.description}
          paymentMethod={finance.paymentMethod}
          twoCopies={true}
        />
      ),
    });
  };

  // --- Cash Basis (Paid) vs Accrual/Forecast (Pending) Calculations ---
  const paidIncomesInMonth = finances.filter(
    f => f.type === 'income' && isFinancePaid(f) && getFinanceCashMonth(f) === selectedMonth
  );
  const paidExpensesInMonth = finances.filter(
    f => f.type === 'expense' && isFinancePaid(f) && getFinanceCashMonth(f) === selectedMonth
  );

  const pendingReceivablesInMonth = finances.filter(
    f => f.type === 'income' && !isFinancePaid(f) && getFinanceDueMonth(f) === selectedMonth
  );
  const pendingPayablesInMonth = finances.filter(
    f => f.type === 'expense' && !isFinancePaid(f) && getFinanceDueMonth(f) === selectedMonth
  );
  const overdueReceivables = finances.filter(f => f.type === 'income' && isFinanceOverdue(f));

  const totalIncome = paidIncomesInMonth.reduce((acc, curr) => acc + curr.amount, 0);
  const totalCardFees = paidIncomesInMonth.reduce(
    (acc, curr) => acc + (Number(curr.feeAmount) || 0),
    0
  );
  const netOperationalIncome = totalIncome - totalCardFees;
  const totalExpense = paidExpensesInMonth.reduce((acc, curr) => acc + curr.amount, 0);
  const balance = netOperationalIncome - totalExpense;

  const totalPendingReceivable = pendingReceivablesInMonth.reduce(
    (acc, curr) => acc + curr.amount,
    0
  );
  const totalPendingPayable = pendingPayablesInMonth.reduce((acc, curr) => acc + curr.amount, 0);
  const totalOverdueAmount = overdueReceivables.reduce((acc, curr) => acc + curr.amount, 0);
  const projectedBalance = balance + totalPendingReceivable - totalPendingPayable;

  // DRE Gerencial Calculations
  const dreVariableCosts = paidExpensesInMonth
    .filter(f => f.category && VARIABLE_EXPENSE_CATEGORIES.has(f.category))
    .reduce((acc, curr) => acc + curr.amount, 0);
  const dreFixedCosts = totalExpense - dreVariableCosts;
  const dreContributionMargin = netOperationalIncome - dreVariableCosts;
  const dreContributionPercent =
    netOperationalIncome > 0 ? (dreContributionMargin / netOperationalIncome) * 100 : 0;
  const dreEbitda = dreContributionMargin - dreFixedCosts;
  const dreEbitdaPercent = totalIncome > 0 ? (dreEbitda / totalIncome) * 100 : 0;

  // Previous month MoM real comparison
  const prevMonth = getPreviousYearMonth(selectedMonth);
  const prevMonthIncome = finances
    .filter(f => f.type === 'income' && isFinancePaid(f) && getFinanceCashMonth(f) === prevMonth)
    .reduce((acc, curr) => acc + curr.amount, 0);
  const prevMonthExpense = finances
    .filter(f => f.type === 'expense' && isFinancePaid(f) && getFinanceCashMonth(f) === prevMonth)
    .reduce((acc, curr) => acc + curr.amount, 0);

  const incomeMoM = calculateMoMChange(totalIncome, prevMonthIncome);
  const expenseMoM = calculateMoMChange(totalExpense, prevMonthExpense);

  // History list includes paid items in selectedMonth OR pending items due in selectedMonth
  const financesInMonth = finances.filter(f => {
    if (isFinancePaid(f)) {
      return getFinanceCashMonth(f) === selectedMonth;
    }
    return getFinanceDueMonth(f) === selectedMonth || getYearMonth(f.date) === selectedMonth;
  });

  const filteredFinances = (() => {
    if (filter === 'overdue') {
      return finances.filter(f => isFinanceOverdue(f));
    }
    if (filter === 'pending') {
      return financesInMonth.filter(f => !isFinancePaid(f));
    }
    if (filter === 'income') {
      return financesInMonth.filter(f => f.type === 'income');
    }
    if (filter === 'expense') {
      return financesInMonth.filter(f => f.type === 'expense');
    }
    return financesInMonth;
  })();

  const selectedPeriodLabel = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const dateObj = new Date(y || new Date().getFullYear(), (m || 1) - 1, 1);
    const label = dateObj.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }, [selectedMonth]);

  const handlePrintTaxReport = () => {
    // Same paid-period summary as the screen KPIs (paid income/expense/balance).
    const periodSummary = buildPaidPeriodSummary(finances, selectedMonth);
    const incomes = periodSummary.incomes.map(f => {
      const patientObj = f.patientId ? patients[f.patientId] : undefined;
      return {
        id: f.id,
        date: f.paidAt || f.date,
        patientName: patientObj?.name || 'Paciente não identificado',
        patientCpf: patientObj?.cpf,
        payerName: f.payerName || patientObj?.payerName,
        payerCpf: f.payerCpf || patientObj?.payerCpf,
        description: f.description,
        amount: f.amount,
      };
    });

    const expenses = periodSummary.expenses.map(f => ({
      id: f.id,
      date: f.paidAt || f.date,
      description: f.description,
      amount: f.amount,
    }));

    printDocument({
      orientation: 'portrait',
      documentTitle: `Resumo de Receitas e Despesas Pagas - ${selectedPeriodLabel}`,
      content: (
        <TaxReportPrint
          periodLabel={selectedPeriodLabel}
          incomes={incomes}
          expenses={expenses}
        />
      ),
    });
  };

  const handleExportCSV = () => {
    const rows = [...paidIncomesInMonth, ...paidExpensesInMonth].sort((a, b) =>
      toLocalDateString(a.paidAt || a.date).localeCompare(toLocalDateString(b.paidAt || b.date))
    );
    const escapeCsv = (val: unknown) => {
      const s = String(val ?? '').replace(/"/g, '""');
      return `"${s}"`;
    };
    const header = [
      'Data Pagamento',
      'Tipo',
      'Categoria',
      'Descrição',
      'Paciente',
      'Pagador',
      'CPF Pagador',
      'Recibo',
      'Método',
      'Taxa Cartão (R$)',
      'Valor Bruto (R$)',
    ];
    const lines = [
      header.map(escapeCsv).join(';'),
      ...rows.map(r => {
        const patientObj = r.patientId ? patients[r.patientId] : undefined;
        const signedAmount = r.type === 'income' ? r.amount : -r.amount;
        return [
          formatDateBR(r.paidAt || r.date, ''),
          r.type === 'income' ? 'Receita' : 'Despesa',
          r.category || '-',
          r.description,
          patientObj?.name || '-',
          r.payerName || patientObj?.payerName || patientObj?.name || '-',
          r.payerCpf || patientObj?.payerCpf || patientObj?.cpf || '-',
          r.receiptNumber || '-',
          translatePaymentMethod(r.paymentMethod),
          (Number(r.feeAmount) || 0).toFixed(2).replace('.', ','),
          signedAmount.toFixed(2).replace('.', ','),
        ]
          .map(escapeCsv)
          .join(';');
      }),
    ];

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `livro-caixa-${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // --- Production-based Dentist Commission Breakdown ---
  const dentistProductionMap = useMemo(() => {
    // Map patientId -> lab expense total in selectedMonth (paid or due in month) to avoid double counting
    const labCostByPatient: Record<string, number> = {};
    financesInMonth
      .filter(f => f.type === 'expense' && f.category === 'Laboratório / Prótese' && f.patientId)
      .forEach(f => {
        labCostByPatient[f.patientId!] = (labCostByPatient[f.patientId!] || 0) + f.amount;
      });

    const patientIncomeCounts: Record<string, number> = {};
    paidIncomesInMonth.forEach(f => {
      if (f.patientId) {
        patientIncomeCounts[f.patientId] = (patientIncomeCounts[f.patientId] || 0) + 1;
      }
    });

    const map: Record<
      string,
      {
        items: CommissionReportItem[];
        sourceFinances: Finance[];
        totalGross: number;
        totalFees: number;
        totalLab: number;
        totalBase: number;
        totalCommission: number;
        pendingCommission: number;
      }
    > = {};

    dentists.forEach(d => {
      map[d.id] = {
        items: [],
        sourceFinances: [],
        totalGross: 0,
        totalFees: 0,
        totalLab: 0,
        totalBase: 0,
        totalCommission: 0,
        pendingCommission: 0,
      };
    });

    paidIncomesInMonth.forEach(f => {
      const patientObj = f.patientId ? patients[f.patientId] : undefined;
      const execId = f.responsibleDentistId || patientObj?.responsibleDentistId;
      if (!execId || !map[execId]) return;
      const dentist = dentists.find(d => d.id === execId);
      const pct = dentist?.commissionPercentage || 0;
      const fee = Number(f.feeAmount) || 0;
      const labFromField = Number(f.labCostDeduction) || 0;
      const labFromPatient =
        f.patientId && patientIncomeCounts[f.patientId]
          ? (labCostByPatient[f.patientId] || 0) / patientIncomeCounts[f.patientId]
          : 0;
      const labCost = labFromField > 0 ? labFromField : labFromPatient;
      const netBase = Math.max(0, f.amount - fee - labCost);
      const commissionAmount = Number(((netBase * pct) / 100).toFixed(2));
      const settled = Boolean(f.commissionSettled);

      map[execId].items.push({
        id: f.id,
        date: f.paidAt || f.date,
        patientName: patientObj?.name || 'Paciente avulso',
        description: f.description,
        grossAmount: f.amount,
        feeAmount: fee,
        labCost,
        netBase,
        commissionAmount,
        settled,
      });
      map[execId].sourceFinances.push(f);
      map[execId].totalGross += f.amount;
      map[execId].totalFees += fee;
      map[execId].totalLab += labCost;
      map[execId].totalBase += netBase;
      map[execId].totalCommission += commissionAmount;
      if (!settled) {
        map[execId].pendingCommission += commissionAmount;
      }
    });

    return map;
  }, [dentists, paidIncomesInMonth, financesInMonth, patients]);

  const paidRepasseByDentist = useMemo(
    () => getPaidRepasseByDentistInMonth(finances, selectedMonth),
    [finances, selectedMonth]
  );

  const dentistPoolInfo = useMemo(
    () => calculateDentistPoolInfo(totalIncome, splits),
    [totalIncome, splits]
  );

  const getDentistSummary = (dentist: Dentist) => {
    const prod = dentistProductionMap[dentist.id];
    const paid = paidRepasseByDentist[dentist.id];
    return {
      prod,
      summary: calculateDentistRepasseSummary({
        dentist,
        dentistsCount: dentists.length,
        mode: commissionMode,
        productionTotalCommission: prod?.totalCommission || 0,
        productionPendingCommission: prod?.pendingCommission || 0,
        poolAmount: dentistPoolInfo.poolAmount,
        paidFixed: paid?.paidFixed || 0,
        paidPool: paid?.paidPool || 0,
      }),
    };
  };

  const handlePrintDentistCommission = (dentist: Dentist) => {
    const { prod, summary } = getDentistSummary(dentist);
    printDocument({
      orientation: 'portrait',
      documentTitle: `Repasse - ${dentist.name} (${selectedMonth})`,
      content: (
        <CommissionReportPrint
          periodLabel={selectedPeriodLabel}
          dentistName={dentist.name}
          dentistCro={dentist.cro}
          commissionPercent={summary.commissionPercent}
          items={prod?.items || []}
          mode={commissionMode}
          fixedAmount={summary.fixedAmount}
          poolTotalAmount={dentistPoolInfo.poolAmount}
          poolCategoryPercent={dentistPoolInfo.poolPercent}
          sharePercent={summary.sharePercent}
          shareAmount={summary.totalMonth}
          alreadyPaidAmount={summary.alreadyPaidAmount}
          pendingAmount={summary.pendingAmount}
        />
      ),
    });
  };

  const handleSettleDentistCommission = async (dentist: Dentist) => {
    const uid = auth.currentUser?.uid || user?.uid;
    if (!uid) return;
    const { prod, summary } = getDentistSummary(dentist);
    if (summary.pendingAmount <= 0) return;

    const dentistName = (dentist.name || 'Dentista').trim();
    const modeDescriptions: Record<CommissionMode, string> = {
      production: `Repasse de Comissão - ${dentistName} (${selectedPeriodLabel})`,
      fixed: `Repasse Fixo - ${dentistName} (${selectedPeriodLabel})`,
      mixed: `Repasse Misto (Fixo + Comissão) - ${dentistName} (${selectedPeriodLabel})`,
      global_split: `Repasse Distribuição Global - ${dentistName} (${selectedPeriodLabel})`,
      percentage_split: `Repasse Distribuição Percentual - ${dentistName} (${selectedPeriodLabel})`,
    };

    setSettlingDentistId(dentist.id);
    try {
      const todayYmd = toLocalDateString();
      const nowIso = new Date().toISOString();
      const financeRef = doc(collection(db, 'finances'));
      await setDoc(
        financeRef,
        stripUndefined({
          id: financeRef.id,
          dentistId: uid,
          patientId: null,
          responsibleDentistId: dentist.id,
          description: modeDescriptions[commissionMode],
          amount: Number(summary.pendingAmount.toFixed(2)),
          type: 'expense' as const,
          category: 'Repasse / Comissões',
          paymentStatus: 'pago',
          paymentMethod: 'transfer',
          percentages: null,
          date: todayYmd,
          dueDate: todayYmd,
          paidAt: todayYmd,
          repasseMode: commissionMode,
          repasseMonth: selectedMonth,
          repasseFixedAmount:
            commissionMode === 'fixed' || commissionMode === 'mixed'
              ? Number(summary.pendingFixedPortion.toFixed(2))
              : undefined,
          createdAt: nowIso,
        })
      );

      if ((commissionMode === 'production' || commissionMode === 'mixed') && prod) {
        const unsettled = prod.sourceFinances.filter(f => !f.commissionSettled);
        if (unsettled.length > 0) {
          await Promise.all(
            unsettled.map(f =>
              updateDoc(doc(db, 'finances', f.id), {
                commissionSettled: true,
                updatedAt: new Date().toISOString(),
              })
            )
          );
        }
      }
      showToast('Repasse registrado com sucesso!');
    } catch (err: any) {
      console.error('Erro ao liquidar repasse:', err);
      handleFirestoreError(err, OperationType.CREATE, 'finances');
      const code = typeof err?.code === 'string' ? err.code : '';
      if (code === 'permission-denied') {
        showToast(
          'Erro ao registrar pagamento do repasse: permissão negada no Firestore. Verifique as regras de segurança do Firebase.'
        );
      } else {
        showToast('Erro ao registrar pagamento do repasse.');
      }
    } finally {
      setSettlingDentistId(null);
    }
  };

  const totalPercentage = splits.reduce((acc, curr) => acc + curr.percentage, 0);

  // Cash-basis chart for last 6 months ending at selectedMonth
  const chartData = React.useMemo(() => {
    const months: { [key: string]: { name: string; income: number; expense: number } } = {};
    const [selY, selM] = selectedMonth.split('-').map(Number);
    const last6Months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(selY || new Date().getFullYear(), (selM || 1) - 1 - i, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }).reverse();

    last6Months.forEach(m => {
      const [year, month] = m.split('-');
      const monthName = new Date(parseInt(year), parseInt(month) - 1, 1).toLocaleDateString(
        'pt-BR',
        { month: 'short' }
      );
      months[m] = { name: monthName, income: 0, expense: 0 };
    });

    finances.forEach(f => {
      if (!isFinancePaid(f)) return;
      const monthKey = getFinanceCashMonth(f);
      if (months[monthKey]) {
        if (f.type === 'income') months[monthKey].income += f.amount;
        else months[monthKey].expense += f.amount;
      }
    });

    return Object.values(months);
  }, [finances, selectedMonth]);

  const handleAddSplit = () => {
    if (newSplit.name && newSplit.percentage !== '' && newSplit.percentage >= 0) {
      persistSplits([
        ...splits,
        {
          id: Date.now().toString(),
          name: newSplit.name,
          percentage: Number(newSplit.percentage),
        },
      ]);
      setIsAddingSplit(false);
      setNewSplit({ name: '', percentage: 0 });
    }
  };

  const handleDeleteSplit = (id: string) => {
    persistSplits(splits.filter(s => s.id !== id));
  };

  const startEditSplit = (split: SplitCategory) => {
    setEditingSplitId(split.id);
    setEditSplitData({ name: split.name, percentage: split.percentage });
  };

  const adjustTo100 = (id: string) => {
    const currentTotal = splits.reduce((acc, curr) => acc + curr.percentage, 0);
    const diff = 100 - currentTotal;
    persistSplits(
      splits.map(s =>
        s.id === id ? { ...s, percentage: Math.max(0, s.percentage + diff) } : s
      )
    );
  };

  const handleChangeCommissionMode = (mode: CommissionMode) => {
    setCommissionMode(mode);
    saveClinicSettingsPatch({ commissionMode: mode });
  };

  const handleUpdateDentistField = (
    id: string,
    field: 'commissionPercentage' | 'fixedAmount' | 'distributionPercentage',
    value: number,
    persistImmediately = false
  ) => {
    setDentists(prev => prev.map(d => (d.id === id ? { ...d, [field]: value } : d)));

    const timerKey = `${id}:${field}`;
    if (dentistSaveTimersRef.current[timerKey]) {
      clearTimeout(dentistSaveTimersRef.current[timerKey]);
      delete dentistSaveTimersRef.current[timerKey];
    }

    const persist = () => {
      const dentistRef = doc(db, 'dentists', id);
      addSyncTask(updateDoc(dentistRef, { [field]: value }).catch(console.error));
    };

    if (persistImmediately) {
      persist();
    } else {
      dentistSaveTimersRef.current[timerKey] = setTimeout(() => {
        delete dentistSaveTimersRef.current[timerKey];
        persist();
      }, 400);
    }
  };

  const adjustDentistDistributionTo100 = (id: string) => {
    const currentTotal = dentists.reduce(
      (acc, curr) => acc + getDentistDistributionPercentage(curr),
      0
    );
    const targetDentist = dentists.find(d => d.id === id);
    if (!targetDentist) return;
    const diff = 100 - currentTotal;
    const newPercentage = clampPercent(
      roundCurrency(getDentistDistributionPercentage(targetDentist) + diff)
    );
    handleUpdateDentistField(id, 'distributionPercentage', newPercentage, true);
  };

  const saveEditSplit = () => {
    if (
      editingSplitId &&
      editSplitData.name &&
      editSplitData.percentage !== '' &&
      editSplitData.percentage >= 0
    ) {
      persistSplits(
        splits.map(s =>
          s.id === editingSplitId
            ? {
                ...s,
                name: editSplitData.name,
                percentage: Number(editSplitData.percentage),
              }
            : s
        )
      );
      setEditingSplitId(null);
    }
  };

  // --- Realistic Clinic Valuation ---
  const paidFinancesAllTime = finances.filter(f => isFinancePaid(f));
  const totalAllTimeIncome = paidFinancesAllTime
    .filter(f => f.type === 'income')
    .reduce((acc, curr) => acc + curr.amount - (Number(curr.feeAmount) || 0), 0);
  const totalAllTimeExpense = paidFinancesAllTime
    .filter(f => f.type === 'expense')
    .reduce((acc, curr) => acc + curr.amount, 0);
  const totalAllTimeNetProfit = totalAllTimeIncome - totalAllTimeExpense;

  const firstFinanceDate = (() => {
    if (valuationStartDate) {
      const [y, m] = valuationStartDate.split('-').map(Number);
      if (y && m) return new Date(y, m - 1, 1);
    }
    if (paidFinancesAllTime.length > 0) {
      const earliest = paidFinancesAllTime.reduce((min, cur) =>
        toLocalDateString(cur.paidAt || cur.date) < toLocalDateString(min.paidAt || min.date)
          ? cur
          : min
      );
      const ymd = toLocalDateString(earliest.paidAt || earliest.date);
      const [y, m] = ymd.split('-').map(Number);
      return new Date(y, m - 1, 1);
    }
    return new Date();
  })();

  const nowDate = new Date();
  const monthsSinceStart = Math.max(
    1,
    (nowDate.getFullYear() - firstFinanceDate.getFullYear()) * 12 +
      (nowDate.getMonth() - firstFinanceDate.getMonth()) +
      1
  );

  const averageMonthlyNetProfit = totalAllTimeNetProfit / monthsSinceStart;
  const annualizedNetProfit = Math.max(0, averageMonthlyNetProfit * 12);
  const tangibleAssetsTotal = inventoryValue + assetsValue + inventoryAssetsValue;
  const operationalValuation = annualizedNetProfit * valuationMultiple;
  const companyValuation = tangibleAssetsTotal + operationalValuation;
  const displayedNetProfitAvg =
    valuationMode === 'monthly' ? averageMonthlyNetProfit : averageMonthlyNetProfit * 12;

  const fiscalAvailability = getFiscalAvailability(fiscalSettings);
  const fiscalFields = FISCAL_REGIME_FIELDS[fiscalSettings.regime];
  const unclassifiedPaidInPeriod = listUnclassifiedFinances([
    ...paidIncomesInMonth,
    ...paidExpensesInMonth,
  ]);
  const handleSaveFiscalSettings = () => {
    saveClinicSettingsPatch({ fiscalSettings });
    showToast('Configuração fiscal salva (simulação — nenhum imposto é calculado ainda).');
  };
  const setFiscalNumber = (field: 'baseYear' | 'inssMonthly' | 'dependents' | 'deductibleExpensesAnnual' | 'grossRevenueAccumulated' | 'payrollMonthly', value: string) => {
    setFiscalSettings(prev => ({ ...prev, [field]: value === '' ? '' : Number(value) }));
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 mb-4 sm:mb-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-text-primary tracking-tight">
            Financeiro
          </h1>
          <p className="text-xs sm:text-sm text-text-secondary mt-1">
            Gestão inteligente em regime de caixa, DRE e repasses do seu consultório
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full lg:w-auto">
          <div className="relative w-full sm:w-auto">
            <input
              type="month"
              value={selectedMonth}
              onChange={e => setSelectedMonth(e.target.value)}
              className="bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2 text-xs font-semibold uppercase tracking-wider text-text-primary focus:ring-2 focus:ring-indigo-500 w-full sm:w-auto appearance-none cursor-pointer shadow-xs transition-colors hover:border-zinc-300 dark:hover:border-zinc-700"
            />
          </div>

          {pendingMonthlyFixedExpenses.length > 0 && (
            <button
              onClick={handleGenerateMonthlyFixedExpenses}
              disabled={isGeneratingFixed}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 px-3.5 py-2 rounded-xl hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors text-xs font-semibold shadow-xs disabled:opacity-60"
              title="Gerar contas a pagar a partir dos custos fixos mensais da Precificação"
            >
              {isGeneratingFixed ? (
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
              ) : (
                <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>Lançar Fixos ({pendingMonthlyFixedExpenses.length})</span>
            </button>
          )}

          <div className="grid grid-cols-3 sm:grid-cols-[repeat(3,minmax(max-content,1fr))] gap-2 sm:gap-2.5 w-full sm:w-auto items-stretch shrink-0">
            <label
              className="w-full h-full min-h-[42px] sm:min-h-[36px] flex items-center justify-center gap-1.5 bg-zinc-100 dark:bg-zinc-800/80 text-text-secondary hover:text-text-primary px-2.5 sm:px-3.5 py-2 rounded-xl hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors text-xs leading-tight sm:leading-normal font-medium border border-zinc-200 dark:border-zinc-700/60 shadow-xs cursor-pointer text-center sm:whitespace-nowrap"
              title="Escanear Nota Fiscal, Boleto ou Recibo com IA"
            >
              {isScanningInvoice ? (
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isScanningInvoice ? 'Lendo...' : 'Escanear'}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleScanInvoice}
                disabled={isScanningInvoice}
              />
            </label>

            <button
              onClick={handleExportCSV}
              className="w-full h-full min-h-[42px] sm:min-h-[36px] flex items-center justify-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 px-2.5 sm:px-3.5 py-2 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors text-xs leading-tight sm:leading-normal font-semibold shadow-xs text-center sm:whitespace-nowrap"
              title="Exportar Livro Caixa do mês em CSV (Excel)"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>CSV</span>
            </button>

            <button
              onClick={handlePrintTaxReport}
              className="w-full h-full min-h-[42px] sm:min-h-[36px] flex items-center justify-center gap-1.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 px-2.5 sm:px-3.5 py-2 rounded-xl hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors text-xs leading-tight sm:leading-normal font-semibold shadow-xs text-center sm:whitespace-nowrap"
              title="Imprimir resumo de receitas e despesas pagas do período (sem cálculo de imposto)"
            >
              <Printer className="w-3.5 h-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span>Resumo do período</span>
            </button>
          </div>

          <AddFinanceForm
            isAdding={isAdding}
            setIsAdding={setIsAdding}
            newFinance={newFinance}
            setNewFinance={setNewFinance}
            patients={patients}
            dentists={dentists}
            splits={splits}
            handleAdd={handleAdd}
            editingFinance={editingFinance}
            onCancelEdit={() => {
              setEditingFinance(null);
              setNewFinance(createEmptyFinanceForm());
            }}
            onOpenNew={() => {
              setEditingFinance(null);
              setNewFinance(createEmptyFinanceForm());
              setIsAdding(true);
            }}
          />
        </div>
      </div>

      {/* Fiscal module preparation: settings only, no official tax calculation yet */}
      <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-surface p-4 sm:p-5 space-y-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-bold text-text-primary">Módulo fiscal — preparação</h2>
          <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-black uppercase tracking-wider">
            {fiscalAvailability.mode === 'simulation_off' ? 'Simulação desligada' : 'Simulação'}
          </span>
          <span className="text-[11px] text-text-secondary">Nenhum imposto é calculado. Preparação da ferramenta — não é consultoria fiscal.</span>
        </div>
        <p className="text-xs text-text-secondary leading-snug">
          O cálculo só vira oficial quando você escolher o regime, informar o ano-base, um contador confirmar e a tabela oficial daquele ano estiver carregada. Até lá, nada é presumido. Itens pendentes: {fiscalAvailability.reasons.join(' ')}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="block">
            <span className="font-semibold text-text-secondary">Regime</span>
            <select value={fiscalSettings.regime} onChange={e => setFiscalSettings(prev => ({ ...prev, regime: e.target.value as FiscalSettings['regime'] }))} className="mt-1 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2">
              {FISCAL_REGIME_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value} disabled={opt.disabled}>{opt.label}{opt.disabled ? ' (indisponível)' : ''}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="font-semibold text-text-secondary">Ano-base</span>
            <input type="number" min="2000" max="2100" value={fiscalSettings.baseYear} onChange={e => setFiscalNumber('baseYear', e.target.value)} placeholder="Ex.: 2026" className="mt-1 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2" />
          </label>
          {fiscalFields.includes('municipality') && (
            <label className="block">
              <span className="font-semibold text-text-secondary">Município</span>
              <input type="text" value={fiscalSettings.municipality} onChange={e => setFiscalSettings(prev => ({ ...prev, municipality: e.target.value }))} className="mt-1 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2" />
            </label>
          )}
          {fiscalFields.includes('annex') && (
            <label className="block">
              <span className="font-semibold text-text-secondary">Anexo (a confirmar)</span>
              <input type="text" value={fiscalSettings.annex} onChange={e => setFiscalSettings(prev => ({ ...prev, annex: e.target.value }))} placeholder="Informe com seu contador" className="mt-1 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2" />
            </label>
          )}
          {fiscalFields.includes('inssMonthly') && (
            <label className="block">
              <span className="font-semibold text-text-secondary">INSS mensal (R$)</span>
              <input type="number" min="0" step="0.01" value={fiscalSettings.inssMonthly} onChange={e => setFiscalNumber('inssMonthly', e.target.value)} className="mt-1 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2" />
            </label>
          )}
          {fiscalFields.includes('dependents') && (
            <label className="block">
              <span className="font-semibold text-text-secondary">Dependentes</span>
              <input type="number" min="0" step="1" value={fiscalSettings.dependents} onChange={e => setFiscalNumber('dependents', e.target.value)} className="mt-1 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2" />
            </label>
          )}
          {fiscalFields.includes('deductibleExpensesAnnual') && (
            <label className="block">
              <span className="font-semibold text-text-secondary">Despesas dedutíveis no ano (R$)</span>
              <input type="number" min="0" step="0.01" value={fiscalSettings.deductibleExpensesAnnual} onChange={e => setFiscalNumber('deductibleExpensesAnnual', e.target.value)} className="mt-1 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2" />
            </label>
          )}
          {fiscalFields.includes('grossRevenueAccumulated') && (
            <label className="block">
              <span className="font-semibold text-text-secondary">Receita bruta acumulada (R$)</span>
              <input type="number" min="0" step="0.01" value={fiscalSettings.grossRevenueAccumulated} onChange={e => setFiscalNumber('grossRevenueAccumulated', e.target.value)} className="mt-1 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2" />
            </label>
          )}
          {fiscalFields.includes('payrollMonthly') && (
            <label className="block">
              <span className="font-semibold text-text-secondary">Folha mensal (R$)</span>
              <input type="number" min="0" step="0.01" value={fiscalSettings.payrollMonthly} onChange={e => setFiscalNumber('payrollMonthly', e.target.value)} className="mt-1 w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2" />
            </label>
          )}
        </div>
        <p className="text-[11px] text-text-secondary">
          {FISCAL_REGIME_OPTIONS.find(o => o.value === fiscalSettings.regime)?.availabilityNote}
        </p>
        <label className="flex items-center gap-2 text-xs text-text-primary cursor-pointer">
          <input type="checkbox" checked={fiscalSettings.accountantConfirmed} onChange={e => setFiscalSettings(prev => ({ ...prev, accountantConfirmed: e.target.checked }))} className="rounded" />
          Contador confirmou regime, anexo (se houver), ano-base e deduções
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={handleSaveFiscalSettings} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold">Salvar configuração fiscal</button>
          <span className="text-[11px] text-text-secondary">
            Lançamentos pagos do período sem classificação fiscal para revisar: <strong>{unclassifiedPaidInPeriod.length}</strong> (nunca classificados em silêncio).
          </span>
        </div>
        {unclassifiedPaidInPeriod.length > 0 && (
          <ul className="text-[11px] text-text-secondary list-disc pl-5">
            {unclassifiedPaidInPeriod.slice(0, 5).map(f => (
              <li key={f.id}>{f.description || 'Lançamento sem descrição'} — R$ {Number(f.amount || 0).toFixed(2)}</li>
            ))}
          </ul>
        )}
      </section>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          whileHover={{ y: -6 }}
          className="premium-card p-8 relative overflow-hidden group border-emerald-500/10"
        >
          <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
            <TrendingUp size={120} className="text-emerald-500" />
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-emerald-500/20" />
          <div className="relative z-10">
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <TrendingUp className="w-6 h-6" />
              </div>
              <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-normal">
                Receitas (Caixa)
              </h3>
            </div>
            <p className="text-2xl sm:text-3xl lg:text-4xl font-semibold text-emerald-600 dark:text-emerald-400 tracking-tight">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                totalIncome
              )}
            </p>
            <div className="flex items-center gap-2 mt-4">
              <span
                className={`text-[10px] font-semibold px-2.5 py-1 rounded-lg border ${
                  incomeMoM.isUp
                    ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
                    : 'bg-red-500/10 text-red-600 border-red-500/20'
                }`}
              >
                {incomeMoM.label}
              </span>
              <p className="text-[10px] text-text-secondary font-semibold uppercase tracking-normal">
                vs. mês anterior
              </p>
            </div>
            {(totalPendingReceivable > 0 || totalOverdueAmount > 0) && (
              <div className="mt-3 pt-3 border-t border-zinc-200/60 dark:border-zinc-800/80 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                {totalPendingReceivable > 0 && (
                  <span className="text-amber-600 dark:text-amber-400 font-bold">
                    A receber:{' '}
                    {new Intl.NumberFormat('pt-BR', {
                      style: 'currency',
                      currency: 'BRL',
                    }).format(totalPendingReceivable)}
                  </span>
                )}
                {totalOverdueAmount > 0 && (
                  <span className="text-red-600 dark:text-red-400 font-bold">
                    Em atraso:{' '}
                    {new Intl.NumberFormat('pt-BR', {
                      style: 'currency',
                      currency: 'BRL',
                    }).format(totalOverdueAmount)}
                  </span>
                )}
              </div>
            )}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          whileHover={{ y: -6 }}
          className="premium-card p-8 relative overflow-hidden group border-red-500/10"
        >
          <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
            <TrendingDown size={120} className="text-red-500" />
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-red-500/20" />
          <div className="relative z-10">
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-red-500/10 flex items-center justify-center text-red-600 dark:text-red-400">
                <TrendingDown className="w-6 h-6" />
              </div>
              <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-normal">
                Despesas (Pagas)
              </h3>
            </div>
            <p className="text-2xl sm:text-3xl lg:text-4xl font-semibold text-red-600 dark:text-red-400 tracking-tight">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                totalExpense
              )}
            </p>
            <div className="flex items-center gap-2 mt-4">
              <span
                className={`text-[10px] font-semibold px-2.5 py-1 rounded-lg border ${
                  !expenseMoM.isUp
                    ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
                    : 'bg-red-500/10 text-red-600 border-red-500/20'
                }`}
              >
                {expenseMoM.label}
              </span>
              <p className="text-[10px] text-text-secondary font-semibold uppercase tracking-normal">
                vs. mês anterior
              </p>
            </div>
            {totalPendingPayable > 0 && (
              <div className="mt-3 pt-3 border-t border-zinc-200/60 dark:border-zinc-800/80 text-[11px]">
                <span className="text-amber-600 dark:text-amber-400 font-bold">
                  A pagar no mês:{' '}
                  {new Intl.NumberFormat('pt-BR', {
                    style: 'currency',
                    currency: 'BRL',
                  }).format(totalPendingPayable)}
                </span>
              </div>
            )}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          whileHover={{ y: -6 }}
          className="premium-card p-8 relative overflow-hidden group border-indigo-500/10"
        >
          <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity">
            <DollarSign size={120} className="text-indigo-500" />
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-indigo-500/20" />
          <div className="relative z-10">
            <div className="flex items-center gap-4 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <DollarSign className="w-6 h-6" />
              </div>
              <h3 className="text-xs font-semibold text-text-secondary uppercase tracking-normal">
                Saldo Realizado
              </h3>
            </div>
            <p
              className={`text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight ${
                balance >= 0 ? 'text-text-primary' : 'text-red-600 dark:text-red-400'
              }`}
            >
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                balance
              )}
            </p>
            <div className="flex items-center gap-2 mt-4">
              <div
                className={`w-2 h-2 rounded-full ${
                  balance >= 0 ? 'bg-emerald-500' : 'bg-red-500'
                }`}
              />
              <p className="text-[10px] text-text-secondary font-semibold uppercase tracking-normal">
                {totalCardFees > 0
                  ? `Líquido após ${new Intl.NumberFormat('pt-BR', {
                      style: 'currency',
                      currency: 'BRL',
                    }).format(totalCardFees)} de taxas`
                  : 'Caixa efetivo do mês'}
              </p>
            </div>
            {(totalPendingReceivable > 0 || totalPendingPayable > 0) && (
              <div className="mt-3 pt-3 border-t border-zinc-200/60 dark:border-zinc-800/80 text-[11px]">
                <span className="text-text-secondary font-bold">
                  Saldo previsto:{' '}
                  <strong className="text-indigo-600 dark:text-indigo-400">
                    {new Intl.NumberFormat('pt-BR', {
                      style: 'currency',
                      currency: 'BRL',
                    }).format(projectedBalance)}
                  </strong>
                </span>
              </div>
            )}
          </div>
        </motion.div>
      </div>

      {/* DRE Gerencial Odontológico */}
      <div className="premium-card p-5 sm:p-6 !translate-y-0 hover:!shadow-premium">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-semibold text-text-primary tracking-tight leading-tight">
                DRE Gerencial — {selectedPeriodLabel}
              </h3>
              <p className="text-[9px] sm:text-[10px] text-text-secondary font-bold uppercase tracking-normal leading-snug mt-0.5">
                Demonstrativo de Resultado em Regime de Caixa
              </p>
            </div>
          </div>
          <span
            className={`self-start sm:self-auto shrink-0 ml-[52px] sm:ml-0 px-3 py-1 rounded-full text-[11px] sm:text-xs font-semibold whitespace-nowrap ${
              dreEbitda >= 0
                ? 'bg-emerald-500/10 text-emerald-600'
                : 'bg-red-500/10 text-red-600'
            }`}
          >
            Margem Líquida: {dreEbitdaPercent.toFixed(1)}%
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-100 dark:border-zinc-800">
            <span className="text-[9px] font-semibold uppercase text-text-secondary block">
              (+) Receita Bruta
            </span>
            <span className="text-sm font-semibold text-emerald-600 mt-1 block">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                totalIncome
              )}
            </span>
          </div>
          <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-100 dark:border-zinc-800">
            <span className="text-[9px] font-semibold uppercase text-text-secondary block">
              (-) Taxas Cartão
            </span>
            <span className="text-sm font-semibold text-red-500 mt-1 block">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                totalCardFees
              )}
            </span>
          </div>
          <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-100 dark:border-zinc-800">
            <span className="text-[9px] font-semibold uppercase text-text-secondary block">
              (=) Rec. Líquida
            </span>
            <span className="text-sm font-semibold text-text-primary mt-1 block">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                netOperationalIncome
              )}
            </span>
          </div>
          <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-100 dark:border-zinc-800">
            <span className="text-[9px] font-semibold uppercase text-text-secondary block">
              (-) Custos Variáveis
            </span>
            <span className="text-sm font-semibold text-orange-600 mt-1 block">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                dreVariableCosts
              )}
            </span>
          </div>
          <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50">
            <span className="text-[9px] font-semibold uppercase text-indigo-700 dark:text-indigo-300 block">
              (=) Margem Contrib.
            </span>
            <span className="text-sm font-semibold text-indigo-700 dark:text-indigo-300 mt-1 block">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                dreContributionMargin
              )}{' '}
              <span className="text-[10px]">({dreContributionPercent.toFixed(0)}%)</span>
            </span>
          </div>
          <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-100 dark:border-zinc-800">
            <span className="text-[9px] font-semibold uppercase text-text-secondary block">
              (-) Despesas Fixas
            </span>
            <span className="text-sm font-semibold text-red-600 mt-1 block">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                dreFixedCosts
              )}
            </span>
          </div>
          <div
            className={`p-3.5 rounded-2xl border ${
              dreEbitda >= 0
                ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/50'
                : 'bg-red-50/80 dark:bg-red-950/30 border-red-200 dark:border-red-800/50'
            }`}
          >
            <span className="text-[9px] font-semibold uppercase text-text-secondary block">
              (=) EBITDA / Lucro
            </span>
            <span
              className={`text-sm font-semibold mt-1 block ${
                dreEbitda >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600'
              }`}
            >
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                dreEbitda
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Chart + Valuation */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 premium-card p-5 sm:p-6 !translate-y-0 hover:!shadow-premium">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 shrink-0 rounded-xl bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <BarChartIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-semibold text-text-primary tracking-tight leading-tight">
                  Fluxo de Caixa Realizado
                </h3>
                <p className="text-[9px] sm:text-[10px] text-text-secondary font-bold uppercase tracking-normal leading-snug mt-0.5">
                  Entradas e saídas pagas nos últimos 6 meses
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3.5 shrink-0 pl-[52px] sm:pl-0">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 shrink-0 rounded-full bg-emerald-500" />
                <span className="text-[10px] font-bold uppercase text-text-secondary tracking-wider whitespace-nowrap">
                  Receitas
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 shrink-0 rounded-full bg-red-500" />
                <span className="text-[10px] font-bold uppercase text-text-secondary tracking-wider whitespace-nowrap">
                  Despesas
                </span>
              </div>
            </div>
          </div>
          <div className="h-[300px] md:h-[400px] w-full min-h-[300px]">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                  <CartesianGrid
                    strokeDasharray="4 4"
                    vertical={false}
                    stroke="rgba(0,0,0,0.05)"
                  />
                  <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#71717a', fontSize: 10, fontWeight: 700 }}
                    dy={15}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#71717a', fontSize: 10, fontWeight: 700 }}
                    tickFormatter={value =>
                      `${value >= 1000 ? (value / 1000).toFixed(0) + 'k' : value}`
                    }
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(0,0,0,0.02)' }}
                    contentStyle={{
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-zinc-200)',
                      borderRadius: '20px',
                      boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                      padding: '16px',
                    }}
                    itemStyle={{ padding: '4px 0' }}
                    formatter={(value: number) => [
                      new Intl.NumberFormat('pt-BR', {
                        style: 'currency',
                        currency: 'BRL',
                      }).format(value),
                      '',
                    ]}
                  />
                  <Bar
                    dataKey="income"
                    name="Receitas"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                    barSize={24}
                    activeBar={{ fill: '#059669' }}
                  />
                  <Bar
                    dataKey="expense"
                    name="Despesas"
                    fill="#ef4444"
                    radius={[4, 4, 0, 0]}
                    barSize={24}
                    activeBar={{ fill: '#dc2626' }}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-full text-sm text-text-secondary">
                Nenhum dado disponível para o gráfico
              </div>
            )}
          </div>
        </div>

        <div className="premium-card p-8 !translate-y-0 hover:!shadow-premium flex flex-col h-full border-indigo-500/10">
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 ${
              isEditingValuationDate ? 'flex-wrap' : ''
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 shrink-0 rounded-2xl bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <Building className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xl font-semibold text-text-primary tracking-tight leading-tight">
                  Avaliação do Consultório
                </h3>
                <p className="text-xs text-text-secondary font-bold uppercase tracking-normal">
                  Tangível + {valuationMultiple}x Lucro Anual
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto shrink-0 flex-nowrap">
              {isEditingValuationDate ? (
                <div className="flex items-center gap-1 bg-zinc-100 dark:bg-zinc-800 p-1 rounded-lg h-8">
                  <input
                    type="month"
                    value={tempValuationDate}
                    onChange={e => setTempValuationDate(e.target.value)}
                    className="bg-transparent border-none text-[10px] font-semibold uppercase outline-none text-text-primary"
                  />
                  <button
                    onClick={handleSaveValuationDate}
                    className="p-1 text-emerald-600 hover:bg-emerald-500/10 rounded"
                  >
                    <Check className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => setIsEditingValuationDate(false)}
                    className="p-1 text-text-secondary hover:bg-zinc-500/10 rounded"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    setTempValuationDate(
                      valuationStartDate || toLocalDateString().substring(0, 7)
                    );
                    setIsEditingValuationDate(true);
                  }}
                  className="h-8 w-8 shrink-0 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800 rounded-lg text-text-secondary hover:text-indigo-600 transition-colors"
                  title="Configurar data de início para média"
                >
                  <Calendar className="w-4 h-4" />
                </button>
              )}
              <button
                onClick={() =>
                  setValuationMode(valuationMode === 'monthly' ? 'yearly' : 'monthly')
                }
                className="h-8 px-3 shrink-0 whitespace-nowrap flex items-center justify-center bg-zinc-100 dark:bg-zinc-800 rounded-lg text-[10px] font-semibold uppercase tracking-normal text-text-secondary hover:text-text-primary transition-colors"
              >
                {valuationMode === 'monthly' ? 'Mensal' : 'Anual'}
              </button>
            </div>
          </div>

          <div className="flex-1 flex flex-col justify-center">
            <p className="text-4xl font-semibold text-indigo-600 dark:text-indigo-400 tracking-tight mb-6 text-center">
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                companyValuation
              )}
            </p>

            <div className="space-y-3">
              <div className="flex justify-between items-center p-3.5 bg-zinc-50 dark:bg-zinc-900/50 rounded-2xl border border-zinc-100 dark:border-zinc-800">
                <span className="text-xs font-bold text-text-secondary uppercase tracking-normal">
                  Lucro Líq. ({valuationMode === 'monthly' ? 'Médio/Mês' : 'Anualizado'})
                </span>
                <span
                  className={`font-semibold ${
                    displayedNetProfitAvg >= 0 ? 'text-emerald-600' : 'text-red-500'
                  }`}
                >
                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                    displayedNetProfitAvg
                  )}
                </span>
              </div>

              <div className="flex justify-between items-center p-3.5 bg-zinc-50 dark:bg-zinc-900/50 rounded-2xl border border-zinc-100 dark:border-zinc-800 group relative">
                <span className="text-xs font-bold text-text-secondary uppercase tracking-normal">
                  Múltiplo Operacional ({valuationMultiple}x)
                </span>
                {isEditingMultiple ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={tempMultiple}
                      onChange={e => setTempMultiple(e.target.value)}
                      className="w-16 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 py-1 text-sm text-right outline-none focus:ring-2 focus:ring-indigo-500"
                      autoFocus
                      onKeyDown={e => e.key === 'Enter' && handleSaveMultiple()}
                    />
                    <button
                      onClick={handleSaveMultiple}
                      className="p-1 text-emerald-600 hover:bg-emerald-50 rounded-md"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setIsEditingMultiple(false)}
                      className="p-1 text-text-secondary hover:bg-zinc-200 rounded-md"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="font-semibold text-text-primary">
                      {new Intl.NumberFormat('pt-BR', {
                        style: 'currency',
                        currency: 'BRL',
                      }).format(operationalValuation)}
                    </span>
                    <button
                      onClick={() => {
                        setTempMultiple(String(valuationMultiple));
                        setIsEditingMultiple(true);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 p-1 text-text-secondary hover:text-indigo-600 transition-colors cursor-pointer bg-white dark:bg-zinc-800 rounded shadow-md border border-zinc-200 dark:border-zinc-700 z-10"
                      title="Editar múltiplo de EBITDA"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>

              <div className="flex justify-between items-center p-3.5 bg-zinc-50 dark:bg-zinc-900/50 rounded-2xl border border-zinc-100 dark:border-zinc-800">
                <span className="text-xs font-bold text-text-secondary uppercase tracking-normal">
                  Estoque de Consumo
                </span>
                <span className="font-semibold text-text-primary">
                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                    inventoryValue
                  )}
                </span>
              </div>

              <div className="flex justify-between items-center p-3.5 bg-zinc-50 dark:bg-zinc-900/50 rounded-2xl border border-zinc-100 dark:border-zinc-800 group relative">
                <span
                  className="text-xs font-bold text-text-secondary uppercase tracking-normal"
                  title="Soma dos ativos cadastrados no almoxarifado com os valores informados manualmente"
                >
                  Patrimônio Físico
                </span>
                {isEditingAssets ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={tempAssetsValue}
                      onChange={e => setTempAssetsValue(e.target.value)}
                      className="w-24 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 py-1 text-sm text-right outline-none focus:ring-2 focus:ring-indigo-500"
                      autoFocus
                      onKeyDown={e => e.key === 'Enter' && handleSaveAssets()}
                    />
                    <button
                      onClick={handleSaveAssets}
                      className="p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 rounded-md"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setIsEditingAssets(false)}
                      className="p-1 text-text-secondary hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-md"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="font-semibold text-text-primary">
                      {new Intl.NumberFormat('pt-BR', {
                        style: 'currency',
                        currency: 'BRL',
                      }).format(assetsValue + inventoryAssetsValue)}
                    </span>
                    <button
                      onClick={() => {
                        setTempAssetsValue(assetsValue.toString());
                        setIsEditingAssets(true);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 p-1 text-text-secondary hover:text-indigo-600 transition-colors cursor-pointer bg-white dark:bg-zinc-800 rounded shadow-md border border-zinc-200 dark:border-zinc-700 z-10"
                      title="Editar valor manual do Patrimônio (móveis e equipamentos)"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* History + Splits/Commissions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 premium-card !translate-y-0 hover:!shadow-premium overflow-hidden flex flex-col">
          <div className="p-6 sm:p-8 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-zinc-50/30 dark:bg-zinc-900/10">
            <div>
              <h3 className="text-xl font-semibold text-text-primary tracking-tight">Histórico</h3>
              <p className="text-xs text-text-secondary font-bold uppercase tracking-normal">
                Movimentações detalhadas
              </p>
            </div>
            <div className="flex flex-wrap bg-zinc-100 dark:bg-zinc-800 p-1.5 rounded-2xl gap-1">
              {(
                [
                  { id: 'all', label: 'Todos', activeClass: 'text-text-primary' },
                  {
                    id: 'income',
                    label: 'Receitas',
                    activeClass: 'text-emerald-600 dark:text-emerald-400',
                  },
                  {
                    id: 'expense',
                    label: 'Despesas',
                    activeClass: 'text-red-600 dark:text-red-400',
                  },
                  {
                    id: 'pending',
                    label: 'Pendentes',
                    activeClass: 'text-amber-600 dark:text-amber-400',
                  },
                  {
                    id: 'overdue',
                    label: `Atrasados${
                      overdueReceivables.length > 0 ? ` (${overdueReceivables.length})` : ''
                    }`,
                    activeClass: 'text-red-600 dark:text-red-400',
                  },
                ] as const
              ).map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setFilter(tab.id)}
                  className={`px-3.5 py-2 rounded-xl text-[10px] font-semibold uppercase tracking-[0.12em] transition-colors ${
                    filter === tab.id
                      ? `bg-surface ${tab.activeClass} shadow-sm`
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full border-collapse">
              <thead className="bg-zinc-50/50 dark:bg-zinc-900/50 border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="text-left py-4 px-6 text-[10px] font-semibold text-text-secondary uppercase tracking-normal">
                    Descrição
                  </th>
                  <th className="text-left py-4 px-6 text-[10px] font-semibold text-text-secondary uppercase tracking-normal">
                    Data / Venc.
                  </th>
                  <th className="text-left py-4 px-6 text-[10px] font-semibold text-text-secondary uppercase tracking-normal">
                    Paciente
                  </th>
                  <th className="text-left py-4 px-6 text-[10px] font-semibold text-text-secondary uppercase tracking-normal">
                    Método
                  </th>
                  <th className="text-right py-4 px-6 text-[10px] font-semibold text-text-secondary uppercase tracking-normal">
                    Valor
                  </th>
                  <th className="text-right py-4 px-6 text-[10px] font-semibold text-text-secondary uppercase tracking-normal">
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {filteredFinances.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-20 text-center">
                      <div className="bg-zinc-50 dark:bg-zinc-900 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                        <DollarSign className="text-text-secondary opacity-20 w-8 h-8" />
                      </div>
                      <p className="text-text-secondary text-sm font-bold uppercase tracking-normal">
                        Nenhum lançamento encontrado
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredFinances.map(finance => {
                    const paid = isFinancePaid(finance);
                    const overdue = isFinanceOverdue(finance);
                    const displayDate = paid
                      ? finance.paidAt || finance.date
                      : finance.dueDate || finance.date;
                    const patientObj = finance.patientId ? patients[finance.patientId] : undefined;

                    return (
                      <tr
                        key={finance.id}
                        className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors group"
                      >
                        <td className="py-4 px-6">
                          <div className="flex items-center gap-4">
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                finance.type === 'income'
                                  ? 'bg-emerald-500/10 text-emerald-600'
                                  : 'bg-red-500/10 text-red-600'
                              }`}
                            >
                              {finance.type === 'income' ? (
                                <TrendingUp className="w-5 h-5" />
                              ) : (
                                <TrendingDown className="w-5 h-5" />
                              )}
                            </div>
                            <div className="flex flex-col gap-1 min-w-0">
                              <span
                                className="font-bold text-text-primary text-sm whitespace-nowrap overflow-hidden text-ellipsis max-w-[210px]"
                                title={finance.description}
                              >
                                {finance.description}
                              </span>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`w-fit px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider ${
                                    overdue
                                      ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                                      : !paid
                                      ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                                      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                  }`}
                                >
                                  {overdue ? 'Atrasado' : paid ? 'Pago' : 'Pendente'}
                                </span>
                                {finance.category && (
                                  <span className="text-[9px] text-text-secondary font-medium">
                                    {finance.category}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-4 px-6 text-xs text-text-secondary font-medium whitespace-nowrap">
                          {!paid && <Clock className="w-3 h-3 inline mr-1 text-amber-500" />}
                          {formatDateBR(displayDate)}
                        </td>
                        <td className="py-4 px-6 text-sm">
                          {patientObj ? (
                            <span className="flex items-center gap-2 text-text-primary font-medium text-xs">
                              <User className="w-4 h-4 text-text-secondary" />
                              {patientObj.name}
                            </span>
                          ) : (
                            <span className="text-text-secondary opacity-50">-</span>
                          )}
                        </td>
                        <td className="py-4 px-6">
                          {finance.paymentMethod ? (
                            <span className="text-[10px] font-bold uppercase bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1 rounded-md text-text-secondary tracking-wider whitespace-nowrap">
                              {translatePaymentMethod(finance.paymentMethod)}
                            </span>
                          ) : (
                            <span className="text-text-secondary opacity-50">-</span>
                          )}
                        </td>
                        <td
                          className={`py-4 px-6 text-right font-semibold text-sm whitespace-nowrap ${
                            finance.type === 'income'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {finance.type === 'income' ? '+' : '-'}{' '}
                          {new Intl.NumberFormat('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          }).format(finance.amount)}
                        </td>
                        <td className="py-4 px-6 text-right">
                          <div className="flex justify-end gap-1 transition-opacity">
                            {finance.type === 'income' && !paid && patientObj?.phone && (
                              <button
                                onClick={() => handleSendWhatsAppCharge(finance)}
                                className="p-2 text-green-600 hover:bg-green-50 dark:hover:bg-green-500/10 rounded-lg transition-colors"
                                title="Cobrar via WhatsApp"
                              >
                                <MessageCircle className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              onClick={() => togglePaymentStatus(finance)}
                              className={`p-2 rounded-lg transition-colors ${
                                !paid
                                  ? 'text-text-secondary hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/10'
                                  : 'text-text-secondary hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/10'
                              }`}
                              title={!paid ? 'Marcar como Pago' : 'Marcar como Pendente'}
                            >
                              {!paid ? (
                                <CheckCircle2 className="w-4 h-4" />
                              ) : (
                                <XCircle className="w-4 h-4" />
                              )}
                            </button>
                            <button
                              onClick={() => handleOpenEdit(finance)}
                              className="p-2 text-text-secondary hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 rounded-lg transition-colors"
                              title="Editar"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            {finance.type === 'income' && paid && (
                              <button
                                onClick={() => handlePrintTaxReceipt(finance)}
                                className="p-2 text-text-secondary hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 rounded-lg transition-colors"
                                title="Emitir Recibo"
                              >
                                <FileText className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              onClick={() => handleDelete(finance)}
                              className="p-2 text-text-secondary hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors"
                              title="Excluir"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="sm:hidden divide-y divide-zinc-100 dark:divide-zinc-800">
            {filteredFinances.length === 0 ? (
              <div className="p-12 text-center text-text-secondary text-sm">
                Nenhum lançamento encontrado.
              </div>
            ) : (
              filteredFinances.map(finance => {
                const paid = isFinancePaid(finance);
                const overdue = isFinanceOverdue(finance);
                const displayDate = paid
                  ? finance.paidAt || finance.date
                  : finance.dueDate || finance.date;
                const patientObj = finance.patientId ? patients[finance.patientId] : undefined;

                return (
                  <div
                    key={finance.id}
                    className="p-6 bg-zinc-50/50 dark:bg-zinc-800/10 hover:bg-zinc-100 dark:hover:bg-zinc-800/30 transition-colors border-b border-border-subtle last:border-0"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-4 min-w-0">
                        <div
                          className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${
                            finance.type === 'income'
                              ? 'bg-emerald-500 text-white'
                              : 'bg-red-500 text-white'
                          }`}
                        >
                          {finance.type === 'income' ? (
                            <TrendingUp className="w-6 h-6" />
                          ) : (
                            <TrendingDown className="w-6 h-6" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-text-primary leading-tight truncate">
                            {finance.description}
                          </p>
                          <span
                            className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider ${
                              overdue
                                ? 'bg-red-100 text-red-700'
                                : !paid
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {overdue ? 'Atrasado' : paid ? 'Pago' : 'Pendente'}
                          </span>
                          <div className="flex items-center gap-2 mt-1">
                            <p className="text-[10px] text-text-secondary uppercase font-semibold tracking-normal">
                              {formatDateBR(displayDate)}
                            </p>
                            {finance.paymentMethod && (
                              <>
                                <span className="w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                                <span className="text-[10px] font-semibold uppercase text-accent tracking-wider">
                                  {translatePaymentMethod(finance.paymentMethod)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`text-lg font-semibold tracking-tight ${
                            finance.type === 'income'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {finance.type === 'income' ? '+' : '-'}{' '}
                          {new Intl.NumberFormat('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          }).format(finance.amount)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
                      <div className="flex items-center gap-2">
                        {patientObj && (
                          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 px-3 py-1 rounded-full">
                            <User className="w-3 h-3" />
                            {patientObj.name}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {finance.type === 'income' && !paid && patientObj?.phone && (
                          <button
                            onClick={() => handleSendWhatsAppCharge(finance)}
                            className="p-2.5 text-green-600 bg-green-50 dark:bg-green-500/10 rounded-xl"
                            title="Cobrar via WhatsApp"
                          >
                            <MessageCircle className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          onClick={() => togglePaymentStatus(finance)}
                          className={`p-2.5 rounded-xl active:scale-95 transition-transform flex items-center justify-center gap-1.5 font-bold text-xs ${
                            !paid
                              ? 'text-emerald-600 bg-emerald-50 dark:bg-emerald-500/10'
                              : 'text-amber-600 bg-amber-50 dark:bg-amber-500/10'
                          }`}
                        >
                          {!paid ? (
                            <>
                              <CheckCircle2 className="w-4 h-4" /> Pago
                            </>
                          ) : (
                            <>
                              <XCircle className="w-4 h-4" /> Pendente
                            </>
                          )}
                        </button>
                        <button
                          onClick={() => handleOpenEdit(finance)}
                          className="p-2.5 text-text-secondary bg-zinc-100 dark:bg-zinc-800 rounded-xl"
                          title="Editar"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        {finance.type === 'income' && paid && (
                          <button
                            onClick={() => handlePrintTaxReceipt(finance)}
                            className="p-2.5 text-text-secondary bg-zinc-100 dark:bg-zinc-800 rounded-xl"
                            title="Emitir Recibo"
                          >
                            <FileText className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          onClick={() => handleDelete(finance)}
                          className="p-2.5 text-red-500 bg-red-50 dark:bg-red-500/10 rounded-xl"
                          title="Excluir"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="flex flex-col gap-8">
          <div className="bg-surface rounded-[32px] shadow-sm border border-zinc-200 dark:border-zinc-800 p-8 h-fit w-full overflow-hidden">
            <div className="flex items-center justify-between mb-8">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <PieChart className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-xl font-semibold text-text-primary tracking-tight">
                    Divisão de ganhos
                  </h3>
                  <p className="text-xs text-text-secondary font-bold uppercase tracking-normal">
                    Distribuição automática
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsAddingSplit(true)}
                className="w-10 h-10 flex items-center justify-center text-text-secondary hover:text-indigo-600 hover:bg-indigo-500/10 rounded-2xl transition-colors active:scale-90 border border-zinc-200 dark:border-zinc-800"
                title="Adicionar categoria"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-6 w-full">
              {isAddingSplit && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="p-6 bg-zinc-50 dark:bg-zinc-900/50 rounded-[24px] border border-zinc-200 dark:border-zinc-800 space-y-4 shadow-inner"
                >
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal ml-1">
                      Nome da Categoria
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Marketing"
                      value={newSplit.name}
                      onChange={e => setNewSplit({ ...newSplit, name: e.target.value })}
                      className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal ml-1">
                      Porcentagem
                    </label>
                    <div className="flex items-center gap-3">
                      <div className="relative flex-1">
                        <input
                          type="number"
                          placeholder="0"
                          value={newSplit.percentage}
                          onChange={e =>
                            setNewSplit({
                              ...newSplit,
                              percentage: e.target.value === '' ? '' : Number(e.target.value),
                            })
                          }
                          className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500 transition-colors font-bold"
                        />
                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-text-secondary text-xs font-semibold">
                          %
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={handleAddSplit}
                          className="w-11 h-11 flex items-center justify-center bg-emerald-500 text-white rounded-2xl hover:bg-emerald-600 transition-colors shadow-lg dark:shadow-none"
                        >
                          <Check className="w-5 h-5" />
                        </button>
                        <button
                          onClick={() => setIsAddingSplit(false)}
                          className="w-11 h-11 flex items-center justify-center bg-zinc-200 dark:bg-zinc-800 text-text-secondary rounded-2xl hover:bg-zinc-300 dark:hover:bg-zinc-700 transition-colors"
                        >
                          <X className="w-5 h-5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}

              {splits.map(split => (
                <div key={split.id} className="group">
                  {editingSplitId === split.id ? (
                    <div className="p-5 bg-zinc-50 dark:bg-zinc-900/50 rounded-[24px] border border-zinc-200 dark:border-zinc-800 space-y-4 shadow-inner">
                      <input
                        type="text"
                        value={editSplitData.name}
                        onChange={e =>
                          setEditSplitData({ ...editSplitData, name: e.target.value })
                        }
                        className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500 transition-colors"
                      />
                      <div className="flex items-center gap-3">
                        <div className="relative flex-1">
                          <input
                            type="number"
                            value={editSplitData.percentage}
                            onChange={e =>
                              setEditSplitData({
                                ...editSplitData,
                                percentage:
                                  e.target.value === '' ? '' : Number(e.target.value),
                              })
                            }
                            className="w-full bg-surface border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500 transition-colors font-bold"
                          />
                          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-text-secondary text-xs font-semibold">
                            %
                          </span>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={saveEditSplit}
                            className="w-10 h-10 flex items-center justify-center bg-emerald-500 text-white rounded-xl hover:bg-emerald-600 transition-colors"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setEditingSplitId(null)}
                            className="w-10 h-10 flex items-center justify-center bg-zinc-200 dark:bg-zinc-800 text-text-secondary rounded-xl hover:bg-zinc-300 dark:hover:bg-zinc-700 transition-colors"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex justify-between items-end">
                        <div className="space-y-1">
                          <span className="text-xs font-semibold text-text-secondary uppercase tracking-normal flex items-center gap-2">
                            {split.name}
                            <div className="hidden group-hover:flex items-center gap-1.5 ml-2">
                              <button
                                onClick={() => startEditSplit(split)}
                                className="p-1 text-text-secondary hover:text-indigo-600 transition-colors"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteSplit(split.id)}
                                className="p-1 text-text-secondary hover:text-red-600 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </span>
                          <p className="text-lg font-semibold text-text-primary tracking-tight">
                            {new Intl.NumberFormat('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            }).format((totalIncome * split.percentage) / 100)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-3 py-1 rounded-xl">
                            {split.percentage}%
                          </span>
                          <button
                            onClick={() => adjustTo100(split.id)}
                            className="p-1.5 text-text-secondary hover:text-indigo-600 hover:bg-indigo-500/10 rounded-lg transition-colors active:scale-90 border border-zinc-200 dark:border-zinc-800"
                            title="Ajustar para completar 100%"
                          >
                            <Zap className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="relative h-2 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${split.percentage}%` }}
                          className="absolute inset-y-0 left-0 rounded-full bg-accent"
                        />
                        <input
                          type="range"
                          min="0"
                          max="100"
                          value={split.percentage}
                          onChange={e => {
                            const val = parseInt(e.target.value);
                            setSplits(prev =>
                              prev.map(s => (s.id === split.id ? { ...s, percentage: val } : s))
                            );
                          }}
                          onMouseUp={() => saveClinicSettingsPatch({ splits })}
                          onTouchEnd={() => saveClinicSettingsPatch({ splits })}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                        />
                      </div>
                    </div>
                  )}
                </div>
              ))}

              <div className="pt-6 border-t border-zinc-100 dark:border-zinc-800">
                <div
                  className={`flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl text-xs font-medium tabular-nums transition-colors ${
                    totalPercentage === 100
                      ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20'
                      : 'bg-red-500/10 text-red-600 border border-red-500/20'
                  }`}
                >
                  {totalPercentage === 100 ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                  Total: {totalPercentage}%
                  {totalPercentage !== 100 && (
                    <span className="ml-1 opacity-70">(Ajuste para 100%)</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <DentistRepasseCard
            dentists={dentists}
            commissionMode={commissionMode}
            onChangeCommissionMode={handleChangeCommissionMode}
            dentistProductionMap={dentistProductionMap}
            splits={splits}
            totalIncome={totalIncome}
            paidRepasseByDentist={paidRepasseByDentist}
            onUpdateDentistField={handleUpdateDentistField}
            onAdjustDistributionTo100={adjustDentistDistributionTo100}
            onPrintRepasse={handlePrintDentistCommission}
            onSettleRepasse={handleSettleDentistCommission}
            settlingDentistId={settlingDentistId}
          />
        </div>
      </div>

      <ConfirmModal
        isOpen={!!financeToDelete}
        title="Excluir Lançamento"
        message="Tem certeza que deseja excluir este lançamento? Ele será movido para a lixeira."
        confirmLabel="Excluir"
        cancelLabel="Cancelar"
        onConfirm={confirmDelete}
        onCancel={() => setFinanceToDelete(null)}
        variant="danger"
      />
    </div>
  );
};

export default Financial;
