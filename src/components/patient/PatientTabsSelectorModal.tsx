import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  X, Search, Check, ChevronRight,
  User, FileText, Activity, ClipboardList, Ruler, 
  Pill, FileSignature, FileImage, Microscope, DollarSign,
  LucideIcon
} from 'lucide-react';

export interface PatientTabItem {
  id: string;
  label: string;
  icon: LucideIcon;
  category: 'clinical' | 'docs' | 'financial';
  description?: string;
}

interface PatientTabsSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  tabs: PatientTabItem[];
}

const CATEGORY_NAMES: Record<string, { title: string; subtitle: string; color: string }> = {
  clinical: {
    title: 'Clínico & Mapeamento',
    subtitle: 'Anamnese, arcadas, evolução e exames',
    color: 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10'
  },
  docs: {
    title: 'Prescrições & Documentos',
    subtitle: 'Receitas, termos e anexos',
    color: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10'
  },
  financial: {
    title: 'Tratamento & Financeiro',
    subtitle: 'Planos aprovados, prótese e recibos',
    color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10'
  }
};

export const PatientTabsSelectorModal: React.FC<PatientTabsSelectorModalProps> = ({
  isOpen,
  onClose,
  activeTab,
  onSelectTab,
  tabs
}) => {
  const [searchTerm, setSearchTerm] = useState('');

  if (!isOpen) return null;

  const filteredTabs = tabs.filter(tab => 
    tab.label.toLowerCase().includes(searchTerm.toLowerCase()) ||
    CATEGORY_NAMES[tab.category]?.title.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const categories = ['clinical', 'docs', 'financial'] as const;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0"
        />

        <motion.div
          initial={{ y: '100%', opacity: 0.8 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0 }}
          transition={{ type: 'spring', damping: 28, stiffness: 300 }}
          className="relative w-full max-w-lg max-h-[85vh] bg-surface rounded-t-3xl sm:rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-2xl flex flex-col overflow-hidden z-10"
        >
          {/* Header */}
          <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0 bg-zinc-50/60 dark:bg-zinc-900/60">
            <div className="min-w-0">
              <h3 className="font-display font-bold text-base sm:text-lg text-text-primary tracking-tight">
                Seções do Prontuário
              </h3>
              <p className="text-xs text-text-secondary truncate">
                Escolha a aba clínica para navegar rapidamente
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              aria-label="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Search bar */}
          <div className="p-3 border-b border-zinc-200/80 dark:border-zinc-800 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar aba (ex: Odontograma, Receitas, Pagamentos)..."
                className="w-full pl-9 pr-3 py-2 bg-zinc-100 dark:bg-zinc-800/80 rounded-xl text-xs sm:text-sm text-text-primary placeholder:text-zinc-400 border border-transparent focus:border-indigo-500 focus:bg-white dark:focus:bg-zinc-900 focus:outline-none transition-colors"
                autoFocus
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400 hover:text-zinc-600 p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Categorized Tab list */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4">
            {categories.map(cat => {
              const catTabs = filteredTabs.filter(t => t.category === cat);
              if (catTabs.length === 0) return null;

              const meta = CATEGORY_NAMES[cat];

              return (
                <div key={cat} className="space-y-1.5">
                  <div className="px-2 flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
                      {meta.title}
                    </span>
                    <span className="text-[10px] text-zinc-400 font-mono tabular-nums">
                      {catTabs.length} {catTabs.length === 1 ? 'aba' : 'abas'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5">
                    {catTabs.map(tab => {
                      const Icon = tab.icon;
                      const isActive = activeTab === tab.id;

                      return (
                        <button
                          key={tab.id}
                          onClick={() => {
                            onSelectTab(tab.id);
                            onClose();
                          }}
                          className={`w-full min-h-[48px] p-2.5 sm:p-3 rounded-xl flex items-center justify-between text-left transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-indigo-500/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 ring-1 ring-indigo-500/30 font-bold'
                              : 'hover:bg-zinc-100 dark:hover:bg-zinc-800/70 text-text-primary'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isActive 
                                ? 'bg-indigo-600 text-white' 
                                : 'bg-zinc-100 dark:bg-zinc-800 text-text-secondary'
                            }`}>
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <span className="text-xs sm:text-sm font-semibold block truncate">
                                {tab.label}
                              </span>
                              {tab.description && (
                                <span className="text-[10px] text-text-secondary block truncate">
                                  {tab.description}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 ml-2">
                            {isActive ? (
                              <span className="flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
                                <Check className="w-4 h-4" />
                                <span className="hidden sm:inline">Ativa</span>
                              </span>
                            ) : (
                              <ChevronRight className="w-4 h-4 text-zinc-300 dark:text-zinc-600" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {filteredTabs.length === 0 && (
              <div className="py-8 text-center text-text-secondary text-xs">
                Nenhuma seção encontrada para "{searchTerm}".
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
