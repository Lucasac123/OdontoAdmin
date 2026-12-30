import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRightCircle,
  Building2,
  CalendarClock,
  CheckCircle,
  CheckCircle2,
  Clock,
  DollarSign,
  Edit2,
  FileText,
  FlaskConical,
  Kanban,
  List,
  PackageCheck,
  Plus,
  Printer,
  ScanLine,
  Search,
  Trash2,
  Truck,
  Wallet,
} from 'lucide-react';
import { auth, db, handleFirestoreError, moveToTrash, OperationType } from '../firebase';
import { Appointment, LabJob, LabJobStatus, LabPartner, Patient } from '../types';
import { ConfirmModal } from '../components/ConfirmModal';
import { LabJobModal } from '../components/laboratory/LabJobModal';
import { LabPartnersModal } from '../components/laboratory/LabPartnersModal';
import { LabWhatsAppMenu } from '../components/laboratory/LabWhatsAppMenu';
import { LabOrderPrint } from '../components/print/templates/LabOrderPrint';
import { useSync } from '../context/SyncContext';
import { useAuth } from '../context/AuthContext';
import { usePrint } from '../context/PrintContext';
import { useClinicProfile } from '../hooks/useClinicProfile';
import { formatCurrencyBRL } from '../utils/printUtils';
import {
  buildStatusAdvanceUpdate,
  createLabExpenseInFinances,
  formatLabDateBR,
  getAdvanceStatusColor,
  getAppointmentConflict,
  getKanbanColumnStyle,
  getLabDeadlineInfo,
  getNextPatientAppointment,
  getNextStatusLabel,
  getStatusBadgeClass,
  getTodayYMD,
  LAB_STATUS_ORDER,
  parseLabDateLocal,
  toDateInputValue,
} from '../utils/labUtils';
import { showToast } from '../context/ToastContext';

type StatusFilter = 'all' | 'open' | 'overdue' | 'soon' | LabJobStatus;
type PaymentFilter = 'all' | 'pendente' | 'pago';
type SortOption = 'expected_asc' | 'send_desc' | 'cost_desc';
type ViewMode = 'table' | 'kanban';

const VIEW_MODE_KEY = 'odontoadmin_lab_view_mode';

const getStatusIcon = (status: string) => {
  switch (status) {
    case 'Planejado':
      return <Truck size={14} className="text-blue-500" />;
    case 'Em Confecção':
      return <Clock size={14} className="text-amber-500" />;
    case 'Em Prova':
      return <FlaskConical size={14} className="text-orange-500" />;
    case 'Recebido':
      return <PackageCheck size={14} className="text-purple-500" />;
    case 'Instalado':
      return <CheckCircle size={14} className="text-emerald-500" />;
    default:
      return <FileText size={14} className="text-zinc-400" />;
  }
};

const Laboratory = () => {
  const navigate = useNavigate();
  const { addSyncTask } = useSync();
  const { user } = useAuth();
  const { printDocument } = usePrint();
  const clinicProfile = useClinicProfile();

  const [jobs, setJobs] = useState<LabJob[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [labPartners, setLabPartners] = useState<LabPartner[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);

  const [isJobModalOpen, setIsJobModalOpen] = useState(false);
  const [isPartnersModalOpen, setIsPartnersModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<LabJob | null>(null);
  const [jobToDelete, setJobToDelete] = useState<LabJob | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [launchingFinanceId, setLaunchingFinanceId] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [labFilter, setLabFilter] = useState<string>('all');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('expected_asc');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = localStorage.getItem(VIEW_MODE_KEY);
      return saved === 'kanban' ? 'kanban' : 'table';
    } catch {
      return 'table';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      // Ignore storage failures
    }
  }, [viewMode]);

  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;

    const unsubPatients = onSnapshot(
      query(collection(db, 'patients'), where('dentistId', '==', uid)),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Patient));
        setPatients(list.sort((a, b) => a.name.localeCompare(b.name)));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'patients')
    );

    const unsubJobs = onSnapshot(
      query(collection(db, 'lab_jobs'), where('dentistId', '==', uid)),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as LabJob));
        setJobs(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'lab_jobs')
    );

    const unsubLabs = onSnapshot(
      query(collection(db, 'labs'), where('dentistId', '==', uid)),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as LabPartner));
        setLabPartners(list.sort((a, b) => a.name.localeCompare(b.name)));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'labs')
    );

    const unsubAppointments = onSnapshot(
      query(collection(db, 'appointments'), where('dentistId', '==', uid)),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Appointment));
        setAppointments(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'appointments')
    );

    return () => {
      unsubPatients();
      unsubJobs();
      unsubLabs();
      unsubAppointments();
    };
  }, [user?.uid]);

  const patientsMap = useMemo(() => {
    const map = new Map<string, Patient>();
    patients.forEach((p) => map.set(p.id, p));
    return map;
  }, [patients]);

  const uniqueLabNames = useMemo(() => {
    const set = new Set<string>();
    jobs.forEach((j) => {
      if (j.labName?.trim()) set.add(j.labName.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [jobs]);

  const kpis = useMemo(() => {
    const currentMonth = getTodayYMD().slice(0, 7);
    let inProgress = 0;
    let overdue = 0;
    let arrivingSoon = 0;
    let readyToInstall = 0;
    let pendingPaymentTotal = 0;
    let monthCostTotal = 0;

    jobs.forEach((job) => {
      const deadline = getLabDeadlineInfo(job);
      if (job.status === 'Planejado' || job.status === 'Em Confecção' || job.status === 'Em Prova') {
        inProgress++;
      }
      if (deadline.state === 'overdue') overdue++;
      if (deadline.state === 'today' || deadline.state === 'soon') arrivingSoon++;
      if (job.status === 'Recebido') readyToInstall++;

      const cost = Number(job.cost) || 0;
      if (cost > 0 && (job.paymentStatus ?? 'pendente') === 'pendente') {
        pendingPaymentTotal += cost;
      }
      const sendYMD = toDateInputValue(job.sendDate);
      if (sendYMD.startsWith(currentMonth)) {
        monthCostTotal += cost;
      }
    });

    return {
      inProgress,
      overdue,
      arrivingSoon,
      readyToInstall,
      pendingPaymentTotal,
      monthCostTotal,
    };
  }, [jobs]);

  const pendingByLab = useMemo(() => {
    const map = new Map<string, { labName: string; amount: number; count: number }>();
    jobs.forEach((job) => {
      const cost = Number(job.cost) || 0;
      if (cost <= 0 || (job.paymentStatus ?? 'pendente') === 'pago') return;
      const labName = job.labName?.trim() || 'Sem laboratório';
      const entry = map.get(labName) || { labName, amount: 0, count: 0 };
      entry.amount += cost;
      entry.count += 1;
      map.set(labName, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();

    const filtered = jobs.filter((job) => {
      if (q) {
        const haystack = [
          job.patientName,
          job.labName,
          job.prosthesisType,
          job.category,
          job.teeth,
          job.material,
          job.shade,
          job.trialStage,
          job.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (statusFilter === 'open') {
        if (job.status === 'Instalado') return false;
      } else if (statusFilter === 'overdue') {
        if (getLabDeadlineInfo(job).state !== 'overdue') return false;
      } else if (statusFilter === 'soon') {
        const st = getLabDeadlineInfo(job).state;
        if (st !== 'today' && st !== 'soon') return false;
      } else if (statusFilter !== 'all') {
        if (job.status !== statusFilter) return false;
      }

      if (labFilter !== 'all' && job.labName?.trim() !== labFilter) {
        return false;
      }

      const pgStatus = job.paymentStatus ?? 'pendente';
      if (paymentFilter !== 'all' && pgStatus !== paymentFilter) {
        return false;
      }

      return true;
    });

    return filtered.sort((a, b) => {
      if (sortBy === 'cost_desc') {
        return (Number(b.cost) || 0) - (Number(a.cost) || 0);
      }
      if (sortBy === 'send_desc') {
        const da = parseLabDateLocal(a.sendDate)?.getTime() ?? 0;
        const dbTime = parseLabDateLocal(b.sendDate)?.getTime() ?? 0;
        return dbTime - da;
      }
      // expected_asc: open/nearest first, Instalado at end
      const aDone = a.status === 'Instalado' ? 1 : 0;
      const bDone = b.status === 'Instalado' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      const ea = parseLabDateLocal(a.expectedDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      const eb = parseLabDateLocal(b.expectedDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      return ea - eb;
    });
  }, [jobs, searchTerm, statusFilter, labFilter, paymentFilter, sortBy]);

  const handleOpenJobModal = (job?: LabJob) => {
    setEditingJob(job ?? null);
    setIsJobModalOpen(true);
  };

  const handleAdvanceStatus = (job: LabJob) => {
    const nextStatus = getNextStatusLabel(job.status);
    if (!nextStatus) return;
    const updatePayload = buildStatusAdvanceUpdate(job, nextStatus);
    const promise = updateDoc(doc(db, 'lab_jobs', job.id), updatePayload).catch((err) => {
      console.error('Error advancing status:', err);
      handleFirestoreError(err, OperationType.UPDATE, `lab_jobs/${job.id}`);
    });
    addSyncTask(promise);
  };

  const handleTogglePaymentStatus = (job: LabJob) => {
    const current = job.paymentStatus ?? 'pendente';
    const next: 'pendente' | 'pago' = current === 'pago' ? 'pendente' : 'pago';
    const todayYmd = getTodayYMD();
    const payload: Record<string, any> = {
      paymentStatus: next,
      updatedAt: new Date().toISOString(),
      paidAt: next === 'pago' ? todayYmd : '',
    };
    const promise = updateDoc(doc(db, 'lab_jobs', job.id), payload).catch((err) => {
      console.error('Error toggling payment status:', err);
      handleFirestoreError(err, OperationType.UPDATE, `lab_jobs/${job.id}`);
    });
    addSyncTask(promise);

    if (job.financeId) {
      addSyncTask(
        updateDoc(doc(db, 'finances', job.financeId), {
          paymentStatus: next,
          paidAt: next === 'pago' ? todayYmd : null,
          updatedAt: new Date().toISOString(),
        }).catch(console.error)
      );
    }
  };

  const handleLaunchFinance = async (job: LabJob) => {
    if (!auth.currentUser || job.financeId || (Number(job.cost) || 0) <= 0) return;
    setLaunchingFinanceId(job.id);
    try {
      const financeId = await createLabExpenseInFinances(job, auth.currentUser.uid);
      const promise = updateDoc(doc(db, 'lab_jobs', job.id), {
        financeId,
        updatedAt: new Date().toISOString(),
      });
      addSyncTask(promise);
    } catch (err) {
      console.error('Error creating finance expense:', err);
      showToast('Erro ao lançar despesa no Financeiro.');
    } finally {
      setLaunchingFinanceId(null);
    }
  };

  const handlePrintOrder = (job: LabJob) => {
    const patient = patientsMap.get(job.patientId) ?? null;
    const partner =
      labPartners.find(
        (p) =>
          p.id === job.labId ||
          p.name.trim().toLowerCase() === job.labName.trim().toLowerCase()
      ) ?? null;

    printDocument({
      documentTitle: `OS_Lab_${job.patientName.replace(/\s+/g, '_')}`,
      content: <LabOrderPrint job={job} patient={patient} labPartner={partner} />,
    });
  };

  const handleConfirmDelete = () => {
    if (!jobToDelete) return;
    const promise = moveToTrash('lab_jobs', jobToDelete.id, jobToDelete).catch((error) => {
      const errMessage =
        error instanceof Error ? error.message : 'Erro ao excluir. Verifique suas permissões.';
      setDeleteError(errMessage);
      console.error(error);
    });
    addSyncTask(promise);
    setJobToDelete(null);
    setDeleteError(null);
  };

  const renderTechChips = (job: LabJob) => {
    const chips: React.ReactNode[] = [];
    if (job.deliveryMethod === 'digital') {
      chips.push(
        <span
          key="stl"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-cyan-50 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300 border border-cyan-200/70 dark:border-cyan-500/30"
        >
          <ScanLine size={10} /> STL
        </span>
      );
    }
    if (job.teeth) {
      chips.push(
        <span
          key="teeth"
          className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-text-primary"
        >
          Dente {job.teeth}
        </span>
      );
    }
    if (job.material) {
      chips.push(
        <span
          key="mat"
          className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-zinc-100 dark:bg-zinc-800 text-text-secondary"
        >
          {job.material}
        </span>
      );
    }
    if (job.shade) {
      chips.push(
        <span
          key="shade"
          className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
        >
          Cor {job.shade}
        </span>
      );
    }
    if (job.trialStage) {
      chips.push(
        <span
          key="stage"
          className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300"
        >
          {job.trialStage}
        </span>
      );
    }
    return chips;
  };

  const renderDeadlineBadge = (job: LabJob) => {
    const info = getLabDeadlineInfo(job);
    if (!info.label) return null;

    const style =
      info.state === 'overdue'
        ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30'
        : info.state === 'today'
        ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
        : 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30';

    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${style}`}
      >
        {info.state === 'overdue' && <AlertTriangle size={10} />}
        {info.label}
      </span>
    );
  };

  const renderConflictBadge = (job: LabJob) => {
    const nextAppt = getNextPatientAppointment(job.patientId, appointments);
    const conflict = getAppointmentConflict(job, nextAppt);
    if (!conflict) return null;

    if (conflict.level === 'conflict') {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30"
          title={conflict.message}
        >
          <CalendarClock size={11} />
          {conflict.message}
        </span>
      );
    }

    if (conflict.level === 'warning') {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
          title={conflict.message}
        >
          <CalendarClock size={11} />
          {conflict.message}
        </span>
      );
    }

    return null;
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-text-primary tracking-tight">
            Gestão de Laboratório
          </h1>
          <p className="text-sm text-text-secondary mt-1">
            Acompanhe prazos, provas, custos e pedidos enviados aos protéticos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setIsPartnersModalOpen(true)}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-surface hover:bg-zinc-50 dark:hover:bg-zinc-800 text-text-primary text-sm font-bold flex items-center justify-center gap-2 transition-colors"
          >
            <Building2 size={17} className="text-indigo-600 dark:text-indigo-400" />
            Parceiros ({labPartners.length})
          </button>
          <button
            type="button"
            onClick={() => handleOpenJobModal()}
            className="flex-1 sm:flex-none bg-indigo-600 text-white px-5 py-2.5 rounded-xl flex items-center justify-center gap-2 hover:bg-indigo-700 transition-colors shadow-md dark:shadow-none active:scale-[0.98] text-sm font-bold"
          >
            <Plus size={18} />
            Novo Trabalho
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'open' ? 'all' : 'open')}
          className={`text-left p-4 rounded-2xl border transition-colors bg-surface ${
            statusFilter === 'open'
              ? 'border-indigo-500 ring-2 ring-indigo-500/20'
              : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
              Em Andamento
            </span>
            <Clock size={16} className="text-indigo-500" />
          </div>
          <p className="text-2xl font-bold text-text-primary mt-2">{kpis.inProgress}</p>
          <p className="text-[11px] text-text-secondary mt-0.5">Planejado / Confecção / Prova</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'overdue' ? 'all' : 'overdue')}
          className={`text-left p-4 rounded-2xl border transition-colors ${
            kpis.overdue > 0
              ? 'bg-red-50/70 dark:bg-red-500/10 border-red-200 dark:border-red-500/30'
              : 'bg-surface border-zinc-200 dark:border-zinc-800'
          } ${statusFilter === 'overdue' ? 'ring-2 ring-red-500/30' : ''}`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-red-700 dark:text-red-300">
              Atrasados
            </span>
            <AlertTriangle size={16} className="text-red-500" />
          </div>
          <p className="text-2xl font-bold text-red-700 dark:text-red-300 mt-2">{kpis.overdue}</p>
          <p className="text-[11px] text-red-600/80 dark:text-red-300/80 mt-0.5">
            {kpis.overdue > 0 ? 'Cobrar retorno do lab' : 'Todos no prazo'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'soon' ? 'all' : 'soon')}
          className={`text-left p-4 rounded-2xl border transition-colors bg-surface ${
            statusFilter === 'soon'
              ? 'border-amber-500 ring-2 ring-amber-500/20'
              : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
              Chegando (≤ 3d)
            </span>
            <Truck size={16} className="text-amber-500" />
          </div>
          <p className="text-2xl font-bold text-text-primary mt-2">{kpis.arrivingSoon}</p>
          <p className="text-[11px] text-text-secondary mt-0.5">Previstos hoje ou em breve</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'Recebido' ? 'all' : 'Recebido')}
          className={`text-left p-4 rounded-2xl border transition-colors bg-surface ${
            statusFilter === 'Recebido'
              ? 'border-purple-500 ring-2 ring-purple-500/20'
              : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
              Prontos p/ Instalar
            </span>
            <PackageCheck size={16} className="text-purple-500" />
          </div>
          <p className="text-2xl font-bold text-text-primary mt-2">{kpis.readyToInstall}</p>
          <p className="text-[11px] text-text-secondary mt-0.5">Recebidos na clínica</p>
        </button>

        <button
          type="button"
          onClick={() => setPaymentFilter(paymentFilter === 'pendente' ? 'all' : 'pendente')}
          className={`col-span-2 md:col-span-1 text-left p-4 rounded-2xl border transition-colors bg-surface ${
            paymentFilter === 'pendente'
              ? 'border-emerald-500 ring-2 ring-emerald-500/20'
              : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
              A Pagar aos Labs
            </span>
            <Wallet size={16} className="text-emerald-500" />
          </div>
          <p className="text-xl sm:text-2xl font-bold text-text-primary mt-2 truncate">
            {formatCurrencyBRL(kpis.pendingPaymentTotal)}
          </p>
          <p className="text-[11px] text-text-secondary mt-0.5">
            Mês atual: {formatCurrencyBRL(kpis.monthCostTotal)}
          </p>
        </button>
      </div>

      {/* Fechamento pendente por laboratório */}
      {pendingByLab.length > 0 && (
        <div className="bg-surface border border-zinc-200 dark:border-zinc-800 rounded-2xl px-4 py-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-text-secondary flex items-center gap-1.5 mr-1">
            <DollarSign size={13} className="text-amber-500" />
            Pendente por Laboratório:
          </span>
          {pendingByLab.map((entry) => {
            const active = labFilter === entry.labName;
            return (
              <button
                key={entry.labName}
                type="button"
                onClick={() => setLabFilter(active ? 'all' : entry.labName)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-zinc-50 dark:bg-zinc-900 text-text-primary border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                {entry.labName}: <strong>{formatCurrencyBRL(entry.amount)}</strong> ({entry.count})
              </button>
            );
          })}
        </div>
      )}

      {/* Filtros + Toggle Tabela/Kanban */}
      <div className="bg-surface rounded-2xl shadow-sm border border-zinc-200 dark:border-zinc-800 overflow-hidden">
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/30 dark:bg-zinc-900/40 flex flex-col xl:flex-row gap-3 xl:items-center justify-between">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input
              type="text"
              placeholder="Buscar paciente, laboratório, trabalho, dente, material, cor..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-white dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 rounded-xl text-sm text-text-primary focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none placeholder:text-zinc-400"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="bg-white dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-semibold text-text-primary outline-none"
            >
              <option value="all">Todos os status</option>
              <option value="open">Em aberto (não instalados)</option>
              <option value="overdue">Somente atrasados</option>
              <option value="soon">Entrega hoje / em 3 dias</option>
              {LAB_STATUS_ORDER.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <select
              value={labFilter}
              onChange={(e) => setLabFilter(e.target.value)}
              className="bg-white dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-semibold text-text-primary outline-none max-w-[180px]"
            >
              <option value="all">Todos os laboratórios</option>
              {uniqueLabNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value as PaymentFilter)}
              className="bg-white dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-semibold text-text-primary outline-none"
            >
              <option value="all">Pgto: Todos</option>
              <option value="pendente">Pgto: Pendente</option>
              <option value="pago">Pgto: Pago</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="bg-white dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-xs font-semibold text-text-primary outline-none"
            >
              <option value="expected_asc">Ordenar: Previsão</option>
              <option value="send_desc">Ordenar: Envio recente</option>
              <option value="cost_desc">Ordenar: Maior custo</option>
            </select>

            <div className="inline-flex rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  viewMode === 'table'
                    ? 'bg-indigo-600 text-white'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <List size={14} /> Lista
              </button>
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  viewMode === 'kanban'
                    ? 'bg-indigo-600 text-white'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <Kanban size={14} /> Kanban
              </button>
            </div>
          </div>
        </div>

        {/* MODO KANBAN */}
        {viewMode === 'kanban' ? (
          <div className="p-3 sm:p-4 overflow-x-auto">
            <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4 md:min-w-[780px] lg:min-w-[920px] xl:min-w-0">
              {LAB_STATUS_ORDER.map((colStatus) => {
                const colJobs = filteredJobs.filter((j) => j.status === colStatus);
                const colStyle = getKanbanColumnStyle(colStatus);

                return (
                  <div
                    key={colStatus}
                    className="flex flex-col rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 min-h-[320px]"
                  >
                    <div
                      className={`px-3.5 py-2.5 border-b rounded-t-2xl flex items-center justify-between ${colStyle.headerBg}`}
                    >
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${colStyle.dotColor}`} />
                        <span className="text-xs font-bold text-text-primary">{colStatus}</span>
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${colStyle.countBadge}`}
                      >
                        {colJobs.length}
                      </span>
                    </div>

                    <div className="p-2.5 space-y-2.5 flex-1">
                      {colJobs.length === 0 ? (
                        <div className="py-10 text-center text-[11px] text-text-secondary italic">
                          Nenhum trabalho
                        </div>
                      ) : (
                        colJobs.map((job) => {
                          const nextStatus = getNextStatusLabel(job.status);
                          const patient = patientsMap.get(job.patientId);
                          const cost = Number(job.cost) || 0;
                          const isPaid = job.paymentStatus === 'pago';

                          return (
                            <div
                              key={job.id}
                              className="bg-surface rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 shadow-sm space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/patients/${job.patientId}`)}
                                  className="text-left text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                                >
                                  {job.patientName}
                                </button>
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handlePrintOrder(job)}
                                    className="p-1 text-zinc-400 hover:text-indigo-600 rounded-md transition-colors"
                                    title="Imprimir Ordem de Serviço"
                                  >
                                    <Printer size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenJobModal(job)}
                                    className="p-1 text-zinc-400 hover:text-indigo-600 rounded-md transition-colors"
                                    title="Editar"
                                  >
                                    <Edit2 size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setJobToDelete(job)}
                                    className="p-1 text-zinc-400 hover:text-red-600 rounded-md transition-colors"
                                    title="Excluir"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </div>

                              <div>
                                <p className="text-xs font-semibold text-text-primary line-clamp-2">
                                  {job.prosthesisType}
                                </p>
                                <p className="text-[11px] text-text-secondary mt-0.5">
                                  {job.labName}
                                </p>
                              </div>

                              {renderTechChips(job).length > 0 && (
                                <div className="flex flex-wrap gap-1">{renderTechChips(job)}</div>
                              )}

                              <div className="flex flex-wrap gap-1">
                                {renderDeadlineBadge(job)}
                                {renderConflictBadge(job)}
                              </div>

                              <div className="flex items-center justify-between text-[11px] text-text-secondary pt-1 border-t border-zinc-100 dark:border-zinc-800">
                                <span className="font-mono tabular-nums">
                                  Prev: {formatLabDateBR(job.expectedDate)}
                                </span>
                                {cost > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleTogglePaymentStatus(job)}
                                    className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                                      isPaid
                                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                        : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                                    }`}
                                    title="Clique para alternar Pago/Pendente"
                                  >
                                    {formatCurrencyBRL(cost)} · {isPaid ? 'Pago' : 'Pendente'}
                                  </button>
                                )}
                              </div>

                              <div className="flex items-center justify-between gap-1.5 pt-1">
                                <LabWhatsAppMenu
                                  job={job}
                                  patientPhone={patient?.phone}
                                  clinicName={clinicProfile.clinicName}
                                  compact
                                />
                                {nextStatus && (
                                  <button
                                    type="button"
                                    onClick={() => handleAdvanceStatus(job)}
                                    className={`flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-bold rounded-lg transition-colors ${getAdvanceStatusColor(
                                      nextStatus
                                    )}`}
                                  >
                                    <ArrowRightCircle size={12} />
                                    {nextStatus}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <>
            {/* MODO TABELA (DESKTOP) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full">
                <thead className="bg-zinc-50/50 dark:bg-zinc-800/50 border-b border-zinc-200 dark:border-zinc-800">
                  <tr>
                    <th className="text-left py-3.5 px-5 text-[10px] font-bold text-text-secondary uppercase tracking-normal">
                      Paciente
                    </th>
                    <th className="text-left py-3.5 px-5 text-[10px] font-bold text-text-secondary uppercase tracking-normal">
                      Trabalho & Ficha Técnica
                    </th>
                    <th className="text-left py-3.5 px-5 text-[10px] font-bold text-text-secondary uppercase tracking-normal">
                      Laboratório
                    </th>
                    <th className="text-left py-3.5 px-5 text-[10px] font-bold text-text-secondary uppercase tracking-normal">
                      Prazos / SLA
                    </th>
                    <th className="text-left py-3.5 px-5 text-[10px] font-bold text-text-secondary uppercase tracking-normal">
                      Custo / Pgto
                    </th>
                    <th className="text-left py-3.5 px-5 text-[10px] font-bold text-text-secondary uppercase tracking-normal">
                      Status
                    </th>
                    <th className="text-right py-3.5 px-5 text-[10px] font-bold text-text-secondary uppercase tracking-normal">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {filteredJobs.map((job) => {
                    const nextStatus = getNextStatusLabel(job.status);
                    const patient = patientsMap.get(job.patientId);
                    const cost = Number(job.cost) || 0;
                    const isPaid = job.paymentStatus === 'pago';
                    const chips = renderTechChips(job);

                    return (
                      <tr
                        key={job.id}
                        className="hover:bg-zinc-50/50 dark:hover:bg-zinc-800/40 transition-colors"
                      >
                        <td className="py-4 px-5 align-top">
                          <button
                            type="button"
                            onClick={() => navigate(`/patients/${job.patientId}`)}
                            className="text-sm font-bold text-indigo-600 dark:text-indigo-400 hover:underline text-left"
                          >
                            {job.patientName}
                          </button>
                          <div className="mt-1">{renderConflictBadge(job)}</div>
                        </td>

                        <td className="py-4 px-5 align-top">
                          <p className="text-sm text-text-primary font-semibold">
                            {job.prosthesisType}
                          </p>
                          {chips.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">{chips}</div>
                          )}
                          {job.notes && (
                            <p className="text-[11px] text-text-secondary mt-1 line-clamp-1">
                              {job.notes}
                            </p>
                          )}
                        </td>

                        <td className="py-4 px-5 align-top">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm text-text-primary font-medium">
                              {job.labName}
                            </span>
                            <LabWhatsAppMenu
                              job={job}
                              patientPhone={patient?.phone}
                              clinicName={clinicProfile.clinicName}
                              compact
                            />
                          </div>
                        </td>

                        <td className="py-4 px-5 align-top">
                          <div className="text-xs space-y-0.5 font-mono tabular-nums text-text-secondary">
                            <div>Envio: {formatLabDateBR(job.sendDate)}</div>
                            <div className="text-text-primary font-semibold">
                              Prev: {formatLabDateBR(job.expectedDate)}
                            </div>
                          </div>
                          <div className="mt-1">{renderDeadlineBadge(job)}</div>
                        </td>

                        <td className="py-4 px-5 align-top">
                          {cost > 0 ? (
                            <div className="space-y-1">
                              <div className="text-sm font-bold text-text-primary">
                                {formatCurrencyBRL(cost)}
                              </div>
                              <div className="flex flex-wrap items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleTogglePaymentStatus(job)}
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors ${
                                    isPaid
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                                      : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                                  }`}
                                  title="Clique para alternar Pago/Pendente"
                                >
                                  {isPaid ? 'Pago' : 'Pendente'}
                                </button>
                                {job.financeId ? (
                                  <span
                                    className="inline-flex items-center gap-0.5 text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold"
                                    title="Lançado no Financeiro"
                                  >
                                    <CheckCircle2 size={11} /> Fin.
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={launchingFinanceId === job.id}
                                    onClick={() => handleLaunchFinance(job)}
                                    className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
                                    title="Lançar despesa no Financeiro"
                                  >
                                    + Lançar
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-text-secondary">—</span>
                          )}
                        </td>

                        <td className="py-4 px-5 align-top">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-tight ${getStatusBadgeClass(
                              job.status
                            )}`}
                          >
                            {getStatusIcon(job.status)}
                            {job.status}
                          </span>
                        </td>

                        <td className="py-4 px-5 text-right align-top">
                          <div className="flex justify-end items-center gap-1">
                            {nextStatus && (
                              <button
                                type="button"
                                onClick={() => handleAdvanceStatus(job)}
                                className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors active:scale-[0.98] ${getAdvanceStatusColor(
                                  nextStatus
                                )}`}
                                title={`Avançar para: ${nextStatus}`}
                              >
                                <ArrowRightCircle size={14} />
                                {nextStatus}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handlePrintOrder(job)}
                              className="p-2 text-zinc-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 rounded-lg transition-colors"
                              title="Imprimir Ordem de Serviço"
                            >
                              <Printer size={16} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenJobModal(job)}
                              className="p-2 text-zinc-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 rounded-lg transition-colors"
                              title="Editar"
                            >
                              <Edit2 size={16} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setJobToDelete(job)}
                              className="p-2 text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors"
                              title="Excluir"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredJobs.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-16 text-center text-text-secondary italic text-sm"
                      >
                        Nenhum trabalho de laboratório encontrado para os filtros selecionados.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* MODO CARDS (MOBILE / TABLET) */}
            <div className="lg:hidden divide-y divide-zinc-100 dark:divide-zinc-800">
              {filteredJobs.length === 0 ? (
                <div className="py-16 text-center text-text-secondary italic text-sm">
                  Nenhum trabalho de laboratório encontrado.
                </div>
              ) : (
                filteredJobs.map((job) => {
                  const nextStatus = getNextStatusLabel(job.status);
                  const patient = patientsMap.get(job.patientId);
                  const cost = Number(job.cost) || 0;
                  const isPaid = job.paymentStatus === 'pago';
                  const chips = renderTechChips(job);

                  return (
                    <div key={job.id} className="p-5 space-y-3.5">
                      <div className="flex justify-between items-start gap-3">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => navigate(`/patients/${job.patientId}`)}
                            className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline truncate block text-left"
                          >
                            {job.patientName}
                          </button>
                          <p className="text-sm font-semibold text-text-primary mt-0.5">
                            {job.prosthesisType}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase ${getStatusBadgeClass(
                            job.status
                          )}`}
                        >
                          {getStatusIcon(job.status)}
                          {job.status}
                        </span>
                      </div>

                      {chips.length > 0 && <div className="flex flex-wrap gap-1">{chips}</div>}

                      <div className="flex flex-wrap gap-1.5">
                        {renderDeadlineBadge(job)}
                        {renderConflictBadge(job)}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs text-text-secondary">
                        <div>
                          <span className="block font-semibold uppercase text-[9px] opacity-50 tracking-normal">
                            Laboratório
                          </span>
                          <div className="flex items-center gap-1 mt-0.5">
                            <span className="font-medium text-text-primary truncate">
                              {job.labName}
                            </span>
                            <LabWhatsAppMenu
                              job={job}
                              patientPhone={patient?.phone}
                              clinicName={clinicProfile.clinicName}
                              compact
                            />
                          </div>
                        </div>

                        <div>
                          <span className="block font-semibold uppercase text-[9px] opacity-50 tracking-normal">
                            Envio / Previsão
                          </span>
                          <span className="font-medium text-text-primary font-mono tabular-nums mt-0.5 block">
                            {formatLabDateBR(job.sendDate)} → {formatLabDateBR(job.expectedDate)}
                          </span>
                        </div>

                        {cost > 0 && (
                          <div>
                            <span className="block font-semibold uppercase text-[9px] opacity-50 tracking-normal">
                              Custo
                            </span>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="font-bold text-text-primary">
                                {formatCurrencyBRL(cost)}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleTogglePaymentStatus(job)}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  isPaid
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                    : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                                }`}
                              >
                                {isPaid ? 'Pago' : 'Pendente'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap justify-end gap-2 pt-2">
                        {nextStatus && (
                          <button
                            type="button"
                            onClick={() => handleAdvanceStatus(job)}
                            className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition-colors ${getAdvanceStatusColor(
                              nextStatus
                            )}`}
                          >
                            <ArrowRightCircle size={14} /> {nextStatus}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handlePrintOrder(job)}
                          className="flex items-center justify-center gap-1.5 py-2 px-3 text-text-primary bg-zinc-100 dark:bg-zinc-800 rounded-xl text-xs font-bold"
                        >
                          <Printer size={14} /> OS
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenJobModal(job)}
                          className="flex items-center justify-center gap-1.5 py-2 px-3 text-indigo-600 bg-indigo-50 dark:bg-indigo-500/10 rounded-xl text-xs font-bold"
                        >
                          <Edit2 size={14} /> Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => setJobToDelete(job)}
                          className="flex items-center justify-center gap-1.5 py-2 px-3 text-red-600 bg-red-50 dark:bg-red-500/10 rounded-xl text-xs font-bold"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>

      <LabJobModal
        isOpen={isJobModalOpen}
        onClose={() => {
          setIsJobModalOpen(false);
          setEditingJob(null);
        }}
        editingJob={editingJob}
        patients={patients}
        labPartners={labPartners}
        onOpenPartnersManager={() => setIsPartnersModalOpen(true)}
      />

      <LabPartnersModal
        isOpen={isPartnersModalOpen}
        onClose={() => setIsPartnersModalOpen(false)}
        partners={labPartners}
        jobs={jobs}
      />

      <ConfirmModal
        isOpen={Boolean(jobToDelete)}
        onCancel={() => {
          setJobToDelete(null);
          setDeleteError(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Excluir Trabalho"
        message="Tem certeza que deseja mover este trabalho para a lixeira?"
        confirmLabel="Excluir"
        variant="danger"
        errorMessage={deleteError}
      />
    </div>
  );
};

export default Laboratory;
