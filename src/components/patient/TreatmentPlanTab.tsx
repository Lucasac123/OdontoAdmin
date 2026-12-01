import React, { useState, useEffect } from 'react';
import { doc, updateDoc, collection, onSnapshot, query, where, addDoc, serverTimestamp, setDoc, deleteDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../../firebase';
import { Patient, ProcedureTemplate, TreatmentProposal, TreatmentProcedure, Dentist, Finance } from '../../types';
import { 
  Save, Loader2, Plus, Trash2, Printer, DollarSign, 
  CheckCircle2, AlertCircle, ChevronRight, Layout, List,
  Copy, FileText, Check, Edit2, Calendar, Clock, Presentation, ExternalLink, Sparkles, X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useSync } from '../../context/SyncContext';
import { confirmDialog, showToast } from '../../context/ToastContext';
import { PrintHeader } from '../print/PrintHeader';
import { PrintFooter } from '../print/PrintFooter';
import { googleSlidesService } from '../../services/googleSlidesService';
import { extractFindingsFromOdontogram, extractFindingsFromPeriogram, matchFindingWithTemplates } from '../../services/clinicalSyncService';
import { addMonthsLocal, extractPatientLegalPayer, stripUndefined, toLocalDateString } from '../../utils/financeUtils';

export const TreatmentPlanTab = ({ patient }: { patient: Patient }) => {
  const [proposals, setProposals] = useState<TreatmentProposal[]>([]);
  const [templates, setTemplates] = useState<ProcedureTemplate[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isAddingProposal, setIsAddingProposal] = useState(false);
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [categoryInputName, setCategoryInputName] = useState('');
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const [newProposalTitle, setNewProposalTitle] = useState('');
  
  // Categorias de tratamento/Casos clínicos para agrupamento
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [categories, setCategories] = useState<{ name: string; createdAt: string }[]>([]);
  const [newProposalCategory, setNewProposalCategory] = useState('');
  const [isGeneratingSlides, setIsGeneratingSlides] = useState(false);

  const [newProcedure, setNewProcedure] = useState({ name: '', tooth: '', quantity: '1', unitPrice: '' });
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [approvalProposal, setApprovalProposal] = useState<TreatmentProposal | null>(null);
  const [approvalConfig, setApprovalConfig] = useState({
    responsibleDentistId: patient.responsibleDentistId || '',
    discountType: 'percent' as 'percent' | 'fixed',
    discountValue: '0',
    downPaymentAmount: '0',
    downPaymentMethod: 'pix' as NonNullable<Finance['paymentMethod']>,
    downPaymentPaidNow: true,
    downPaymentDate: toLocalDateString(),
    installmentsCount: 1,
    installmentMethod: 'credit_card' as NonNullable<Finance['paymentMethod']>,
    feePercent: '0',
    firstDueDate: toLocalDateString(),
  });
  
  const { addSyncTask } = useSync();

  // Propostas filtradas pela categoria selecionada
  const filteredProposals = React.useMemo(() => {
    if (selectedCategory === 'all') return proposals;
    return proposals.filter(p => p.category === selectedCategory);
  }, [proposals, selectedCategory]);

  useEffect(() => {
    if (patient.treatmentCategories) {
      try {
        const parsed = JSON.parse(patient.treatmentCategories);
        setCategories(parsed);
      } catch (e) {
        console.error("Failed to parse treatment categories", e);
      }
    } else if (patient.treatmentProposals) {
      try {
        const parsedProposals = JSON.parse(patient.treatmentProposals) as TreatmentProposal[];
        const fallbackSet = new Set<string>();
        parsedProposals.forEach(p => {
          if (p.category && p.category !== 'Geral') {
            fallbackSet.add(p.category);
          }
        });
        const fallbackList = Array.from(fallbackSet).map(name => ({
          name,
          createdAt: new Date().toISOString()
        }));
        if (fallbackList.length > 0) {
          setCategories(fallbackList);
        }
      } catch (e) {
        console.error("Failed to parse fallback categories from proposals", e);
      }
    }
  }, [patient.treatmentCategories, patient.treatmentProposals]);

  useEffect(() => {
    if (categories.length > 0) {
      setNewProposalCategory(categories[0].name);
    } else {
      setNewProposalCategory('');
    }
  }, [categories]);

  useEffect(() => {
    if (patient.treatmentProposals) {
      try {
        const parsed = JSON.parse(patient.treatmentProposals);
        setProposals(parsed);
      } catch (e) {
        console.error("Failed to parse treatment proposals", e);
      }
    }
  }, [patient.treatmentProposals]);

  useEffect(() => {
    if (!auth.currentUser) return;
    const q = query(
      collection(db, 'procedure_templates'),
      where('dentistId', '==', auth.currentUser.uid)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const loadedTemplates = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as ProcedureTemplate[];
      setTemplates(loadedTemplates);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'procedure_templates');
    });

    const unsubDentists = onSnapshot(
      query(collection(db, 'dentists'), where('dentistId', '==', auth.currentUser.uid)),
      (snapshot) => {
        const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Dentist));
        setDentists(list.sort((a, b) => a.name.localeCompare(b.name)));
      }
    );

    return () => {
      unsubscribe();
      unsubDentists();
    };
  }, []);

  const saveCategories = (updatedCategories: { name: string; createdAt: string }[]) => {
    const savePromise = updateDoc(doc(db, 'patients', patient.id), {
      treatmentCategories: JSON.stringify(updatedCategories),
      updatedAt: new Date().toISOString()
    }).catch(error => {
      handleFirestoreError(error, OperationType.UPDATE, `patients/${patient.id}`);
    });
    
    addSyncTask(savePromise);
    setCategories(updatedCategories);
  };

  const handleAddCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = categoryInputName.trim();
    if (!name) return;

    if (categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      showToast('Já existe um tipo de tratamento com este nome!');
      return;
    }

    const newCat = {
      name,
      createdAt: new Date().toISOString()
    };

    const updated = [...categories, newCat];
    saveCategories(updated);
    setCategoryInputName('');
    setIsAddingCategory(false);
    setSelectedCategory(name);
  };

  const saveProposals = (updatedProposals: TreatmentProposal[]) => {
    const savePromise = updateDoc(doc(db, 'patients', patient.id), {
      treatmentProposals: JSON.stringify(updatedProposals),
      updatedAt: new Date().toISOString()
    }).catch(error => {
      handleFirestoreError(error, OperationType.UPDATE, `patients/${patient.id}`);
    });
    
    addSyncTask(savePromise);
    setProposals(updatedProposals);
  };

  const handleAddProposal = () => {
    if (!newProposalTitle.trim()) return;
    
    let finalCategory = newProposalCategory;
    if (!finalCategory && categories.length > 0) {
      finalCategory = categories[0].name;
    }

    if (!finalCategory) {
      showToast('Selecione ou crie um tipo de tratamento primeiro.');
      return;
    }

    const newProposal: TreatmentProposal = {
      id: Date.now().toString(),
      title: newProposalTitle,
      procedures: [],
      totalValue: 0,
      status: 'proposed',
      createdAt: new Date().toISOString(),
      category: finalCategory
    };
    const dealRef = doc(db, 'crm_deals', newProposal.id);
    const dealPromise = setDoc(dealRef, {
      patientId: patient.id,
      patientName: patient.name,
      title: `${newProposal.title} (${finalCategory})`,
      value: newProposal.totalValue,
      status: 'negotiation',
      dentistId: auth.currentUser!.uid,
      updatedAt: new Date().toISOString(),
      createdAt: newProposal.createdAt
    }).catch(error => {
      console.error("Failed to sync CRM deal", error);
    });
    addSyncTask(dealPromise);

    const updated = [...proposals, newProposal];
    saveProposals(updated);
    setNewProposalTitle('');
    setNewProposalCategory(finalCategory);
    setIsAddingProposal(false);
    setSelectedProposalId(newProposal.id);
    setSelectedCategory(finalCategory); // Troca filtro para mostrar a nova proposta e categoria criada!
  };

  const handleDeleteProposal = (id: string) => {
    const updated = proposals.filter(p => !id.includes(p.id)); // Assuming id is single but this is just to match the original visually
    saveProposals(proposals.filter(p => p.id !== id));
    
    // Also delete from CRM
    const dealRef = doc(db, 'crm_deals', id);
    addSyncTask(deleteDoc(dealRef).catch(console.error));

    if (selectedProposalId === id) setSelectedProposalId(null);
  };

  const handleAddProcedure = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProposalId || !newProcedure.name || !newProcedure.unitPrice) return;

    const qty = parseFloat(newProcedure.quantity) || 1;
    const unitP = parseFloat(newProcedure.unitPrice);
    const total = qty * unitP;

    const updatedProposals = proposals.map(p => {
      if (p.id === selectedProposalId) {
        const procedures = [...p.procedures, {
          id: Date.now().toString(),
          name: newProcedure.name,
          tooth: newProcedure.tooth,
          quantity: qty,
          unitPrice: unitP,
          totalPrice: total,
          status: 'não_realizado' as const,
          paymentStatus: 'pendente' as const,
          templateId: selectedTemplateId || ''
        }];
        
        const newTotal = procedures.reduce((acc, curr) => acc + curr.totalPrice, 0);

        // Sync CRM
        const dealRef = doc(db, 'crm_deals', p.id);
        addSyncTask(updateDoc(dealRef, { value: newTotal, updatedAt: new Date().toISOString() }).catch(console.error));
        
        return {
          ...p,
          procedures,
          totalValue: newTotal
        };
      }
      return p;
    });

    saveProposals(updatedProposals);
    setNewProcedure({ name: '', tooth: '', quantity: '1', unitPrice: '' });
    setSelectedTemplateId('');
  };

  const handleRemoveProcedure = (proposalId: string, procedureId: string) => {
    const updatedProposals = proposals.map(p => {
      if (p.id === proposalId) {
        const procedures = p.procedures.filter(proc => proc.id !== procedureId);
        
        const newTotal = procedures.reduce((acc, curr) => acc + curr.totalPrice, 0);

        // Sync CRM
        const dealRef = doc(db, 'crm_deals', p.id);
        addSyncTask(updateDoc(dealRef, { value: newTotal, updatedAt: new Date().toISOString() }).catch(console.error));
        
        return {
          ...p,
          procedures,
          totalValue: newTotal
        };
      }
      return p;
    });
    saveProposals(updatedProposals);
  };

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    if (!templateId) return;
    const template = templates.find(t => t.id === templateId);
    if (template) {
      setNewProcedure(prev => ({
        ...prev,
        name: template.name,
        unitPrice: String(template.chargedPrice ?? template.finalPrice)
      }));
    }
  };

  const handleApproveProposal = (proposalId: string) => {
    const proposal = proposals.find(p => p.id === proposalId);
    if (!proposal || !auth.currentUser) return;
    setApprovalConfig({
      responsibleDentistId: patient.responsibleDentistId || '',
      discountType: 'percent',
      discountValue: '0',
      downPaymentAmount: '0',
      downPaymentMethod: 'pix',
      downPaymentPaidNow: true,
      downPaymentDate: toLocalDateString(),
      installmentsCount: 1,
      installmentMethod: 'credit_card',
      feePercent: '0',
      firstDueDate: toLocalDateString(),
    });
    setApprovalProposal(proposal);
  };

  const approvalTotals = React.useMemo(() => {
    if (!approvalProposal) {
      return { subtotal: 0, discount: 0, finalTotal: 0, downPayment: 0, financed: 0, installments: [] as Array<{ number: number; dueDate: string; amount: number }> };
    }
    const subtotal = approvalProposal.totalValue;
    const rawDiscount = Math.max(0, parseFloat(approvalConfig.discountValue || '0') || 0);
    const discount =
      approvalConfig.discountType === 'percent'
        ? Math.min(subtotal, (subtotal * Math.min(100, rawDiscount)) / 100)
        : Math.min(subtotal, rawDiscount);
    const finalTotal = Number(Math.max(0, subtotal - discount).toFixed(2));
    const downPayment = Number(
      Math.min(finalTotal, Math.max(0, parseFloat(approvalConfig.downPaymentAmount || '0') || 0)).toFixed(2)
    );
    const financed = Number(Math.max(0, finalTotal - downPayment).toFixed(2));
    const n = Math.min(24, Math.max(1, Number(approvalConfig.installmentsCount) || 1));

    const installments: Array<{ number: number; dueDate: string; amount: number }> = [];
    if (financed > 0) {
      const baseParcel = Math.floor((financed / n) * 100) / 100;
      let accumulated = 0;
      for (let i = 1; i <= n; i++) {
        const amt = i === n ? Number((financed - accumulated).toFixed(2)) : baseParcel;
        accumulated = Number((accumulated + amt).toFixed(2));
        installments.push({
          number: i,
          dueDate: addMonthsLocal(approvalConfig.firstDueDate || toLocalDateString(), i - 1),
          amount: amt,
        });
      }
    }
    return { subtotal, discount, finalTotal, downPayment, financed, installments };
  }, [approvalProposal, approvalConfig]);

  const confirmApproveProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvalProposal || !auth.currentUser) return;
    const proposal = approvalProposal;
    const proposalCategory = proposal.category || 'Geral';
    const { finalTotal, downPayment, installments } = approvalTotals;
    const legalPayer = extractPatientLegalPayer(patient);

    // 1. Mark as selected in proposals and update CRM with negotiated value
    const updatedProposals = proposals.map(p => {
      const sameCategory = (p.category || 'Geral') === proposalCategory;
      if (!sameCategory) return p;
      const newStatus = p.id === proposal.id ? 'selected' : ('rejected' as any);
      const crmStatus = p.id === proposal.id ? 'approved' : 'rejected';

      const dealRef = doc(db, 'crm_deals', p.id);
      addSyncTask(
        updateDoc(dealRef, {
          status: crmStatus,
          ...(p.id === proposal.id ? { value: finalTotal } : {}),
          updatedAt: new Date().toISOString(),
        }).catch(console.error)
      );

      return { ...p, status: newStatus };
    });
    saveProposals(updatedProposals);

    // 2. Add to Clinical Evolution
    for (const proc of proposal.procedures) {
      const evolutionPromise = addDoc(
        collection(db, 'clinical_evolutions'),
        stripUndefined({
          patientId: patient.id,
          dentistId: auth.currentUser.uid,
          responsibleDentistId: approvalConfig.responsibleDentistId || null,
          content: `Procedimento planejado: ${proc.name}`,
          procedure: proc.name,
          tooth: proc.tooth || '',
          status: 'não_realizado',
          procedureId: proc.id,
          proposalId: proposal.id,
          templateId: proc.templateId || '',
          createdAt: serverTimestamp(),
          authorName: auth.currentUser.displayName || 'Dentista',
        })
      );
      addSyncTask(evolutionPromise);
    }

    // 3. Create down payment + installment plan entries in finances
    const groupId = `inst_${proposal.id}_${Date.now()}`;
    const feePct = Math.max(0, parseFloat(approvalConfig.feePercent || '0') || 0);

    if (downPayment > 0) {
      const downFeePct =
        approvalConfig.downPaymentMethod === 'credit_card' ||
        approvalConfig.downPaymentMethod === 'debit_card' ||
        approvalConfig.downPaymentMethod === 'card'
          ? feePct
          : 0;
      const downFeeAmt = Number(((downPayment * downFeePct) / 100).toFixed(2));
      const downNet = Number((downPayment - downFeeAmt).toFixed(2));
      const paidNow = approvalConfig.downPaymentPaidNow;
      const downDate = approvalConfig.downPaymentDate || toLocalDateString();

      addSyncTask(
        addDoc(
          collection(db, 'finances'),
          stripUndefined({
            dentistId: auth.currentUser.uid,
            patientId: patient.id,
            responsibleDentistId: approvalConfig.responsibleDentistId || null,
            amount: downPayment,
            grossAmount: downPayment,
            feePercent: downFeePct,
            feeAmount: downFeeAmt,
            netAmount: downNet,
            date: downDate,
            dueDate: downDate,
            paidAt: paidNow ? downDate : null,
            description: `Entrada — ${proposal.title}`,
            type: 'income',
            category: 'Procedimento Clínico',
            paymentMethod: approvalConfig.downPaymentMethod,
            paymentStatus: paidNow ? 'pago' : 'pendente',
            payerName: legalPayer.payerName || null,
            payerCpf: legalPayer.payerCpf || null,
            proposalId: proposal.id,
            installmentGroupId: groupId,
            createdAt: new Date().toISOString(),
          })
        )
      );
    }

    for (const inst of installments) {
      const feeAmt = Number(((inst.amount * feePct) / 100).toFixed(2));
      const netAmt = Number((inst.amount - feeAmt).toFixed(2));
      addSyncTask(
        addDoc(
          collection(db, 'finances'),
          stripUndefined({
            dentistId: auth.currentUser.uid,
            patientId: patient.id,
            responsibleDentistId: approvalConfig.responsibleDentistId || null,
            amount: inst.amount,
            grossAmount: inst.amount,
            feePercent: feePct,
            feeAmount: feeAmt,
            netAmount: netAmt,
            date: inst.dueDate,
            dueDate: inst.dueDate,
            paidAt: null,
            description: `${proposal.title} (${inst.number}/${installments.length})`,
            type: 'income',
            category: 'Procedimento Clínico',
            paymentMethod: approvalConfig.installmentMethod,
            paymentStatus: 'pendente',
            payerName: legalPayer.payerName || null,
            payerCpf: legalPayer.payerCpf || null,
            proposalId: proposal.id,
            installmentNumber: inst.number,
            totalInstallments: installments.length,
            installmentGroupId: groupId,
            createdAt: new Date().toISOString(),
          })
        )
      );
    }

    setApprovalProposal(null);
    showToast(
      'Plano aprovado! Procedimentos adicionados à Evolução Clínica e parcelas geradas no Financeiro.'
    );
  };

  const handleGenerateSlides = async () => {
    if (selectedCategory === 'all') {
      showToast('Por favor, selecione um tipo de tratamento específico antes de gerar os slides.');
      return;
    }

    const activeProposals = proposals.filter(p => p.category === selectedCategory);
    if (activeProposals.length === 0) {
      showToast(`Cadastre propostas de plano de tratamento para o tipo "${selectedCategory}" antes de gerar a apresentação de slides.`);
      return;
    }

    setIsGeneratingSlides(true);
    try {
      const presentationId = await googleSlidesService.createTreatmentPresentation(
        patient.name,
        selectedCategory,
        activeProposals.map(p => ({
          title: p.title,
          procedures: p.procedures.map(pr => ({
            name: pr.name,
            tooth: pr.tooth,
            quantity: pr.quantity,
            unitPrice: pr.unitPrice,
            totalPrice: pr.totalPrice
          })),
          totalValue: p.totalValue,
          createdAt: p.createdAt
        }))
      );

      const url = `https://docs.google.com/presentation/d/${presentationId}/edit`;
      const win = window.open(url, '_blank');
      if (!win) {
        showToast(`Apresentação criada com sucesso! Você pode acessá-la em:\n${url}`);
      } else {
        showToast('Apresentação de Slides criada com sucesso e aberta em uma nova aba!');
      }
    } catch (err: any) {
      console.error(err);
      showToast(`Erro ao gerar apresentação de Slides: ${err.message || err}`);
    } finally {
      setIsGeneratingSlides(false);
    }
  };

  const handleSyncClinicalFindings = () => {
    let periogramData: Record<number, any> = {};
    if (patient.periogram) {
      try {
        periogramData = typeof patient.periogram === 'string' ? JSON.parse(patient.periogram) : patient.periogram;
      } catch {}
    }
    const odontogramFindings = extractFindingsFromOdontogram(patient.odontogram);
    const periogramFindings = extractFindingsFromPeriogram(periogramData);
    const allFindings = [...odontogramFindings, ...periogramFindings];

    if (allFindings.length === 0) {
      showToast('Nenhum achado clínico (como cáries, canais ou bolsas periodontais) foi detectado no Odontograma ou Periograma deste paciente.');
      return;
    }

    let currentCategories = [...categories];
    if (currentCategories.length === 0) {
      currentCategories = [{ name: 'Clínica Geral', createdAt: new Date().toISOString() }];
      saveCategories(currentCategories);
    }

    const procedures: TreatmentProcedure[] = allFindings.map((f, idx) => {
      const matched = matchFindingWithTemplates(f, templates);
      return {
        id: `proc_sync_${Date.now()}_${idx}`,
        name: f.suggestedProcedure,
        tooth: f.tooth ? String(f.tooth) : undefined,
        quantity: 1,
        unitPrice: matched.unitPrice,
        totalPrice: matched.unitPrice,
        status: 'não_realizado' as const,
        paymentStatus: 'pendente' as const,
        templateId: matched.templateId || '',
      };
    });

    const totalVal = procedures.reduce((acc, p) => acc + p.totalPrice, 0);

    const newProposal: TreatmentProposal = {
      id: `prop_sync_${Date.now()}`,
      title: `Plano Gerado por Achados Clínicos (${new Date().toLocaleDateString('pt-BR')})`,
      category: currentCategories[0].name,
      procedures,
      totalValue: totalVal,
      status: 'proposed',
      createdAt: new Date().toISOString()
    };

    const updated = [newProposal, ...proposals];
    saveProposals(updated);
    setSelectedProposalId(newProposal.id);
    setSelectedCategory('all');
    showToast(`${allFindings.length} achado(s) clínico(s) do Odontograma e Periograma foram convertidos em proposta de tratamento com sucesso!`);
  };

  const currentProposal = proposals.find(p => p.id === selectedProposalId);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-text-primary flex items-center gap-2">
            <Layout className="w-7 h-7 text-indigo-600" />
            Planos de Tratamento
          </h2>
          <p className="text-sm text-text-secondary mt-1">Crie propostas de orçamento organizadas por casos clínicos ou fases de tratamento.</p>
        </div>
        
        {categories.length > 0 && (
          <div className="flex flex-col sm:flex-row flex-wrap gap-2 w-full sm:w-auto">
            <button
              onClick={handleSyncClinicalFindings}
              title="Detecta cáries, canais e bolsas periodontais no prontuário e gera um plano automaticamente"
              className="flex justify-center items-center gap-1.5 bg-surface-raised hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-text-primary border border-border-subtle px-4 py-2 rounded-xl transition-colors font-medium text-sm cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 text-accent" strokeWidth={1.5} />
              Sincronizar achados clínicos
            </button>
            <button
              onClick={() => setIsAddingCategory(true)}
              className="flex justify-center items-center gap-2 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-text-primary px-5 py-2.5 rounded-2xl transition-colors font-bold text-sm border border-zinc-200/40 dark:border-zinc-700 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-indigo-500" />
              Novo Tipo / Fase
            </button>
            <button
              onClick={() => setIsAddingProposal(true)}
              className="flex justify-center items-center gap-2 bg-indigo-600 text-white px-5 py-2.5 rounded-2xl hover:bg-indigo-700 transition-colors shadow-md shadow-indigo-100 dark:shadow-none font-bold text-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nova Proposta
            </button>
          </div>
        )}
      </div>

      {categories.length === 0 ? (
        <div className="py-16 px-8 max-w-xl mx-auto bg-surface border-2 border-dashed border-zinc-200 dark:border-zinc-800 rounded-3xl text-center space-y-6 shadow-sm">
          <div className="w-16 h-16 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-2xl flex items-center justify-center mx-auto">
            <Layout className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h3 className="text-xl font-bold text-text-primary">Nenhum Tipo de Tratamento Cadastrado</h3>
            <p className="text-sm text-text-secondary">
              Cada paciente pode precisar de diferentes tratamentos ao longo dos anos (ex: Ortodontia, Implante dente 14, Canal, Estética).
            </p>
            <p className="text-xs text-text-secondary font-medium">
              Por favor, crie um Caso Clínico ou Tipo de Tratamento para começar a planejar e segmentar as propostas deste paciente.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={handleSyncClinicalFindings}
              className="inline-flex items-center gap-2 bg-accent hover:bg-accent-hover text-white px-5 py-2.5 rounded-xl transition-colors font-medium text-sm cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
              Sincronizar achados clínicos
            </button>
            <button
              onClick={() => setIsAddingCategory(true)}
              className="inline-flex items-center gap-2 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-text-primary px-6 py-3 rounded-2xl transition-colors font-bold text-sm cursor-pointer"
            >
              <Plus className="w-5 h-5" />
              Criar Tipo de Tratamento
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Seletor de Tipo de Atendimento / Caso Clínico */}
          <div className="bg-zinc-50 dark:bg-zinc-900/40 p-4 rounded-3xl border border-zinc-100 dark:border-zinc-800 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-1">
              <div>
                <p className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal">
                  Casos Clínicos / Fases de Tratamento
                </p>
                {selectedCategory !== 'all' ? (
                  (() => {
                    const catObj = categories.find(c => c.name === selectedCategory);
                    return (
                      <p className="text-xs text-text-secondary mt-0.5 font-medium flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-indigo-500" />
                        <span>Visualizando caso criado em: </span>
                        <strong className="text-text-primary">{catObj ? new Date(catObj.createdAt).toLocaleDateString('pt-BR') : ''}</strong>
                      </p>
                    );
                  })()
                ) : (
                  <p className="text-xs text-text-secondary mt-0.5 font-medium">Filtre e gerencie propostas independentes por dentes, maxilares ou fases clínicas.</p>
                )}
              </div>
              
              <div className="flex flex-wrap items-center gap-2">
                {selectedCategory !== 'all' && (
                  <button
                    onClick={handleGenerateSlides}
                    disabled={isGeneratingSlides}
                    title="Apresente estas opções em um Slide do Google extremamente polido e profissional"
                    className="flex items-center gap-2 bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isGeneratingSlides ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Presentation className="w-3.5 h-3.5 text-amber-100" />
                    )}
                    <span>{isGeneratingSlides ? 'Gerando Slides...' : 'Gerar Google Slides'}</span>
                    {!isGeneratingSlides && <ExternalLink className="w-3 h-3 text-amber-200" />}
                  </button>
                )}
                <span className="text-[10px] text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1.5 rounded-lg font-semibold uppercase tracking-normal self-start sm:self-auto">
                  {categories.length} {categories.length === 1 ? 'Tipo Cadastrado' : 'Tipos Cadastrados'}
                </span>
              </div>
            </div>
            
            <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-1 pt-1">
              <button
                onClick={() => setSelectedCategory('all')}
                className={`px-4 py-2.5 rounded-2xl text-xs font-bold transition-colors whitespace-nowrap relative flex items-center gap-2 border ${
                  selectedCategory === 'all' 
                    ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 border-transparent shadow-md' 
                    : 'text-text-secondary hover:text-text-primary bg-surface border-zinc-200/60 dark:border-zinc-850'
                }`}
              >
                <span>Todos os Casos</span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                  selectedCategory === 'all' 
                    ? 'bg-white/20 text-white dark:bg-zinc-950/20 dark:text-zinc-950' 
                    : 'bg-zinc-100 dark:bg-zinc-900 text-text-secondary'
                }`}>
                  {proposals.length}
                </span>
              </button>
              
              {categories.map(catObj => {
                const cat = catObj.name;
                const hasProposals = proposals.some(p => p.category === cat);
                return (
                  <div key={cat} className="relative group/tab flex items-center shrink-0">
                    <button
                      onClick={() => setSelectedCategory(cat)}
                      title={`Criado em ${new Date(catObj.createdAt).toLocaleDateString('pt-BR')}`}
                      className={`px-4 py-2.5 rounded-2xl text-xs font-bold transition-colors whitespace-nowrap relative flex items-center gap-2 border pr-8 ${
                        selectedCategory === cat
                          ? 'bg-indigo-600 text-white border-transparent shadow-md shadow-indigo-100' 
                          : 'text-text-secondary hover:text-text-primary bg-surface border-zinc-200/60 dark:border-zinc-800'
                      }`}
                    >
                      <span>{cat}</span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                        selectedCategory === cat 
                          ? 'bg-white/20 text-white' 
                          : 'bg-zinc-100 dark:bg-zinc-900 text-text-secondary'
                      }`}>
                        {proposals.filter(p => p.category === cat).length}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (hasProposals) {
                          showToast('Não é possível excluir um tipo de tratamento que já possui propostas associadas.', 'warning');
                          return;
                        }
                        if (await confirmDialog({
                          title: 'Excluir categoria',
                          message: `Deseja realmente excluir o tipo de tratamento "${cat}"?`,
                          confirmLabel: 'Excluir',
                          variant: 'danger',
                        })) {
                          const updated = categories.filter(c => c.name !== cat);
                          saveCategories(updated);
                          if (selectedCategory === cat) {
                            setSelectedCategory('all');
                          }
                        }
                      }}
                      className="absolute right-1 text-zinc-400 hover:text-red-500 p-1 rounded-lg transition-colors bg-transparent"
                      title="Excluir Categoria"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Proposals List */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredProposals.map(p => (
              <motion.div
                key={p.id}
                whileHover={{ y: -4 }}
                className={`premium-card p-6 border-2 transition-colors ${
                  selectedProposalId === p.id ? 'border-indigo-500 shadow-indigo-100 dark:shadow-none' : 
                  p.status === 'selected' ? 'border-emerald-500 shadow-emerald-100 dark:shadow-none' : 'border-transparent'
                }`}
              >
                <div className="flex justify-between items-start mb-4">
                  <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800">
                    <FileText className={`w-6 h-6 ${p.status === 'selected' ? 'text-emerald-500' : 'text-indigo-500'}`} />
                  </div>
                  <div className="flex items-center gap-2">
                    {p.status === 'selected' && (
                      <span className="px-3 py-1 bg-emerald-100 text-emerald-700 text-[10px] font-semibold uppercase tracking-normal rounded-lg flex items-center gap-1">
                        <Check className="w-3 h-3" /> Escolhido
                      </span>
                    )}
                    <button 
                      onClick={(e) => { e.stopPropagation(); setSelectedProposalId(p.id === selectedProposalId ? null : p.id); }}
                      className={`p-2 rounded-xl transition-colors ${
                        selectedProposalId === p.id 
                          ? 'bg-indigo-600 text-white shadow-md' 
                          : 'text-zinc-500 bg-zinc-50 dark:bg-zinc-800 hover:text-indigo-600 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                      }`}
                      title="Editar Proposta"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button 
                      onClick={(e) => { e.stopPropagation(); handleDeleteProposal(p.id); }}
                      className="p-2 text-zinc-400 hover:text-red-500 transition-colors bg-zinc-50 dark:bg-zinc-800 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-xl"
                      title="Excluir Proposta"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <h3 className="font-semibold text-lg text-text-primary tracking-tight line-clamp-1">{p.title}</h3>
                
                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                  <span className="text-xs text-text-secondary font-medium uppercase tracking-wider">{p.procedures.length} procedimentos</span>
                  <span className="w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                  <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 rounded-lg whitespace-nowrap">
                    {p.category}
                  </span>
                </div>

                {/* Suggested/Created Date inside the treatment plan card */}
                <div className="mt-3 flex items-center gap-1.5 text-xs text-text-secondary bg-zinc-50 dark:bg-zinc-900 px-3 py-2 rounded-xl border border-zinc-100 dark:border-zinc-800/60 w-fit">
                  <Clock className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Sugerido em: <strong>{new Date(p.createdAt).toLocaleDateString('pt-BR')}</strong></span>
                </div>
                
                <div className="mt-6 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal">Total Estimado</p>
                    <p className="text-xl font-semibold text-indigo-600 dark:text-indigo-400">
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(p.totalValue)}
                    </p>
                  </div>
                </div>
              </motion.div>
            ))}

            {filteredProposals.length === 0 && (
              <div className="col-span-1 md:col-span-2 lg:col-span-3 py-12 px-6 bg-zinc-50/50 dark:bg-zinc-900/10 border border-zinc-200/60 dark:border-zinc-850 rounded-3xl text-center space-y-3">
                <AlertCircle className="w-8 h-8 text-zinc-400 mx-auto" />
                <h4 className="font-bold text-text-primary text-sm">Nenhuma Proposta Registrada</h4>
                <p className="text-xs text-text-secondary max-w-sm mx-auto">
                  Não há planos de tratamento registrados sob a fase "{selectedCategory === 'all' ? 'Qualquer' : selectedCategory}". Crie um plano de tratamento para esta fase!
                </p>
                <button
                  onClick={() => {
                    setNewProposalCategory(selectedCategory === 'all' ? (categories[0]?.name || '') : selectedCategory);
                    setIsAddingProposal(true);
                  }}
                  className="px-4 py-2 bg-indigo-600 text-white text-xs font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-sm"
                >
                  Criar Novo Plano Aqui
                </button>
              </div>
            )}
          </div>
        </>
      )}
 
      {isAddingCategory && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="bg-surface rounded-3xl p-8 w-full max-w-md shadow-2xl">
            <h3 className="text-xl font-semibold text-text-primary mb-2">Novo Tipo de Tratamento / Caso</h3>
            <p className="text-sm text-text-secondary mb-6">Cadastre uma nova pasta especial ou fase clínica para agrupar e isolar propostas de plano de tratamento.</p>
            
            <form onSubmit={handleAddCategorySubmit}>
              <div className="space-y-4 mb-6">
                <div>
                  <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5 ml-1">Nome do Caso / Categoria</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={categoryInputName}
                    onChange={e => setCategoryInputName(e.target.value)}
                    placeholder="Ex: Ortodontia 2026, Estética Mandíbula, Implante 14"
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>

              <div className="flex gap-3">
                <button 
                  type="button" 
                  onClick={() => { setIsAddingCategory(false); setCategoryInputName(''); }}
                  className="flex-1 py-3 text-text-secondary font-bold hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-2xl transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  type="submit" 
                  className="flex-1 bg-indigo-600 text-white font-bold py-3 rounded-2xl hover:bg-indigo-700 transition-colors shadow-md"
                >
                  Criar Tipo
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {isAddingProposal && categories.length > 0 && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="bg-surface rounded-3xl p-8 w-full max-w-md shadow-2xl">
            <h3 className="text-xl font-semibold text-text-primary mb-2">Novo Plano de Tratamento</h3>
            <p className="text-sm text-text-secondary mb-6">Cadastre uma proposta de orçamento e associe ao respectivo Tipo de Tratamento cadastrado.</p>
            
            <div className="space-y-4 mb-6">
              <div>
                <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5 ml-1">Título do Plano / Proposta</label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={newProposalTitle}
                  onChange={e => setNewProposalTitle(e.target.value)}
                  placeholder="Ex: Plano A (Estético), Opção Conservadora"
                  className="w-full bg-zinc-50 dark:bg-zinc-905 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3 text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <div>
                <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5 ml-1">Tipo de Tratamento / Caso Clínico</label>
                <select
                  value={newProposalCategory}
                  onChange={e => setNewProposalCategory(e.target.value)}
                  className="w-full bg-zinc-50 dark:bg-zinc-905 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                >
                  {categories.map(catObj => (
                    <option key={catObj.name} value={catObj.name}>{catObj.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex gap-3">
              <button onClick={() => { setIsAddingProposal(false); setNewProposalTitle(''); }} className="flex-1 py-3 text-text-secondary font-bold hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-2xl transition-colors">Cancelar</button>
              <button onClick={handleAddProposal} className="flex-1 bg-indigo-600 text-white font-bold py-3 rounded-2xl hover:bg-indigo-700 transition-colors shadow-md">Criar Plano</button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Proposal Editor */}
      {currentProposal && (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
          <div className="bg-surface rounded-3xl border border-zinc-200 dark:border-zinc-800 p-8 shadow-sm">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8">
              <div>
                <h3 className="text-xl font-semibold text-text-primary tracking-tight">Editando: {currentProposal.title}</h3>
                <div className="flex items-center gap-2 mt-1.5">
                  <span className="text-xs text-text-secondary">Fase / Tipo de Atendimento:</span>
                  <select
                    value={currentProposal.category || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const updatedProposals = proposals.map(p => {
                        if (p.id === currentProposal.id) {
                          return { ...p, category: val };
                        }
                        return p;
                      });
                      saveProposals(updatedProposals);
                    }}
                    className="bg-zinc-100/80 dark:bg-zinc-800/80 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-text-primary text-xs font-bold rounded-xl px-2.5 py-1 ease-out transition-colors outline-none border border-transparent focus:border-indigo-500 cursor-pointer"
                  >
                    {categories.map(catObj => (
                      <option key={catObj.name} value={catObj.name}>{catObj.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              {currentProposal.status !== 'selected' && (
                <button
                  onClick={() => handleApproveProposal(currentProposal.id)}
                  className="bg-emerald-600 text-white px-6 py-3 rounded-2xl hover:bg-emerald-700 transition-colors shadow-md shadow-emerald-100 dark:shadow-none font-bold flex items-center gap-2"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  Aprovar este Plano
                </button>
              )}
            </div>

            {/* Add Procedure Form */}
            <form onSubmit={handleAddProcedure} className="grid grid-cols-1 md:grid-cols-5 gap-4 bg-zinc-50 dark:bg-zinc-900/50 p-6 rounded-3xl border border-zinc-100 dark:border-zinc-800 mb-8">
              <div className="md:col-span-2">
                <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal ml-1 mb-1.5 block">Procedimento</label>
                <div className="space-y-2">
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => handleSelectTemplate(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">-- Usar Tabela de Preços --</option>
                    {templates.map(t => (
                      <option key={t.id} value={t.id}>{t.name} ({new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(t.chargedPrice ?? t.finalPrice)})</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={newProcedure.name}
                    onChange={(e) => setNewProcedure({ ...newProcedure, name: e.target.value })}
                    placeholder="Nome do procedimento manual..."
                    className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal ml-1 mb-1.5 block">Dente/Região</label>
                <input
                  type="text"
                  value={newProcedure.tooth}
                  onChange={(e) => setNewProcedure({ ...newProcedure, tooth: e.target.value })}
                  placeholder="Ex: 11"
                  className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal ml-1 mb-1.5 block">Valor Unitário</label>
                <input
                  type="number"
                  required
                  value={newProcedure.unitPrice}
                  onChange={(e) => setNewProcedure({ ...newProcedure, unitPrice: e.target.value })}
                  placeholder="0,00"
                  className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2 text-sm text-text-primary outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full bg-indigo-600 text-white p-2.5 rounded-xl hover:bg-indigo-700 transition-colors shadow-sm flex items-center justify-center"
                >
                  <Plus className="w-6 h-6" />
                </button>
              </div>
            </form>

            {/* Procedures Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-100 dark:border-zinc-800">
                    <th className="py-4 px-2 text-[10px] font-semibold text-text-secondary uppercase tracking-normal">Dente</th>
                    <th className="py-4 px-2 text-[10px] font-semibold text-text-secondary uppercase tracking-normal">Procedimento</th>
                    <th className="py-4 px-2 text-[10px] font-semibold text-text-secondary uppercase tracking-normal">Qtd</th>
                    <th className="py-4 px-2 text-[10px] font-semibold text-text-secondary uppercase tracking-normal">Valor Unit.</th>
                    <th className="py-4 px-2 text-[10px] font-semibold text-text-secondary uppercase tracking-normal">Total</th>
                    <th className="py-4 px-2 text-[10px] font-semibold text-text-secondary uppercase tracking-normal text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-50 dark:divide-zinc-900">
                  {currentProposal.procedures.map(proc => (
                    <tr key={proc.id} className="group hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors">
                      <td className="py-4 px-2 text-sm font-bold text-indigo-600 dark:text-indigo-400">{proc.tooth || '-'}</td>
                      <td className="py-4 px-2 text-sm text-text-primary font-medium">{proc.name}</td>
                      <td className="py-4 px-2 text-sm text-text-secondary">{proc.quantity}</td>
                      <td className="py-4 px-2 text-sm text-text-secondary">{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(proc.unitPrice)}</td>
                      <td className="py-4 px-2 text-sm font-semibold text-text-primary">{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(proc.totalPrice)}</td>
                      <td className="py-4 px-2 text-right">
                        <button onClick={() => handleRemoveProcedure(currentProposal.id, proc.id)} className="p-2 text-zinc-300 hover:text-red-500 transition-colors">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {currentProposal.procedures.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-text-secondary text-sm italic">Nenhum procedimento adicionado a esta proposta.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-8 flex justify-end items-center gap-8">
              <div className="text-right">
                <p className="text-xs font-semibold text-text-secondary uppercase tracking-normal">Investimento Total</p>
                <p className="text-4xl font-semibold text-indigo-600 dark:text-indigo-400">
                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(currentProposal.totalValue)}
                </p>
              </div>
            </div>
          </div>
        </motion.div>
      )}

      {/* Modal de Condição de Pagamento & Parcelamento */}
      {approvalProposal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-surface rounded-3xl p-6 sm:p-8 w-full max-w-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-4 mb-6">
              <div>
                <h3 className="text-xl font-semibold text-text-primary">
                  Aprovar Plano & Condição de Pagamento
                </h3>
                <p className="text-xs text-text-secondary mt-1">
                  {approvalProposal.title} · Subtotal original:{' '}
                  <strong>
                    {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                      approvalTotals.subtotal
                    )}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApprovalProposal(null)}
                className="p-2 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-text-secondary"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={confirmApproveProposal} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5">
                    Dentista Responsável pela Execução
                  </label>
                  <select
                    value={approvalConfig.responsibleDentistId}
                    onChange={e =>
                      setApprovalConfig(prev => ({ ...prev, responsibleDentistId: e.target.value }))
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-text-primary"
                  >
                    <option value="">Titular / Padrão</option>
                    {dentists.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5">
                    Tipo de Desconto
                  </label>
                  <select
                    value={approvalConfig.discountType}
                    onChange={e =>
                      setApprovalConfig(prev => ({
                        ...prev,
                        discountType: e.target.value as 'percent' | 'fixed',
                      }))
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-text-primary"
                  >
                    <option value="percent">Percentual (%)</option>
                    <option value="fixed">Valor Fixo (R$)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5">
                    Desconto ({approvalConfig.discountType === 'percent' ? '%' : 'R$'})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={approvalConfig.discountValue}
                    onChange={e =>
                      setApprovalConfig(prev => ({ ...prev, discountValue: e.target.value }))
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-text-primary font-bold"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5">
                    Valor de Entrada (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max={approvalTotals.finalTotal}
                    value={approvalConfig.downPaymentAmount}
                    onChange={e =>
                      setApprovalConfig(prev => ({ ...prev, downPaymentAmount: e.target.value }))
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-text-primary font-bold"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5">
                    Método da Entrada
                  </label>
                  <select
                    value={approvalConfig.downPaymentMethod}
                    onChange={e =>
                      setApprovalConfig(prev => ({
                        ...prev,
                        downPaymentMethod: e.target.value as any,
                      }))
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-text-primary"
                  >
                    <option value="pix">PIX</option>
                    <option value="money">Dinheiro</option>
                    <option value="debit_card">Cartão Débito</option>
                    <option value="credit_card">Cartão Crédito</option>
                    <option value="transfer">Transferência</option>
                  </select>
                </div>

                {Number(approvalConfig.downPaymentAmount) > 0 && (
                  <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40">
                    <label className="flex items-center gap-2 text-xs font-semibold text-text-primary cursor-pointer">
                      <input
                        type="checkbox"
                        checked={approvalConfig.downPaymentPaidNow}
                        onChange={e =>
                          setApprovalConfig(prev => ({
                            ...prev,
                            downPaymentPaidNow: e.target.checked,
                          }))
                        }
                        className="rounded text-emerald-600"
                      />
                      Entrada recebida hoje (lançar já como Pago)
                    </label>
                    <input
                      type="date"
                      value={approvalConfig.downPaymentDate}
                      onChange={e =>
                        setApprovalConfig(prev => ({ ...prev, downPaymentDate: e.target.value }))
                      }
                      className="bg-surface border border-zinc-200 dark:border-zinc-700 rounded-lg px-3 py-1.5 text-xs"
                    />
                  </div>
                )}

                <div>
                  <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5">
                    Nº de Parcelas (Saldo Restante)
                  </label>
                  <select
                    value={approvalConfig.installmentsCount}
                    onChange={e =>
                      setApprovalConfig(prev => ({
                        ...prev,
                        installmentsCount: Number(e.target.value),
                      }))
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-text-primary font-bold"
                  >
                    {Array.from({ length: 24 }, (_, i) => i + 1).map(n => (
                      <option key={n} value={n}>
                        {n}x
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5">
                    Método das Parcelas
                  </label>
                  <select
                    value={approvalConfig.installmentMethod}
                    onChange={e =>
                      setApprovalConfig(prev => ({
                        ...prev,
                        installmentMethod: e.target.value as any,
                      }))
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-text-primary"
                  >
                    <option value="credit_card">Cartão de Crédito</option>
                    <option value="pix">PIX Mensal</option>
                    <option value="boleto">Boleto</option>
                    <option value="money">Dinheiro</option>
                    <option value="transfer">Transferência</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5">
                    Taxa Maquininha (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="40"
                    value={approvalConfig.feePercent}
                    onChange={e =>
                      setApprovalConfig(prev => ({ ...prev, feePercent: e.target.value }))
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-text-primary"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-semibold text-text-secondary uppercase tracking-normal block mb-1.5">
                    1º Vencimento
                  </label>
                  <input
                    type="date"
                    required
                    value={approvalConfig.firstDueDate}
                    onChange={e =>
                      setApprovalConfig(prev => ({ ...prev, firstDueDate: e.target.value }))
                    }
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2.5 text-sm text-text-primary"
                  />
                </div>
              </div>

              <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/50 rounded-2xl p-4 space-y-2">
                <div className="flex justify-between text-xs text-text-secondary">
                  <span>Valor Final Negociado:</span>
                  <strong className="text-sm text-indigo-700 dark:text-indigo-300">
                    {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                      approvalTotals.finalTotal
                    )}
                  </strong>
                </div>
                {approvalTotals.installments.length > 0 && (
                  <div className="max-h-36 overflow-y-auto divide-y divide-indigo-200/50 dark:divide-indigo-800/40 pt-2 border-t border-indigo-200/60 dark:border-indigo-800/50">
                    {approvalTotals.installments.map(inst => (
                      <div
                        key={inst.number}
                        className="flex justify-between py-1 text-xs text-text-primary"
                      >
                        <span>
                          Parcela {inst.number}/{approvalTotals.installments.length} (venc.{' '}
                          {new Date(inst.dueDate + 'T12:00:00').toLocaleDateString('pt-BR')})
                        </span>
                        <span className="font-bold">
                          {new Intl.NumberFormat('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          }).format(inst.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setApprovalProposal(null)}
                  className="flex-1 py-3 rounded-2xl text-text-secondary font-bold hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-[2] py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-md flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  Confirmar Aprovação e Gerar Financeiro
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
};
