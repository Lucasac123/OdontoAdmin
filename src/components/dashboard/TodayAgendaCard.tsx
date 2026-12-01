import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle,
  Clock,
  MessageCircle,
  RotateCcw,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { Appointment, Dentist, Patient } from '../../types';
import {
  AgendaScope,
  findNextImmediateAppointment,
  getAppointmentsByScope,
  parseSafeDate,
} from '../../utils/dashboardMetrics';
import { normalizeWhatsAppPhone } from '../../data/marketingTemplates';

interface TodayAgendaCardProps {
  appointments: Appointment[];
  patientsMap: Map<string, Patient>;
  dentistsMap: Map<string, Dentist>;
  updatingId: string | null;
  onUpdateStatus: (app: Appointment, status: Appointment['status']) => void;
  onOpenPatient: (patientId: string) => void;
  onOpenAgenda: () => void;
  onSendConfirmationWhatsApp: (
    app: Appointment,
    patient: Patient,
    dentistName?: string
  ) => void;
}

const SCOPE_LABELS: { id: AgendaScope; label: string }[] = [
  { id: 'today', label: 'Hoje' },
  { id: 'tomorrow', label: 'Amanhã' },
  { id: 'week', label: '7 dias' },
];

export const TodayAgendaCard: React.FC<TodayAgendaCardProps> = ({
  appointments,
  patientsMap,
  dentistsMap,
  updatingId,
  onUpdateStatus,
  onOpenPatient,
  onOpenAgenda,
  onSendConfirmationWhatsApp,
}) => {
  const [scope, setScope] = useState<AgendaScope>('today');

  const counts = useMemo(
    () => ({
      today: getAppointmentsByScope(appointments, 'today').length,
      tomorrow: getAppointmentsByScope(appointments, 'tomorrow').length,
      week: getAppointmentsByScope(appointments, 'week').length,
    }),
    [appointments]
  );

  const visibleAppointments = useMemo(
    () => getAppointmentsByScope(appointments, scope),
    [appointments, scope]
  );

  const nextImmediate = useMemo(
    () =>
      scope === 'today'
        ? findNextImmediateAppointment(visibleAppointments)
        : null,
    [scope, visibleAppointments]
  );

  return (
    <div className="lg:col-span-2 premium-card overflow-hidden !translate-y-0 hover:!shadow-premium flex flex-col">
      <div className="p-6 border-b border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-zinc-50/50 dark:bg-zinc-800/20">
        <div>
          <h2 className="font-display text-xl font-bold text-text-primary tracking-tight">
            Agenda Clínica
          </h2>
          <p className="text-xs text-text-secondary font-medium tracking-wide mt-0.5">
            {scope === 'today'
              ? 'Atendimentos programados para hoje'
              : scope === 'tomorrow'
                ? 'Atendimentos programados para amanhã'
                : 'Próximos 7 dias de atendimento'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-zinc-100 dark:bg-zinc-900 p-1 rounded-xl border border-border-subtle">
            {SCOPE_LABELS.map((tab) => {
              const active = scope === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScope(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? 'bg-surface text-text-primary shadow-sm'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-md text-[10px] ${
                      active
                        ? 'bg-accent/15 text-accent'
                        : 'bg-zinc-200/70 dark:bg-zinc-800 text-text-secondary'
                    }`}
                  >
                    {counts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenAgenda}
            className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 px-2 py-1 cursor-pointer"
          >
            <span>Completa</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-[460px] overflow-y-auto flex-1">
        {visibleAppointments.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-14 h-14 bg-zinc-50 dark:bg-zinc-800 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <Calendar className="w-7 h-7 text-zinc-400" />
            </div>
            <p className="text-sm text-text-secondary font-medium">
              Nenhuma consulta encontrada para este período.
            </p>
            <button
              type="button"
              onClick={onOpenAgenda}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition-colors cursor-pointer"
            >
              Abrir Agenda
            </button>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {visibleAppointments.map((app) => {
              const apptDate = parseSafeDate(app.date);
              const patient = patientsMap.get(app.patientId);
              const dentist = app.responsibleDentistId
                ? dentistsMap.get(app.responsibleDentistId)
                : undefined;
              const isNext = nextImmediate?.id === app.id;
              const hasAllergy = Boolean(patient?.allergies?.trim());
              const hasValidPhone = Boolean(
                patient && normalizeWhatsAppPhone(patient.phone)
              );
              const isUpdating = updatingId === app.id;

              return (
                <motion.div
                  key={app.id}
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 12 }}
                  className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                    isNext
                      ? 'bg-indigo-50/40 dark:bg-indigo-500/5'
                      : 'hover:bg-zinc-50/80 dark:hover:bg-zinc-800/30'
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-4 min-w-0">
                    <div
                      className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center shrink-0 ${
                        isNext
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                      }`}
                    >
                      <span className="text-sm font-bold leading-none">
                        {apptDate ? format(apptDate, 'HH:mm') : '--:--'}
                      </span>
                      {scope === 'week' && apptDate && (
                        <span className="text-[10px] font-semibold opacity-80 mt-1">
                          {format(apptDate, 'dd/MM', { locale: ptBR })}
                        </span>
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenPatient(app.patientId)}
                          className="font-bold text-text-primary hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors text-left truncate cursor-pointer"
                        >
                          {app.patientName ||
                            patient?.name ||
                            'Paciente não identificado'}
                        </button>

                        {isNext && (
                          <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                            Próxima
                          </span>
                        )}

                        {hasAllergy && (
                          <span
                            className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-red-500/10 text-red-600 dark:text-red-400"
                            title={`Alergia: ${patient?.allergies}`}
                          >
                            <AlertTriangle className="w-3 h-3" />
                            Alergia
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
                        <span className="text-xs text-text-secondary flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {app.duration || 30} min
                        </span>

                        {dentist?.name && (
                          <>
                            <span className="w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                            <span className="text-xs text-text-secondary flex items-center gap-1">
                              <UserCheck className="w-3 h-3" /> {dentist.name}
                            </span>
                          </>
                        )}

                        <span className="w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                        <span className="text-xs text-text-secondary truncate max-w-[260px]">
                          {app.notes?.trim() || 'Consulta odontológica'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider ${
                        app.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400'
                          : app.status === 'cancelled'
                            ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400'
                            : 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400'
                      }`}
                    >
                      {app.status === 'completed'
                        ? 'Concluída'
                        : app.status === 'cancelled'
                          ? 'Cancelada'
                          : 'Agendada'}
                    </span>

                    {app.status === 'scheduled' ? (
                      <div className="flex items-center gap-1">
                        {hasValidPhone && patient && (
                          <button
                            type="button"
                            onClick={() =>
                              onSendConfirmationWhatsApp(
                                app,
                                patient,
                                dentist?.name
                              )
                            }
                            className="p-2 rounded-xl text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                            title="Confirmar consulta via WhatsApp"
                            aria-label="Confirmar consulta via WhatsApp"
                          >
                            <MessageCircle className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => onUpdateStatus(app, 'completed')}
                          className="p-2 rounded-xl text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                          title="Marcar como concluída"
                          aria-label="Marcar consulta como concluída"
                        >
                          <CheckCircle className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => onUpdateStatus(app, 'cancelled')}
                          className="p-2 rounded-xl text-red-500 hover:bg-red-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                          title="Cancelar consulta"
                          aria-label="Cancelar consulta"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => onUpdateStatus(app, 'scheduled')}
                        className="p-2 rounded-xl text-text-secondary hover:text-indigo-600 hover:bg-indigo-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                        title="Reabrir como agendada"
                        aria-label="Reabrir consulta como agendada"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
};
