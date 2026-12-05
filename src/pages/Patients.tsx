import React, { useState, useEffect } from 'react';
import { collection, query, where, onSnapshot, addDoc, serverTimestamp, deleteDoc, doc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType, moveToTrash } from '../firebase';
import { Patient, Dentist } from '../types';
import { Plus, Search, Trash2, Edit, ChevronRight, UserCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ConfirmModal } from '../components/ConfirmModal';
import { motion, AnimatePresence } from 'motion/react';
import { useSync } from '../context/SyncContext';
import { useAuth } from '../context/AuthContext';
import { countries } from '../utils/countryCodes';
import { formatPhoneNumber, cleanPhoneNumber } from '../utils/phoneUtils';

export const Patients: React.FC = () => {
  const containerVariants = { hidden: { opacity: 0 }, visible: { opacity: 1, transition: { staggerChildren: 0.08 } } };
  const [patients, setPatients] = useState<Patient[]>([]);
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [newPatient, setNewPatient] = useState({
    name: '',
    source: '',
    status: 'Controlado' as const,
    responsibleDentistId: '',
    phone: ''
  });
  const [error, setError] = useState<string | null>(null);
  const [patientToDelete, setPatientToDelete] = useState<Patient | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const { addSyncTask } = useSync();
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;

    const q = query(
      collection(db, 'patients'),
      where('dentistId', '==', uid)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const patientsData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Patient[];
      
      // Sort by name locally since we don't have a composite index yet
      patientsData.sort((a, b) => a.name.localeCompare(b.name));
      setPatients(patientsData);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'patients');
    });

    const qDentists = query(
      collection(db, 'dentists'),
      where('dentistId', '==', uid)
    );
    const unsubscribeDentists = onSnapshot(qDentists, (snapshot) => {
      const dentistsData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Dentist[];
      setDentists(dentistsData);
    });

    return () => {
      unsubscribe();
      unsubscribeDentists();
    };
  }, [user?.uid]);

  const handleAddPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!auth.currentUser) {
      setError('Você precisa estar logado para salvar um paciente. Faça login novamente e tente outra vez.');
      return;
    }

    const trimmedName = newPatient.name.trim();

    if (!trimmedName) {
      setError('O nome do paciente é obrigatório.');
      return;
    }

    const patientData = {
      dentistId: auth.currentUser.uid,
      name: trimmedName,
      phone: newPatient.phone.trim() || null,
      source: newPatient.source.trim() || null,
      status: newPatient.status,
      responsibleDentistId: newPatient.responsibleDentistId || null,
      createdAt: new Date().toISOString()
    };

    setIsSaving(true);
    try {
      await addDoc(collection(db, 'patients'), patientData);
      setNewPatient({ name: '', source: '', status: 'Controlado', responsibleDentistId: '', phone: '' });
      setIsAdding(false);
    } catch (error: any) {
      console.error("Erro ao salvar paciente:", error);
      const code = String(error?.code || '');
      const detail = error?.message ? ` (${error.message})` : '';
      if (code === 'permission-denied') {
        setError(`Sem permissão para salvar o paciente. Verifique as regras do Firestore e se você está logado com o usuário correto.${detail}`);
      } else if (code === 'unavailable') {
        setError(`Firestore indisponível ou sem conexão. Verifique sua internet e tente novamente.${detail}`);
      } else if (code === 'deadline-exceeded' || /tempo limite|timeout/i.test(error?.message || '')) {
        setError(`Tempo esgotado ao salvar o paciente. Tente novamente.${detail}`);
      } else {
        setError(`Erro ao salvar paciente${code ? ` (${code})` : ''}. Tente novamente.${detail}`);
      }
      handleFirestoreError(error, OperationType.CREATE, 'patients');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (e: React.MouseEvent, patient: Patient) => {
    e.stopPropagation();
    setPatientToDelete(patient);
  };

  const confirmDelete = () => {
    if (!patientToDelete) return;
    
    const deletePromise = moveToTrash('patients', patientToDelete.id, patientToDelete).catch(error => {
      console.error("Erro ao excluir paciente:", error);
      handleFirestoreError(error, OperationType.DELETE, `patients/${patientToDelete.id}`);
    });
    
    addSyncTask(deletePromise);
    setPatientToDelete(null);
  };

  const filteredPatients = patients.filter(p => 
    p.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4 mb-4 sm:mb-6">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-text-primary tracking-tight">Pacientes</h1>
          <p className="text-xs sm:text-sm text-text-secondary mt-0.5">Gerencie prontuários e histórico dos pacientes</p>
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full sm:w-auto">
          <div className="relative w-full sm:w-72 group">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400 dark:text-zinc-500 group-focus-within:text-accent transition-colors" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por nome..."
              className="w-full bg-surface border border-zinc-200 dark:border-zinc-800/90 rounded-xl pl-9 pr-4 py-2 text-xs sm:text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/15 focus:border-accent dark:focus:border-zinc-700 transition-colors shadow-xs placeholder:text-zinc-400 dark:placeholder:text-zinc-600"
            />
          </div>
          <button
            onClick={() => setIsAdding(true)}
            className="w-full sm:w-auto flex items-center justify-center gap-2 bg-accent text-white px-4 py-2 rounded-xl hover:bg-accent-hover active:scale-[0.98] transition-colors shadow-xs font-semibold text-xs tracking-wide shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Paciente</span>
          </button>
        </div>
      </div>

      <AnimatePresence>
        {isAdding && (
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="premium-card p-8 !translate-y-0"
          >
            <div className="flex items-center justify-between mb-8">
              <h2 className="font-display text-xl font-bold text-text-primary tracking-tight">Cadastrar Novo Paciente</h2>
              <button 
                onClick={() => {
                  setIsAdding(false);
                  setNewPatient({ name: '', source: '', status: 'Controlado', responsibleDentistId: '', phone: '' });
                  setError(null);
                }}
                className="w-10 h-10 flex items-center justify-center rounded-xl hover:bg-red-50 dark:hover:bg-red-500/10 text-text-secondary hover:text-red-500 transition-colors"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            </div>

            {error && !error.includes('nome') && !error.includes('celular') && (
              <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400">
                {error}
              </div>
            )}

            <form onSubmit={handleAddPatient} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-text-secondary uppercase tracking-wider ml-1">Nome Completo</label>
                <input
                  type="text"
                  disabled={isSaving}
                  value={newPatient.name}
                  onChange={(e) => {
                    setNewPatient({...newPatient, name: e.target.value});
                    if (error) setError(null);
                  }}
                  placeholder="Ex: João Silva"
                  className={`w-full bg-zinc-50 dark:bg-zinc-900 border ${error?.includes('nome') ? 'border-red-500' : 'border-zinc-200 dark:border-zinc-800'} rounded-xl px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors disabled:opacity-50`}
                  autoFocus
                />
                {error?.includes('nome') && <p className="text-[9px] text-red-500 ml-1">{error}</p>}
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-text-secondary uppercase tracking-wider ml-1">Celular / WhatsApp</label>
                <input
                  type="tel"
                  disabled={isSaving}
                  value={newPatient.phone}
                  onChange={(e) => {
                    setNewPatient({...newPatient, phone: e.target.value});
                    if (error?.includes('celular')) setError(null);
                  }}
                  placeholder="Ex: +5511999999999"
                  className={`w-full bg-zinc-50 dark:bg-zinc-900 border ${error?.includes('celular') ? 'border-red-500' : 'border-zinc-200 dark:border-zinc-800'} rounded-xl px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors disabled:opacity-50`}
                />
                {error?.includes('celular') && <p className="text-[9px] text-red-500 ml-1">{error}</p>}
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-text-secondary uppercase tracking-wider ml-1">Procedência</label>
                <input
                  type="text"
                  disabled={isSaving}
                  value={newPatient.source}
                  onChange={(e) => setNewPatient({...newPatient, source: e.target.value})}
                  placeholder="Ex: Instagram"
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors disabled:opacity-50"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-text-secondary uppercase tracking-wider ml-1">Status Inicial</label>
                <select
                  disabled={isSaving}
                  value={newPatient.status}
                  onChange={(e) => setNewPatient({...newPatient, status: e.target.value as any})}
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors appearance-none cursor-pointer disabled:opacity-50"
                >
                  <option value="Controlado">Controlado</option>
                  <option value="Inativo">Inativo</option>
                  <option value="Em Tratamento">Em Tratamento</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-text-secondary uppercase tracking-wider ml-1">Dentista Responsável</label>
                <select
                  disabled={isSaving}
                  value={newPatient.responsibleDentistId}
                  onChange={(e) => setNewPatient({...newPatient, responsibleDentistId: e.target.value})}
                  className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors appearance-none cursor-pointer disabled:opacity-50"
                >
                  <option value="">Sem filiação</option>
                  {dentists.map(d => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2 lg:col-span-5 flex justify-end gap-3 mt-2">
                <button 
                  type="button" 
                  disabled={isSaving}
                  onClick={() => {
                    setIsAdding(false);
                    setNewPatient({ name: '', source: '', status: 'Controlado', responsibleDentistId: '', phone: '' });
                    setError(null);
                  }} 
                  className="px-6 py-2.5 rounded-2xl text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors font-medium disabled:opacity-50"
                >
                  Descartar
                </button>
                <button 
                  type="submit" 
                  disabled={isSaving}
                  className="bg-indigo-600 text-white px-8 py-2.5 rounded-2xl hover:bg-indigo-700 active:scale-[0.98] transition-colors shadow-lg dark:shadow-none font-medium flex items-center gap-2 disabled:opacity-50"
                >
                  {isSaving ? 'Salvando...' : 'Cadastrar Paciente'}
                </button>
              </div>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div variants={containerVariants} initial="hidden" animate="visible" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filteredPatients.length === 0 ? (
          <div className="col-span-full bg-surface rounded-3xl p-12 text-center border border-zinc-200 dark:border-zinc-800">
            <div className="w-16 h-16 bg-zinc-100 dark:bg-zinc-800 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <Search className="w-8 h-8 text-zinc-400" />
            </div>
            <h3 className="text-lg font-semibold text-text-primary">Nenhum paciente encontrado</h3>
            <p className="text-text-secondary mt-1">Tente ajustar sua busca ou cadastrar um novo paciente.</p>
          </div>
        ) : (
          <AnimatePresence mode="popLayout">
            {filteredPatients.map((patient, index) => (
              <motion.div 
                key={patient.id}
                layout
                initial={{ opacity: 0, y: 20, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ type: 'spring', stiffness: 400, damping: 30, delay: index * 0.06 }}
                whileTap={{ scale: 0.97, transition: { type: 'spring', stiffness: 500, damping: 30 } }}
                onClick={() => navigate(`/patients/${patient.id}`)}
                className="group premium-card p-6 border-accent/5 hover:border-accent/40 cursor-pointer"
              >
                <div className="flex justify-between items-start mb-6">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 bg-accent/10 rounded-2xl flex items-center justify-center text-accent font-semibold text-2xl shadow-inner border border-accent/5">
                      {patient.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <h3 className="font-semibold text-text-primary group-hover:text-accent transition-colors line-clamp-1 text-lg tracking-tight">{patient.name}</h3>
                      <span className={`inline-flex items-center px-3 py-1 rounded-xl text-[10px] font-semibold uppercase tracking-normal mt-1.5 ${
                        patient.status === 'Inativo' 
                          ? 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                          : patient.status === 'Em Tratamento'
                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                      }`}>
                        {patient.status || 'Controlado'}
                      </span>
                    </div>
                  </div>
                  <button 
                    onClick={(e) => handleDelete(e, patient)}
                    className="p-2 text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-colors md:opacity-0 md:group-hover:opacity-100"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-3 pt-4 border-t border-zinc-100 dark:border-zinc-800/50">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-text-secondary">Procedência</span>
                    <span className="font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 px-2 py-0.5 rounded-md">
                      {patient.source || 'Não informada'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-text-secondary">Responsável</span>
                    <div className="flex items-center gap-1.5 font-medium text-text-primary">
                      <UserCircle className="w-3.5 h-3.5 text-zinc-400" />
                      <span className="line-clamp-1">
                        {patient.responsibleDentistId 
                          ? dentists.find(d => d.id === patient.responsibleDentistId)?.name || 'Dentista'
                          : 'Sem filiação'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-text-secondary pt-1">
                    <span>Cadastrado em</span>
                    <span>{new Date(patient.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                  </div>
                </div>

                <div className="absolute right-4 bottom-4 opacity-0 group-hover:opacity-100 group-hover:translate-x-1 transition-colors">
                  <ChevronRight className="w-5 h-5 text-indigo-500" />
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </motion.div>

      <ConfirmModal
        isOpen={!!patientToDelete}
        title="Excluir Paciente"
        message={`Tem certeza que deseja apagar o paciente ${patientToDelete?.name}? Todos os dados relacionados serão movidos para a lixeira.`}
        confirmLabel="Excluir"
        cancelLabel="Cancelar"
        onConfirm={confirmDelete}
        onCancel={() => setPatientToDelete(null)}
        variant="danger"
      />
    </div>
  );
};

export default Patients;
