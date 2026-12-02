import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard,
  Users,
  Calendar,
  DollarSign,
  BrainCircuit,
  Package,
  Microscope,
  Briefcase,
  Megaphone,
  Calculator,
} from 'lucide-react';

export type NavItemId =
  | 'dashboard'
  | 'agenda'
  | 'patients'
  | 'financial'
  | 'ai-assistant'
  | 'dentists'
  | 'pricing'
  | 'marketing'
  | 'inventory'
  | 'laboratory';

export type ConfigurableNavId = Exclude<NavItemId, 'dashboard'>;

export interface NavItemConfig {
  id: NavItemId;
  to: string;
  label: string;
  mobileLabel: string;
  icon: LucideIcon;
  end?: boolean;
}

export const MOBILE_NAV_ITEMS: Record<NavItemId, NavItemConfig> = {
  dashboard: {
    id: 'dashboard',
    to: '/',
    label: 'Dashboard',
    mobileLabel: 'Início',
    icon: LayoutDashboard,
    end: true,
  },
  agenda: {
    id: 'agenda',
    to: '/agenda',
    label: 'Agenda',
    mobileLabel: 'Agenda',
    icon: Calendar,
  },
  patients: {
    id: 'patients',
    to: '/patients',
    label: 'Pacientes',
    mobileLabel: 'Pacientes',
    icon: Users,
  },
  financial: {
    id: 'financial',
    to: '/financial',
    label: 'Financeiro',
    mobileLabel: 'Financeiro',
    icon: DollarSign,
  },
  'ai-assistant': {
    id: 'ai-assistant',
    to: '/ai-assistant',
    label: 'Assistente IA',
    mobileLabel: 'IA',
    icon: BrainCircuit,
  },
  dentists: {
    id: 'dentists',
    to: '/dentists',
    label: 'Dentistas',
    mobileLabel: 'Dentistas',
    icon: Briefcase,
  },
  pricing: {
    id: 'pricing',
    to: '/pricing',
    label: 'Precificação',
    mobileLabel: 'Preços',
    icon: Calculator,
  },
  marketing: {
    id: 'marketing',
    to: '/marketing',
    label: 'Marketing',
    mobileLabel: 'Marketing',
    icon: Megaphone,
  },
  inventory: {
    id: 'inventory',
    to: '/inventory',
    label: 'Estoque',
    mobileLabel: 'Estoque',
    icon: Package,
  },
  laboratory: {
    id: 'laboratory',
    to: '/laboratory',
    label: 'Laboratório',
    mobileLabel: 'Lab',
    icon: Microscope,
  },
};

export const CONFIGURABLE_NAV_IDS: ConfigurableNavId[] = [
  'agenda',
  'patients',
  'financial',
  'ai-assistant',
  'dentists',
  'pricing',
  'marketing',
  'inventory',
  'laboratory',
];

export const DEFAULT_MOBILE_DOCK_SLOTS: [
  ConfigurableNavId,
  ConfigurableNavId,
  ConfigurableNavId,
] = ['agenda', 'patients', 'financial'];

export const DESKTOP_SIDEBAR_ITEMS: NavItemConfig[] = [
  MOBILE_NAV_ITEMS.dashboard,
  MOBILE_NAV_ITEMS.dentists,
  MOBILE_NAV_ITEMS.patients,
  MOBILE_NAV_ITEMS.agenda,
  MOBILE_NAV_ITEMS.financial,
  MOBILE_NAV_ITEMS.pricing,
  MOBILE_NAV_ITEMS.marketing,
  MOBILE_NAV_ITEMS.inventory,
  MOBILE_NAV_ITEMS.laboratory,
];

const CONFIGURABLE_SET = new Set<string>(CONFIGURABLE_NAV_IDS);

/**
 * Ensures the configurable mobile dock always holds 3 unique, valid module IDs.
 */
export function sanitizeDockSlots(
  raw: unknown
): [ConfigurableNavId, ConfigurableNavId, ConfigurableNavId] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_MOBILE_DOCK_SLOTS] as [
      ConfigurableNavId,
      ConfigurableNavId,
      ConfigurableNavId,
    ];
  }

  const picked: ConfigurableNavId[] = [];
  for (const entry of raw) {
    if (
      typeof entry === 'string' &&
      CONFIGURABLE_SET.has(entry) &&
      !picked.includes(entry as ConfigurableNavId)
    ) {
      picked.push(entry as ConfigurableNavId);
      if (picked.length === 3) break;
    }
  }

  for (const fallbackId of DEFAULT_MOBILE_DOCK_SLOTS) {
    if (picked.length === 3) break;
    if (!picked.includes(fallbackId)) {
      picked.push(fallbackId);
    }
  }

  for (const anyId of CONFIGURABLE_NAV_IDS) {
    if (picked.length === 3) break;
    if (!picked.includes(anyId)) {
      picked.push(anyId);
    }
  }

  return picked as [ConfigurableNavId, ConfigurableNavId, ConfigurableNavId];
}

export function isNavRouteActive(pathname: string, item: NavItemConfig): boolean {
  if (item.end) {
    return pathname === item.to;
  }
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}
