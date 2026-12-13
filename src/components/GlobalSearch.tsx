import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  X,
  User,
  Calendar,
  DollarSign,
  LayoutDashboard,
  Users,
  Briefcase,
  Calculator,
  Package,
  Microscope,
  Megaphone,
  BrainCircuit,
  Trash2,
  Settings,
  Sun,
  Moon,
  Monitor,
  SlidersHorizontal,
  Loader2,
  FileText,
  StickyNote,
  Tag,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { db } from '../firebase';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';

export type SearchFilter =
  | 'all'
  | 'patients'
  | 'appointments'
  | 'finances'
  | 'dentists'
  | 'inventory'
  | 'laboratory'
  | 'pricing'
  | 'pages';

interface GlobalSearchTriggerProps {
  variant?: 'sidebar' | 'header';
  isCollapsed?: boolean;
  onClick: () => void;
}

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onToggle: () => void;
  onOpenCalculator?: () => void;
}

interface SearchCacheData {
  uid: string | null;
  fetchedAt: number;
  patients: any[];
  appointments: any[];
  finances: any[];
  dentists: any[];
  inventory: any[];
  labJobs: any[];
  procedures: any[];
  crmDeals: any[];
  documentTemplates: any[];
  quickNotes: any[];
}

interface SearchResultItem {
  id: string;
  filterCategory: Exclude<SearchFilter, 'all'>;
  badgeLabel: string;
  title: string;
  meta?: string;
  searchText: string;
  digitText?: string;
  icon: React.ComponentType<{ className?: string }>;
  iconColor?: string;
  action: () => void;
}

const EMPTY_CACHE: SearchCacheData = {
  uid: null,
  fetchedAt: 0,
  patients: [],
  appointments: [],
  finances: [],
  dentists: [],
  inventory: [],
  labJobs: [],
  procedures: [],
  crmDeals: [],
  documentTemplates: [],
  quickNotes: [],
};

const CACHE_TTL_MS = 30_000;
const MAX_RESULTS = 35;

const FILTER_OPTIONS: { id: SearchFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'patients', label: 'Pacientes' },
  { id: 'appointments', label: 'Agenda' },
  { id: 'finances', label: 'Financeiro' },
  { id: 'dentists', label: 'Dentistas' },
  { id: 'inventory', label: 'Estoque' },
  { id: 'laboratory', label: 'Laboratório' },
  { id: 'pricing', label: 'Precificação' },
  { id: 'pages', label: 'Páginas' },
];

const APPOINTMENT_STATUS_LABELS: Record<string, string> = {
  scheduled: 'Agendada',
  completed: 'Concluída',
  cancelled: 'Cancelada',
};

const CRM_STATUS_LABELS: Record<string, string> = {
  negotiation: 'Negociação',
  approved: 'Aprovado',
  rejected: 'Recusado',
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  money: 'Dinheiro',
  card: 'Cartão',
  pix: 'Pix',
  transfer: 'Transferência',
  other: 'Outro',
};

const normalizeText = (value?: string | null): string =>
  (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const digitsOnly = (value?: string | null): string => (value || '').replace(/\D/g, '');

const formatAppointmentDate = (iso?: string): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
};

const formatShortDate = (iso?: string): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  }).format(d);
};

const formatCurrency = (amount?: number): string => {
  if (typeof amount !== 'number' || Number.isNaN(amount)) return '';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(amount);
};

const scoreMatch = (
  item: SearchResultItem,
  normalizedQuery: string,
  queryDigits: string
): number => {
  const normTitle = normalizeText(item.title);
  if (normTitle.startsWith(normalizedQuery)) return 3;
  if (normTitle.includes(normalizedQuery)) return 2;
  if (normalizeText(item.searchText).includes(normalizedQuery)) return 1;
  if (queryDigits.length >= 3 && item.digitText && item.digitText.includes(queryDigits)) {
    return 1;
  }
  return 0;
};

export const GlobalSearchTrigger: React.FC<GlobalSearchTriggerProps> = ({
  variant = 'sidebar',
  isCollapsed = false,
  onClick,
}) => {
  if (variant === 'header') {
    return (
      <button
        type="button"
        onClick={onClick}
        className="flex items-center gap-1.5 h-8 px-2.5 bg-surface-raised text-text-secondary hover:text-text-primary rounded-lg transition-colors border border-border-subtle cursor-pointer"
        title="Buscar (Ctrl+K)"
        aria-label="Buscar"
      >
        <Search className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
        <span className="hidden sm:inline text-xs font-medium">Buscar</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-between gap-2 bg-surface-raised hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80 text-text-secondary hover:text-text-primary rounded-lg transition-colors cursor-pointer border border-border-subtle ${
        isCollapsed ? 'w-9 h-9 justify-center p-0 mx-auto' : 'h-9 px-3 w-full'
      }`}
      title="Buscar (Ctrl+K)"
      aria-label="Buscar"
    >
      <span className="flex items-center gap-2 min-w-0">
        <Search className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
        {!isCollapsed && <span className="text-xs font-normal truncate">Buscar</span>}
      </span>
      {!isCollapsed && (
        <kbd className="font-mono tabular-nums text-[10px] text-text-muted bg-surface px-1.5 py-0.5 rounded border border-border-subtle shrink-0">
          Ctrl K
        </kbd>
      )}
    </button>
  );
};

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  onClose,
  onToggle,
  onOpenCalculator,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState<SearchFilter>('all');
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [cache, setCache] = useState<SearchCacheData>(EMPTY_CACHE);

  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsListRef = useRef<HTMLDivElement>(null);
  const { user } = useAuth();
  const { theme: themePreference, resolvedTheme, setTheme } = useTheme();

  // Reset cache when signed-in user changes
  useEffect(() => {
    setCache(prev => (prev.uid === (user?.uid || null) ? prev : EMPTY_CACHE));
  }, [user?.uid]);

  // Single global shortcut listener (Ctrl+K / Cmd+K and Escape)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onToggle();
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onToggle]);

  // Fetch all app collections with resilience and TTL caching
  useEffect(() => {
    if (!isOpen) {
      setSearchTerm('');
      setActiveFilter('all');
      setIsFilterOpen(false);
      setSelectedIndex(0);
      return;
    }

    setSelectedIndex(0);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 60);

    const uid = user?.uid;
    if (!uid) {
      return () => window.clearTimeout(focusTimer);
    }

    const isFresh = cache.uid === uid && Date.now() - cache.fetchedAt < CACHE_TTL_MS;
    if (isFresh) {
      return () => window.clearTimeout(focusTimer);
    }

    let cancelled = false;
    const isInitialLoad = cache.uid !== uid || cache.fetchedAt === 0;
    if (isInitialLoad) {
      setLoading(true);
    }

    const fetchAllData = async () => {
      try {
        const colNames = [
          'patients',
          'appointments',
          'finances',
          'dentists',
          'inventory',
          'lab_jobs',
          'procedure_templates',
          'crm_deals',
          'documentTemplates',
          'quickNotes',
        ] as const;

        const settled = await Promise.allSettled(
          colNames.map(name =>
            getDocs(query(collection(db, name), where('dentistId', '==', uid)))
          )
        );

        if (cancelled) return;

        const extract = (idx: number): any[] => {
          const res = settled[idx];
          if (res.status === 'fulfilled') {
            return res.value.docs.map(d => ({ id: d.id, ...d.data() }));
          }
          return [];
        };

        setCache({
          uid,
          fetchedAt: Date.now(),
          patients: extract(0),
          appointments: extract(1),
          finances: extract(2),
          dentists: extract(3),
          inventory: extract(4),
          labJobs: extract(5),
          procedures: extract(6),
          crmDeals: extract(7),
          documentTemplates: extract(8),
          quickNotes: extract(9),
        });
      } catch (err) {
        console.warn('Aviso ao carregar dados da busca:', err);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchAllData();

    return () => {
      cancelled = true;
      window.clearTimeout(focusTimer);
    };
  }, [isOpen, user?.uid, cache.uid, cache.fetchedAt]);

  // Build unified searchable catalog across the entire app
  const allItems: SearchResultItem[] = useMemo(() => {
    const items: SearchResultItem[] = [];

    // 1. Patients map for cross-linking
    const patientMap = new Map<string, any>();
    cache.patients.forEach(p => {
      if (p?.id) patientMap.set(p.id, p);
    });

    // 2. Patients
    cache.patients.forEach(p => {
      const name = p.name || 'Paciente sem nome';
      const meta = p.phone || p.status || undefined;
      const searchParts = [
        name,
        p.socialName,
        p.phone,
        p.cpf,
        p.email,
        p.healthInsurance,
        p.status,
      ]
        .filter(Boolean)
        .join(' ');
      items.push({
        id: `patient-${p.id}`,
        filterCategory: 'patients',
        badgeLabel: 'Paciente',
        title: name,
        meta,
        searchText: searchParts,
        digitText: `${digitsOnly(p.phone)} ${digitsOnly(p.cpf)}`,
        icon: User,
        iconColor: 'text-blue-500',
        action: () => navigate(`/patients/${p.id}`),
      });
    });

    // 3. CRM Deals (under Pacientes)
    cache.crmDeals.forEach(deal => {
      const statusLabel = CRM_STATUS_LABELS[deal.status] || deal.status || '';
      const priceLabel = formatCurrency(deal.value);
      const title = deal.title || deal.patientName || 'Oportunidade';
      const meta = [deal.patientName, priceLabel || statusLabel].filter(Boolean).join(' · ');
      items.push({
        id: `crm-${deal.id}`,
        filterCategory: 'patients',
        badgeLabel: 'CRM',
        title,
        meta: meta || undefined,
        searchText: [deal.title, deal.patientName, statusLabel, priceLabel].filter(Boolean).join(' '),
        icon: Users,
        iconColor: 'text-blue-500',
        action: () => navigate(deal.patientId ? `/patients/${deal.patientId}` : '/marketing'),
      });
    });

    // 4. Appointments
    cache.appointments.forEach(a => {
      const statusLabel = APPOINTMENT_STATUS_LABELS[a.status] || '';
      const dateStr = formatAppointmentDate(a.date);
      const title = a.patientName || 'Consulta';
      const meta = [dateStr, statusLabel].filter(Boolean).join(' · ');
      items.push({
        id: `appt-${a.id}`,
        filterCategory: 'appointments',
        badgeLabel: 'Agenda',
        title,
        meta: meta || undefined,
        searchText: [a.patientName, a.notes, dateStr, statusLabel].filter(Boolean).join(' '),
        icon: Calendar,
        iconColor: 'text-indigo-500',
        action: () => navigate('/agenda'),
      });
    });

    // 5. Finances
    cache.finances.forEach(f => {
      const typeLabel = f.type === 'expense' ? 'Despesa' : 'Receita';
      const methodLabel = f.paymentMethod ? PAYMENT_METHOD_LABELS[f.paymentMethod] || f.paymentMethod : '';
      const linkedPatient = f.patientId ? patientMap.get(f.patientId)?.name : '';
      const amountLabel = formatCurrency(f.amount);
      const dateLabel = formatShortDate(f.date);
      const meta = [amountLabel, dateLabel].filter(Boolean).join(' · ');

      items.push({
        id: `fin-${f.id}`,
        filterCategory: 'finances',
        badgeLabel: typeLabel,
        title: f.description || typeLabel,
        meta: meta || undefined,
        searchText: [
          f.description,
          typeLabel,
          methodLabel,
          f.paymentStatus,
          amountLabel,
          dateLabel,
          linkedPatient,
        ]
          .filter(Boolean)
          .join(' '),
        icon: DollarSign,
        iconColor: f.type === 'expense' ? 'text-red-500' : 'text-emerald-500',
        action: () => navigate('/financial'),
      });
    });

    // 6. Dentists
    cache.dentists.forEach(d => {
      const meta = [d.specialty, d.cro ? `CRO ${d.cro}` : ''].filter(Boolean).join(' · ');
      items.push({
        id: `dentist-${d.id}`,
        filterCategory: 'dentists',
        badgeLabel: 'Dentista',
        title: d.name || 'Dentista',
        meta: meta || undefined,
        searchText: [d.name, d.cro, d.specialty, d.phone, d.email].filter(Boolean).join(' '),
        digitText: `${digitsOnly(d.phone)} ${digitsOnly(d.cro)}`,
        icon: Briefcase,
        iconColor: 'text-violet-500',
        action: () => navigate('/dentists'),
      });
    });

    // 7. Inventory
    cache.inventory.forEach(item => {
      const qtyText =
        typeof item.quantity === 'number'
          ? `${item.quantity}${item.unit ? ` ${item.unit}` : ''}`
          : '';
      const meta = [qtyText, item.brand || item.category].filter(Boolean).join(' · ');
      const specs = [
        item.implantSpec?.manufacturer,
        item.implantSpec?.diameter,
        item.implantSpec?.length,
        item.resinSpec?.shade,
        item.resinSpec?.system,
        item.endoSpec?.fileSystem,
        item.endoSpec?.caliber,
        item.surgicalSpec?.anestheticType,
        item.surgicalSpec?.sutureType,
        item.perioSpec?.materialType,
        item.prostheticsSpec?.material,
      ]
        .filter(Boolean)
        .join(' ');

      items.push({
        id: `inv-${item.id}`,
        filterCategory: 'inventory',
        badgeLabel: 'Estoque',
        title: item.name || 'Item de estoque',
        meta: meta || undefined,
        searchText: [item.name, item.brand, item.reference, item.category, item.notes, specs]
          .filter(Boolean)
          .join(' '),
        icon: Package,
        iconColor: 'text-amber-500',
        action: () => navigate('/inventory'),
      });
    });

    // 8. Laboratory Jobs
    cache.labJobs.forEach(job => {
      const title = job.prosthesisType || 'Trabalho protético';
      const meta = [job.patientName, job.labName, job.status].filter(Boolean).slice(0, 2).join(' · ');
      items.push({
        id: `lab-${job.id}`,
        filterCategory: 'laboratory',
        badgeLabel: 'Lab',
        title,
        meta: meta || undefined,
        searchText: [
          job.prosthesisType,
          job.patientName,
          job.labName,
          job.status,
          job.category,
          job.teeth,
          job.material,
          job.shade,
          job.notes,
        ]
          .filter(Boolean)
          .join(' '),
        icon: Microscope,
        iconColor: 'text-cyan-500',
        action: () => navigate('/laboratory'),
      });
    });

    // 9. Pricing Procedure Templates — table price is the saved charged price (same price as the Pricing screen)
    cache.procedures.forEach(proc => {
      const priceVal = proc.chargedPrice ?? proc.finalPrice;
      const priceText = formatCurrency(priceVal);
      items.push({
        id: `proc-${proc.id}`,
        filterCategory: 'pricing',
        badgeLabel: 'Preço de tabela',
        title: proc.name || 'Procedimento',
        meta: priceText || undefined,
        searchText: [proc.name, priceText].filter(Boolean).join(' '),
        icon: Tag,
        iconColor: 'text-teal-500',
        action: () => navigate('/pricing'),
      });
    });

    // 10. Document Templates & Quick Notes (under Páginas)
    cache.documentTemplates.forEach(tpl => {
      items.push({
        id: `doc-${tpl.id}`,
        filterCategory: 'pages',
        badgeLabel: 'Modelo',
        title: tpl.title || 'Modelo de documento',
        meta: tpl.type || undefined,
        searchText: [tpl.title, tpl.type, 'modelo documento receita atestado tcle'].filter(Boolean).join(' '),
        icon: FileText,
        iconColor: 'text-zinc-500',
        action: () => navigate('/patients'),
      });
    });

    cache.quickNotes.forEach(note => {
      const content = (note.content || '').trim();
      if (!content) return;
      items.push({
        id: `note-${note.id}`,
        filterCategory: 'pages',
        badgeLabel: 'Nota',
        title: content,
        meta: formatShortDate(note.createdAt) || undefined,
        searchText: `${content} nota lembrete dashboard`,
        icon: StickyNote,
        iconColor: 'text-yellow-500',
        action: () => navigate('/'),
      });
    });

    // 11. Pages & Quick Tools
    const pages: Omit<SearchResultItem, 'filterCategory' | 'badgeLabel'>[] = [
      {
        id: 'page-dashboard',
        title: 'Dashboard',
        searchText: 'dashboard inicio resumo metricas faturamento painel',
        icon: LayoutDashboard,
        action: () => navigate('/'),
      },
      {
        id: 'page-agenda',
        title: 'Agenda',
        searchText: 'agenda consultas calendario horarios agendamentos',
        icon: Calendar,
        action: () => navigate('/agenda'),
      },
      {
        id: 'page-patients',
        title: 'Pacientes',
        searchText: 'pacientes prontuario anamnese odontograma periograma ficha',
        icon: Users,
        action: () => navigate('/patients'),
      },
      {
        id: 'page-ai',
        title: 'IA Assistente',
        searchText: 'ia assistente radiografia rx diagnostico negatoscopio chat',
        icon: BrainCircuit,
        iconColor: 'text-indigo-500',
        action: () => navigate('/ai-assistant'),
      },
      {
        id: 'page-financial',
        title: 'Financeiro',
        searchText: 'financeiro receitas despesas fluxo de caixa pagamentos',
        icon: DollarSign,
        action: () => navigate('/financial'),
      },
      {
        id: 'page-dentists',
        title: 'Dentistas',
        searchText: 'dentistas equipe profissionais comissoes cro',
        icon: Briefcase,
        action: () => navigate('/dentists'),
      },
      {
        id: 'page-inventory',
        title: 'Estoque',
        searchText: 'estoque materiais insumos kits implantes resinas',
        icon: Package,
        action: () => navigate('/inventory'),
      },
      {
        id: 'page-pricing',
        title: 'Precificação',
        searchText: 'precificacao custos margem lucro tabela procedimentos',
        icon: Calculator,
        action: () => navigate('/pricing'),
      },
      {
        id: 'page-laboratory',
        title: 'Laboratório',
        searchText: 'laboratorio proteses envios proteticos trabalhos',
        icon: Microscope,
        action: () => navigate('/laboratory'),
      },
      {
        id: 'page-marketing',
        title: 'Marketing',
        searchText: 'marketing campanhas retorno fidelizacao crm',
        icon: Megaphone,
        action: () => navigate('/marketing'),
      },
      {
        id: 'page-trash',
        title: 'Lixeira',
        searchText: 'lixeira arquivados restaurar excluidos',
        icon: Trash2,
        action: () => navigate('/trash'),
      },
      {
        id: 'page-profile',
        title: 'Configurações',
        searchText: 'configuracoes clinica perfil backup seguranca dados',
        icon: Settings,
        action: () => navigate('/profile'),
      },
      {
        id: 'tool-calculator',
        title: 'Calculadora',
        searchText: 'calculadora rapida ferramenta calculo',
        icon: Calculator,
        action: () => (onOpenCalculator ? onOpenCalculator() : navigate('/pricing')),
      },
      {
        id: 'tool-theme',
        title: resolvedTheme === 'light' ? 'Modo Escuro' : 'Modo Claro',
        searchText: 'tema modo escuro claro aparencia dark light',
        icon: resolvedTheme === 'light' ? Moon : Sun,
        action: () => setTheme(resolvedTheme === 'light' ? 'dark' : 'light'),
      },
      ...(themePreference !== 'system'
        ? [
            {
              id: 'tool-theme-system',
              title: 'Tema do Sistema',
              searchText: 'tema sistema automatico dispositivo aparencia dark light system',
              icon: Monitor,
              action: () => setTheme('system'),
            },
          ]
        : []),
    ];

    pages.forEach(p => {
      items.push({
        ...p,
        filterCategory: 'pages',
        badgeLabel: 'Página',
      });
    });

    return items;
  }, [cache, navigate, onOpenCalculator, themePreference, resolvedTheme, setTheme]);

  // Compute query-matched items and counts per filter category
  const { filteredItems, countsByFilter } = useMemo(() => {
    const normQuery = normalizeText(searchTerm);
    const qDigits = digitsOnly(searchTerm);
    const counts: Record<SearchFilter, number> = {
      all: 0,
      patients: 0,
      appointments: 0,
      finances: 0,
      dentists: 0,
      inventory: 0,
      laboratory: 0,
      pricing: 0,
      pages: 0,
    };

    if (!normQuery) {
      allItems.forEach(item => {
        counts.all += 1;
        counts[item.filterCategory] += 1;
      });

      if (activeFilter === 'all') {
        return { filteredItems: [] as SearchResultItem[], countsByFilter: counts };
      }

      const categoryItems = allItems
        .filter(item => item.filterCategory === activeFilter)
        .slice(0, MAX_RESULTS);

      return { filteredItems: categoryItems, countsByFilter: counts };
    }

    const scored: { item: SearchResultItem; score: number }[] = [];

    allItems.forEach(item => {
      const s = scoreMatch(item, normQuery, qDigits);
      if (s > 0) {
        counts.all += 1;
        counts[item.filterCategory] += 1;
        if (activeFilter === 'all' || item.filterCategory === activeFilter) {
          scored.push({ item, score: s });
        }
      }
    });

    scored.sort((a, b) => b.score - a.score);

    return {
      filteredItems: scored.slice(0, MAX_RESULTS).map(entry => entry.item),
      countsByFilter: counts,
    };
  }, [allItems, searchTerm, activeFilter]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [searchTerm, activeFilter]);

  const executeItem = useCallback(
    (item: SearchResultItem) => {
      onClose();
      item.action();
    },
    [onClose]
  );

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredItems.length === 0) return;
      setSelectedIndex(prev => (prev + 1 < filteredItems.length ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredItems.length === 0) return;
      setSelectedIndex(prev => (prev - 1 >= 0 ? prev - 1 : filteredItems.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredItems[selectedIndex]) {
        executeItem(filteredItems[selectedIndex]);
      }
    }
  };

  useEffect(() => {
    if (resultsListRef.current) {
      const activeEl = resultsListRef.current.querySelector('[data-selected="true"]');
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  const activeFilterLabel = useMemo(
    () => FILTER_OPTIONS.find(f => f.id === activeFilter)?.label || 'Todos',
    [activeFilter]
  );

  const handleSelectFilter = (filterId: SearchFilter) => {
    setActiveFilter(prev => (prev === filterId && filterId !== 'all' ? 'all' : filterId));
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const hasQuery = searchTerm.trim().length > 0;
  const showResults = hasQuery || activeFilter !== 'all';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className="search-modal fixed inset-0 z-[120] flex items-start justify-center px-4 pt-[10vh] sm:pt-[12vh] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Pesquisa global"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 backdrop-blur-xs"
          />

          {/* Minimalist Search Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="relative w-full max-w-lg bg-surface rounded-2xl shadow-xl border border-border-subtle overflow-hidden flex flex-col max-h-[70vh] z-10"
          >
            {/* Input Bar */}
            <div className="flex items-center px-3.5 py-3 border-b border-border-subtle gap-2">
              {loading ? (
                <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" strokeWidth={1.5} />
              ) : (
                <Search className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
              )}

              <input
                ref={inputRef}
                type="text"
                placeholder={
                  activeFilter === 'all' ? 'Buscar no aplicativo' : `Buscar em ${activeFilterLabel}`
                }
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                onKeyDown={handleInputKeyDown}
                className="flex-1 min-w-0 bg-transparent border-none focus:ring-0 p-0 text-sm text-text-primary placeholder:text-text-muted outline-none"
              />

              {hasQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    inputRef.current?.focus();
                  }}
                  className="p-1 text-zinc-400 hover:text-text-primary rounded-md transition-colors cursor-pointer shrink-0"
                  title="Limpar texto"
                  aria-label="Limpar texto"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Filter Toggle + Quick Clear */}
              <div className="flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsFilterOpen(prev => !prev);
                    window.setTimeout(() => inputRef.current?.focus(), 0);
                  }}
                  aria-expanded={isFilterOpen}
                  aria-label="Filtrar pesquisa"
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border transition-colors cursor-pointer ${
                    activeFilter !== 'all'
                      ? 'rounded-l-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/25 border-r-0'
                      : isFilterOpen
                        ? 'rounded-lg bg-zinc-100 dark:bg-zinc-800 text-text-primary border-zinc-200 dark:border-zinc-700'
                        : 'rounded-lg text-zinc-500 dark:text-zinc-400 border-zinc-200/80 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-text-primary'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{activeFilter !== 'all' ? activeFilterLabel : 'Filtrar'}</span>
                </button>
                {activeFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveFilter('all');
                      inputRef.current?.focus();
                    }}
                    className="px-1.5 py-1 text-xs rounded-r-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/25 hover:bg-indigo-500/20 transition-colors cursor-pointer"
                    title="Limpar filtro"
                    aria-label="Limpar filtro"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="p-1 text-zinc-400 hover:text-text-primary hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer shrink-0"
                title="Fechar (Esc)"
                aria-label="Fechar busca"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Collapsible Filter Strip */}
            <AnimatePresence initial={false}>
              {isFilterOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="overflow-hidden border-b border-zinc-200/70 dark:border-zinc-800/70"
                >
                  <div className="px-3 py-2 flex flex-wrap gap-1.5 bg-zinc-50/60 dark:bg-zinc-900/40">
                    {FILTER_OPTIONS.map(option => {
                      const isActive = activeFilter === option.id;
                      const count = countsByFilter[option.id];
                      const isEmptyMatch = hasQuery && count === 0 && !isActive;

                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => handleSelectFilter(option.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-indigo-600 text-white'
                              : isEmptyMatch
                                ? 'bg-zinc-100/60 dark:bg-zinc-800/40 text-zinc-400 dark:text-zinc-600 hover:text-zinc-600 dark:hover:text-zinc-400'
                                : 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/80 dark:hover:bg-zinc-700/80'
                          }`}
                        >
                          <span>{option.label}</span>
                          {hasQuery && count > 0 && (
                            <span
                              className={`tabular-nums text-[10px] ${
                                isActive ? 'text-white/80' : 'text-zinc-400 dark:text-zinc-500'
                              }`}
                            >
                              {count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Results / Lean Empty State */}
            <div ref={resultsListRef} className="overflow-y-auto flex-1 p-1.5">
              {!showResults ? (
                <div className="py-8 px-4 text-center text-xs text-text-muted">
                  Digite para buscar pacientes, agenda, financeiro ou estoque
                </div>
              ) : filteredItems.length > 0 ? (
                <div className="space-y-0.5">
                  {filteredItems.map((item, idx) => {
                    const isSelected = idx === selectedIndex;
                    const IconComponent = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-selected={isSelected}
                        onClick={() => executeItem(item)}
                        onMouseEnter={() => setSelectedIndex(idx)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-surface-raised text-text-primary'
                            : 'text-text-secondary hover:bg-surface-raised/60'
                        }`}
                      >
                        <IconComponent
                          className={`w-4 h-4 shrink-0 ${
                            item.iconColor || 'text-text-muted'
                          }`}
                        />
                        <span className="text-sm font-medium text-text-primary truncate flex-1">
                          {item.title}
                        </span>
                        {item.meta && (
                          <span className="text-xs text-text-secondary truncate max-w-[160px] shrink-0 tabular-nums">
                            {item.meta}
                          </span>
                        )}
                        {activeFilter === 'all' && (
                          <span className="font-mono tabular-nums text-[11px] text-text-muted shrink-0">
                            {item.badgeLabel}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="py-8 px-4 text-center text-xs text-text-muted">
                  {hasQuery
                    ? `Nenhum resultado para "${searchTerm.trim()}"`
                    : `Nenhum item em ${activeFilterLabel}`}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
