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
  { id: 'ai', label: 'Assistente IA', icon: BrainCircuit, path: '/ai-assistant', color: 'purple' },
  { id: 'dentists', label: 'Dentistas', icon: Briefcase, path: '/dentists', color: 'orange' },
  { id: 'pricing', label: 'Precificação', icon: Calculator, path: '/pricing', color: 'pink' },
  { id: 'marketing', label: 'Marketing', icon: Megaphone, path: '/marketing', color: 'red' },
  { id: 'inventory', label: 'Estoque', icon: Package, path: '/inventory', color: 'amber' },
  { id: 'laboratory', label: 'Laboratório', icon: Microscope, path: '/laboratory', color: 'cyan' },
];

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
    <div className="premium-card p-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display text-lg font-semibold text-text-primary tracking-tight">
          Acesso rápido
        </h2>
        <button
          type="button"
          onClick={onOpenSettings}
          className="p-1.5 text-text-muted hover:text-text-primary hover:bg-surface-raised rounded-lg transition-colors cursor-pointer"
          title="Personalizar acesso rápido"
          aria-label="Personalizar acesso rápido"
        >
          <Settings className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {selectedQuickAccess.map((linkId) => {
          const link = AVAILABLE_LINKS.find((l) => l.id === linkId);
          if (!link) return null;
          const Icon = link.icon;
          return (
            <button
              key={link.id}
              type="button"
              onClick={() => onNavigate(link.path)}
              className="flex flex-col items-center justify-center gap-2 p-3.5 rounded-xl bg-surface-raised/60 hover:bg-accent/[0.05] border border-border-subtle hover:border-accent/35 transition-colors group cursor-pointer"
            >
              <div className="w-8 h-8 rounded-lg bg-accent/10 border border-accent/20 text-accent group-hover:bg-accent group-hover:text-white group-hover:border-accent flex items-center justify-center transition-colors">
                <Icon
                  className="w-[18px] h-[18px] transition-colors"
                  strokeWidth={1.5}
                />
              </div>
              <span className="text-xs font-medium text-text-primary text-center">
                {link.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
