import React, { useState } from 'react';
import { addDoc, collection, doc, updateDoc } from 'firebase/firestore';
import { motion } from 'motion/react';
import {
  Building2,
  Clock,
  Edit2,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, moveToTrash, OperationType } from '../../firebase';
import { LabJob, LabPartner } from '../../types';
import { useSync } from '../../context/SyncContext';
import { ConfirmModal } from '../ConfirmModal';
import { formatPhoneNumber } from '../../utils/phoneUtils';
import { formatCurrencyBRL } from '../../utils/printUtils';
import { openWhatsAppWithMessage } from '../../utils/labUtils';
import { showToast } from '../../context/ToastContext';

interface LabPartnersModalProps {
  isOpen: boolean;
  onClose: () => void;
  partners: LabPartner[];
  jobs: LabJob[];
}

const emptyPartnerForm = {
  name: '',
  technicianName: '',
  phone: '',
  email: '',
  address: '',
  defaultTurnaroundDays: '' as number | '',
  notes: '',
};

export const LabPartnersModal: React.FC<LabPartnersModalProps> = ({
  isOpen,
  onClose,
  partners,
  jobs,
}) => {
  const { addSyncTask } = useSync();
  const [editingPartner, setEditingPartner] = useState<LabPartner | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState(emptyPartnerForm);
  const [partnerToDelete, setPartnerToDelete] = useState<LabPartner | null>(null);

  if (!isOpen) return null;

  const startCreate = () => {
    setEditingPartner(null);
    setFormData(emptyPartnerForm);
    setShowForm(true);
  };

  const startEdit = (partner: LabPartner) => {
    setEditingPartner(partner);
    setFormData({
      name: partner.name,
      technicianName: partner.technicianName || '',
      phone: partner.phone || '',
      email: partner.email || '',
      address: partner.address || '',
      defaultTurnaroundDays: partner.defaultTurnaroundDays ?? '',
      notes: partner.notes || '',
    });
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || isSaving) return;
    setIsSaving(true);

    try {
      const now = new Date().toISOString();
      const payload: Record<string, any> = {
        dentistId: auth.currentUser.uid,
        name: formData.name.trim(),
        updatedAt: now,
        createdAt: editingPartner ? editingPartner.createdAt : now,
      };

      if (formData.technicianName.trim()) payload.technicianName = formData.technicianName.trim();
      else if (editingPartner) payload.technicianName = '';

      if (formData.phone.trim()) payload.phone = formData.phone.trim();
      else if (editingPartner) payload.phone = '';

      if (formData.email.trim()) payload.email = formData.email.trim();
      else if (editingPartner) payload.email = '';

      if (formData.address.trim()) payload.address = formData.address.trim();
      else if (editingPartner) payload.address = '';

      if (formData.notes.trim()) payload.notes = formData.notes.trim();
      else if (editingPartner) payload.notes = '';

      if (formData.defaultTurnaroundDays !== '' && Number(formData.defaultTurnaroundDays) >= 0) {
        payload.defaultTurnaroundDays = Number(formData.defaultTurnaroundDays);
      }

      const promise = editingPartner
        ? updateDoc(doc(db, 'labs', editingPartner.id), payload)
        : addDoc(collection(db, 'labs'), payload);

      promise.catch((err) => {
        console.error('Error saving lab partner:', err);
        handleFirestoreError(err, editingPartner ? OperationType.UPDATE : OperationType.CREATE, 'labs');
        showToast('Erro ao salvar laboratório parceiro.');
      });

      addSyncTask(promise);
      setShowForm(false);
      setEditingPartner(null);
      setFormData(emptyPartnerForm);
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = () => {
    if (!partnerToDelete) return;
    const promise = moveToTrash('labs', partnerToDelete.id, partnerToDelete).catch((err) => {
      console.error('Error deleting lab partner:', err);
      handleFirestoreError(err, OperationType.DELETE, `labs/${partnerToDelete.id}`);
    });
    addSyncTask(promise);
    setPartnerToDelete(null);
  };

  const getPartnerStats = (partner: LabPartner) => {
    const partnerJobs = jobs.filter(
      (j) =>
        j.labId === partner.id ||
        j.labName.trim().toLowerCase() === partner.name.trim().toLowerCase()
    );
    const activeCount = partnerJobs.filter((j) => j.status !== 'Instalado').length;
    const pendingAmount = partnerJobs
      .filter((j) => (j.paymentStatus ?? 'pendente') === 'pendente' && (Number(j.cost) || 0) > 0)
      .reduce((acc, j) => acc + (Number(j.cost) || 0), 0);

    return { activeCount, pendingAmount, totalCount: partnerJobs.length };
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-surface rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden"
      >
        <div className="p-5 sm:p-6 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Building2 size={20} />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-text-primary">
                Laboratórios & Protéticos Parceiros
              </h2>
              <p className="text-xs text-text-secondary">
                Cadastre parceiros para preenchimento automático de contato e prazo médio.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!showForm && (
              <button
                type="button"
                onClick={startCreate}
                className="bg-indigo-600 text-white px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 hover:bg-indigo-700 transition-colors"
              >
                <Plus size={16} />
                Novo Parceiro
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {showForm ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-text-primary uppercase tracking-wider">
                  {editingPartner ? 'Editar Parceiro' : 'Cadastrar Laboratório Parceiro'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingPartner(null);
                  }}
                  className="text-xs font-semibold text-text-secondary hover:text-text-primary"
                >
                  Voltar à lista
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                    Nome do Laboratório *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="Ex: Lab Prótese Precision"
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                    Protético Responsável
                  </label>
                  <input
                    type="text"
                    value={formData.technicianName}
                    onChange={(e) => setFormData({ ...formData, technicianName: e.target.value })}
                    placeholder="Ex: Carlos Eduardo"
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                    WhatsApp / Telefone
                  </label>
                  <input
                    type="tel"
                    value={formData.phone}
                    onChange={(e) =>
                      setFormData({ ...formData, phone: formatPhoneNumber(e.target.value, '+55') })
                    }
                    placeholder="(00) 00000-0000"
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                    E-mail
                  </label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="contato@laboratorio.com"
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                    Prazo Médio (dias)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="180"
                    value={formData.defaultTurnaroundDays}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        defaultTurnaroundDays: e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    placeholder="Ex: 7"
                    className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Endereço
                </label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="Rua, número, bairro, cidade"
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase mb-1">
                  Observações / Especialidades
                </label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Ex: Aceita STL via portal/WhatsApp, coleta às terças e quintas..."
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-4 py-2.5 text-sm text-text-primary focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingPartner(null);
                  }}
                  className="px-5 py-2 text-sm font-medium text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-2 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-colors text-sm font-bold disabled:opacity-50"
                >
                  {editingPartner ? 'Atualizar Parceiro' : 'Salvar Parceiro'}
                </button>
              </div>
            </form>
          ) : partners.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl">
              <Building2 className="w-10 h-10 text-zinc-300 dark:text-zinc-600 mx-auto mb-3" />
              <p className="text-sm font-semibold text-text-primary">
                Nenhum laboratório parceiro cadastrado ainda
              </p>
              <p className="text-xs text-text-secondary mt-1 mb-4">
                Cadastre seus protéticos favoritos para preencher automaticamente telefone e prazo ao criar pedidos.
              </p>
              <button
                type="button"
                onClick={startCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition-colors"
              >
                <Plus size={15} />
                Cadastrar Primeiro Laboratório
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {partners.map((partner) => {
                const stats = getPartnerStats(partner);
                return (
                  <div
                    key={partner.id}
                    className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-900/40 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="font-bold text-text-primary truncate">{partner.name}</h4>
                          {partner.technicianName && (
                            <p className="text-xs text-text-secondary flex items-center gap-1 mt-0.5">
                              <User size={12} /> {partner.technicianName}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEdit(partner)}
                            className="p-1.5 text-zinc-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 rounded-lg transition-colors"
                            title="Editar parceiro"
                          >
                            <Edit2 size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPartnerToDelete(partner)}
                            className="p-1.5 text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors"
                            title="Mover para lixeira"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 space-y-1.5 text-xs text-text-secondary">
                        {partner.phone && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5">
                              <Phone size={12} /> {partner.phone}
                            </span>
                            <button
                              type="button"
                              onClick={() => openWhatsAppWithMessage(partner.phone!)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
                            >
                              <MessageCircle size={12} /> WhatsApp
                            </button>
                          </div>
                        )}
                        {partner.email && (
                          <p className="flex items-center gap-1.5 truncate">
                            <Mail size={12} /> {partner.email}
                          </p>
                        )}
                        {partner.address && (
                          <p className="flex items-center gap-1.5 truncate">
                            <MapPin size={12} /> {partner.address}
                          </p>
                        )}
                        {typeof partner.defaultTurnaroundDays === 'number' && (
                          <p className="flex items-center gap-1.5">
                            <Clock size={12} /> Prazo padrão: {partner.defaultTurnaroundDays} dia(s)
                          </p>
                        )}
                        {partner.notes && (
                          <p className="text-[11px] italic text-text-secondary/90 pt-1 line-clamp-2">
                            {partner.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-zinc-200/70 dark:border-zinc-800 flex items-center justify-between text-[11px]">
                      <span className="text-text-secondary">
                        <strong className="text-text-primary">{stats.activeCount}</strong> em aberto ·{' '}
                        {stats.totalCount} total
                      </span>
                      {stats.pendingAmount > 0 ? (
                        <span className="font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 rounded-md">
                          Pendente: {formatCurrencyBRL(stats.pendingAmount)}
                        </span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          Sem pendências
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </motion.div>

      <ConfirmModal
        isOpen={Boolean(partnerToDelete)}
        onCancel={() => setPartnerToDelete(null)}
        onConfirm={handleConfirmDelete}
        title="Excluir Laboratório Parceiro"
        message={`Deseja mover "${partnerToDelete?.name}" para a lixeira? Os trabalhos já cadastrados mantêm o nome do laboratório.`}
        confirmLabel="Excluir"
        variant="danger"
      />
    </div>
  );
};
