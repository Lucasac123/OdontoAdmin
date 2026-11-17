import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Search, X, User, Calendar, DollarSign, LayoutDashboard, 
  Users, Briefcase, Calculator, Package, Microscope, Megaphone, 
  BrainCircuit, Trash2, Settings, Plus, Sun, Moon, ArrowRight, CornerDownLeft
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { db } from '../firebase';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';

interface GlobalSearchProps {
  variant?: 'sidebar' | 'header';
  isCollapsed?: boolean;
  isOpen?: boolean;
  setIsOpen?: (isOpen: boolean) => void;
  onOpenCalculator?: () => void;
}

interface CommandItem {
  id: string;
  category: 'actions' | 'navigation' | 'patients' | 'appointments' | 'finances';
  title: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }> | any;
  iconColor?: string;
  action: () => void;
}

export const GlobalSearch: React.FC<GlobalSearchProps> = ({ 
  variant = 'sidebar', 
  isCollapsed = false, 
  isOpen: externalIsOpen, 
  setIsOpen: externalSetIsOpen,
  onOpenCalculator
}) => {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const isOpen = externalIsOpen !== undefined ? externalIsOpen : internalIsOpen;
  const setIsOpen = externalSetIsOpen || setInternalIsOpen;
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [cachedData, setCachedData] = useState<{ patients: any[]; appointments: any[]; finances: any[] }>({
    patients: [],
    appointments: [],
    finances: []
  });
  
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsListRef = useRef<HTMLDivElement>(null);
  const { user } = useAuth();
  const { theme, setTheme } = useTheme();

  // Keyboard shortcut (Cmd+K / Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsOpen(!isOpen);
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, setIsOpen]);

  // Load clinic data when opened
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('search-open');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 80);

      const fetchAllData = async () => {
        if (!user) return;
        setLoading(true);
        try {
          const uid = user.uid;
          const [pSnapshot, aSnapshot, fSnapshot] = await Promise.all([
            getDocs(query(collection(db, 'patients'), where('dentistId', '==', uid))),
            getDocs(query(collection(db, 'appointments'), where('dentistId', '==', uid))),
            getDocs(query(collection(db, 'finances'), where('dentistId', '==', uid)))
          ]);

          setCachedData({
            patients: pSnapshot.docs.map(d => ({ id: d.id, ...d.data() })),
            appointments: aSnapshot.docs.map(d => ({ id: d.id, ...d.data() })),
            finances: fSnapshot.docs.map(d => ({ id: d.id, ...d.data() }))
          });
        } catch (error) {
          console.warn("Aviso ao carregar dados de busca:", error);
        } finally {
          setLoading(false);
        }
      };

      fetchAllData();
    } else {
      document.body.classList.remove('search-open');
      setSearchTerm('');
      setSelectedIndex(0);
    }
  }, [isOpen, user]);

  // Base navigation commands
  const navigationCommands: CommandItem[] = useMemo(() => [
    { id: 'nav-dash', category: 'navigation', title: 'Dashboard Geral', subtitle: 'Métricas, faturamento e resumo diário', icon: LayoutDashboard, action: () => navigate('/') },
    { id: 'nav-agenda', category: 'navigation', title: 'Agenda Clínica', subtitle: 'Calendário de atendimentos e consultas', icon: Calendar, action: () => navigate('/agenda') },
    { id: 'nav-patients', category: 'navigation', title: 'Pacientes & Prontuários', subtitle: 'Cadastro, histórico e anamnese', icon: Users, action: () => navigate('/patients') },
    { id: 'nav-ai', category: 'navigation', title: 'IA Assistente Clínico', subtitle: 'Análise de radiografias e segunda opinião clínica', icon: BrainCircuit, iconColor: 'text-indigo-500', action: () => navigate('/ai-assistant') },
    { id: 'nav-fin', category: 'navigation', title: 'Controle Financeiro', subtitle: 'Receitas, despesas e fluxo de caixa', icon: DollarSign, action: () => navigate('/financial') },
    { id: 'nav-dentists', category: 'navigation', title: 'Dentistas & Equipe', subtitle: 'Gerenciamento de profissionais e comissões', icon: Briefcase, action: () => navigate('/dentists') },
    { id: 'nav-inventory', category: 'navigation', title: 'Estoque & Materiais', subtitle: 'Controle de insumos clínicos e kits', icon: Package, action: () => navigate('/inventory') },
    { id: 'nav-pricing', category: 'navigation', title: 'Tabela de Precificação', subtitle: 'Custos operacionais e margens de lucro', icon: Calculator, action: () => navigate('/pricing') },
    { id: 'nav-lab', category: 'navigation', title: 'Laboratório & Próteses', subtitle: 'Envios e retornos de trabalhos protéticos', icon: Microscope, action: () => navigate('/laboratory') },
    { id: 'nav-mkt', category: 'navigation', title: 'Marketing Clínico', subtitle: 'Campanhas de retorno e fidelização', icon: Megaphone, action: () => navigate('/marketing') },
    { id: 'nav-trash', category: 'navigation', title: 'Lixeira do Sistema', subtitle: 'Registros arquivados para restauração', icon: Trash2, action: () => navigate('/trash') },
    { id: 'nav-profile', category: 'navigation', title: 'Configurações da Clínica', subtitle: 'Dados do consultório, backup e segurança', icon: Settings, action: () => navigate('/profile') },
  ], [navigate]);

  // Quick Action commands
  const actionCommands: CommandItem[] = useMemo(() => [
    { 
      id: 'act-new-patient', 
      category: 'actions', 
      title: 'Cadastrar Novo Paciente', 
      subtitle: 'Abrir ficha cadastral de paciente', 
      icon: Plus, 
      action: () => navigate('/patients') 
    },
    { 
      id: 'act-new-appointment', 
      category: 'actions', 
      title: 'Agendar Nova Consulta', 
      subtitle: 'Marcar horário na agenda', 
      icon: Calendar, 
      action: () => navigate('/agenda') 
    },
    { 
      id: 'act-new-finance', 
      category: 'actions', 
      title: 'Registrar Entrada / Saída Financeira', 
      subtitle: 'Lançar movimentação no fluxo de caixa', 
      icon: DollarSign, 
      action: () => navigate('/financial') 
    },
    { 
      id: 'act-calc', 
      category: 'actions', 
      title: 'Calculadora Rápida', 
      subtitle: 'Abrir calculadora flutuante da clínica', 
      icon: Calculator, 
      action: () => onOpenCalculator ? onOpenCalculator() : navigate('/pricing') 
    },
    { 
      id: 'act-theme', 
      category: 'actions', 
      title: theme === 'light' ? 'Ativar Modo Escuro' : 'Ativar Modo Claro', 
      subtitle: 'Alternar tema visual da interface', 
      icon: theme === 'light' ? Moon : Sun, 
      action: () => setTheme(theme === 'light' ? 'dark' : 'light') 
    },
  ], [navigate, onOpenCalculator, theme, setTheme]);

  // Filter commands and dynamic data
  const filteredItems: CommandItem[] = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();

    if (!term) {
      // Empty state: show curated quick actions + primary navigation
      return [...actionCommands, ...navigationCommands];
    }

    const items: CommandItem[] = [];

    // Filter Actions
    const matchingActions = actionCommands.filter(
      cmd => cmd.title.toLowerCase().includes(term) || cmd.subtitle?.toLowerCase().includes(term)
    );
    items.push(...matchingActions);

    // Filter Navigation
    const matchingNav = navigationCommands.filter(
      cmd => cmd.title.toLowerCase().includes(term) || cmd.subtitle?.toLowerCase().includes(term)
    );
    items.push(...matchingNav);

    // Filter Patients
    cachedData.patients.forEach(p => {
      if (p.name?.toLowerCase().includes(term) || p.phone?.toLowerCase().includes(term) || p.cpf?.includes(term)) {
        items.push({
          id: `p-${p.id}`,
          category: 'patients',
          title: p.name || 'Paciente sem nome',
          subtitle: p.phone ? `Paciente · ${p.phone} · ${p.status || 'Ativo'}` : `Paciente · ${p.status || 'Ativo'}`,
          icon: User,
          iconColor: 'text-blue-500',
          action: () => navigate(`/patients/${p.id}`)
        });
      }
    });

    // Filter Appointments
    cachedData.appointments.forEach(a => {
      if (a.patientName?.toLowerCase().includes(term) || a.notes?.toLowerCase().includes(term)) {
        items.push({
          id: `a-${a.id}`,
          category: 'appointments',
          title: `Consulta: ${a.patientName || 'Paciente'}`,
          subtitle: a.date ? `Agenda · ${a.date} ${a.time || ''} · ${a.procedure || 'Consulta'}` : 'Consulta agendada',
          icon: Calendar,
          iconColor: 'text-indigo-500',
          action: () => navigate('/agenda')
        });
      }
    });

    // Filter Finances
    cachedData.finances.forEach(f => {
      if (f.description?.toLowerCase().includes(term) || f.category?.toLowerCase().includes(term)) {
        const formattedAmount = f.amount 
          ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(f.amount) 
          : '';
        items.push({
          id: `f-${f.id}`,
          category: 'finances',
          title: f.description || 'Movimentação Financeira',
          subtitle: `${f.type === 'expense' ? 'Despesa' : 'Receita'} · ${formattedAmount} · ${f.category || 'Geral'}`,
          icon: DollarSign,
          iconColor: f.type === 'expense' ? 'text-red-500' : 'text-emerald-500',
          action: () => navigate('/financial')
        });
      }
    });

    return items;
  }, [searchTerm, actionCommands, navigationCommands, cachedData, navigate]);

  // Keep selection within bounds
  useEffect(() => {
    setSelectedIndex(0);
  }, [searchTerm]);

  const executeItem = (item: CommandItem) => {
    setIsOpen(false);
    item.action();
  };

  // Keyboard navigation within list
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1 < filteredItems.length ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 >= 0 ? prev - 1 : filteredItems.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredItems[selectedIndex]) {
        executeItem(filteredItems[selectedIndex]);
      }
    }
  };

  // Auto-scroll selected item into view
  useEffect(() => {
    if (resultsListRef.current) {
      const activeEl = resultsListRef.current.querySelector('[data-selected="true"]');
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          onClick={() => setIsOpen(true)}
          className={`flex items-center gap-2.5 bg-zinc-100 dark:bg-zinc-900/70 hover:bg-zinc-200/80 dark:hover:bg-zinc-800/80 text-zinc-600 dark:text-zinc-300 rounded-xl transition-all cursor-pointer border border-zinc-200/60 dark:border-zinc-800/80 ${
            isCollapsed ? 'w-10 h-10 justify-center p-0 mx-auto' : 'px-3 py-2 w-full justify-between'
          }`}
          title="Buscar ou Executar Comando (Ctrl+K)"
          aria-label="Buscar ou Executar Comando (Ctrl+K)"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Search className="w-4 h-4 text-zinc-400 dark:text-zinc-500 shrink-0" />
            {!isCollapsed && <span className="text-xs font-medium truncate">Buscar comando...</span>}
          </div>
          {!isCollapsed && (
            <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-bold text-zinc-500 dark:text-zinc-400 bg-zinc-200/70 dark:bg-zinc-950/80 rounded border border-zinc-300/60 dark:border-zinc-800">
              Ctrl K
            </kbd>
          )}
        </button>
      ) : (
        <button
          onClick={() => setIsOpen(true)}
          className="flex items-center gap-2 px-3 py-1.5 bg-zinc-100 dark:bg-zinc-900/70 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/80 dark:hover:bg-zinc-800/80 rounded-xl transition-all border border-zinc-200/60 dark:border-zinc-800/80 cursor-pointer shadow-xs"
          aria-label="Buscar comando"
        >
          <Search className="w-4 h-4 text-zinc-400 dark:text-zinc-500 shrink-0" />
          <span className="hidden sm:inline text-xs font-medium">Buscar...</span>
          <kbd className="hidden md:inline-flex text-[9px] font-mono font-bold text-zinc-500 dark:text-zinc-400 px-1 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-950/80 border border-zinc-300/60 dark:border-zinc-800">
            Ctrl+K
          </kbd>
        </button>
      )}

      <AnimatePresence>
        {isOpen && (
          <div className="fixed inset-0 z-[120] flex items-start justify-center p-4 sm:p-6 md:p-12 overflow-y-auto">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsOpen(false)}
              className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            />

            {/* Command Palette Card */}
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: -10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -10 }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
              className="relative w-full max-w-xl bg-surface rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col max-h-[82vh] z-10"
            >
              {/* Header Input */}
              <div className="flex items-center px-4 py-3.5 border-b border-zinc-200 dark:border-zinc-800 gap-3">
                <Search className="w-5 h-5 text-zinc-400 shrink-0" />
                <input
                  ref={inputRef}
                  type="text"
                  placeholder="Digite um comando, paciente ou atalho..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  onKeyDown={handleInputKeyDown}
                  className="flex-1 bg-transparent border-none focus:ring-0 p-0 text-sm text-text-primary placeholder:text-zinc-400 outline-none"
                />
                <button 
                  onClick={() => setIsOpen(false)} 
                  className="p-1 text-zinc-400 hover:text-text-primary rounded-lg transition-colors"
                  aria-label="Fechar busca"
                >
                  <kbd className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
                    ESC
                  </kbd>
                </button>
              </div>

              {/* Items List */}
              <div ref={resultsListRef} className="overflow-y-auto flex-1 p-2 space-y-0.5">
                {loading && (
                  <div className="py-2 px-3 text-[11px] text-zinc-400 italic">
                    Atualizando dados em segundo plano...
                  </div>
                )}

                {filteredItems.length > 0 ? (
                  filteredItems.map((item, idx) => {
                    const isSelected = idx === selectedIndex;
                    const IconComponent = item.icon;
                    return (
                      <button
                        key={item.id}
                        data-selected={isSelected}
                        onClick={() => executeItem(item)}
                        onMouseEnter={() => setSelectedIndex(idx)}
                        className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                          isSelected 
                            ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50' 
                            : 'text-text-secondary hover:bg-zinc-50 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            isSelected 
                              ? 'bg-indigo-600 text-white' 
                              : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500'
                          }`}>
                            <IconComponent className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold truncate text-text-primary">
                              {item.title}
                            </p>
                            {item.subtitle && (
                              <p className="text-[11px] text-text-secondary truncate mt-0.5">
                                {item.subtitle}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0 text-zinc-400">
                          {isSelected && (
                            <CornerDownLeft className="w-3.5 h-3.5 text-indigo-500" />
                          )}
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <div className="py-12 text-center text-zinc-400 text-xs">
                    Nenhum comando ou registro encontrado para &ldquo;{searchTerm}&rdquo;.
                  </div>
                )}
              </div>

              {/* Footer with keyboard navigation cues */}
              <div className="px-4 py-2 border-t border-zinc-200 dark:border-zinc-800/80 bg-zinc-50/50 dark:bg-zinc-950/40 flex items-center justify-between text-[11px] text-zinc-400">
                <div className="flex items-center gap-3">
                  <span><kbd className="font-mono font-bold">↑↓</kbd> navegar</span>
                  <span aria-hidden="true">·</span>
                  <span><kbd className="font-mono font-bold">↵</kbd> selecionar</span>
                  <span aria-hidden="true">·</span>
                  <span><kbd className="font-mono font-bold">esc</kbd> fechar</span>
                </div>
                <div className="font-mono tabular-nums text-[10px]">
                  {filteredItems.length} {filteredItems.length === 1 ? 'resultado' : 'resultados'}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
