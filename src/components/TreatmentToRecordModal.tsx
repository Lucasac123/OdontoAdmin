import React, { useState, useEffect } from 'react';
import { X, Check, Search, Plus, Trash2, Calendar, DollarSign, UserCheck, Stethoscope } from 'lucide-react';
import { collection, query, where, onSnapshot, addDoc, serverTimestamp, doc, getDoc, updateDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import { Patient, TreatmentProcedure } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import { showToast } from '../context/ToastContext';

export interface ProposedProcedureItem {
  procedure: string;
  tooth?: string;
  estimatedCost?: number;
  description?: string;
}

interface TreatmentToRecordModalProps {
  isOpen: boolean;
  onClose: () => void;
  proposedItems: ProposedProcedureItem[];
  defaultPatientId?: string | null;
  onSuccess?: (patientName: string) => void;
}

export const TreatmentToRecordModal: React.FC<TreatmentToRecordModalProps> = ({
  isOpen,
  onClose,
  proposedItems,
  defaultPatientId,
  onSuccess
}) => {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [proposalTitle, setProposalTitle] = useState('Plano de Tratamento Sugerido pela IA');
  const [procedures, setProcedures] = useState<{ name: string; tooth: string; unitPrice: number }[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (proposedItems && proposedItems.length > 0) {
      setProcedures(
        proposedItems.map(item => ({
          name: item.procedure || 'Procedimento Clínico',
          tooth: item.tooth || '',
          unitPrice: Number(item.estimatedCost) || 0
        }))
      );
    } else {
      setProcedures([{ name: 'Restauração Estética', tooth: '', unitPrice: 180 }]);
    }
  }, [proposedItems]);

  useEffect(() => {
    if (isOpen && defaultPatientId) {
      setSelectedPatientId(defaultPatientId);
    }
  }, [isOpen, defaultPatientId]);

  useEffect(() => {
    if (!auth.currentUser) return;

    const q = query(
      collection(db, 'patients'),
      where('dentistId', '==', auth.currentUser.uid)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Patient[];
      data.sort((a, b) => a.name.localeCompare(b.name));
      setPatients(data);
      if (data.length > 0 && !selectedPatientId) {
        setSelectedPatientId(data[0].id);
      }
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, 'patients');
    });

    return () => unsubscribe();
  }, [selectedPatientId]);

  const filteredPatients = patients.filter(p =>
    p.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleAddProcedure = () => {
    setProcedures(prev => [...prev, { name: '', tooth: '', unitPrice: 0 }]);
  };

  const handleRemoveProcedure = (index: number) => {
    setProcedures(prev => prev.filter((_, idx) => idx !== index));
  };

  const handleProcedureChange = (index: number, field: string, value: any) => {
    setProcedures(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const totalCalculated = procedures.reduce((acc, p) => acc + (Number(p.unitPrice) || 0), 0);

  const handleSaveToProntuario = async () => {
    if (!selectedPatientId) {
      showToast('Selecione um paciente para vincular o plano de tratamento.');
      return;
    }
    if (procedures.length === 0) {
      showToast('Adicione pelo menos um procedimento ao plano de tratamento.');
      return;
    }

    const patient = patients.find(p => p.id === selectedPatientId);
    setIsSaving(true);

    try {
      const formattedProcedures: TreatmentProcedure[] = procedures.map((p, idx) => ({
        id: `proc_${Date.now()}_${idx}`,
        name: p.name.trim() || 'Procedimento Odontológico',
        tooth: p.tooth.trim() || undefined,
        quantity: 1,
        unitPrice: Number(p.unitPrice) || 0,
        totalPrice: Number(p.unitPrice) || 0,
        status: 'não_realizado',
        paymentStatus: 'pendente'
      }));

      const newProposal = {
        id: `prop_${Date.now()}`,
        title: proposalTitle.trim() || 'Plano de Tratamento IA',
        procedures: formattedProcedures,
        totalValue: totalCalculated,
        status: 'proposed' as const,
        category: 'Avaliação IA',
        createdAt: new Date().toISOString()
      };

      const patientRef = doc(db, 'patients', selectedPatientId);
      const patientSnap = await getDoc(patientRef);
      let proposals: any[] = [];
      if (patientSnap.exists()) {
        const pData = patientSnap.data();
        if (pData.treatmentProposals) {
          try {
            proposals = JSON.parse(pData.treatmentProposals);
          } catch {
            proposals = [];
          }
        }
      }

      const updatedProposals = [newProposal, ...proposals];

      await updateDoc(patientRef, {
        treatmentProposals: JSON.stringify(updatedProposals),
        updatedAt: new Date().toISOString()
      });

      setSuccessMsg(`Plano de tratamento salvo no prontuário de ${patient?.name || 'paciente'}!`);
      if (onSuccess) onSuccess(patient?.name || '');
      setTimeout(() => {
        setSuccessMsg(null);
        onClose();
      }, 1500);
    } catch (err: any) {
      console.error('Erro ao salvar plano no prontuário:', err);
      showToast('Não foi possível salvar o plano de tratamento no prontuário. Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 10 }}
          className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl rounded-2xl w-full max-w-xl flex flex-col max-h-[90vh] overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/40 shrink-0">
            <div className="flex items-center gap-2">
              <Stethoscope className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              <div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  Adicionar ao Prontuário do Paciente
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Transfira as condutas sugeridas pela IA diretamente para o plano de tratamento oficial.
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Form Content */}
          <div className="p-5 space-y-4 overflow-y-auto flex-1">
            {successMsg ? (
              <div className="p-6 text-center space-y-2">
                <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 mx-auto flex items-center justify-center">
                  <Check className="w-5 h-5" />
                </div>
                <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Sucesso!</h4>
                <p className="text-xs text-zinc-500">{successMsg}</p>
              </div>
            ) : (
              <>
                {/* Seleção do Paciente */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center justify-between">
                    <span>Selecionar Paciente:</span>
                    <span className="text-[11px] font-mono tabular-nums text-zinc-400">{patients.length} cadastrados</span>
                  </label>
                  
                  {patients.length > 5 && (
                    <div className="relative mb-2">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-zinc-400" />
                      <input
                        type="text"
                        placeholder="Buscar paciente por nome..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  )}

                  <select
                    value={selectedPatientId}
                    onChange={(e) => setSelectedPatientId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-zinc-800 dark:text-zinc-200"
                  >
                    {filteredPatients.length === 0 ? (
                      <option value="" disabled>Nenhum paciente encontrado</option>
                    ) : (
                      filteredPatients.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} {p.phone ? `(${p.phone})` : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {/* Título da Proposta */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Título do Plano:
                  </label>
                  <input
                    type="text"
                    value={proposalTitle}
                    onChange={(e) => setProposalTitle(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-zinc-800 dark:text-zinc-200"
                    placeholder="Ex: Plano de Reabilitação Estética Oclusal"
                  />
                </div>

                {/* Lista de Procedimentos */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      Procedimentos Sugeridos:
                    </label>
                    <button
                      type="button"
                      onClick={handleAddProcedure}
                      className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Adicionar Linha
                    </button>
                  </div>

                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {procedures.map((p, index) => (
                      <div key={index} className="flex items-center gap-2 p-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-800">
                        <input
                          type="text"
                          value={p.name}
                          onChange={(e) => handleProcedureChange(index, 'name', e.target.value)}
                          placeholder="Nome do procedimento"
                          className="flex-1 px-2 py-1 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                        <input
                          type="text"
                          value={p.tooth}
                          onChange={(e) => handleProcedureChange(index, 'tooth', e.target.value)}
                          placeholder="Dente (ex: 16)"
                          className="w-20 px-2 py-1 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                        <div className="flex items-center gap-1 w-24">
                          <span className="text-[10px] text-zinc-400">R$</span>
                          <input
                            type="number"
                            value={p.unitPrice || ''}
                            onChange={(e) => handleProcedureChange(index, 'unitPrice', e.target.value)}
                            placeholder="0"
                            className="w-full px-2 py-1 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono tabular-nums"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveProcedure(index)}
                          className="p-1 text-zinc-400 hover:text-red-500 rounded transition-colors"
                          title="Remover procedimento"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Totalizador */}
                  <div className="flex items-center justify-between pt-2 border-t border-zinc-100 dark:border-zinc-800 text-xs font-bold text-zinc-700 dark:text-zinc-300">
                    <span>Total Estimado:</span>
                    <span className="font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                      R$ {totalCalculated.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Footer Action */}
          {!successMsg && (
            <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/40 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveToProntuario}
                disabled={isSaving || !selectedPatientId}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-sm"
              >
                {isSaving ? 'Salvando...' : 'Salvar no Prontuário'}
              </button>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
