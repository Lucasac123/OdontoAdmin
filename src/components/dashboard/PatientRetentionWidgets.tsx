import React from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle,
  Gift,
  MessageCircle,
  Users,
} from 'lucide-react';
import { Patient } from '../../types';
import {
  BirthdayEntry,
  PreventiveReturnEntry,
} from '../../utils/dashboardMetrics';
import { normalizeWhatsAppPhone } from '../../data/marketingTemplates';

interface PatientDistributionCardProps {
  patients: Patient[];
}

const STATUS_ITEMS: {
  status: NonNullable<Patient['status']>;
  barClass: string;
  dotClass: string;
}[] = [
  { status: 'Controlado', barClass: 'bg-emerald-500', dotClass: 'bg-emerald-500' },
  { status: 'Em Tratamento', barClass: 'bg-accent', dotClass: 'bg-accent' },
  { status: 'Inativo', barClass: 'bg-zinc-400 dark:bg-zinc-600', dotClass: 'bg-zinc-400 dark:bg-zinc-600' },
];

export const PatientDistributionCard: React.FC<PatientDistributionCardProps> = ({
  patients,
}) => {
  const rows = STATUS_ITEMS.map((item) => ({
    name: item.status,
    value: patients.filter((p) => p.status === item.status).length,
    barClass: item.barClass,
    dotClass: item.dotClass,
  }));

  const totalCount = rows.reduce((acc, item) => acc + item.value, 0);

  return (
    <div className="premium-card p-6 flex flex-col justify-between">
      <div className="flex items-start justify-between gap-2 mb-6">
        <div>
          <h2 className="font-display text-lg font-semibold text-text-primary tracking-tight">
            Base de pacientes
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            Distribuição por situação clínica
          </p>
        </div>
        <span className="font-mono text-xs font-medium text-accent bg-accent/10 border border-accent/20 px-2.5 py-0.5 rounded-md tabular-nums">
          {totalCount}
        </span>
      </div>

      {totalCount > 0 ? (
        <div className="space-y-5 flex-1 flex flex-col justify-center">
          {rows.map((entry) => {
            const percentage =
              totalCount > 0 ? Math.round((entry.value / totalCount) * 100) : 0;
            return (
              <div key={entry.name} className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-2 font-medium text-text-primary">
                    <span className={`w-2 h-2 rounded-full ${entry.dotClass}`} />
                    {entry.name}
                  </span>
                  <span className="font-mono text-xs text-text-secondary tabular-nums">
                    {entry.value} <span className="text-text-muted">({percentage}%)</span>
                  </span>
                </div>
                <div className="w-full bg-surface-raised rounded-full h-1.5 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${entry.barClass}`}
                    style={{ width: `${percentage}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex items-center justify-center flex-1 py-12 text-xs text-text-muted">
          Nenhum paciente cadastrado
        </div>
      )}
    </div>
  );
};

interface BirthdaysCardProps {
  birthdays: BirthdayEntry[];
  onOpenPatient: (patientId: string) => void;
  onSendBirthdayWhatsApp: (patient: Patient) => void;
}

export const BirthdaysCard: React.FC<BirthdaysCardProps> = ({
  birthdays,
  onOpenPatient,
  onSendBirthdayWhatsApp,
}) => {
  return (
    <div className="premium-card p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Gift className="w-4 h-4 text-accent" strokeWidth={1.5} />
          <h2 className="font-display text-lg font-semibold text-text-primary tracking-tight">
            Aniversariantes
          </h2>
        </div>
        <span className="font-mono text-[11px] text-text-muted tabular-nums">
          Próximos 7 dias
        </span>
      </div>

      <div className="space-y-2 max-h-52 overflow-y-auto pr-1 hide-scrollbar">
        {birthdays.length === 0 ? (
          <p className="text-xs text-text-muted text-center py-5">
            Nenhum aniversário nos próximos 7 dias
          </p>
        ) : (
          birthdays.map(({ patient, day, month, isToday }) => {
            const hasPhone = Boolean(normalizeWhatsAppPhone(patient.phone));
            return (
              <div
                key={patient.id}
                onClick={() => onOpenPatient(patient.id)}
                className={`p-3 rounded-xl flex items-center justify-between gap-2 border transition-colors cursor-pointer ${
                  isToday
                    ? 'bg-surface-raised border-l-[3px] border-l-accent border-border-subtle'
                    : 'bg-surface-raised/50 border-border-subtle hover:bg-surface-raised'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium shrink-0 ${
                      isToday
                        ? 'bg-accent text-white'
                        : 'bg-amber-500/12 border border-amber-500/20 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {patient.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-text-primary truncate">
                      {patient.name}
                    </p>
                    <p className="font-mono text-[11px] text-text-muted tabular-nums">
                      {String(day).padStart(2, '0')}/
                      {String(month).padStart(2, '0')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isToday && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-accent/10 text-accent">
                      Hoje
                    </span>
                  )}
                  {hasPhone && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSendBirthdayWhatsApp(patient);
                      }}
                      className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                      title="Enviar parabéns via WhatsApp"
                      aria-label={`Enviar parabéns via WhatsApp para ${patient.name}`}
                    >
                      <MessageCircle className="w-4 h-4" strokeWidth={1.5} />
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
};

interface PreventiveReturnsCardProps {
  preventiveReturns: PreventiveReturnEntry[];
  totalPending: number;
  onOpenPatient: (patientId: string) => void;
  onOpenMarketing: () => void;
  onSendPreventiveWhatsApp: (patient: Patient) => void;
}

export const PreventiveReturnsCard: React.FC<PreventiveReturnsCardProps> = ({
  preventiveReturns,
  totalPending,
  onOpenPatient,
  onOpenMarketing,
  onSendPreventiveWhatsApp,
}) => {
  return (
    <div className="premium-card p-6 flex flex-col">
      <div className="flex items-start sm:items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-text-primary tracking-tight">
            Retornos preventivos
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            Pacientes ativos sem retorno há mais de 6 meses e sem nova consulta
          </p>
        </div>

        <span className="font-mono text-xs font-medium text-amber-700 dark:text-amber-400 bg-amber-500/10 px-2.5 py-1 rounded-lg tabular-nums shrink-0">
          {totalPending} pendentes
        </span>
      </div>

      <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1 hide-scrollbar flex-1">
        {preventiveReturns.length === 0 ? (
          <div className="text-center py-10">
            <CheckCircle
              className="w-8 h-8 text-emerald-600/40 mx-auto mb-2.5"
              strokeWidth={1.5}
            />
            <p className="text-sm text-text-secondary">
              Nenhum retorno preventivo pendente
            </p>
          </div>
        ) : (
          preventiveReturns.map(({ patient, referenceDate, monthsSince }) => {
            const hasPhone = Boolean(normalizeWhatsAppPhone(patient.phone));
            return (
              <div
                key={patient.id}
                onClick={() => onOpenPatient(patient.id)}
                className="p-3.5 bg-surface-raised/50 hover:bg-surface-raised rounded-xl flex items-center justify-between gap-3 border border-border-subtle transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-surface border border-border-subtle flex items-center justify-center text-text-muted group-hover:text-accent transition-colors shrink-0">
                    <Users className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-text-primary group-hover:text-accent transition-colors truncate">
                      {patient.name}
                    </p>
                    <p className="text-xs text-text-muted flex items-center gap-1.5 mt-0.5 tabular-nums">
                      <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Último contato: {referenceDate.toLocaleDateString('pt-BR')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-xs text-amber-700 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded tabular-nums">
                    {monthsSince} {monthsSince === 1 ? 'mês' : 'meses'}
                  </span>
                  {hasPhone && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSendPreventiveWhatsApp(patient);
                      }}
                      className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                      title="Convidar para retorno via WhatsApp"
                      aria-label={`Convidar ${patient.name} para retorno via WhatsApp`}
                    >
                      <MessageCircle className="w-4 h-4" strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {totalPending > 0 && (
        <div className="mt-4 pt-3 border-t border-border-subtle flex justify-end">
          <button
            type="button"
            onClick={onOpenMarketing}
            className="text-xs font-medium text-accent hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Gerenciar campanhas no Marketing</span>
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}
    </div>
  );
};
