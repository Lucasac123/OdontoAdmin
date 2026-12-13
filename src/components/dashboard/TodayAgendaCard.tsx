import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale/pt-BR';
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
    <div className="lg:col-span-2 premium-card overflow-hidden flex flex-col">
      <div className="p-5 border-b border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-text-primary tracking-tight">
            Agenda clínica
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            {scope === 'today'
              ? 'Atendimentos programados para hoje'
              : scope === 'tomorrow'
                ? 'Atendimentos programados para amanhã'
                : 'Próximos 7 dias de atendimento'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center bg-surface-raised p-0.5 rounded-lg border border-border-subtle">
            {SCOPE_LABELS.map((tab) => {
              const active = scope === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScope(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? 'bg-surface text-text-primary shadow-xs'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-accent' : 'text-text-muted'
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
            className="text-xs font-medium text-accent hover:underline flex items-center gap-1 px-2 py-1 cursor-pointer"
          >
            <span>Agenda completa</span>
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className="divide-y divide-border-subtle max-h-[460px] overflow-y-auto flex-1">
        {visibleAppointments.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-11 h-11 bg-surface-raised border border-border-subtle rounded-xl flex items-center justify-center mx-auto mb-3">
              <Calendar className="w-5 h-5 text-text-muted" strokeWidth={1.5} />
            </div>
            <p className="text-sm text-text-secondary">
              Nenhuma consulta encontrada para este período
            </p>
            <button
              type="button"
              onClick={onOpenAgenda}
              className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium hover:bg-accent-hover transition-colors cursor-pointer"
            >
              Abrir agenda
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
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors relative ${
                    isNext
                      ? 'bg-surface-raised/60 border-l-[3px] border-l-accent'
                      : 'hover:bg-surface-raised/40'
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <div
                      className={`px-2.5 py-1.5 rounded-lg flex flex-col items-center justify-center shrink-0 min-w-[58px] border ${
                        isNext
                          ? 'bg-accent text-white border-accent'
                          : 'bg-surface-raised text-text-primary border-border-subtle'
                      }`}
                    >
                      <span className="font-mono text-xs font-medium leading-none tabular-nums">
                        {apptDate ? format(apptDate, 'HH:mm') : '--:--'}
                      </span>
                      {scope === 'week' && apptDate && (
                        <span className="font-mono text-[10px] opacity-80 mt-1 tabular-nums">
                          {format(apptDate, 'dd/MM', { locale: ptBR })}
                        </span>
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenPatient(app.patientId)}
                          className="text-sm font-medium text-text-primary hover:text-accent transition-colors text-left truncate cursor-pointer"
                        >
                          {app.patientName ||
                            patient?.name ||
                            'Paciente não identificado'}
                        </button>

                        {isNext && (
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-accent/10 text-accent">
                            Próxima
                          </span>
                        )}

                        {hasAllergy && (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-red-500/10 text-red-600 dark:text-red-400"
                            title={`Alergia: ${patient?.allergies}`}
                          >
                            <AlertTriangle className="w-3 h-3" strokeWidth={1.5} />
                            Alergia
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1 text-xs text-text-muted">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
                          {app.duration || 30} min
                        </span>

                        {dentist?.name && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1">
                              <UserCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                              {dentist.name}
                            </span>
                          </>
                        )}

                        <span>·</span>
                        <span className="truncate max-w-[260px]">
                          {app.notes?.trim() || 'Consulta odontológica'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium ${
                        app.status === 'completed'
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          : app.status === 'cancelled'
                            ? 'bg-red-500/10 text-red-700 dark:text-red-400'
                            : 'bg-surface-raised text-text-secondary border border-border-subtle'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          app.status === 'completed'
                            ? 'bg-emerald-500'
                            : app.status === 'cancelled'
                              ? 'bg-red-500'
                              : 'bg-amber-500'
                        }`}
                      />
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
                            className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                            title="Confirmar consulta via WhatsApp"
                            aria-label="Confirmar consulta via WhatsApp"
                          >
                            <MessageCircle className="w-4 h-4" strokeWidth={1.5} />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => onUpdateStatus(app, 'completed')}
                          className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                          title="Marcar como concluída"
                          aria-label="Marcar consulta como concluída"
                        >
                          <CheckCircle className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => onUpdateStatus(app, 'cancelled')}
                          className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                          title="Cancelar consulta"
                          aria-label="Cancelar consulta"
                        >
                          <XCircle className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => onUpdateStatus(app, 'scheduled')}
                        className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-raised transition-colors disabled:opacity-40 cursor-pointer"
                        title="Reabrir como agendada"
                        aria-label="Reabrir consulta como agendada"
                      >
                        <RotateCcw className="w-4 h-4" strokeWidth={1.5} />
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
