/**
 * Motor ÚNICO de agenda (regras puras, sem Firebase).
 * Usado pela tela Agenda, pelo WhatsApp e pelo Atendente IA para a mesma
 * checagem de conflito e a mesma busca da próxima consulta do paciente.
 */
import type { Appointment } from '../types';

export interface AppointmentSlotRange {
  startMs: number;
  endMs: number;
}

export function getAppointmentRange(dateIso: string, durationMinutes = 45): AppointmentSlotRange {
  const startMs = new Date(dateIso).getTime();
  const safeDuration = Number.isFinite(durationMinutes) && durationMinutes > 0 ? durationMinutes : 45;
  return { startMs, endMs: startMs + safeDuration * 60_000 };
}

function overlaps(a: AppointmentSlotRange, b: AppointmentSlotRange): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

/** Conflito = outra consulta AGENDADA do mesmo dentista sobreposta no tempo. */
export function findAppointmentConflict(
  appointments: Appointment[],
  candidateDateIso: string,
  candidateDurationMinutes = 45,
  opts: { dentistId?: string; excludeAppointmentId?: string } = {}
): Appointment | null {
  const candidate = getAppointmentRange(candidateDateIso, candidateDurationMinutes);
  if (!Number.isFinite(candidate.startMs)) return null;
  return (
    appointments.find((a) => {
      if (a.status !== 'scheduled') return false;
      if (opts.excludeAppointmentId && a.id === opts.excludeAppointmentId) return false;
      if (opts.dentistId && a.responsibleDentistId && a.responsibleDentistId !== opts.dentistId) {
        // Sem responsável definido, cai para o dono da agenda.
        if (a.dentistId !== opts.dentistId) return false;
      }
      const other = getAppointmentRange(a.date, a.duration || 45);
      return Number.isFinite(other.startMs) && overlaps(candidate, other);
    }) || null
  );
}

export function hasAppointmentConflict(
  appointments: Appointment[],
  candidateDateIso: string,
  candidateDurationMinutes = 45,
  opts: { dentistId?: string; excludeAppointmentId?: string } = {}
): boolean {
  return findAppointmentConflict(appointments, candidateDateIso, candidateDurationMinutes, opts) !== null;
}

/**
 * Próxima consulta futura AGENDADA de um paciente.
 * Aceita match por patientId ou por predicate extra (ex.: telefone, no WhatsApp).
 */
export function findNextFutureAppointment(
  appointments: Appointment[],
  matcher: (a: Appointment) => boolean,
  now: Date = new Date()
): Appointment | null {
  const nowMs = now.getTime();
  return (
    appointments
      .filter((a) => {
        if (a.status !== 'scheduled') return false;
        const ms = new Date(a.date).getTime();
        return Number.isFinite(ms) && ms >= nowMs && matcher(a);
      })
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0] || null
  );
}
