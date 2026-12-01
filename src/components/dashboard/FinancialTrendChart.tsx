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
import { useTheme } from '../../context/ThemeContext';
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
  const { resolvedTheme } = useTheme();
  const hasAnyValue = data.some((d) => d.income > 0 || d.expense > 0);
  const expenseFill = resolvedTheme === 'dark' ? '#3a3531' : '#d6d0c7';

  return (
    <div className="lg:col-span-2 premium-card p-6 flex flex-col">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div>
          <h2 className="font-display text-lg font-semibold text-text-primary tracking-tight">
            Fluxo financeiro
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            Receitas recebidas e despesas nos últimos 6 meses
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3 text-xs text-text-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-accent" />
              Receitas
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-xs"
                style={{ backgroundColor: expenseFill }}
              />
              Despesas
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenFinancial}
            className="text-xs font-medium text-accent hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Detalhes</span>
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className="h-72 w-full min-h-[288px] relative">
        {hideFinancialValues ? (
          <div className="h-full rounded-xl bg-surface-raised/60 border border-dashed border-border-subtle flex flex-col items-center justify-center text-center p-6">
            <div className="w-10 h-10 rounded-lg bg-surface border border-border-subtle text-text-muted flex items-center justify-center mb-3">
              <EyeOff className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <p className="text-sm font-medium text-text-primary">
              Gráfico oculto pelo modo privacidade
            </p>
            <p className="text-xs text-text-secondary mt-1">
              Desative o modo privacidade no topo para visualizar os valores mensais
            </p>
          </div>
        ) : !hasAnyValue ? (
          <div className="h-full rounded-xl bg-surface-raised/60 border border-dashed border-border-subtle flex flex-col items-center justify-center text-center p-6">
            <div className="w-10 h-10 rounded-lg bg-surface border border-border-subtle text-text-muted flex items-center justify-center mb-3">
              <BarChart3 className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <p className="text-sm text-text-secondary">
              Nenhuma movimentação financeira nos últimos 6 meses
            </p>
            <button
              type="button"
              onClick={onOpenFinancial}
              className="mt-3 h-9 px-4 rounded-lg bg-accent text-white text-xs font-medium hover:bg-accent-hover transition-colors cursor-pointer"
            >
              Lançar no financeiro
            </button>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart
              data={data}
              margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
              barGap={6}
            >
              <defs>
                <linearGradient id="incomeBarGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.96} />
                  <stop offset="100%" stopColor="var(--accent-700)" stopOpacity={0.84} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--line)"
              />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{
                  fill: 'var(--text-muted)',
                  fontSize: 11,
                  fontFamily: 'var(--font-mono tabular-nums)',
                }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{
                  fill: 'var(--text-muted)',
                  fontSize: 11,
                  fontFamily: 'var(--font-mono tabular-nums)',
                }}
                tickFormatter={(val: number) =>
                  formatCurrency(val, false, true)
                }
              />
              <Tooltip
                cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                contentStyle={{
                  backgroundColor: 'var(--surface)',
                  borderRadius: '10px',
                  border: '1px solid var(--border-subtle)',
                  boxShadow: '0 8px 20px -6px rgb(0 0 0 / 0.14)',
                  color: 'var(--text-primary)',
                }}
                itemStyle={{
                  color: 'var(--text-primary)',
                  fontSize: '12px',
                  fontVariantNumeric: 'tabular-nums',
                }}
                labelStyle={{
                  color: 'var(--text-secondary)',
                  fontWeight: 500,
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
                fill="url(#incomeBarGradient)"
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
              />
              <Bar
                dataKey="expense"
                name="expense"
                fill={expenseFill}
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};
