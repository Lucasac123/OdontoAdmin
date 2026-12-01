import React from 'react';
import { motion } from 'motion/react';
import {
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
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
  color: string;
}[] = [
  { status: 'Controlado', color: '#10b981' },
  { status: 'Em Tratamento', color: '#f59e0b' },
  { status: 'Inativo', color: '#ef4444' },
];

export const PatientDistributionCard: React.FC<PatientDistributionCardProps> = ({
  patients,
}) => {
  const chartData = STATUS_ITEMS.map((item) => ({
    name: item.status,
    value: patients.filter((p) => p.status === item.status).length,
    color: item.color,
  })).filter((d) => d.value > 0);

  const totalCount = chartData.reduce((acc, item) => acc + item.value, 0);

  return (
    <div className="premium-card p-6 sm:p-8 !translate-y-0 hover:!shadow-premium flex flex-col">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="font-display text-lg font-bold text-text-primary">
            Distribuição de Pacientes
          </h2>
          <p className="text-xs text-text-secondary mt-1">
            Visão geral do status da sua base ({totalCount})
          </p>
        </div>
      </div>

      <div className="h-64 w-full min-h-[256px]">
        {chartData.length > 0 ? (
          <>
            <div className="hidden md:block h-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <PieChart
                  role="img"
                  aria-label="Gráfico de distribuição de pacientes por status"
                >
                  <Pie
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="48%"
                    innerRadius={56}
                    outerRadius={78}
                    paddingAngle={5}
                    stroke="none"
                  >
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--surface)',
                      borderRadius: '14px',
                      border: '1px solid var(--border-subtle)',
                      boxShadow: '0 10px 20px -5px rgb(0 0 0 / 0.15)',
                      color: 'var(--text-primary)',
                    }}
                    itemStyle={{ color: 'var(--text-primary)' }}
                  />
                  <Legend verticalAlign="bottom" height={36} />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="md:hidden h-full flex flex-col justify-center space-y-4">
              {chartData.map((entry) => {
                const percentage =
                  totalCount > 0 ? (entry.value / totalCount) * 100 : 0;
                return (
                  <div key={entry.name} className="space-y-1">
                    <div className="flex justify-between text-xs font-bold text-text-primary">
                      <span>{entry.name}</span>
                      <span>{entry.value}</span>
                    </div>
                    <div className="w-full bg-zinc-100 dark:bg-zinc-800 rounded-full h-2">
                      <div
                        className="h-2 rounded-full"
                        style={{
                          width: `${percentage}%`,
                          backgroundColor: entry.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="flex items-center justify-center h-full text-sm text-text-secondary">
            Nenhum paciente cadastrado ainda
          </div>
        )}
      </div>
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
    <div className="premium-card p-6 !translate-y-0 hover:!shadow-premium">
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-2">
          <Gift className="w-4 h-4 text-pink-500" />
          <h2 className="font-display text-xl font-bold text-text-primary tracking-tight">
            Aniversariantes
          </h2>
        </div>
        <span className="text-[10px] font-black text-accent bg-accent/10 px-2.5 py-1 rounded-lg uppercase tracking-widest">
          7 Dias
        </span>
      </div>

      <div className="space-y-2 max-h-52 overflow-y-auto pr-1 hide-scrollbar">
        {birthdays.length === 0 ? (
          <p className="text-xs text-text-secondary text-center py-4 italic">
            Nenhum aniversário nos próximos 7 dias.
          </p>
        ) : (
          birthdays.map(({ patient, day, month, isToday }) => {
            const hasPhone = Boolean(normalizeWhatsAppPhone(patient.phone));
            return (
              <div
                key={patient.id}
                onClick={() => onOpenPatient(patient.id)}
                className={`p-3 rounded-2xl flex items-center justify-between gap-2 border transition-colors cursor-pointer ${
                  isToday
                    ? 'bg-pink-500/10 border-pink-500/30 hover:border-pink-500/60'
                    : 'bg-zinc-50 dark:bg-zinc-800/50 border-zinc-100 dark:border-zinc-700 hover:border-indigo-300'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      isToday
                        ? 'bg-pink-500 text-white'
                        : 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400'
                    }`}
                  >
                    {patient.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-text-primary truncate">
                      {patient.name}
                    </p>
                    <p className="text-[10px] font-semibold text-text-secondary">
                      {String(day).padStart(2, '0')}/
                      {String(month).padStart(2, '0')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isToday && (
                    <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-pink-500 text-white">
                      Hoje!
                    </span>
                  )}
                  {hasPhone && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSendBirthdayWhatsApp(patient);
                      }}
                      className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 transition-colors cursor-pointer"
                      title="Enviar parabéns via WhatsApp"
                      aria-label={`Enviar parabéns via WhatsApp para ${patient.name}`}
                    >
                      <MessageCircle className="w-4 h-4" />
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
    <div className="premium-card p-6 sm:p-8 !translate-y-0 hover:!shadow-premium flex flex-col">
      <div className="flex items-start sm:items-center justify-between gap-3 mb-6">
        <div>
          <h2 className="font-display text-lg font-bold text-text-primary">
            Retornos Preventivos
          </h2>
          <p className="text-xs text-text-secondary mt-1">
            Pacientes ativos sem retorno há mais de 6 meses e sem nova consulta
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 text-xs font-bold px-3 py-1.5 rounded-xl uppercase tracking-wider">
            {totalPending} Pendentes
          </span>
        </div>
      </div>

      <div className="space-y-3 max-h-72 overflow-y-auto pr-1 hide-scrollbar flex-1">
        {preventiveReturns.length === 0 ? (
          <div className="text-center py-12">
            <CheckCircle className="w-12 h-12 text-emerald-500/20 mx-auto mb-3" />
            <p className="text-sm text-text-secondary font-medium">
              Tudo em dia! Nenhum retorno preventivo pendente.
            </p>
          </div>
        ) : (
          preventiveReturns.map(({ patient, referenceDate, monthsSince }) => {
            const hasPhone = Boolean(normalizeWhatsAppPhone(patient.phone));
            return (
              <motion.div
                whileHover={{ x: 3 }}
                key={patient.id}
                onClick={() => onOpenPatient(patient.id)}
                className="p-4 bg-zinc-50 dark:bg-zinc-800/50 rounded-2xl flex items-center justify-between gap-3 border border-zinc-100 dark:border-zinc-700 hover:border-indigo-500/50 transition-all cursor-pointer group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white dark:bg-zinc-900 flex items-center justify-center text-zinc-400 group-hover:text-indigo-500 transition-colors shadow-sm shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-text-primary group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors truncate">
                      {patient.name}
                    </p>
                    <p className="text-[10px] text-text-secondary flex items-center gap-1 mt-0.5 uppercase font-semibold tracking-wider">
                      <Calendar className="w-3 h-3" /> Último contato:{' '}
                      {referenceDate.toLocaleDateString('pt-BR')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10 px-2 py-1 rounded-lg uppercase tracking-wider">
                    {monthsSince} {monthsSince === 1 ? 'Mês' : 'Meses'}
                  </span>
                  {hasPhone && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSendPreventiveWhatsApp(patient);
                      }}
                      className="p-2 rounded-xl text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 transition-colors cursor-pointer"
                      title="Convidar para retorno via WhatsApp"
                      aria-label={`Convidar ${patient.name} para retorno via WhatsApp`}
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })
        )}
      </div>

      {totalPending > 0 && (
        <div className="mt-4 pt-3 border-t border-border-subtle flex justify-end">
          <button
            type="button"
            onClick={onOpenMarketing}
            className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Gerenciar campanhas no Marketing</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
