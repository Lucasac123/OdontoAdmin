import React, { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale/pt-BR';
import {
  CalendarCheck,
  MessageCircle,
  Search,
  Trash2,
} from 'lucide-react';
import {
  MarketingContactLog,
  MarketingTemplateCategory,
} from '../../types';
import { MARKETING_TEMPLATE_CATEGORIES } from '../../data/marketingTemplates';
import {
  MarketingOriginFunnelRow,
  MarketingRoiMetrics,
} from '../../utils/marketingAnalytics';

interface MarketingHistoryTabProps {
  logs: MarketingContactLog[];
  metrics: MarketingRoiMetrics;
  funnelRows?: MarketingOriginFunnelRow[];
  onDeleteLog: (id: string) => Promise<void>;
}

export const MarketingHistoryTab: React.FC<MarketingHistoryTabProps> = ({
  logs,
  metrics,
  funnelRows = [],
  onDeleteLog,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<
    MarketingTemplateCategory | 'all'
  >('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const rankedCategories = useMemo(() => {
    return [...metrics.byCategory].sort(
      (a, b) => b.sends - a.sends || b.conversions - a.conversions
    );
  }, [metrics.byCategory]);

  const maxCategorySends = useMemo(() => {
    return Math.max(1, ...rankedCategories.map((c) => c.sends));
  }, [rankedCategories]);

  const filteredLogs = useMemo(() => {
    const sorted = [...logs].sort(
      (a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime()
    );

    return sorted.filter((log) => {
      if (categoryFilter !== 'all' && log.category !== categoryFilter) {
        return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchesName = log.patientName.toLowerCase().includes(q);
        const matchesPreview = log.messagePreview.toLowerCase().includes(q);
        const matchesTemplate = (log.templateName || '')
          .toLowerCase()
          .includes(q);
        return matchesName || matchesPreview || matchesTemplate;
      }
      return true;
    });
  }, [logs, searchTerm, categoryFilter]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteLog(id);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Single Typographic KPI Strip */}
      <section
        aria-label="Métricas de marketing nos últimos 30 dias"
        className="bg-surface border border-border-subtle rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border-subtle"
      >
        <div className="p-5">
          <p className="text-xs text-text-secondary">Contatos em 30 dias</p>
          <p className="text-2xl font-medium text-text-primary tabular-nums mt-2">
            {metrics.contactsLast30Days}
          </p>
          <p className="text-xs text-text-muted tabular-nums mt-1">
            {metrics.uniquePatientsContacted30Days}{' '}
            {metrics.uniquePatientsContacted30Days === 1
              ? 'paciente único'
              : 'pacientes únicos'}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs text-text-secondary">Agendamentos pós-contato</p>
          <p className="text-2xl font-medium text-text-primary tabular-nums mt-2">
            {metrics.appointmentsConverted}
          </p>
          <p className="text-xs text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
            Retorno de {metrics.conversionRatePercent}%
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs text-text-secondary">Orçamentos aprovados</p>
          <p className="text-2xl font-medium text-text-primary tabular-nums mt-2">
            {metrics.approvedDealsCount}
          </p>
          <p className="text-xs text-text-muted mt-1">
            Em até 30 dias após envio
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs text-text-secondary">Receita recuperada</p>
          <p className="text-2xl font-medium text-text-primary tabular-nums mt-2">
            R${' '}
            {metrics.recoveredRevenue.toLocaleString('pt-BR', {
              minimumFractionDigits: 2,
            })}
          </p>
          <p className="text-xs text-text-muted mt-1">
            Orçamentos aprovados
          </p>
        </div>
      </section>

      {/* Closed-Loop Attribution Funnel by Origin */}
      {funnelRows.length > 0 && (
        <section
          aria-label="Funil por canal de origem"
          className="bg-surface rounded-xl border border-border-subtle overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-text-primary">
              Funil completo por origem
            </h3>
            <span className="text-xs text-text-muted">Últimos 30 dias</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border-subtle text-text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Canal / Origem</th>
                  <th className="px-4 py-2.5 font-medium text-right">Disparos</th>
                  <th className="px-4 py-2.5 font-medium text-right">Conversas IA</th>
                  <th className="px-4 py-2.5 font-medium text-right">Agendamentos</th>
                  <th className="px-5 py-2.5 font-medium text-right">Receita atribuída</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {funnelRows.map((row) => (
                  <tr key={row.origin} className="hover:bg-bg/40 transition-colors">
                    <td className="px-5 py-3 font-medium text-text-primary">
                      {row.label}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-text-secondary">
                      {row.touches}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-text-secondary">
                      {row.conversations}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-text-primary font-medium">
                      {row.appointments}
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      R$ {row.revenue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Ranked Category Breakdown */}
      {rankedCategories.length > 0 && (
        <section
          aria-label="Desempenho por categoria"
          className="bg-surface p-5 rounded-xl border border-border-subtle space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-text-primary">
              Desempenho por categoria
            </h3>
            <span className="text-xs text-text-muted">Últimos 30 dias</span>
          </div>

          <div className="space-y-3">
            {rankedCategories.map((item, idx) => {
              const meta = MARKETING_TEMPLATE_CATEGORIES[item.category];
              const conversionPct =
                item.sends > 0
                  ? Math.round((item.conversions / item.sends) * 100)
                  : 0;
              const barWidthPct = Math.max(
                6,
                Math.round((item.sends / maxCategorySends) * 100)
              );

              return (
                <div key={item.category} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-4 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-text-primary truncate">
                        {meta?.label || item.category}
                      </span>
                      <span className="text-text-muted tabular-nums shrink-0">
                        {item.sends} {item.sends === 1 ? 'envio' : 'envios'} ·{' '}
                        {item.conversions}{' '}
                        {item.conversions === 1 ? 'retorno' : 'retornos'}
                      </span>
                    </div>
                    <span
                      className={`font-mono tabular-nums font-medium shrink-0 ${
                        idx === 0 ? 'text-accent' : 'text-text-secondary'
                      }`}
                    >
                      {conversionPct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-surface-raised overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-colors ${
                        idx === 0 ? 'bg-accent' : 'bg-text-muted/35'
                      }`}
                      style={{ width: `${barWidthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Clean Contact History List */}
      <section
        aria-label="Histórico de contatos"
        className="bg-surface rounded-xl border border-border-subtle overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-medium text-text-primary">
              Histórico de contatos
            </h3>
            <span className="font-mono text-xs tabular-nums text-text-muted">
              {filteredLogs.length}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative">
              <Search
                className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar paciente ou mensagem"
                className="h-9 pl-9 pr-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary placeholder:text-text-muted outline-none focus:border-accent w-full sm:w-60"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(
                  e.target.value as MarketingTemplateCategory | 'all'
                )
              }
              className="h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
            >
              <option value="all">Todas as categorias</option>
              {Object.entries(MARKETING_TEMPLATE_CATEGORIES).map(
                ([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.label}
                  </option>
                )
              )}
            </select>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <MessageCircle
              className="w-8 h-8 text-text-muted mx-auto mb-3"
              strokeWidth={1.5}
            />
            <p className="text-sm font-medium text-text-primary">
              Nenhum contato registrado ainda
            </p>
            <p className="text-xs text-text-secondary mt-1 max-w-md mx-auto">
              Contatos enviados pelo WhatsApp ou copiados na aba Campanhas aparecem aqui com o rastreamento de retorno
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border-subtle">
            {filteredLogs.map((log) => {
              const meta = MARKETING_TEMPLATE_CATEGORIES[log.category];
              const outcome = metrics.logOutcomes[log.id];
              const formattedDate = (() => {
                try {
                  return format(new Date(log.sentAt), "dd/MM/yyyy 'às' HH:mm", {
                    locale: ptBR,
                  });
                } catch {
                  return log.sentAt;
                }
              })();

              return (
                <div
                  key={log.id}
                  className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-bg/40 transition-colors"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-sm font-medium text-text-primary">
                        {log.patientName}
                      </span>
                      <span className="text-xs text-text-muted">
                        · {meta?.shortLabel || log.category}
                      </span>
                      {log.templateName && (
                        <span className="text-xs text-text-muted">
                          · {log.templateName}
                        </span>
                      )}
                      <span className="text-xs text-text-muted">
                        · {log.channel === 'whatsapp' ? 'WhatsApp' : 'Cópia'}
                      </span>
                    </div>

                    <p className="text-xs text-text-secondary line-clamp-2">
                      {log.messagePreview}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs tabular-nums">
                      <span className="text-text-muted">{formattedDate}</span>
                      {outcome?.bookedAppointmentAt && (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                          <CalendarCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Agendou retorno
                        </span>
                      )}
                      {outcome?.approvedDealValue ? (
                        <span className="font-medium text-accent">
                          Orçamento aprovado: R${' '}
                          {outcome.approvedDealValue.toLocaleString('pt-BR', {
                            minimumFractionDigits: 2,
                          })}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={deletingId === log.id}
                    onClick={() => handleDelete(log.id)}
                    className="self-start md:self-center p-2 rounded-lg text-text-muted hover:text-red-500 hover:bg-red-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                    title="Remover registro"
                    aria-label="Remover registro do histórico"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
