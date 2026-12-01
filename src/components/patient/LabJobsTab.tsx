import React, { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRightCircle,
  CalendarClock,
  CheckCircle,
  CheckCircle2,
  Clock,
  Edit2,
  FileText,
  FlaskConical,
  PackageCheck,
  Plus,
  Printer,
  ScanLine,
  Trash2,
  Truck,
} from 'lucide-react';
import { auth, db, handleFirestoreError, moveToTrash, OperationType } from '../../firebase';
import { Appointment, LabJob, LabPartner, Patient } from '../../types';
import { ConfirmModal } from '../ConfirmModal';
import { LabJobModal } from '../laboratory/LabJobModal';
import { LabWhatsAppMenu } from '../laboratory/LabWhatsAppMenu';
import { LabOrderPrint } from '../print/templates/LabOrderPrint';
import { useSync } from '../../context/SyncContext';
import { usePrint } from '../../context/PrintContext';
import { useClinicProfile } from '../../hooks/useClinicProfile';
import { formatCurrencyBRL } from '../../utils/printUtils';
import {
  buildStatusAdvanceUpdate,
  createLabExpenseInFinances,
  formatLabDateBR,
  getAdvanceStatusColor,
  getAppointmentConflict,
  getLabDeadlineInfo,
  getNextPatientAppointment,
  getNextStatusLabel,
  getStatusBadgeClass,
  getStatusCardAccentClass,
  getTodayYMD,
  parseLabDateLocal,
} from '../../utils/labUtils';
import { showToast } from '../../context/ToastContext';

const getStatusIcon = (status: string) => {
  switch (status) {
    case 'Planejado':
      return <Truck size={15} className="text-blue-500" />;
    case 'Em Confecção':
      return <Clock size={15} className="text-amber-500" />;
    case 'Em Prova':
      return <FlaskConical size={15} className="text-orange-500" />;
    case 'Recebido':
      return <PackageCheck size={15} className="text-purple-500" />;
    case 'Instalado':
      return <CheckCircle size={15} className="text-emerald-500" />;
    default:
      return <FileText size={15} className="text-zinc-400" />;
  }
};

export const LabJobsTab = ({ patient }: { patient: Patient }) => {
  const { addSyncTask } = useSync();
  const { printDocument } = usePrint();
  const clinicProfile = useClinicProfile();

  const [jobs, setJobs] = useState<LabJob[]>([]);
  const [labPartners, setLabPartners] = useState<LabPartner[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<LabJob | null>(null);
  const [jobToDelete, setJobToDelete] = useState<LabJob | null>(null);
  const [launchingFinanceId, setLaunchingFinanceId] = useState<string | null>(null);

  useEffect(() => {
    if (!auth.currentUser || !patient.id) return;
    const uid = auth.currentUser.uid;

    const unsubJobs = onSnapshot(
      query(
        collection(db, 'lab_jobs'),
        where('dentistId', '==', uid),
        where('patientId', '==', patient.id)
      ),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as LabJob));
        setJobs(
          list.sort((a, b) => {
            const da = parseLabDateLocal(a.sendDate)?.getTime() ?? 0;
            const dbTime = parseLabDateLocal(b.sendDate)?.getTime() ?? 0;
            return dbTime - da;
          })
        );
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

    const unsubAppts = onSnapshot(
      query(
        collection(db, 'appointments'),
        where('dentistId', '==', uid),
        where('patientId', '==', patient.id)
      ),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Appointment));
        setAppointments(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'appointments')
    );

    return () => {
      unsubJobs();
      unsubLabs();
      unsubAppts();
    };
  }, [patient.id]);

  const handleOpenModal = (job?: LabJob) => {
    setEditingJob(job ?? null);
    setIsModalOpen(true);
  };

  const handleAdvanceStatus = (job: LabJob) => {
    const nextStatus = getNextStatusLabel(job.status);
    if (!nextStatus) return;
    const updatePayload = buildStatusAdvanceUpdate(job, nextStatus);
    const promise = updateDoc(doc(db, 'lab_jobs', job.id), updatePayload).catch((err) => {
      console.error('Error advancing status:', err);
      handleFirestoreError(err, OperationType.UPDATE, `lab_jobs/${job.id}`);
      showToast('Erro ao avançar status.');
    });
    addSyncTask(promise);
  };

  const handleTogglePaymentStatus = (job: LabJob) => {
    const current = job.paymentStatus ?? 'pendente';
    const next: 'pendente' | 'pago' = current === 'pago' ? 'pendente' : 'pago';
    const todayYmd = getTodayYMD();
    const promise = updateDoc(doc(db, 'lab_jobs', job.id), {
      paymentStatus: next,
      paidAt: next === 'pago' ? todayYmd : '',
      updatedAt: new Date().toISOString(),
    }).catch((err) => {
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
    const partner =
      labPartners.find(
        (p) =>
          p.id === job.labId ||
          p.name.trim().toLowerCase() === job.labName.trim().toLowerCase()
      ) ?? null;

    printDocument({
      documentTitle: `OS_Lab_${patient.name.replace(/\s+/g, '_')}`,
      content: <LabOrderPrint job={job} patient={patient} labPartner={partner} />,
    });
  };

  const handleConfirmDelete = () => {
    if (!jobToDelete) return;
    const promise = moveToTrash('lab_jobs', jobToDelete.id, jobToDelete).catch((error) => {
      console.error('Erro ao excluir trabalho:', error);
      handleFirestoreError(error, OperationType.DELETE, `lab_jobs/${jobToDelete.id}`);
    });
    addSyncTask(promise);
    setJobToDelete(null);
  };

  const nextAppt = getNextPatientAppointment(patient.id, appointments);

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-text-primary">Trabalhos Laboratoriais</h2>
          <p className="text-xs text-text-secondary mt-0.5">
            Pedidos de prótese, prazos de prova/entrega e ordens de serviço deste paciente.
          </p>
        </div>
        <button
          type="button"
          onClick={() => handleOpenModal()}
          className="bg-indigo-600 text-white px-4 py-2 rounded-xl flex items-center gap-2 hover:bg-indigo-700 transition-colors text-sm font-bold shrink-0"
        >
          <Plus size={18} />
          Novo Pedido
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {jobs.length === 0 ? (
          <div className="col-span-full text-center py-12 bg-surface rounded-2xl border border-zinc-200 dark:border-zinc-800">
            <p className="text-text-secondary">
              Nenhum trabalho laboratorial registrado para este paciente.
            </p>
          </div>
        ) : (
          jobs.map((job) => {
            const nextStatus = getNextStatusLabel(job.status);
            const deadline = getLabDeadlineInfo(job);
            const conflict = getAppointmentConflict(job, nextAppt);
            const cost = Number(job.cost) || 0;
            const isPaid = job.paymentStatus === 'pago';

            return (
              <motion.div
                key={job.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`bg-surface p-5 rounded-2xl border shadow-sm flex flex-col gap-3.5 ${getStatusCardAccentClass(
                  job.status
                )}`}
              >
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${getStatusBadgeClass(
                          job.status
                        )}`}
                      >
                        {getStatusIcon(job.status)}
                        {job.status}
                      </span>
                      {deadline.label && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            deadline.state === 'overdue'
                              ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30'
                              : deadline.state === 'today'
                              ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                              : 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30'
                          }`}
                        >
                          {deadline.state === 'overdue' && <AlertTriangle size={10} />}
                          {deadline.label}
                        </span>
                      )}
                    </div>

                    <h3 className="font-bold text-text-primary line-clamp-2">
                      {job.prosthesisType}
                    </h3>
                    <div className="text-xs text-text-secondary mt-1 flex items-center gap-1.5">
                      <FileText size={13} />
                      <span className="font-medium text-text-primary">{job.labName}</span>
                      <LabWhatsAppMenu
                        job={job}
                        patientPhone={patient.phone}
                        clinicName={clinicProfile.clinicName}
                        compact
                      />
                    </div>
                  </div>

                  <div className="flex gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePrintOrder(job)}
                      className="p-1.5 text-zinc-400 hover:text-indigo-600 transition-colors rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      title="Imprimir Ordem de Serviço"
                    >
                      <Printer size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenModal(job)}
                      className="p-1.5 text-zinc-400 hover:text-indigo-600 transition-colors rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      title="Editar"
                    >
                      <Edit2 size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setJobToDelete(job)}
                      className="p-1.5 text-zinc-400 hover:text-red-600 transition-colors rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      title="Excluir"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {/* Ficha técnica resumida */}
                {(job.teeth || job.material || job.shade || job.deliveryMethod === 'digital' || job.trialStage) && (
                  <div className="flex flex-wrap gap-1">
                    {job.deliveryMethod === 'digital' && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-cyan-50 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300">
                        <ScanLine size={10} /> STL
                      </span>
                    )}
                    {job.teeth && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-text-primary">
                        Dente {job.teeth}
                      </span>
                    )}
                    {job.material && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-zinc-100 dark:bg-zinc-800 text-text-secondary">
                        {job.material}
                      </span>
                    )}
                    {job.shade && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                        Cor {job.shade}
                      </span>
                    )}
                    {job.trialStage && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300">
                        {job.trialStage}
                      </span>
                    )}
                  </div>
                )}

                {conflict && (conflict.level === 'conflict' || conflict.level === 'warning') && (
                  <div
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border ${
                      conflict.level === 'conflict'
                        ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                        : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                    }`}
                  >
                    <CalendarClock size={13} className="shrink-0" />
                    <span>{conflict.message}</span>
                  </div>
                )}

                {job.notes && (
                  <p className="text-xs text-text-secondary bg-zinc-50 dark:bg-zinc-900/50 rounded-xl p-2.5 line-clamp-2 border border-zinc-100 dark:border-zinc-800">
                    {job.notes}
                  </p>
                )}

                <div className="mt-auto space-y-3">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-zinc-50 dark:bg-zinc-900/50 p-2.5 rounded-xl border border-zinc-100 dark:border-zinc-800">
                      <span className="block text-[10px] uppercase font-bold text-text-secondary mb-0.5">
                        Envio
                      </span>
                      <span className="font-semibold font-mono tabular-nums text-text-primary">
                        {formatLabDateBR(job.sendDate)}
                      </span>
                    </div>
                    <div className="bg-zinc-50 dark:bg-zinc-900/50 p-2.5 rounded-xl border border-zinc-100 dark:border-zinc-800">
                      <span className="block text-[10px] uppercase font-bold text-text-secondary mb-0.5">
                        Retorno
                      </span>
                      <span className="font-semibold font-mono tabular-nums text-text-primary">
                        {formatLabDateBR(job.expectedDate)}
                      </span>
                    </div>
                  </div>

                  {cost > 0 && (
                    <div className="flex items-center justify-between text-xs px-2.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-100 dark:border-zinc-800">
                      <div>
                        <span className="text-text-secondary">Custo: </span>
                        <strong className="text-text-primary">{formatCurrencyBRL(cost)}</strong>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleTogglePaymentStatus(job)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isPaid
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                              : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                          }`}
                        >
                          {isPaid ? 'Pago' : 'Pendente'}
                        </button>
                        {job.financeId ? (
                          <span
                            className="inline-flex items-center gap-0.5 text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold"
                            title="Despesa lançada no Financeiro"
                          >
                            <CheckCircle2 size={11} />
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={launchingFinanceId === job.id}
                            onClick={() => handleLaunchFinance(job)}
                            className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
                          >
                            + Lançar
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {nextStatus && (
                    <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleAdvanceStatus(job)}
                        className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl transition-colors active:scale-[0.98] ${getAdvanceStatusColor(
                          nextStatus
                        )}`}
                      >
                        <ArrowRightCircle size={14} />
                        Avançar para {nextStatus}
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })
        )}
      </div>

      <LabJobModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingJob(null);
        }}
        editingJob={editingJob}
        fixedPatient={patient}
        labPartners={labPartners}
      />

      <ConfirmModal
        isOpen={Boolean(jobToDelete)}
        onCancel={() => setJobToDelete(null)}
        onConfirm={handleConfirmDelete}
        title="Excluir Trabalho"
        message="Tem certeza que deseja mover este trabalho laboratorial para a lixeira?"
        confirmLabel="Excluir"
        variant="danger"
      />
    </div>
  );
};
