import { addDoc, collection } from 'firebase/firestore';
import { db } from '../firebase';
import { Appointment, Finance, LabJob, LabJobStatus, LabJobStatusEvent } from '../types';

export const LAB_STATUS_ORDER: LabJobStatus[] = [
  'Planejado',
  'Em Confecção',
  'Em Prova',
  'Recebido',
  'Instalado',
];

export const PROSTHESIS_CATEGORIES = [
  'Coroa',
  'Faceta / Lente',
  'Onlay / Inlay / Overlay',
  'Prótese Total (PT)',
  'PPR',
  'Protocolo sobre Implante',
  'Prótese Fixa / Ponte',
  'Provisório',
  'Placa Miorrelaxante',
  'Núcleo / Pino',
  'Contenção / Alinhador',
  'Enceramento Diagnóstico',
  'Reparo / Reembasamento',
  'Outro',
];

export const PROSTHESIS_MATERIALS = [
  'Zircônia',
  'Dissilicato (E-max)',
  'Cerâmica Feldspática',
  'Metalocerâmica',
  'Resina Impressa 3D',
  'Resina Acrílica',
  'PMMA',
  'Cerômero',
  'Titânio / Co-Cr',
  'Acetato / Placa Rígida',
  'Outro',
];

export const VITA_SHADES = [
  'BL1', 'BL2', 'BL3', 'BL4',
  'A1', 'A2', 'A3', 'A3.5', 'A4',
  'B1', 'B2', 'B3', 'B4',
  'C1', 'C2', 'C3', 'C4',
  'D2', 'D3', 'D4',
];

export const TRIAL_STAGES = [
  'Prova de Infraestrutura / Coping',
  'Prova de Cera / Dentes',
  'Prova Estética / Biscuit',
  'Ajuste / Retrabalho',
  'Glaze / Acabamento Final',
];

// ---------------------------------------------------------------------------
// Date Helpers (local timezone safe — avoids -1 day shift in UTC-3)
// ---------------------------------------------------------------------------

export function dateToLocalYMD(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayYMD(): string {
  return dateToLocalYMD(new Date());
}

/**
 * Extracts YYYY-MM-DD prefix from either "YYYY-MM-DD" or legacy ISO strings
 * like "2026-12-01T00:00:00.000Z", preserving the intended calendar date.
 */
export function toDateInputValue(value?: string | null): string {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  const ymdMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (ymdMatch) return ymdMatch[1];

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  return dateToLocalYMD(parsed);
}

export function parseLabDateLocal(value?: string | null): Date | null {
  const ymd = toDateInputValue(value);
  if (!ymd) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatLabDateBR(value?: string | null, fallback = '—'): string {
  const d = parseLabDateLocal(value);
  if (!d) return fallback;
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function addDaysToYMD(ymd: string, days: number): string {
  const base = parseLabDateLocal(ymd) ?? new Date();
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return dateToLocalYMD(next);
}

// ---------------------------------------------------------------------------
// SLA / Deadline Helpers
// ---------------------------------------------------------------------------

export interface LabDeadlineInfo {
  state: 'done' | 'overdue' | 'today' | 'soon' | 'ok' | 'none';
  diffDays: number;
  label: string | null;
}

export function getLabDeadlineInfo(job: Pick<LabJob, 'status' | 'expectedDate'>): LabDeadlineInfo {
  if (job.status === 'Recebido' || job.status === 'Instalado') {
    return { state: 'done', diffDays: 0, label: null };
  }

  const expected = parseLabDateLocal(job.expectedDate);
  if (!expected) {
    return { state: 'none', diffDays: 0, label: null };
  }

  const now = new Date();
  const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = expected.getTime() - todayLocal.getTime();
  const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    const abs = Math.abs(diffDays);
    return {
      state: 'overdue',
      diffDays,
      label: `Atrasado há ${abs} ${abs === 1 ? 'dia' : 'dias'}`,
    };
  }
  if (diffDays === 0) {
    return { state: 'today', diffDays: 0, label: 'Entrega hoje' };
  }
  if (diffDays <= 3) {
    return {
      state: 'soon',
      diffDays,
      label: `Em ${diffDays} ${diffDays === 1 ? 'dia' : 'dias'}`,
    };
  }

  return { state: 'ok', diffDays, label: null };
}

// ---------------------------------------------------------------------------
// Appointment Conflict Cross-Check
// ---------------------------------------------------------------------------

export interface LabAppointmentConflict {
  level: 'conflict' | 'warning' | 'ok';
  appointment: Appointment;
  dateFormatted: string;
  message: string;
}

export function getNextPatientAppointment(
  patientId: string,
  appointments: Appointment[]
): Appointment | null {
  if (!patientId || !appointments.length) return null;
  const todayYMD = getTodayYMD();

  const upcoming = appointments
    .filter((appt) => {
      if (appt.patientId !== patientId || appt.status !== 'scheduled') return false;
      const d = new Date(appt.date);
      if (Number.isNaN(d.getTime())) return false;
      return dateToLocalYMD(d) >= todayYMD;
    })
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  return upcoming[0] ?? null;
}

export function getAppointmentConflict(
  job: Pick<LabJob, 'status' | 'expectedDate'>,
  nextAppt: Appointment | null
): LabAppointmentConflict | null {
  if (!nextAppt) return null;
  if (job.status === 'Recebido' || job.status === 'Instalado') return null;

  const expectedYMD = toDateInputValue(job.expectedDate);
  const apptDate = new Date(nextAppt.date);
  if (!expectedYMD || Number.isNaN(apptDate.getTime())) return null;

  const apptYMD = dateToLocalYMD(apptDate);
  const dateFormatted = apptDate.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
  });

  if (apptYMD < expectedYMD) {
    return {
      level: 'conflict',
      appointment: nextAppt,
      dateFormatted,
      message: `Consulta em ${dateFormatted} antes da previsão de entrega`,
    };
  }

  if (apptYMD === expectedYMD) {
    return {
      level: 'warning',
      appointment: nextAppt,
      dateFormatted,
      message: `Consulta no mesmo dia da entrega (${dateFormatted})`,
    };
  }

  return {
    level: 'ok',
    appointment: nextAppt,
    dateFormatted,
    message: `Consulta agendada para ${dateFormatted}`,
  };
}

// ---------------------------------------------------------------------------
// Status Helpers & Dark-mode Safe Styling
// ---------------------------------------------------------------------------

export function getNextStatusLabel(status: LabJobStatus): LabJobStatus | null {
  const idx = LAB_STATUS_ORDER.indexOf(status);
  if (idx >= 0 && idx < LAB_STATUS_ORDER.length - 1) {
    return LAB_STATUS_ORDER[idx + 1];
  }
  return null;
}

export function getStatusBadgeClass(status: string): string {
  switch (status) {
    case 'Planejado':
      return 'bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30';
    case 'Em Confecção':
      return 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30';
    case 'Em Prova':
      return 'bg-orange-50 text-orange-700 border border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30';
    case 'Recebido':
      return 'bg-purple-50 text-purple-700 border border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30';
    case 'Instalado':
      return 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
    default:
      return 'bg-zinc-100 text-zinc-700 border border-zinc-200 dark:bg-zinc-500/15 dark:text-zinc-300 dark:border-zinc-500/30';
  }
}

export function getStatusCardAccentClass(status: string): string {
  switch (status) {
    case 'Planejado':
      return 'border-blue-200/80 dark:border-blue-500/25';
    case 'Em Confecção':
      return 'border-amber-200/80 dark:border-amber-500/25';
    case 'Em Prova':
      return 'border-orange-200/80 dark:border-orange-500/25';
    case 'Recebido':
      return 'border-purple-200/80 dark:border-purple-500/25';
    case 'Instalado':
      return 'border-emerald-200/80 dark:border-emerald-500/25';
    default:
      return 'border-zinc-200 dark:border-zinc-800';
  }
}

export function getAdvanceStatusColor(nextStatus: LabJobStatus | string | null): string {
  switch (nextStatus) {
    case 'Em Confecção':
      return 'text-amber-700 bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25';
    case 'Em Prova':
      return 'text-orange-700 bg-orange-50 hover:bg-orange-100 dark:bg-orange-500/15 dark:text-orange-300 dark:hover:bg-orange-500/25';
    case 'Recebido':
      return 'text-purple-700 bg-purple-50 hover:bg-purple-100 dark:bg-purple-500/15 dark:text-purple-300 dark:hover:bg-purple-500/25';
    case 'Instalado':
      return 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25';
    default:
      return 'text-zinc-700 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-500/15 dark:text-zinc-300';
  }
}

export function getKanbanColumnStyle(status: LabJobStatus): {
  headerBg: string;
  dotColor: string;
  countBadge: string;
} {
  switch (status) {
    case 'Planejado':
      return {
        headerBg: 'bg-blue-50/70 dark:bg-blue-500/10 border-blue-200/70 dark:border-blue-500/20',
        dotColor: 'bg-blue-500',
        countBadge: 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300',
      };
    case 'Em Confecção':
      return {
        headerBg: 'bg-amber-50/70 dark:bg-amber-500/10 border-amber-200/70 dark:border-amber-500/20',
        dotColor: 'bg-amber-500',
        countBadge: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
      };
    case 'Em Prova':
      return {
        headerBg: 'bg-orange-50/70 dark:bg-orange-500/10 border-orange-200/70 dark:border-orange-500/20',
        dotColor: 'bg-orange-500',
        countBadge: 'bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300',
      };
    case 'Recebido':
      return {
        headerBg: 'bg-purple-50/70 dark:bg-purple-500/10 border-purple-200/70 dark:border-purple-500/20',
        dotColor: 'bg-purple-500',
        countBadge: 'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300',
      };
    case 'Instalado':
      return {
        headerBg: 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200/70 dark:border-emerald-500/20',
        dotColor: 'bg-emerald-500',
        countBadge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
      };
  }
}

// ---------------------------------------------------------------------------
// WhatsApp Helpers
// ---------------------------------------------------------------------------

export function openWhatsAppWithMessage(phone: string, message?: string): void {
  const cleaned = phone.replace(/\D/g, '');
  if (!cleaned) return;
  const number = cleaned.length <= 11 && !cleaned.startsWith('55') ? `55${cleaned}` : cleaned;
  const url = message
    ? `https://wa.me/${number}?text=${encodeURIComponent(message)}`
    : `https://wa.me/${number}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function buildLabNewOrderMessage(job: LabJob, clinicName?: string): string {
  const lines: string[] = [
    `Olá${job.labName ? `, equipe ${job.labName}` : ''}! Segue pedido laboratorial${clinicName ? ` (${clinicName})` : ''}:`,
    '',
    `*Paciente:* ${job.patientName}`,
    `*Trabalho:* ${job.prosthesisType}`,
  ];

  if (job.category) lines.push(`*Categoria:* ${job.category}`);
  if (job.teeth) lines.push(`*Dente(s) / Região:* ${job.teeth}`);
  if (job.material) lines.push(`*Material:* ${job.material}`);
  if (job.shade) {
    lines.push(`*Cor:* ${job.shade}${job.substrateShade ? ` (Substrato: ${job.substrateShade})` : ''}`);
  }
  if (job.deliveryMethod) {
    lines.push(`*Envio:* ${job.deliveryMethod === 'digital' ? 'Escaneamento Digital (STL)' : 'Moldagem Física'}`);
  }
  if (job.trialStage) lines.push(`*Etapa:* ${job.trialStage}`);
  if (job.sendDate) lines.push(`*Data de envio:* ${formatLabDateBR(job.sendDate)}`);
  if (job.expectedDate) lines.push(`*Previsão de retorno:* ${formatLabDateBR(job.expectedDate)}`);
  if (job.notes) lines.push(`*Observações:* ${job.notes}`);

  return lines.join('\n');
}

export function buildLabFollowUpMessage(job: LabJob): string {
  const prazo = job.expectedDate ? ` com previsão para ${formatLabDateBR(job.expectedDate)}` : '';
  return `Olá! Gostaria de confirmar o andamento do trabalho de *${job.prosthesisType}* do(a) paciente *${job.patientName}*${prazo}. Status atual: ${job.status}. Obrigado!`;
}

export function buildPatientReadyMessage(job: LabJob, clinicName?: string): string {
  const firstName = (job.patientName || '').trim().split(' ')[0] || 'Paciente';
  const clinicLabel = clinicName ? ` na ${clinicName}` : '';
  return `Olá, ${firstName}! Seu trabalho protético (${job.prosthesisType}) acabou de chegar do laboratório${clinicLabel}. Podemos confirmar ou agendar sua consulta para prova/instalação?`;
}

// ---------------------------------------------------------------------------
// Status Transition & Financial Integration
// ---------------------------------------------------------------------------

export function buildStatusAdvanceUpdate(
  job: LabJob,
  nextStatus: LabJobStatus,
  note?: string
): Record<string, any> {
  const todayYMD = getTodayYMD();
  const existingHistory: LabJobStatusEvent[] = Array.isArray(job.statusHistory)
    ? job.statusHistory
    : [
        {
          status: job.status,
          date: toDateInputValue(job.sendDate) || todayYMD,
        },
      ];

  const nextEvent: LabJobStatusEvent = {
    status: nextStatus,
    date: new Date().toISOString(),
    ...(note ? { note } : {}),
  };

  const payload: Record<string, any> = {
    status: nextStatus,
    updatedAt: new Date().toISOString(),
    statusHistory: [...existingHistory, nextEvent],
  };

  if (nextStatus === 'Recebido' && !job.receivedDate) {
    payload.receivedDate = todayYMD;
  }
  if (nextStatus === 'Instalado' && !job.installedDate) {
    payload.installedDate = todayYMD;
  }

  return payload;
}

export async function createLabExpenseInFinances(
  job: Pick<LabJob, 'patientId' | 'patientName' | 'prosthesisType' | 'labName' | 'cost' | 'sendDate' | 'paymentMethod' | 'paymentStatus' | 'paidAt'>,
  dentistId: string,
  opts?: {
    paymentMethod?: Finance['paymentMethod'];
    paidAt?: string;
    paymentStatus?: 'pago' | 'pendente';
  }
): Promise<string> {
  const amount = typeof job.cost === 'number' && Number.isFinite(job.cost) ? job.cost : Number(job.cost) || 0;
  const dateYMD =
    toDateInputValue(opts?.paidAt || job.paidAt) ||
    toDateInputValue(job.sendDate) ||
    getTodayYMD();

  const paymentStatus = opts?.paymentStatus ?? job.paymentStatus ?? 'pago';
  const paymentMethod = opts?.paymentMethod ?? job.paymentMethod ?? 'pix';

  const docData: Record<string, any> = {
    dentistId,
    description: `Lab (${job.labName}): ${job.prosthesisType} - ${job.patientName}`,
    amount,
    type: 'expense',
    category: 'Laboratório / Prótese',
    date: dateYMD,
    dueDate: dateYMD,
    paidAt: paymentStatus === 'pago' ? dateYMD : null,
    paymentMethod,
    paymentStatus,
    createdAt: new Date().toISOString(),
  };

  if (job.patientId) {
    docData.patientId = job.patientId;
  }

  const ref = await addDoc(collection(db, 'finances'), docData);
  return ref.id;
}
