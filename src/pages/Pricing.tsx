import React, { useState, useEffect } from 'react';
import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  setDoc,
  getDocs,
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType, moveToTrash } from '../firebase';
import {
  FixedExpense,
  ProcedureTemplate,
  ClinicSettings,
  InventoryItem,
  InventoryKit,
  Appointment,
} from '../types';
import {
  Calculator,
  Clock,
  DollarSign,
  Plus,
  Trash2,
  Edit2,
  Upload,
  RefreshCw,
  Printer,
  ShieldAlert,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  CalendarCheck,
  Shield,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ConfirmModal } from '../components/ConfirmModal';
import { usePrint } from '../context/PrintContext';
import { PricingReportPrint } from '../components/print/templates/PricingReportPrint';
import { stripUndefined, toLocalDateString } from '../utils/financeUtils';
import { scanInvoiceWithAI } from '../utils/invoiceScanner';
import {
  calculateClinicalHourValue,
  calculateKitCostPerSession,
  calculateProcedurePricing,
  computeActualMarginPercent,
  expenseToMonthlyValue,
  getInventoryDoseCost,
  getKitDisplayLabel,
  getProcedureTablePrice,
  getSuggestedTablePrice,
  sumMonthlyExpenses,
  validateProcedurePricingInput,
  PricingMaterialInput,
} from '../utils/pricingUtils';
import { showToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';

const createEmptyProcForm = () => ({
  name: '',
  durationMinutes: 60 as number | '',
  sessionsCount: 1 as number | '',
  biosafetyKitId: '',
  biosafetyCostPerSession: 12 as number | '',
  labCost: 0 as number | '',
  commissionPercent: 0 as number | '',
  taxesPercent: 6 as number | '',
  cardFeePercent: 3.5 as number | '',
  profitMarginPercent: 25 as number | '',
  difficultyPercent: 0 as number | '',
  chargedPrice: '' as number | '',
  materials: [] as PricingMaterialInput[],
});

export const Pricing: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'hour' | 'procedures'>('procedures');
  const { printDocument } = usePrint();
  const { user } = useAuth();

  // Clinical Hour State
  const [settings, setSettings] = useState<ClinicSettings>({
    dentistId: '',
    workHoursPerDay: 8,
    workDaysPerWeek: 5,
    occupancyRate: 75,
    numberOfChairs: 1,
    includeEquipmentDepreciation: true,
    equipmentLifespanYears: 8,
    includeVacationReserve: true,
    defaultBiosafetyCostPerSession: 12,
    type: 'consultorio',
    updatedAt: '',
  });
  const [expenses, setExpenses] = useState<FixedExpense[]>([]);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<FixedExpense | null>(null);
  const [expenseForm, setExpenseForm] = useState({
    name: '',
    value: '' as number | '',
    minValue: '' as number | '',
    maxValue: '' as number | '',
    periodicity: 'monthly' as FixedExpense['periodicity'],
    costType: 'fixed' as 'fixed' | 'variable',
  });
  const [isUploading, setIsUploading] = useState(false);
  const [isCalculatingOccupancy, setIsCalculatingOccupancy] = useState(false);
  const [agendaOccupancyHint, setAgendaOccupancyHint] = useState<string | null>(null);

  // Procedures State
  const [procedures, setProcedures] = useState<ProcedureTemplate[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [inventoryKits, setInventoryKits] = useState<InventoryKit[]>([]);
  const [isProcModalOpen, setIsProcModalOpen] = useState(false);
  const [editingProc, setEditingProc] = useState<ProcedureTemplate | null>(null);
  const [procForm, setProcForm] = useState(createEmptyProcForm);

  const [deleteItem, setDeleteItem] = useState<{
    type: 'expense' | 'procedure';
    id: string;
  } | null>(null);
  const [pendingMaterialDelete, setPendingMaterialDelete] = useState<number | null>(null);

  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;

    const unsubSettings = onSnapshot(
      doc(db, 'clinic_settings', uid),
      docSnap => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          setSettings({
            id: docSnap.id,
            dentistId: uid,
            workHoursPerDay: 8,
            workDaysPerWeek: 5,
            occupancyRate: 75,
            numberOfChairs: 1,
            includeEquipmentDepreciation: true,
            equipmentLifespanYears: 8,
            includeVacationReserve: true,
            defaultBiosafetyCostPerSession: 12,
            type: 'consultorio',
            ...data,
          } as ClinicSettings);
        } else {
          setSettings({
            dentistId: uid,
            workHoursPerDay: 8,
            workDaysPerWeek: 5,
            occupancyRate: 75,
            numberOfChairs: 1,
            includeEquipmentDepreciation: true,
            equipmentLifespanYears: 8,
            includeVacationReserve: true,
            defaultBiosafetyCostPerSession: 12,
            type: 'consultorio',
            updatedAt: new Date().toISOString(),
          });
        }
      },
      error => {
        handleFirestoreError(error, OperationType.GET, 'clinic_settings');
      }
    );

    const qExpenses = query(collection(db, 'fixed_expenses'), where('dentistId', '==', uid));
    const unsubExpenses = onSnapshot(
      qExpenses,
      snapshot => {
        setExpenses(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as FixedExpense)));
      },
      error => {
        handleFirestoreError(error, OperationType.GET, 'fixed_expenses');
      }
    );

    const qProcedures = query(
      collection(db, 'procedure_templates'),
      where('dentistId', '==', uid)
    );
    const unsubProcedures = onSnapshot(
      qProcedures,
      snapshot => {
        setProcedures(
          snapshot.docs.map(d => ({ id: d.id, ...d.data() } as ProcedureTemplate))
        );
      },
      error => {
        handleFirestoreError(error, OperationType.GET, 'procedure_templates');
      }
    );

    const qInventory = query(collection(db, 'inventory'), where('dentistId', '==', uid));
    const unsubInventory = onSnapshot(
      qInventory,
      snapshot => {
        setInventory(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as InventoryItem)));
      },
      error => {
        handleFirestoreError(error, OperationType.GET, 'inventory');
      }
    );

    const qKits = query(collection(db, 'inventoryKits'), where('dentistId', '==', uid));
    const unsubKits = onSnapshot(qKits, snapshot => {
      setInventoryKits(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as InventoryKit)));
    });

    return () => {
      unsubSettings();
      unsubExpenses();
      unsubProcedures();
      unsubInventory();
      unsubKits();
    };
  }, [user?.uid]);

  const handleSaveSettings = async (field: keyof ClinicSettings, value: number | boolean | string) => {
    if (!auth.currentUser) return;
    try {
      const updated = stripUndefined({
        ...settings,
        dentistId: auth.currentUser.uid,
        [field]: value,
        updatedAt: new Date().toISOString(),
      });
      setSettings(updated as ClinicSettings);
      await setDoc(doc(db, 'clinic_settings', auth.currentUser.uid), updated, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'clinic_settings');
    }
  };

  const handleCalculateOccupancyFromAgenda = async () => {
    if (!auth.currentUser) return;
    setIsCalculatingOccupancy(true);
    try {
      const uid = auth.currentUser.uid;
      const snap = await getDocs(
        query(collection(db, 'appointments'), where('dentistId', '==', uid))
      );
      const now = new Date();
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(now.getDate() - 30);

      let occupiedMinutes = 0;
      let count = 0;
      snap.docs.forEach(d => {
        const appt = d.data() as Appointment;
        if (appt.status === 'cancelled') return;
        const apptDate = new Date(appt.date);
        if (!Number.isNaN(apptDate.getTime()) && apptDate >= thirtyDaysAgo && apptDate <= now) {
          occupiedMinutes += Number(appt.duration) || 60;
          count++;
        }
      });

      const occupiedHours = occupiedMinutes / 60;
      const chairs = Math.max(1, Number(settings.numberOfChairs) || 1);
      const avail =
        Math.max(1, Number(settings.workHoursPerDay) || 8) *
        Math.max(1, Number(settings.workDaysPerWeek) || 5) *
        4.33 *
        chairs;

      if (count === 0) {
        setAgendaOccupancyHint(
          'Nenhuma consulta não cancelada encontrada nos últimos 30 dias.'
        );
      } else {
        const computed = Math.min(100, Math.max(20, Math.round((occupiedHours / avail) * 100)));
        await handleSaveSettings('occupancyRate', computed);
        setAgendaOccupancyHint(
          `${count} consultas (${occupiedHours.toFixed(1)}h) nos últimos 30 dias → ocupação ajustada para ${computed}%.`
        );
      }
    } catch (err) {
      console.error('Erro ao calcular ocupação pela agenda:', err);
    } finally {
      setIsCalculatingOccupancy(false);
    }
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;

    try {
      const normalizedName = expenseForm.name.trim();
      const todayYmd = toLocalDateString();

      if (editingExpense) {
        const isVariable = expenseForm.costType === 'variable';
        const minVal = isVariable
          ? Number(expenseForm.minValue !== '' ? expenseForm.minValue : expenseForm.value)
          : Number(expenseForm.value);
        const maxVal = isVariable
          ? Number(expenseForm.maxValue !== '' ? expenseForm.maxValue : expenseForm.value)
          : Number(expenseForm.value);
        const safeMin = Math.min(minVal, maxVal);
        const safeMax = Math.max(minVal, maxVal);

        await updateDoc(doc(db, 'fixed_expenses', editingExpense.id), {
          name: normalizedName,
          costType: expenseForm.costType,
          periodicity: expenseForm.periodicity,
          minValue: safeMin,
          maxValue: safeMax,
          updatedAt: new Date().toISOString(),
        });
        setIsExpenseModalOpen(false);
        return;
      }

      const val = Number(expenseForm.value);
      const existing = expenses.find(
        exp => exp.name.toLowerCase() === normalizedName.toLowerCase()
      );
      if (existing) {
        const confirmed = window.confirm(
          `Já existe uma despesa chamada "${existing.name}".\n\nSe confirmar, o valor R$ ${val.toFixed(2)} será somado ao intervalo atual (R$ ${existing.minValue.toFixed(2)} a R$ ${existing.maxValue.toFixed(2)}) e registrado no histórico — não será criada uma despesa nova.\n\nCancelar e usar outro nome se não for isso.`
        );
        if (!confirmed) return;
        const newMin = Math.min(existing.minValue, val);
        const newMax = Math.max(existing.maxValue, val);
        const prevHistory = Array.isArray(existing.history) ? existing.history : [];
        await updateDoc(doc(db, 'fixed_expenses', existing.id), {
          minValue: newMin,
          maxValue: newMax,
          costType: expenseForm.costType,
          history: [...prevHistory, { date: todayYmd, value: val }],
          updatedAt: new Date().toISOString(),
        });
        showToast(`Despesa "${normalizedName}" atualizada: intervalo e histórico registrados.`);
        setIsExpenseModalOpen(false);
        return;
      }

      await addDoc(collection(db, 'fixed_expenses'), {
        name: normalizedName,
        costType: expenseForm.costType,
        periodicity: expenseForm.periodicity,
        minValue: val,
        maxValue: val,
        history: [{ date: todayYmd, value: val }],
        dentistId: auth.currentUser.uid,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      setIsExpenseModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'fixed_expenses');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !auth.currentUser) return;
    setIsUploading(true);
    try {
      const scanned = await scanInvoiceWithAI(file);
      setEditingExpense(null);
      setExpenseForm({
        name: scanned.description,
        value: scanned.amount,
        minValue: scanned.amount,
        maxValue: scanned.amount,
        periodicity: 'monthly',
        costType: scanned.costType,
      });
      setIsExpenseModalOpen(true);
    } catch (err: any) {
      showToast(err?.message || 'Não foi possível ler a conta com IA. Preencha manualmente.');
    } finally {
      setIsUploading(false);
      if (e.target) e.target.value = '';
    }
  };

  // --- Clinical Hour Calculations ---
  // Rateio monthly: monthly = value; weekly = value x 4.33; yearly = value / 12;
  // one-time (pontual) = value / 12, spread over 12 months. Same rule in the printed report.
  const baseMonthlyExpenses = sumMonthlyExpenses(expenses);

  const inventoryPatrimonyValue = inventory.reduce((acc, item) => {
    const cat = (item.category || '').normalize('NFC').trim().toLowerCase();
    if ((cat.includes('patrim') || cat.includes('maquin')) && item.quantity && item.price) {
      return acc + item.quantity * item.price;
    }
    return acc;
  }, 0);

  const totalEquipmentAssets = Number(settings.assetsValue || 0) + inventoryPatrimonyValue;
  const lifespanMonths = Math.max(1, Number(settings.equipmentLifespanYears || 8)) * 12;
  const monthlyDepreciation =
    settings.includeEquipmentDepreciation !== false ? totalEquipmentAssets / lifespanMonths : 0;
  const monthlyVacationReserve =
    settings.includeVacationReserve !== false ? baseMonthlyExpenses / 12 : 0;

  const monthlyExpenses = baseMonthlyExpenses + monthlyDepreciation + monthlyVacationReserve;
  const numberOfChairs = Math.max(1, Number(settings.numberOfChairs || 1));
  const occupancyRate = Math.min(100, Math.max(20, Number(settings.occupancyRate ?? 75)));
  const availableHoursPerMonth =
    Math.max(0, Number(settings.workHoursPerDay || 0)) *
    Math.max(0, Number(settings.workDaysPerWeek || 0)) *
    4.33 *
    numberOfChairs;
  const hoursPerMonth = availableHoursPerMonth * (occupancyRate / 100);
  const grossClinicalHourValue =
    availableHoursPerMonth > 0 ? monthlyExpenses / availableHoursPerMonth : 0;
  const clinicalHourValue = calculateClinicalHourValue(monthlyExpenses, hoursPerMonth);

  const currentModalPricing = calculateProcedurePricing(procForm, clinicalHourValue);
  const modalValidation = validateProcedurePricingInput(procForm, clinicalHourValue);
  const modalSuggestedTablePrice = getSuggestedTablePrice(currentModalPricing, procForm);

  const handleSaveProcedure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    if (!modalValidation.isValid) {
      showToast(modalValidation.errors[0] || 'Confira os percentuais antes de salvar.');
      return;
    }

    try {
      const normalizedMaterials = procForm.materials
        .filter(m => m.name || m.inventoryItemId)
        .map(m => ({
          inventoryItemId: m.inventoryItemId || '',
          name: m.name || 'Material',
          quantity: Number(m.quantity) || 1,
          unitCost: Number(m.unitCost) || 0,
          dosesPerUnit: Number(m.dosesPerUnit) || 1,
          packageCost: Number(m.packageCost) || 0,
        }));

      const chargedVal =
        procForm.chargedPrice !== '' && Number(procForm.chargedPrice) > 0
          ? Number(procForm.chargedPrice)
          : Number(modalSuggestedTablePrice.toFixed(2));

      const data = stripUndefined({
        name: procForm.name.trim(),
        durationMinutes: Number(procForm.durationMinutes) || 60,
        sessionsCount: Math.max(1, Number(procForm.sessionsCount) || 1),
        biosafetyKitId: procForm.biosafetyKitId || '',
        biosafetyCostPerSession: Number(procForm.biosafetyCostPerSession) || 0,
        labCost: Number(procForm.labCost) || 0,
        commissionPercent: Number(procForm.commissionPercent) || 0,
        taxesPercent: Number(procForm.taxesPercent) || 0,
        cardFeePercent: Number(procForm.cardFeePercent) || 0,
        profitMarginPercent: Number(procForm.profitMarginPercent) || 0,
        difficultyPercent: Number(procForm.difficultyPercent) || 0,
        materials: normalizedMaterials,
        finalPrice: currentModalPricing.finalPrice,
        finalPriceWithDifficulty: currentModalPricing.finalPriceWithDifficulty,
        chargedPrice: chargedVal,
        dentistId: auth.currentUser.uid,
        updatedAt: new Date().toISOString(),
      });

      if (editingProc) {
        await updateDoc(doc(db, 'procedure_templates', editingProc.id), data);
      } else {
        await addDoc(collection(db, 'procedure_templates'), {
          ...data,
          createdAt: new Date().toISOString(),
        });
      }
      setIsProcModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'procedure_templates');
    }
  };

  const handleReadjustProcedurePrice = async (
    proc: ProcedureTemplate,
    suggestedTablePrice: number,
    basePrice: number,
    suggestedDifficultyPrice: number
  ) => {
    try {
      await updateDoc(doc(db, 'procedure_templates', proc.id), {
        finalPrice: Number(basePrice.toFixed(2)),
        finalPriceWithDifficulty: Number(suggestedDifficultyPrice.toFixed(2)),
        chargedPrice: Number(suggestedTablePrice.toFixed(2)),
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `procedure_templates/${proc.id}`);
    }
  };

  const handleDelete = async () => {
    if (!deleteItem) return;
    try {
      const collectionName =
        deleteItem.type === 'expense' ? 'fixed_expenses' : 'procedure_templates';
      const itemData =
        deleteItem.type === 'expense'
          ? expenses.find(e => e.id === deleteItem.id)
          : procedures.find(p => p.id === deleteItem.id);

      if (itemData) {
        await moveToTrash(collectionName, deleteItem.id, itemData);
      }
      setDeleteItem(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, deleteItem.type);
    }
  };

  // Resolve live material costs for saved procedures using current inventory prices/yields
  const getLiveProcedureInput = (proc: ProcedureTemplate) => {
    const liveMaterials = (proc.materials || []).map(mat => {
      const invItem = mat.inventoryItemId
        ? inventory.find(i => i.id === mat.inventoryItemId)
        : undefined;
      return {
        ...mat,
        unitCost: invItem ? getInventoryDoseCost(invItem) : mat.unitCost,
      };
    });
    const liveBiosafety = proc.biosafetyKitId
      ? calculateKitCostPerSession(proc.biosafetyKitId, inventory) ||
        proc.biosafetyCostPerSession ||
        0
      : proc.biosafetyCostPerSession ?? 0;

    return {
      ...proc,
      materials: liveMaterials,
      biosafetyCostPerSession: liveBiosafety,
    };
  };

  const deleteTargetName = deleteItem
    ? ((deleteItem.type === 'expense'
        ? expenses.find(e => e.id === deleteItem.id)?.name
        : procedures.find(p => p.id === deleteItem.id)?.name) || 'item')
    : '';
  const deleteTargetLabel = deleteItem?.type === 'expense' ? 'despesa' : 'procedimento';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6 no-print">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-text-primary tracking-tight">
            Precificação
          </h1>
          <p className="text-sm text-text-secondary mt-1">
            Calcule sua hora clínica produtiva e precifique procedimentos com margem real
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            printDocument({
              orientation: 'portrait',
              documentTitle: 'Relatório de Precificação e Hora Clínica',
              content: (
                <PricingReportPrint
                  workHoursPerDay={settings.workHoursPerDay}
                  workDaysPerWeek={settings.workDaysPerWeek}
                  numberOfChairs={numberOfChairs}
                  occupancyRate={occupancyRate}
                  availableHoursPerMonth={availableHoursPerMonth}
                  hoursPerMonth={hoursPerMonth}
                  clinicalHourValue={clinicalHourValue}
                  baseMonthlyExpenses={baseMonthlyExpenses}
                  monthlyDepreciation={monthlyDepreciation}
                  monthlyVacationReserve={monthlyVacationReserve}
                  monthlyExpenses={monthlyExpenses}
                  expenses={expenses}
                  procedures={procedures.map(p => getLiveProcedureInput(p) as any)}
                />
              ),
            })
          }
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold shadow-sm transition-colors cursor-pointer self-start sm:self-auto"
        >
          <Printer className="w-4 h-4" />
          <span>Imprimir / Salvar PDF</span>
        </button>
      </div>

      <div className="flex border-b border-zinc-200 dark:border-zinc-800 no-print">
        <button
          onClick={() => setActiveTab('hour')}
          className={`px-6 py-3 font-medium text-sm transition-colors relative ${
            activeTab === 'hour'
              ? 'text-indigo-600 dark:text-indigo-400'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4" />
            Hora Clínica
          </div>
          {activeTab === 'hour' && (
            <motion.div
              layoutId="pricingTab"
              className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 dark:bg-indigo-400"
            />
          )}
        </button>
        <button
          onClick={() => setActiveTab('procedures')}
          className={`px-6 py-3 font-medium text-sm transition-colors relative ${
            activeTab === 'procedures'
              ? 'text-indigo-600 dark:text-indigo-400'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4" />
            Procedimentos ({procedures.length})
          </div>
          {activeTab === 'procedures' && (
            <motion.div
              layoutId="pricingTab"
              className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 dark:bg-indigo-400"
            />
          )}
        </button>
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'hour' ? (
          <motion.div
            key="hour"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6"
          >
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="bg-surface p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-5">
                <h3 className="text-lg font-medium text-text-primary flex items-center gap-2">
                  <Clock className="w-5 h-5 text-indigo-500" /> Capacidade & Ocupação
                </h3>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-text-secondary mb-1">Horas/dia</label>
                    <input
                      type="number"
                      min="1"
                      max="24"
                      value={settings.workHoursPerDay}
                      onChange={e =>
                        handleSaveSettings(
                          'workHoursPerDay',
                          e.target.value === '' ? 0 : Number(e.target.value)
                        )
                      }
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-text-secondary mb-1">Dias/sem</label>
                    <input
                      type="number"
                      min="1"
                      max="7"
                      value={settings.workDaysPerWeek}
                      onChange={e =>
                        handleSaveSettings(
                          'workDaysPerWeek',
                          e.target.value === '' ? 0 : Number(e.target.value)
                        )
                      }
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-text-secondary mb-1">Cadeiras</label>
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={numberOfChairs}
                      onChange={e =>
                        handleSaveSettings(
                          'numberOfChairs',
                          Math.max(1, Number(e.target.value) || 1)
                        )
                      }
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="text-xs font-medium text-text-secondary">
                      Taxa de Ocupação Produtiva
                    </label>
                    <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                      {occupancyRate}% ({Math.round(hoursPerMonth)}h / {Math.round(availableHoursPerMonth)}h)
                    </span>
                  </div>
                  <input
                    type="range"
                    min="20"
                    max="100"
                    value={occupancyRate}
                    onChange={e =>
                      setSettings(prev => ({ ...prev, occupancyRate: Number(e.target.value) }))
                    }
                    onMouseUp={() => handleSaveSettings('occupancyRate', occupancyRate)}
                    onTouchEnd={() => handleSaveSettings('occupancyRate', occupancyRate)}
                    className="w-full accent-indigo-600 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={handleCalculateOccupancyFromAgenda}
                    disabled={isCalculatingOccupancy}
                    className="mt-2 w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 py-2 px-3 rounded-xl transition-colors"
                  >
                    <CalendarCheck className="w-3.5 h-3.5" />
                    {isCalculatingOccupancy
                      ? 'Calculando...'
                      : 'Calcular pela Agenda (últimos 30 dias)'}
                  </button>
                  {agendaOccupancyHint && (
                    <p className="text-[11px] text-text-secondary mt-1.5 leading-snug">
                      {agendaOccupancyHint}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
                  <label className="flex items-center justify-between gap-2 text-xs text-text-primary cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={settings.includeEquipmentDepreciation !== false}
                        onChange={e =>
                          handleSaveSettings('includeEquipmentDepreciation', e.target.checked)
                        }
                        className="rounded text-indigo-600"
                      />
                      Depreciação de Equipamentos
                    </span>
                    <span className="font-mono tabular-nums text-text-secondary">
                      +{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(monthlyDepreciation)}
                    </span>
                  </label>

                  {settings.includeEquipmentDepreciation !== false && (
                    <div className="flex items-center justify-between gap-2 pl-6 text-[11px] text-text-secondary">
                      <span>Vida útil média (anos)</span>
                      <input
                        type="number"
                        min="1"
                        max="30"
                        value={settings.equipmentLifespanYears ?? 8}
                        onChange={e =>
                          handleSaveSettings(
                            'equipmentLifespanYears',
                            Math.max(1, Number(e.target.value) || 8)
                          )
                        }
                        className="w-16 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 py-1 text-right text-xs"
                      />
                    </div>
                  )}

                  <label className="flex items-center justify-between gap-2 text-xs text-text-primary cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={settings.includeVacationReserve !== false}
                        onChange={e =>
                          handleSaveSettings('includeVacationReserve', e.target.checked)
                        }
                        className="rounded text-indigo-600"
                      />
                      Reserva Férias / 13º (1/12)
                    </span>
                    <span className="font-mono tabular-nums text-text-secondary">
                      +{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(monthlyVacationReserve)}
                    </span>
                  </label>
                </div>
              </div>

              <div className="lg:col-span-2 bg-surface p-6 sm:p-8 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm flex flex-col justify-center items-center text-center">
                <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center mb-4">
                  <DollarSign className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-medium text-text-secondary mb-2">
                  Valor da Hora Clínica Produtiva
                </h3>
                <p className="text-5xl font-bold text-text-primary tracking-tight">
                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                    clinicalHourValue
                  )}
                </p>
                <p className="text-xs text-text-secondary mt-3">
                  Sem ociosidade (100% ocupado):{' '}
                  <strong className="text-text-primary">
                    {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                      grossClinicalHourValue
                    )}
                    /h
                  </strong>{' '}
                  · Com {occupancyRate}% de ocupação você garante cobertura total dos custos fixos.
                </p>
                {clinicalHourValue === 0 && (
                  <p className="mt-3 max-w-xl rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                    Atenção: hora clínica zerada — cadastre despesas e horas produtivas. Enquanto estiver zerada, o tempo do procedimento entra como R$ 0,00 no preço.
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-xl mt-6 pt-6 border-t border-zinc-200 dark:border-zinc-800 text-left">
                  <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/50">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary block">
                      Custos Cadastrados
                    </span>
                    <span className="text-sm font-bold text-text-primary">
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                        baseMonthlyExpenses
                      )}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/50">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary block">
                      Provisões (Depr. + Férias)
                    </span>
                    <span className="text-sm font-bold text-text-primary">
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                        monthlyDepreciation + monthlyVacationReserve
                      )}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-500/10">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 block">
                      Custo Mensal Efetivo
                    </span>
                    <span className="text-sm font-semibold text-indigo-700 dark:text-indigo-300">
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                        monthlyExpenses
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-surface rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-6 border-b border-zinc-200 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-medium text-text-primary">Custos do Consultório</h3>
                  <p className="text-xs text-text-secondary mt-1">
                    Rateio por mês: Mensal = valor · Semanal = valor × 4,33 · Anual = valor ÷ 12 · Pontual = valor ÷ 12 (rateado em 12 meses). A coluna “Equivale por mês” soma o subtotal da hora clínica.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <label className="cursor-pointer bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-text-primary px-4 py-2 rounded-xl flex items-center justify-center gap-2 transition-colors text-sm font-medium">
                    {isUploading ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    {isUploading ? 'Analisando Conta...' : 'Ler Conta (IA)'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleFileUpload}
                      disabled={isUploading}
                    />
                  </label>
                  <button
                    onClick={() => {
                      setEditingExpense(null);
                      setExpenseForm({
                        name: '',
                        value: 0,
                        minValue: 0,
                        maxValue: 0,
                        periodicity: 'monthly',
                        costType: 'fixed',
                      });
                      setIsExpenseModalOpen(true);
                    }}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl flex items-center justify-center gap-2 transition-colors text-sm font-medium"
                  >
                    <Plus className="w-4 h-4" /> Adicionar Custo
                  </button>
                </div>
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-zinc-50 dark:bg-zinc-900/50 text-text-secondary">
                    <tr>
                      <th className="px-6 py-3 font-medium">Despesa</th>
                      <th className="px-6 py-3 font-medium">Tipo</th>
                      <th className="px-6 py-3 font-medium">Periodicidade</th>
                      <th className="px-6 py-3 font-medium">Valor (Mín - Máx)</th>
                      <th className="px-6 py-3 font-medium">Equivale por mês</th>
                      <th className="px-6 py-3 font-medium text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {expenses.map(exp => (
                      <tr
                        key={`desktop-${exp.id}`}
                        className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                      >
                        <td className="px-6 py-4 font-medium text-text-primary">{exp.name}</td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center px-2 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                              exp.costType === 'variable'
                                ? 'bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-400'
                                : 'bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-400'
                            }`}
                          >
                            {exp.costType === 'variable' ? 'Variável' : 'Fixo'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-text-secondary">
                          {exp.periodicity === 'monthly'
                            ? 'Mensal'
                            : exp.periodicity === 'yearly'
                            ? 'Anual'
                            : exp.periodicity === 'weekly'
                            ? 'Semanal'
                            : 'Pontual'}
                        </td>
                        <td className="px-6 py-4 text-text-secondary">
                          {exp.minValue === exp.maxValue
                            ? new Intl.NumberFormat('pt-BR', {
                                style: 'currency',
                                currency: 'BRL',
                              }).format(exp.minValue)
                            : `${new Intl.NumberFormat('pt-BR', {
                                style: 'currency',
                                currency: 'BRL',
                              }).format(exp.minValue)} - ${new Intl.NumberFormat('pt-BR', {
                                style: 'currency',
                                currency: 'BRL',
                              }).format(exp.maxValue)}`}
                        </td>
                        <td className="px-6 py-4 font-semibold text-text-primary">
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                            expenseToMonthlyValue(exp)
                          )}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex justify-end gap-1">
                            <button
                              onClick={() => {
                                setEditingExpense(exp);
                                setExpenseForm({
                                  name: exp.name,
                                  value: (exp.minValue + exp.maxValue) / 2,
                                  minValue: exp.minValue,
                                  maxValue: exp.maxValue,
                                  periodicity: exp.periodicity,
                                  costType: exp.costType || 'fixed',
                                });
                                setIsExpenseModalOpen(true);
                              }}
                              className="p-2 text-zinc-400 hover:text-indigo-600 transition-colors"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setDeleteItem({ type: 'expense', id: exp.id })}
                              className="p-2 text-zinc-400 hover:text-red-500 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {expenses.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-6 py-8 text-center text-text-secondary">
                          Nenhum custo cadastrado.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-zinc-200 dark:divide-zinc-800">
                {expenses.map(exp => (
                  <div key={`mobile-${exp.id}`} className="p-4 space-y-3">
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="font-bold text-text-primary">{exp.name}</h4>
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                              exp.costType === 'variable'
                                ? 'bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-400'
                                : 'bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-400'
                            }`}
                          >
                            {exp.costType === 'variable' ? 'Variável' : 'Fixo'}
                          </span>
                        </div>
                        <p className="text-xs text-text-secondary">
                          {exp.periodicity === 'monthly'
                            ? 'Mensal'
                            : exp.periodicity === 'yearly'
                            ? 'Anual'
                            : exp.periodicity === 'weekly'
                            ? 'Semanal'
                            : 'Pontual'}
                        </p>
                      </div>
                      <div className="flex gap-1">
                        <button
                          onClick={() => {
                            setEditingExpense(exp);
                            setExpenseForm({
                              name: exp.name,
                              value: (exp.minValue + exp.maxValue) / 2,
                              minValue: exp.minValue,
                              maxValue: exp.maxValue,
                              periodicity: exp.periodicity,
                              costType: exp.costType || 'fixed',
                            });
                            setIsExpenseModalOpen(true);
                          }}
                          className="p-2 text-zinc-400 hover:text-indigo-600 transition-colors"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setDeleteItem({ type: 'expense', id: exp.id })}
                          className="p-2 text-zinc-400 hover:text-red-500 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-bold text-text-secondary tracking-wider">
                        Valor
                      </p>
                      <p className="text-[11px] text-text-secondary">
                        Equivale por mês:{' '}
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(expenseToMonthlyValue(exp))}
                      </p>
                      <p className="text-sm font-medium text-text-primary">
                        {exp.minValue === exp.maxValue
                          ? new Intl.NumberFormat('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            }).format(exp.minValue)
                          : `${new Intl.NumberFormat('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            }).format(exp.minValue)} - ${new Intl.NumberFormat('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            }).format(exp.maxValue)}`}
                      </p>
                    </div>
                  </div>
                ))}
                {expenses.length === 0 && (
                  <div className="p-8 text-center text-text-secondary">
                    Nenhum custo cadastrado.
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="procedures"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6"
          >
            <div className="flex justify-end">
              <button
                onClick={() => {
                  setEditingProc(null);
                  setProcForm(createEmptyProcForm());
                  setPendingMaterialDelete(null);
                  setIsProcModalOpen(true);
                }}
                className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl flex items-center gap-2 transition-colors text-sm font-medium"
              >
                <Plus className="w-4 h-4" /> Novo Procedimento
              </button>
            </div>

            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-surface p-4 text-xs text-text-secondary space-y-1.5">
              <p><strong className="text-text-primary">Como ler os preços:</strong> <strong className="text-emerald-700 dark:text-emerald-300">Preço de tabela</strong> é o valor salvo e oficial (o mesmo da busca e do plano do paciente). <strong className="text-text-primary">Sugerido hoje</strong> é recalculado agora com custos e hora clínica atuais — só vira tabela quando você atualiza. <strong className="text-text-primary">Mínimo</strong> cobre os custos sem lucro. <strong className="text-teal-700 dark:text-teal-300">PIX</strong> usa o preço sem taxa de cartão e tem margem própria. Quando há dificuldade, ela já está incluída no sugerido (a base sem dificuldade aparece ao lado).</p>
              {clinicalHourValue === 0 && (
                <p className="font-semibold text-amber-700 dark:text-amber-300">Atenção: hora clínica zerada — o tempo entra como R$ 0,00. Cadastre despesas na aba Hora Clínica.</p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {procedures.map(proc => {
                const liveInput = getLiveProcedureInput(proc);
                const livePricing = calculateProcedurePricing(liveInput, clinicalHourValue);
                const tablePrice = proc.chargedPrice ?? proc.finalPrice;
                const actualMargin = computeActualMarginPercent(
                  tablePrice,
                  liveInput,
                  clinicalHourValue
                );
                const targetMargin = Number(proc.profitMarginPercent) || 0;
                const suggestedTablePrice = getSuggestedTablePrice(livePricing, liveInput);
                const pixMargin = computeActualMarginPercent(livePricing.pixPrice, liveInput, clinicalHourValue, 'pix');
                const tableVsSuggested = suggestedTablePrice - tablePrice;
                const isLoss = actualMargin <= 0;
                const isCompressed = !isLoss && actualMargin < targetMargin - 2;

                return (
                  <div
                    key={proc.id}
                    className="bg-surface p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm flex flex-col"
                  >
                    <div className="flex justify-between items-start gap-2 mb-3">
                      <div>
                        <h3 className="font-bold text-lg text-text-primary leading-snug">
                          {proc.name}
                        </h3>
                        <span
                          className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            isLoss
                              ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                              : isCompressed
                              ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                          }`}
                        >
                          {isLoss ? (
                            <ShieldAlert className="w-3 h-3" />
                          ) : isCompressed ? (
                            <AlertTriangle className="w-3 h-3" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3" />
                          )}
                          Margem no cartão: {actualMargin.toFixed(1)}% (meta {targetMargin}%)
                        </span>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button
                          onClick={() => {
                            setEditingProc(proc);
                            setProcForm({
                              name: proc.name,
                              durationMinutes: proc.durationMinutes,
                              sessionsCount: proc.sessionsCount ?? 1,
                              biosafetyKitId: proc.biosafetyKitId || '',
                              biosafetyCostPerSession: liveInput.biosafetyCostPerSession ?? 0,
                              labCost: proc.labCost ?? 0,
                              commissionPercent: proc.commissionPercent ?? 0,
                              taxesPercent: proc.taxesPercent,
                              cardFeePercent: proc.cardFeePercent,
                              profitMarginPercent: proc.profitMarginPercent,
                              difficultyPercent: proc.difficultyPercent,
                              chargedPrice: getProcedureTablePrice(proc),
                              materials: (liveInput.materials || []).map(m => ({ ...m })),
                            });
                            setPendingMaterialDelete(null);
                            setIsProcModalOpen(true);
                          }}
                          className="p-1.5 text-zinc-400 hover:text-indigo-600 transition-colors"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setDeleteItem({ type: 'procedure', id: proc.id })}
                          className="p-1.5 text-zinc-400 hover:text-red-500 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs text-text-secondary mb-4 flex-1">
                      <div className="flex justify-between">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Tempo / Sessões
                        </span>
                        <span className="font-semibold text-text-primary">
                          {proc.durationMinutes} min ({proc.sessionsCount || 1}x)
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Materiais + Biossegurança</span>
                        <span className="font-semibold text-text-primary">
                          {new Intl.NumberFormat('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          }).format(livePricing.materialsCost + livePricing.biosafetyTotalCost)}
                        </span>
                      </div>
                      {(proc.labCost || 0) > 0 && (
                        <div className="flex justify-between">
                          <span>Protético / Lab</span>
                          <span className="font-semibold text-text-primary">
                            {new Intl.NumberFormat('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            }).format(proc.labCost || 0)}
                          </span>
                        </div>
                      )}
                      {(proc.commissionPercent || 0) > 0 && (
                        <div className="flex justify-between">
                          <span>Comissão Executor</span>
                          <span className="font-semibold text-text-primary">
                            {proc.commissionPercent}%
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
                      {!livePricing.isValidMargins && (
                        <p className="rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 px-3 py-2 text-[11px] font-bold text-red-700 dark:text-red-300">
                          Percentuais inválidos neste procedimento: o sugerido não é confiável. Edite e corrija imposto, cartão, comissão e margem.
                        </p>
                      )}
                      <div className="text-center">
                        <p className="text-[9px] uppercase font-bold tracking-wider text-emerald-700 dark:text-emerald-300">
                          Preço de tabela (salvo — oficial)
                        </p>
                        <p className="text-2xl font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(tablePrice)}
                        </p>
                        {livePricing.isValidMargins && (
                          <p className="text-xs mt-1 text-text-secondary">
                            Sugerido hoje (recalculado):{' '}
                            <strong className="text-text-primary">
                              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(suggestedTablePrice)}
                            </strong>
                            {Math.abs(tableVsSuggested) > 1 && (
                              <span className={tableVsSuggested > 0 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-teal-600 dark:text-teal-300 font-semibold'}>
                                {' '}({tableVsSuggested > 0 ? '+' : ''}{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(tableVsSuggested)} vs. tabela)
                              </span>
                            )}
                          </p>
                        )}
                        <p className="text-[11px] text-text-secondary mt-0.5">
                          Margem no PIX (no preço PIX): {pixMargin.toFixed(1)}%
                        </p>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="p-2 rounded-xl bg-zinc-50 dark:bg-zinc-900/60">
                          <p className="text-[9px] uppercase font-bold text-text-secondary">
                            Mínimo (0%)
                          </p>
                          <p className="text-xs font-bold text-text-primary mt-0.5">
                            {new Intl.NumberFormat('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            }).format(livePricing.breakEvenPrice)}
                          </p>
                        </div>
                        <div className="p-2 rounded-xl bg-teal-50 dark:bg-teal-500/10">
                          <p className="text-[9px] uppercase font-bold text-teal-700 dark:text-teal-300">
                            PIX / Vista
                          </p>
                          <p className="text-xs font-bold text-teal-700 dark:text-teal-300 mt-0.5">
                            {new Intl.NumberFormat('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            }).format(livePricing.pixPrice)}
                          </p>
                        </div>
                        <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/10">
                          <p className="text-[9px] uppercase font-bold text-indigo-700 dark:text-indigo-300">
                            Cartão base*
                          </p>
                          <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 mt-0.5">
                            {new Intl.NumberFormat('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            }).format(livePricing.finalPrice)}
                          </p>
                        </div>
                      </div>

                      <p className="text-[10px] text-text-secondary px-1">* Cartão base é o sugerido sem dificuldade; o mínimo é sem lucro, no cartão.</p>
                      {proc.difficultyPercent > 0 && (
                        <div className="flex justify-between items-center text-xs px-1">
                          <span className="text-text-secondary">
                            Dificuldade (+{proc.difficultyPercent}%) já incluída no sugerido
                          </span>
                          <span className="font-bold text-amber-600 dark:text-amber-400">
                            {new Intl.NumberFormat('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            }).format(livePricing.finalPriceWithDifficulty)}
                          </span>
                        </div>
                      )}

                      {livePricing.isValidMargins && Math.abs(tableVsSuggested) > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              handleReadjustProcedurePrice(
                                proc,
                                suggestedTablePrice,
                                livePricing.finalPrice,
                                livePricing.finalPriceWithDifficulty
                              )
                            }
                            className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <TrendingUp className="w-3.5 h-3.5" />
                            Atualizar tabela para{' '}
                            {new Intl.NumberFormat('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            }).format(suggestedTablePrice)}
                            {(proc.difficultyPercent || 0) > 0 ? ` (inclui dificuldade +${proc.difficultyPercent}%)` : ''}
                          </button>
                        )}
                    </div>
                  </div>
                );
              })}
              {procedures.length === 0 && (
                <div className="col-span-full text-center py-12 bg-surface rounded-2xl border border-zinc-200 dark:border-zinc-800">
                  <p className="text-text-secondary">Nenhum procedimento cadastrado.</p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Expense Modal */}
      {isExpenseModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-surface rounded-2xl p-6 w-full max-w-md border border-zinc-200 dark:border-zinc-800 shadow-xl">
            <h2 className="text-xl font-bold text-text-primary mb-6">
              {editingExpense
                ? 'Editar Custo'
                : expenseForm.costType === 'variable'
                ? 'Lançar Conta Variável'
                : 'Novo Custo Fixo'}
            </h2>
            <form onSubmit={handleSaveExpense} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Nome da Despesa
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Aluguel, Luz..."
                    value={expenseForm.name}
                    onChange={e => setExpenseForm({ ...expenseForm, name: e.target.value })}
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Tipo
                  </label>
                  <select
                    value={expenseForm.costType}
                    onChange={e =>
                      setExpenseForm({ ...expenseForm, costType: e.target.value as any })
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  >
                    <option value="fixed">Fixo (Imutável)</option>
                    <option value="variable">Variável (Consumo)</option>
                  </select>
                </div>
              </div>

              {editingExpense && expenseForm.costType === 'variable' ? (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-text-secondary mb-1">
                      Valor Mínimo (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={expenseForm.minValue}
                      onChange={e =>
                        setExpenseForm({
                          ...expenseForm,
                          minValue: e.target.value === '' ? '' : Number(e.target.value),
                        })
                      }
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-text-secondary mb-1">
                      Valor Máximo (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={expenseForm.maxValue}
                      onChange={e =>
                        setExpenseForm({
                          ...expenseForm,
                          maxValue: e.target.value === '' ? '' : Number(e.target.value),
                        })
                      }
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    {expenseForm.costType === 'variable' ? 'Valor desta Fatura' : 'Valor do Custo'}
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-text-secondary text-sm">
                      R$
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={expenseForm.value}
                      onChange={e =>
                        setExpenseForm({
                          ...expenseForm,
                          value: e.target.value === '' ? '' : Number(e.target.value),
                        })
                      }
                      className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl pl-10 pr-4 py-2"
                    />
                  </div>
                  {expenseForm.costType === 'variable' && !editingExpense && (
                    <p className="text-[10px] text-indigo-500 font-medium mt-2 leading-tight">
                      * Se o nome coincidir com uma conta existente, o sistema atualizará
                      automaticamente o intervalo de variação e registrará o histórico.
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-text-secondary mb-1">
                  Periodicidade
                </label>
                <select
                  value={expenseForm.periodicity}
                  onChange={e =>
                    setExpenseForm({ ...expenseForm, periodicity: e.target.value as any })
                  }
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                >
                  <option value="monthly">Mensal</option>
                  <option value="yearly">Anual</option>
                  <option value="weekly">Semanal</option>
                  <option value="one-time">Pontual</option>
                </select>
              </div>
              <div className="flex justify-end gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setIsExpenseModalOpen(false)}
                  className="px-4 py-2 text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Procedure Modal */}
      {isProcModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-surface rounded-2xl p-6 w-full max-w-2xl border border-zinc-200 dark:border-zinc-800 shadow-xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-bold text-text-primary mb-6">
              {editingProc ? 'Editar Procedimento' : 'Novo Procedimento'}
            </h2>
            <form onSubmit={handleSaveProcedure} className="space-y-6">
              <p className="text-xs text-text-secondary rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-700 px-3 py-2">
                Valores iniciais (biossegurança R$ 12, imposto 6%, cartão 3,5%, margem 25%) são só pontos de partida — confira os seus antes de salvar. Percentual negativo ou inválido não é salvo.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Nome do Procedimento
                  </label>
                  <input
                    type="text"
                    required
                    value={procForm.name}
                    onChange={e => setProcForm({ ...procForm, name: e.target.value })}
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Duração Total (minutos)
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={procForm.durationMinutes}
                    onChange={e =>
                      setProcForm({
                        ...procForm,
                        durationMinutes: e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Nº de Sessões Clínicas
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={procForm.sessionsCount}
                    onChange={e =>
                      setProcForm({
                        ...procForm,
                        sessionsCount: e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1 flex items-center gap-1">
                    <Shield className="w-3.5 h-3.5 text-indigo-500" />
                    Kit Biossegurança (opcional)
                  </label>
                  <select
                    value={procForm.biosafetyKitId}
                    onChange={e => {
                      const kitId = e.target.value;
                      const kitCost = kitId
                        ? Number(calculateKitCostPerSession(kitId, inventory).toFixed(2))
                        : procForm.biosafetyCostPerSession;
                      setProcForm({
                        ...procForm,
                        biosafetyKitId: kitId,
                        biosafetyCostPerSession: kitCost,
                      });
                    }}
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2 text-sm"
                  >
                    <option value="">Manual (valor por sessão)</option>
                    {inventoryKits.map(kit => (
                      <option key={kit.id} value={kit.id}>
                        {getKitDisplayLabel(kit)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Custo Biossegurança / Sessão (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={procForm.biosafetyCostPerSession}
                    onChange={e =>
                      setProcForm({
                        ...procForm,
                        biosafetyCostPerSession:
                          e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Custo de Protético / Laboratório (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={procForm.labCost}
                    onChange={e =>
                      setProcForm({
                        ...procForm,
                        labCost: e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Comissão Dentista Executor (%)
                  </label>
                  <p className="text-[10px] text-text-secondary mb-1">Percentual do preço pago a quem executa, sobre o valor já descontada a taxa do cartão.</p>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="90"
                    value={procForm.commissionPercent}
                    onChange={e =>
                      setProcForm({
                        ...procForm,
                        commissionPercent: e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Margem de Lucro Líquida (%)
                  </label>
                  <p className="text-[10px] text-text-secondary mb-1">Lucro que você quer que sobre no preço, depois de impostos, cartão e comissão.</p>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="100"
                    required
                    value={procForm.profitMarginPercent}
                    onChange={e =>
                      setProcForm({
                        ...procForm,
                        profitMarginPercent:
                          e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Impostos (%)
                  </label>
                  <p className="text-[10px] text-text-secondary mb-1">Total de impostos sobre o preço cobrado.</p>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    required
                    value={procForm.taxesPercent}
                    onChange={e =>
                      setProcForm({
                        ...procForm,
                        taxesPercent: e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Taxa Cartão (%)
                  </label>
                  <p className="text-[10px] text-text-secondary mb-1">Taxa da maquininha/cartão sobre o preço. No PIX ela é zero.</p>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    required
                    value={procForm.cardFeePercent}
                    onChange={e =>
                      setProcForm({
                        ...procForm,
                        cardFeePercent: e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Taxa de Dificuldade Opcional (%)
                  </label>
                  <p className="text-[10px] text-text-secondary mb-1">Acréscimo para caso difícil. Se informado, ele já entra no preço sugerido para a tabela.</p>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={procForm.difficultyPercent}
                    onChange={e =>
                      setProcForm({
                        ...procForm,
                        difficultyPercent: e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-text-secondary mb-1">
                    Preço Comercial de Tabela (R$)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Vazio = usar o sugerido hoje"
                      value={procForm.chargedPrice}
                      onChange={e =>
                        setProcForm({
                          ...procForm,
                          chargedPrice: e.target.value === '' ? '' : Number(e.target.value),
                        })
                      }
                      className="flex-1 min-w-[180px] bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setProcForm({
                          ...procForm,
                          chargedPrice: Number(modalSuggestedTablePrice.toFixed(2)),
                        })
                      }
                      className="px-3 py-2 text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-xl transition-colors"
                    >
                      Usar Sugerido
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setProcForm({
                          ...procForm,
                          chargedPrice: Math.ceil(modalSuggestedTablePrice / 10) * 10,
                        })
                      }
                      className="px-3 py-2 text-xs font-semibold bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 rounded-xl transition-colors flex items-center gap-1"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Arredondar (R$ 10)
                    </button>
                  </div>
                </div>
              </div>

              <div className="border-t border-zinc-200 dark:border-zinc-800 pt-4">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="font-medium text-text-primary">Materiais Específicos</h3>
                  <button
                    type="button"
                    onClick={() =>
                      setProcForm({
                        ...procForm,
                        materials: [
                          ...procForm.materials,
                          { inventoryItemId: '', name: '', quantity: 1, unitCost: 0 },
                        ],
                      })
                    }
                    className="text-sm text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
                  >
                    <Plus className="w-4 h-4" /> Adicionar
                  </button>
                </div>
                <div className="space-y-4">
                  {procForm.materials.map((mat, idx) => (
                    <div
                      key={idx}
                      className="p-4 bg-zinc-50 dark:bg-zinc-900/50 rounded-xl border border-zinc-200 dark:border-zinc-700 space-y-3"
                    >
                      <div className="flex justify-between items-center">
                        <span className="text-xs font-bold text-text-secondary uppercase">
                          Material {idx + 1}
                          {mat.dosesPerUnit && mat.dosesPerUnit > 1 && (
                            <span className="ml-2 text-indigo-600 dark:text-indigo-400 normal-case">
                              (Embalagem dividida por {mat.dosesPerUnit} doses)
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPendingMaterialDelete(idx)}
                          className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors"
                          title="Remover material"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      {pendingMaterialDelete === idx && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 px-3 py-2 text-xs">
                          <span className="font-semibold text-red-700 dark:text-red-300">
                            Remover o Material {idx + 1}{mat.name ? ` “${mat.name}”` : ''} deste procedimento?
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setProcForm({
                                ...procForm,
                                materials: procForm.materials.filter((_, i) => i !== idx),
                              });
                              setPendingMaterialDelete(null);
                            }}
                            className="px-2 py-1 rounded-lg bg-red-600 text-white font-bold"
                          >
                            Remover
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingMaterialDelete(null)}
                            className="px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 font-semibold"
                          >
                            Manter
                          </button>
                          <span className="text-text-secondary">(só remove do formulário; nada é salvo até clicar em Salvar)</span>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-1">
                          <label className="block text-[10px] font-bold text-text-secondary uppercase mb-1">
                            Item
                          </label>
                          <select
                            value={mat.inventoryItemId}
                            onChange={e => {
                              const item = inventory.find(i => i.id === e.target.value);
                              if (item) {
                                const newMats = [...procForm.materials];
                                const doses = Math.max(1, Number(item.dosesPerUnit) || 1);
                                newMats[idx] = {
                                  ...mat,
                                  inventoryItemId: item.id,
                                  name: item.name,
                                  dosesPerUnit: doses,
                                  packageCost: item.price || 0,
                                  unitCost: getInventoryDoseCost(item),
                                };
                                setProcForm({ ...procForm, materials: newMats });
                              }
                            }}
                            className="w-full bg-surface border border-zinc-200 dark:border-zinc-700 rounded-lg px-3 py-2 text-sm"
                          >
                            <option value="">Selecione...</option>
                            {inventory.map(i => (
                              <option key={i.id} value={i.id}>
                                {i.name}
                                {i.dosesPerUnit && i.dosesPerUnit > 1
                                  ? ` (${i.dosesPerUnit} doses)`
                                  : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-text-secondary uppercase mb-1">
                            Qtd (Doses/Un)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            placeholder="Qtd"
                            value={mat.quantity}
                            onChange={e => {
                              const newMats = [...procForm.materials];
                              newMats[idx].quantity =
                                e.target.value === '' ? '' : Number(e.target.value);
                              setProcForm({ ...procForm, materials: newMats });
                            }}
                            className="w-full bg-surface border border-zinc-200 dark:border-zinc-700 rounded-lg px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-text-secondary uppercase mb-1">
                            Custo / Dose
                          </label>
                          <input
                            type="number"
                            placeholder="Custo"
                            step="0.01"
                            value={mat.unitCost}
                            onChange={e => {
                              const newMats = [...procForm.materials];
                              newMats[idx].unitCost =
                                e.target.value === '' ? '' : Number(e.target.value);
                              setProcForm({ ...procForm, materials: newMats });
                            }}
                            className="w-full bg-surface border border-zinc-200 dark:border-zinc-700 rounded-lg px-3 py-2 text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                  {procForm.materials.length === 0 && (
                    <p className="text-sm text-text-secondary text-center py-4 bg-zinc-50 dark:bg-zinc-900/50 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700">
                      Nenhum material específico adicionado.
                    </p>
                  )}
                </div>
              </div>

              <div className="bg-indigo-50 dark:bg-indigo-500/10 p-4 rounded-xl border border-indigo-100 dark:border-indigo-500/20 space-y-2">
                <h4 className="font-medium text-indigo-900 dark:text-indigo-300">
                  Resumo da Precificação
                </h4>
                {!modalValidation.isValid ? (
                  <div className="p-3 rounded-lg bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-bold flex gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <ul className="list-disc pl-4 space-y-1">
                      {modalValidation.errors.map(err => (
                        <li key={err}>{err}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="space-y-1 text-sm text-indigo-800 dark:text-indigo-300">
                    <div className="flex justify-between">
                      <span>Materiais Específicos:</span>
                      <span>
                        {new Intl.NumberFormat('pt-BR', {
                          style: 'currency',
                          currency: 'BRL',
                        }).format(currentModalPricing.materialsCost)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>
                        Biossegurança ({Math.max(1, Number(procForm.sessionsCount) || 1)} sessões):
                      </span>
                      <span>
                        {new Intl.NumberFormat('pt-BR', {
                          style: 'currency',
                          currency: 'BRL',
                        }).format(currentModalPricing.biosafetyTotalCost)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Tempo Clínico ({procForm.durationMinutes || 0} min):</span>
                      <span>
                        {new Intl.NumberFormat('pt-BR', {
                          style: 'currency',
                          currency: 'BRL',
                        }).format(currentModalPricing.timeCost)}
                      </span>
                    </div>
                    {currentModalPricing.labCost > 0 && (
                      <div className="flex justify-between">
                        <span>Laboratório / Protético:</span>
                        <span>
                          {new Intl.NumberFormat('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          }).format(currentModalPricing.labCost)}
                        </span>
                      </div>
                    )}
                    {modalValidation.warnings.map(warn => (
                      <p key={warn} className="rounded-lg bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-200 text-xs font-semibold px-3 py-2">{warn}</p>
                    ))}
                    <div className="grid grid-cols-3 gap-2 pt-2 mt-2 border-t border-indigo-200 dark:border-indigo-500/30 text-center">
                      <div>
                        <span className="text-[10px] uppercase block opacity-75">
                          Mínimo (0%)
                        </span>
                        <span className="font-bold">
                          {new Intl.NumberFormat('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          }).format(currentModalPricing.breakEvenPrice)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase block opacity-75">
                          PIX / À Vista
                        </span>
                        <span className="font-bold">
                          {new Intl.NumberFormat('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          }).format(currentModalPricing.pixPrice)}
                        </span>
                        <span className="block text-[10px] opacity-75">
                          Margem no PIX: {computeActualMarginPercent(currentModalPricing.pixPrice, procForm, clinicalHourValue, 'pix').toFixed(1)}%
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase block opacity-75">
                          Sugerido p/ tabela*
                        </span>
                        <span className="font-semibold">
                          {new Intl.NumberFormat('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          }).format(modalSuggestedTablePrice)}
                        </span>
                      </div>
                    </div>
                    {Number(procForm.difficultyPercent) > 0 && (
                      <div className="flex justify-between font-bold text-amber-600 dark:text-amber-400 pt-1">
                        <span>Dificuldade (+{procForm.difficultyPercent}%) — já incluída no sugerido*:</span>
                        <span>
                          {new Intl.NumberFormat('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          }).format(currentModalPricing.finalPriceWithDifficulty)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setIsProcModalOpen(false)}
                  className="px-4 py-2 text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!modalValidation.isValid}
                  className="px-4 py-2 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 disabled:opacity-50"
                >
                  Salvar Procedimento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!deleteItem}
        title="Excluir item"
        message={`"${deleteTargetName}" (${deleteTargetLabel}) sairá desta lista e irá para a Lixeira. Para desfazer, abra Lixeira no menu e restaure o item enquanto ele estiver lá. Confirmar a exclusão?`}
        confirmLabel="Mover para a Lixeira"
        onConfirm={handleDelete}
        onCancel={() => setDeleteItem(null)}
      />
    </div>
  );
};

export default Pricing;
