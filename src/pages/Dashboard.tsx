import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import { format } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import {
  db,
  handleFirestoreError,
  moveToTrash,
  OperationType,
} from '../firebase';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { useClinicProfile } from '../hooks/useClinicProfile';
import {
  Appointment,
  CRMDeal,
  Dentist,
  Finance,
  InventoryItem,
  LabJob,
  Patient,
  QuickNote,
} from '../types';
import {
  buildTemplateMessage,
  buildWhatsAppUrl,
  computeDashboardKpis,
  computeFinancialTrend6Months,
  computeOperationalAlerts,
  computeRetentionData,
  parseSafeDate,
} from '../utils/dashboardMetrics';
import { googleKeepService, KeepNote } from '../services/googleKeepService';
import { ConfirmModal } from '../components/ConfirmModal';
import { QuickAccessSettingsModal } from '../components/QuickAccessSettingsModal';
import { DashboardHeader } from '../components/dashboard/DashboardHeader';
import { DashboardKpiGrid } from '../components/dashboard/DashboardKpiGrid';
import { OperationalAlertsBar } from '../components/dashboard/OperationalAlertsBar';
import { TodayAgendaCard } from '../components/dashboard/TodayAgendaCard';
import { FinancialTrendChart } from '../components/dashboard/FinancialTrendChart';
import {
  AVAILABLE_LINKS,
  QuickAccessCard,
} from '../components/dashboard/QuickAccessCard';
import { BudgetFunnelSection } from '../components/dashboard/BudgetFunnelSection';
import { QuickNotesCard } from '../components/dashboard/QuickNotesCard';
import {
  BirthdaysCard,
  PatientDistributionCard,
  PreventiveReturnsCard,
} from '../components/dashboard/PatientRetentionWidgets';

const PRIVACY_STORAGE_KEY = 'dashboard_hide_financial_values';
const QUICK_ACCESS_STORAGE_KEY = 'quickAccessLinks';
const DEFAULT_QUICK_ACCESS = ['patients', 'agenda', 'financial', 'ai'];

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { addSyncTask } = useSync();
  const clinicProfile = useClinicProfile();

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [finances, setFinances] = useState<Finance[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [quickNotes, setQuickNotes] = useState<QuickNote[]>([]);
  const [keepNotes, setKeepNotes] = useState<KeepNote[]>([]);
  const [isKeepLoading, setIsKeepLoading] = useState(false);
  const [deals, setDeals] = useState<CRMDeal[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [labJobs, setLabJobs] = useState<LabJob[]>([]);
  const [dentists, setDentists] = useState<Dentist[]>([]);

  const [newNote, setNewNote] = useState('');
  const [isAddingNote, setIsAddingNote] = useState(false);
  const [noteToDelete, setNoteToDelete] = useState<QuickNote | null>(null);
  const [updatingApptId, setUpdatingApptId] = useState<string | null>(null);
  const [updatingDealId, setUpdatingDealId] = useState<string | null>(null);

  const [isQuickAccessModalOpen, setIsQuickAccessModalOpen] = useState(false);
  const [selectedQuickAccess, setSelectedQuickAccess] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(QUICK_ACCESS_STORAGE_KEY);
      const initial = saved ? JSON.parse(saved) : DEFAULT_QUICK_ACCESS;
      return Array.isArray(initial)
        ? Array.from(new Set(initial))
        : DEFAULT_QUICK_ACCESS;
    } catch {
      return DEFAULT_QUICK_ACCESS;
    }
  });

  const [hideFinancialValues, setHideFinancialValues] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PRIVACY_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const togglePrivacyMode = () => {
    setHideFinancialValues((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PRIVACY_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors in private mode
      }
      return next;
    });
  };

  const handleSaveQuickAccess = (links: string[]) => {
    const uniqueLinks = Array.from(new Set(links));
    setSelectedQuickAccess(uniqueLinks);
    try {
      localStorage.setItem(QUICK_ACCESS_STORAGE_KEY, JSON.stringify(uniqueLinks));
    } catch {
      // Ignore storage errors
    }
    setIsQuickAccessModalOpen(false);
  };

  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;

    const subscribe = <T,>(
      collectionName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>
    ) => {
      const q = query(
        collection(db, collectionName),
        where('dentistId', '==', uid)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          setter(
            snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as T)
          );
        },
        (error) =>
          handleFirestoreError(error, OperationType.LIST, collectionName)
      );
    };

    const unsubs = [
      subscribe<Appointment>('appointments', setAppointments),
      subscribe<Finance>('finances', setFinances),
      subscribe<Patient>('patients', setPatients),
      subscribe<QuickNote>('quickNotes', setQuickNotes),
      subscribe<CRMDeal>('crm_deals', setDeals),
      subscribe<InventoryItem>('inventory', setInventory),
      subscribe<LabJob>('lab_jobs', setLabJobs),
      subscribe<Dentist>('dentists', setDentists),
    ];

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [user?.uid]);

  const fetchKeepNotes = useCallback(async () => {
    const token = sessionStorage.getItem('gdrive_access_token');
    if (!token) return;

    setIsKeepLoading(true);
    try {
      const notes = await googleKeepService.listNotes();
      setKeepNotes(notes);
    } catch (error) {
      console.warn('Notas do Google Keep não disponíveis:', error);
    } finally {
      setIsKeepLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchKeepNotes();
  }, [fetchKeepNotes]);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !newNote.trim() || isAddingNote) return;

    setIsAddingNote(true);
    try {
      const addPromise = addDoc(collection(db, 'quickNotes'), {
        dentistId: user.uid,
        content: newNote.trim(),
        createdAt: new Date().toISOString(),
      });
      addSyncTask(addPromise);
      await addPromise;

      const token = sessionStorage.getItem('gdrive_access_token');
      if (token) {
        try {
          await googleKeepService.createNote(newNote.trim(), 'Nota OdontoAdmin');
          fetchKeepNotes();
        } catch (keepError) {
          console.warn('Sincronização com Google Keep não disponível:', keepError);
        }
      }

      setNewNote('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'quickNotes');
    } finally {
      setIsAddingNote(false);
    }
  };

  const confirmDeleteNote = async () => {
    if (!noteToDelete) return;
    const target = noteToDelete;
    setNoteToDelete(null);

    try {
      if (target.id.startsWith('notes/')) {
        await googleKeepService.deleteNote(target.id);
        setKeepNotes((prev) => prev.filter((n) => n.name !== target.id));
      } else {
        const trashPromise = moveToTrash('quickNotes', target.id, target);
        addSyncTask(trashPromise, {
          collection: 'quickNotes',
          docId: target.id,
          action: 'delete',
          description: 'Mover nota rápida para a lixeira',
        });
        await trashPromise;
      }
    } catch (error) {
      console.error('Erro ao excluir nota:', error);
      handleFirestoreError(error, OperationType.DELETE, `quickNotes/${target.id}`);
    }
  };

  const handleUpdateAppointmentStatus = async (
    app: Appointment,
    status: Appointment['status']
  ) => {
    if (!user?.uid || updatingApptId === app.id) return;
    setUpdatingApptId(app.id);
    try {
      const updatePromise = updateDoc(doc(db, 'appointments', app.id), {
        status,
      });
      addSyncTask(updatePromise, {
        collection: 'appointments',
        docId: app.id,
        action: 'update',
        data: { status },
        description: `Atualizar consulta de ${app.patientName || 'paciente'}`,
      });
      await updatePromise;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `appointments/${app.id}`);
    } finally {
      setUpdatingApptId(null);
    }
  };

  const handleUpdateDealStatus = async (
    deal: CRMDeal,
    status: CRMDeal['status']
  ) => {
    if (!user?.uid || updatingDealId === deal.id) return;
    setUpdatingDealId(deal.id);
    const updatedAt = new Date().toISOString();
    try {
      const updatePromise = updateDoc(doc(db, 'crm_deals', deal.id), {
        status,
        updatedAt,
      });
      addSyncTask(updatePromise, {
        collection: 'crm_deals',
        docId: deal.id,
        action: 'update',
        data: { status, updatedAt },
        description: `Atualizar orçamento de ${deal.patientName}`,
      });
      await updatePromise;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `crm_deals/${deal.id}`);
    } finally {
      setUpdatingDealId(null);
    }
  };

  const openWhatsAppWithMessage = (phone: string | undefined, message: string) => {
    const url = buildWhatsAppUrl(phone, message);
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleSendBirthdayWhatsApp = (patient: Patient) => {
    const msg = buildTemplateMessage('birthdays', patient, clinicProfile);
    openWhatsAppWithMessage(patient.phone, msg);
  };

  const handleSendPreventiveWhatsApp = (patient: Patient) => {
    const msg = buildTemplateMessage('preventive', patient, clinicProfile);
    openWhatsAppWithMessage(patient.phone, msg);
  };

  const handleSendBudgetWhatsApp = (deal: CRMDeal, patient: Patient) => {
    const baseMsg = buildTemplateMessage('budget', patient, clinicProfile);
    const msg = deal.title ? `${baseMsg}\n\nReferente a: ${deal.title}.` : baseMsg;
    openWhatsAppWithMessage(patient.phone, msg);
  };

  const handleSendConfirmationWhatsApp = (
    app: Appointment,
    patient: Patient,
    dentistName?: string
  ) => {
    const parsedDate = parseSafeDate(app.date);
    const baseMsg = buildTemplateMessage('confirmation', patient, {
      ...clinicProfile,
      dentistName: dentistName || clinicProfile.dentistName,
    });
    const dateSuffix = parsedDate
      ? `\n\nHorário agendado: ${format(parsedDate, 'dd/MM/yyyy')} às ${format(
          parsedDate,
          'HH:mm'
        )}.`
      : '';
    openWhatsAppWithMessage(patient.phone, `${baseMsg}${dateSuffix}`);
  };

  const patientsMap = useMemo(() => {
    const map = new Map<string, Patient>();
    for (const p of patients) map.set(p.id, p);
    return map;
  }, [patients]);

  const dentistsMap = useMemo(() => {
    const map = new Map<string, Dentist>();
    for (const d of dentists) map.set(d.id, d);
    return map;
  }, [dentists]);

  const kpis = useMemo(
    () => computeDashboardKpis({ appointments, finances, patients }),
    [appointments, finances, patients]
  );

  const financialTrend = useMemo(
    () => computeFinancialTrend6Months(finances),
    [finances]
  );

  const operationalAlerts = useMemo(
    () =>
      computeOperationalAlerts({
        inventory,
        labJobs,
        finances,
        patients,
      }),
    [inventory, labJobs, finances, patients]
  );

  const retentionData = useMemo(
    () => computeRetentionData({ patients, appointments, deals }),
    [patients, appointments, deals]
  );

  return (
    <div className="space-y-6">
      <DashboardHeader
        clinicName={clinicProfile.clinicName}
        dentistName={clinicProfile.dentistName}
        hideFinancialValues={hideFinancialValues}
        onTogglePrivacy={togglePrivacyMode}
        onNavigateAgenda={() => navigate('/agenda')}
        onNavigatePatients={() => navigate('/patients')}
      />

      <DashboardKpiGrid
        kpis={kpis}
        hideFinancialValues={hideFinancialValues}
        onNavigate={(path) => navigate(path)}
      />

      <OperationalAlertsBar
        alerts={operationalAlerts}
        hideFinancialValues={hideFinancialValues}
        onNavigate={(path) => navigate(path)}
        onSendBirthdayWhatsApp={handleSendBirthdayWhatsApp}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <TodayAgendaCard
          appointments={appointments}
          patientsMap={patientsMap}
          dentistsMap={dentistsMap}
          updatingId={updatingApptId}
          onUpdateStatus={handleUpdateAppointmentStatus}
          onOpenPatient={(patientId) => navigate(`/patients/${patientId}`)}
          onOpenAgenda={() => navigate('/agenda')}
          onSendConfirmationWhatsApp={handleSendConfirmationWhatsApp}
        />

        <div className="space-y-6">
          <QuickAccessCard
            selectedQuickAccess={selectedQuickAccess}
            onNavigate={(path) => navigate(path)}
            onOpenSettings={() => setIsQuickAccessModalOpen(true)}
          />

          <BirthdaysCard
            birthdays={retentionData.upcomingBirthdays}
            onOpenPatient={(patientId) => navigate(`/patients/${patientId}`)}
            onSendBirthdayWhatsApp={handleSendBirthdayWhatsApp}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <FinancialTrendChart
          data={financialTrend}
          hideFinancialValues={hideFinancialValues}
          onOpenFinancial={() => navigate('/financial')}
        />

        <PatientDistributionCard patients={patients} />
      </div>

      <BudgetFunnelSection
        deals={deals}
        patientsMap={patientsMap}
        hideFinancialValues={hideFinancialValues}
        updatingDealId={updatingDealId}
        onOpenPatient={(patientId) => navigate(`/patients/${patientId}`)}
        onUpdateDealStatus={handleUpdateDealStatus}
        onSendBudgetWhatsApp={handleSendBudgetWhatsApp}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <PreventiveReturnsCard
          preventiveReturns={retentionData.preventiveReturns}
          totalPending={retentionData.totalPreventivePending}
          onOpenPatient={(patientId) => navigate(`/patients/${patientId}`)}
          onOpenMarketing={() => navigate('/marketing')}
          onSendPreventiveWhatsApp={handleSendPreventiveWhatsApp}
        />

        <QuickNotesCard
          userId={user?.uid || ''}
          quickNotes={quickNotes}
          keepNotes={keepNotes}
          isKeepLoading={isKeepLoading}
          newNote={newNote}
          isAddingNote={isAddingNote}
          onChangeNewNote={setNewNote}
          onAddNote={handleAddNote}
          onRequestDeleteNote={(note) => setNoteToDelete(note)}
        />
      </div>

      <ConfirmModal
        isOpen={!!noteToDelete}
        title="Excluir Nota"
        message={
          noteToDelete?.id.startsWith('notes/')
            ? 'Tem certeza que deseja excluir esta nota do Google Keep?'
            : 'Tem certeza que deseja apagar esta nota? Ela será movida para a lixeira.'
        }
        confirmLabel="Excluir"
        cancelLabel="Cancelar"
        onConfirm={confirmDeleteNote}
        onCancel={() => setNoteToDelete(null)}
        variant="danger"
      />

      <QuickAccessSettingsModal
        isOpen={isQuickAccessModalOpen}
        onClose={() => setIsQuickAccessModalOpen(false)}
        availableLinks={AVAILABLE_LINKS}
        selectedLinks={selectedQuickAccess}
        onSave={handleSaveQuickAccess}
      />
    </div>
  );
};

export default Dashboard;
