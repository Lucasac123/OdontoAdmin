import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, BarChart3, EyeOff } from 'lucide-react';
import { formatCurrency, MonthlyTrendPoint } from '../../utils/dashboardMetrics';

interface FinancialTrendChartProps {
  data: MonthlyTrendPoint[];
  hideFinancialValues: boolean;
  onOpenFinancial: () => void;
}

export const FinancialTrendChart: React.FC<FinancialTrendChartProps> = ({
  data,
  hideFinancialValues,
  onOpenFinancial,
}) => {
  const hasAnyValue = data.some((d) => d.income > 0 || d.expense > 0);

  return (
    <div className="lg:col-span-2 premium-card p-6 sm:p-8 !translate-y-0 hover:!shadow-premium flex flex-col">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div>
          <h2 className="font-display text-lg font-bold text-text-primary">
            Fluxo Financeiro (6 meses)
          </h2>
          <p className="text-xs text-text-secondary mt-1">
            Comparativo mensal de receitas recebidas e despesas
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3 text-xs font-semibold text-text-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              Receitas
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
              Despesas
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenFinancial}
            className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Detalhes</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="h-64 w-full min-h-[256px] relative">
        {hideFinancialValues ? (
          <div className="h-full rounded-2xl bg-zinc-50 dark:bg-zinc-900/50 border border-dashed border-border-subtle flex flex-col items-center justify-center text-center p-6">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mb-3">
              <EyeOff className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold text-text-primary">
              Gráfico oculto pelo Modo Privacidade
            </p>
            <p className="text-xs text-text-secondary mt-1">
              Desative o modo privacidade no topo para visualizar os valores mensais.
            </p>
          </div>
        ) : !hasAnyValue ? (
          <div className="h-full rounded-2xl bg-zinc-50 dark:bg-zinc-900/50 border border-dashed border-border-subtle flex flex-col items-center justify-center text-center p-6">
            <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-zinc-400 flex items-center justify-center mb-3">
              <BarChart3 className="w-6 h-6" />
            </div>
            <p className="text-sm font-medium text-text-secondary">
              Nenhuma movimentação financeira nos últimos 6 meses.
            </p>
            <button
              type="button"
              onClick={onOpenFinancial}
              className="mt-3 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition-colors cursor-pointer"
            >
              Lançar no Financeiro
            </button>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart
              data={data}
              margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
              barGap={6}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--border-subtle)"
              />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: 'var(--text-secondary)', fontSize: 12 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                tickFormatter={(val: number) =>
                  formatCurrency(val, false, true)
                }
              />
              <Tooltip
                cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                contentStyle={{
                  backgroundColor: 'var(--surface)',
                  borderRadius: '14px',
                  border: '1px solid var(--border-subtle)',
                  boxShadow: '0 10px 20px -5px rgb(0 0 0 / 0.15)',
                  color: 'var(--text-primary)',
                }}
                itemStyle={{ color: 'var(--text-primary)', fontSize: '12px' }}
                labelStyle={{
                  color: 'var(--text-secondary)',
                  fontWeight: 700,
                  marginBottom: '4px',
                }}
                formatter={(value: number, name: string) => [
                  formatCurrency(Number(value) || 0, false),
                  name === 'income' ? 'Receitas' : 'Despesas',
                ]}
              />
              <Bar
                dataKey="income"
                name="income"
                fill="#10b981"
                radius={[6, 6, 0, 0]}
                maxBarSize={28}
              />
              <Bar
                dataKey="expense"
                name="expense"
                fill="#f43f5e"
                radius={[6, 6, 0, 0]}
                maxBarSize={28}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};
