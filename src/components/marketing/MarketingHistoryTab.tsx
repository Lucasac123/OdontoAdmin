import React, { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  BarChart3,
  CalendarCheck,
  CheckCircle2,
  Copy,
  DollarSign,
  History,
  MessageCircle,
  Search,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  MarketingContactLog,
  MarketingTemplateCategory,
} from '../../types';
import { MARKETING_TEMPLATE_CATEGORIES } from '../../data/marketingTemplates';
import { MarketingRoiMetrics } from '../../utils/marketingAnalytics';

interface MarketingHistoryTabProps {
  logs: MarketingContactLog[];
  metrics: MarketingRoiMetrics;
  onDeleteLog: (id: string) => Promise<void>;
}

export const MarketingHistoryTab: React.FC<MarketingHistoryTabProps> = ({
  logs,
  metrics,
  onDeleteLog,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<
    MarketingTemplateCategory | 'all'
  >('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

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
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-text-secondary uppercase tracking-wider">
              Contatos (30 dias)
            </span>
            <div className="w-9 h-9 rounded-xl bg-accent/10 text-accent flex items-center justify-center">
              <Users className="w-4.5 h-4.5" />
            </div>
          </div>
          <p className="text-2xl font-semibold text-text-primary">
            {metrics.contactsLast30Days}
          </p>
          <p className="text-xs text-text-secondary mt-1">
            {metrics.uniquePatientsContacted30Days} paciente(s) único(s)
          </p>
        </div>

        <div className="bg-surface p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-text-secondary uppercase tracking-wider">
              Agendamentos Pós-Contato
            </span>
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
              <CalendarCheck className="w-4.5 h-4.5" />
            </div>
          </div>
          <p className="text-2xl font-semibold text-text-primary">
            {metrics.appointmentsConverted}
          </p>
          <p className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold mt-1 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5" />
            Taxa de retorno: {metrics.conversionRatePercent}%
          </p>
        </div>

        <div className="bg-surface p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-text-secondary uppercase tracking-wider">
              Orçamentos Aprovados
            </span>
            <div className="w-9 h-9 rounded-xl bg-violet-500/10 text-violet-500 flex items-center justify-center">
              <CheckCircle2 className="w-4.5 h-4.5" />
            </div>
          </div>
          <p className="text-2xl font-semibold text-text-primary">
            {metrics.approvedDealsCount}
          </p>
          <p className="text-xs text-text-secondary mt-1">
            Aprovados em até 30 dias após envio
          </p>
        </div>

        <div className="bg-surface p-5 rounded-2xl border border-border-subtle shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-text-secondary uppercase tracking-wider">
              Receita Recuperada
            </span>
            <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
              <DollarSign className="w-4.5 h-4.5" />
            </div>
          </div>
          <p className="text-2xl font-semibold text-text-primary">
            R${' '}
            {metrics.recoveredRevenue.toLocaleString('pt-BR', {
              minimumFractionDigits: 2,
            })}
          </p>
          <p className="text-xs text-text-secondary mt-1">
            Baseado nos orçamentos aprovados
          </p>
        </div>
      </div>

      {/* Category Breakdown */}
      {metrics.byCategory.length > 0 && (
        <div className="bg-surface p-5 md:p-6 rounded-2xl border border-border-subtle shadow-sm">
          <h3 className="text-sm font-bold text-text-primary flex items-center gap-2 mb-4">
            <BarChart3 className="w-4 h-4 text-accent" />
            Desempenho por Tipo de Campanha (últimos 30 dias)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {metrics.byCategory.map((item) => {
              const meta = MARKETING_TEMPLATE_CATEGORIES[item.category];
              const pct =
                item.sends > 0
                  ? Math.round((item.conversions / item.sends) * 100)
                  : 0;
              return (
                <div
                  key={item.category}
                  className="p-3.5 rounded-xl bg-bg border border-border-subtle flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${meta?.dotClass || 'bg-accent'}`}
                      />
                      <span className="text-xs font-bold text-text-primary truncate">
                        {meta?.label || item.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-text-secondary mt-1">
                      {item.sends} envio(s) • {item.conversions} retorno(s)
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-accent shrink-0">
                    {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* History List */}
      <div className="bg-surface rounded-2xl border border-border-subtle shadow-sm overflow-hidden">
        <div className="p-5 border-b border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-bg/50">
          <div className="flex items-center gap-2">
            <History className="w-4.5 h-4.5 text-accent" />
            <h3 className="text-sm font-bold text-text-primary">
              Histórico de Contatos ({filteredLogs.length})
            </h3>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar paciente ou texto..."
                className="pl-9 pr-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent w-full sm:w-56"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(
                  e.target.value as MarketingTemplateCategory | 'all'
                )
              }
              className="px-3 py-2 bg-surface border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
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
            <MessageCircle className="w-10 h-10 text-text-secondary/40 mx-auto mb-3" />
            <p className="text-sm font-semibold text-text-primary">
              Nenhum contato registrado ainda
            </p>
            <p className="text-xs text-text-secondary mt-1 max-w-md mx-auto">
              Sempre que você enviar uma mensagem pelo WhatsApp ou usar a fila 1 a 1 na aba Campanhas, o contato aparecerá aqui com o rastreamento de retorno.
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
                  className="p-4 md:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-bg/40 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-text-primary">
                        {log.patientName}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          meta?.badgeClass ||
                          'bg-bg text-text-secondary border-border-subtle'
                        }`}
                      >
                        {meta?.shortLabel || log.category}
                      </span>
                      {log.templateName && (
                        <span className="text-[11px] font-medium text-text-secondary">
                          • {log.templateName}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-bg text-text-secondary border border-border-subtle">
                        {log.channel === 'whatsapp' ? (
                          <>
                            <MessageCircle className="w-3 h-3 text-emerald-500" />
                            WhatsApp
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Cópia
                          </>
                        )}
                      </span>
                    </div>

                    <p className="text-xs text-text-secondary line-clamp-2">
                      {log.messagePreview}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span className="text-[11px] text-text-secondary">
                        {formattedDate}
                      </span>
                      {outcome?.bookedAppointmentAt && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                          <CalendarCheck className="w-3 h-3" />
                          Agendou retorno
                        </span>
                      )}
                      {outcome?.approvedDealValue ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/10 text-violet-600 dark:text-violet-400 border border-violet-500/20">
                          <DollarSign className="w-3 h-3" />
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
                    className="self-start md:self-center p-2 rounded-xl text-text-secondary hover:text-red-500 hover:bg-red-500/10 transition-colors disabled:opacity-40"
                    title="Remover registro"
                    aria-label="Remover registro do histórico"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
