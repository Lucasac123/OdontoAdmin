import React from 'react';
import {
  BrainCircuit,
  Briefcase,
  Calculator,
  Calendar,
  DollarSign,
  LucideIcon,
  Megaphone,
  Microscope,
  Package,
  Settings,
  Users,
} from 'lucide-react';

export type QuickAccessColor =
  | 'indigo'
  | 'emerald'
  | 'blue'
  | 'purple'
  | 'orange'
  | 'pink'
  | 'red'
  | 'amber'
  | 'cyan';

export interface QuickAccessLink {
  id: string;
  label: string;
  icon: LucideIcon;
  path: string;
  color: QuickAccessColor;
}

export const AVAILABLE_LINKS: QuickAccessLink[] = [
  { id: 'patients', label: 'Pacientes', icon: Users, path: '/patients', color: 'indigo' },
  { id: 'agenda', label: 'Agenda', icon: Calendar, path: '/agenda', color: 'emerald' },
  { id: 'financial', label: 'Financeiro', icon: DollarSign, path: '/financial', color: 'blue' },
  { id: 'ai', label: 'IA Assistente', icon: BrainCircuit, path: '/ai-assistant', color: 'purple' },
  { id: 'dentists', label: 'Dentistas', icon: Briefcase, path: '/dentists', color: 'orange' },
  { id: 'pricing', label: 'Precificação', icon: Calculator, path: '/pricing', color: 'pink' },
  { id: 'marketing', label: 'Marketing', icon: Megaphone, path: '/marketing', color: 'red' },
  { id: 'inventory', label: 'Estoque', icon: Package, path: '/inventory', color: 'amber' },
  { id: 'laboratory', label: 'Laboratório', icon: Microscope, path: '/laboratory', color: 'cyan' },
];

const LINK_COLOR_CLASSES: Record<
  QuickAccessColor,
  { button: string; icon: string }
> = {
  indigo: {
    button:
      'hover:bg-indigo-50 dark:hover:bg-indigo-500/10 hover:border-indigo-200 dark:hover:border-indigo-500/30',
    icon: 'text-indigo-600 dark:text-indigo-400',
  },
  emerald: {
    button:
      'hover:bg-emerald-50 dark:hover:bg-emerald-500/10 hover:border-emerald-200 dark:hover:border-emerald-500/30',
    icon: 'text-emerald-600 dark:text-emerald-400',
  },
  blue: {
    button:
      'hover:bg-blue-50 dark:hover:bg-blue-500/10 hover:border-blue-200 dark:hover:border-blue-500/30',
    icon: 'text-blue-600 dark:text-blue-400',
  },
  purple: {
    button:
      'hover:bg-purple-50 dark:hover:bg-purple-500/10 hover:border-purple-200 dark:hover:border-purple-500/30',
    icon: 'text-purple-600 dark:text-purple-400',
  },
  orange: {
    button:
      'hover:bg-orange-50 dark:hover:bg-orange-500/10 hover:border-orange-200 dark:hover:border-orange-500/30',
    icon: 'text-orange-600 dark:text-orange-400',
  },
  pink: {
    button:
      'hover:bg-pink-50 dark:hover:bg-pink-500/10 hover:border-pink-200 dark:hover:border-pink-500/30',
    icon: 'text-pink-600 dark:text-pink-400',
  },
  red: {
    button:
      'hover:bg-red-50 dark:hover:bg-red-500/10 hover:border-red-200 dark:hover:border-red-500/30',
    icon: 'text-red-600 dark:text-red-400',
  },
  amber: {
    button:
      'hover:bg-amber-50 dark:hover:bg-amber-500/10 hover:border-amber-200 dark:hover:border-amber-500/30',
    icon: 'text-amber-600 dark:text-amber-400',
  },
  cyan: {
    button:
      'hover:bg-cyan-50 dark:hover:bg-cyan-500/10 hover:border-cyan-200 dark:hover:border-cyan-500/30',
    icon: 'text-cyan-600 dark:text-cyan-400',
  },
};

interface QuickAccessCardProps {
  selectedQuickAccess: string[];
  onNavigate: (path: string) => void;
  onOpenSettings: () => void;
}

export const QuickAccessCard: React.FC<QuickAccessCardProps> = ({
  selectedQuickAccess,
  onNavigate,
  onOpenSettings,
}) => {
  return (
    <div className="premium-card p-6 !translate-y-0 hover:!shadow-premium">
      <div className="flex items-center justify-between mb-5">
        <h2 className="font-display text-xl font-bold text-text-primary tracking-tight">
          Acesso Rápido
        </h2>
        <button
          type="button"
          onClick={onOpenSettings}
          className="p-2 text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors cursor-pointer"
          title="Personalizar Acesso Rápido"
          aria-label="Personalizar Acesso Rápido"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {selectedQuickAccess.map((linkId) => {
          const link = AVAILABLE_LINKS.find((l) => l.id === linkId);
          if (!link) return null;
          const Icon = link.icon;
          const colorClasses = LINK_COLOR_CLASSES[link.color];
          return (
            <button
              key={link.id}
              type="button"
              onClick={() => onNavigate(link.path)}
              className={`flex flex-col items-center justify-center gap-2.5 p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 transition-all group cursor-pointer ${colorClasses.button}`}
            >
              <div className="w-10 h-10 rounded-xl bg-white dark:bg-zinc-900 flex items-center justify-center shadow-sm group-hover:scale-110 transition-transform">
                <Icon className={`w-5 h-5 ${colorClasses.icon}`} />
              </div>
              <span className="text-xs font-bold text-text-primary text-center">
                {link.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
