import React from 'react';
import { useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Search,
  Calculator,
  Trash2,
  Download,
  Sun,
  Moon,
  Monitor,
  Settings,
  LogOut,
  GripVertical,
  RotateCcw,
  Pencil,
} from 'lucide-react';
import {
  CONFIGURABLE_NAV_IDS,
  ConfigurableNavId,
  MOBILE_NAV_ITEMS,
  NavItemConfig,
  isNavRouteActive,
} from '../config/navigation';
import type { DockSlotTuple } from '../hooks/useMobileDockSlots';

interface MobileNavSheetProps {
  isOpen: boolean;
  onClose: () => void;
  isEditMode: boolean;
  onToggleEditMode: () => void;
  slots: DockSlotTuple;
  isDefaultSlots: boolean;
  onResetSlots: () => void;
  selectedForPlacementId: ConfigurableNavId | null;
  onSelectForPlacement: (id: ConfigurableNavId | null) => void;
  activeDragItemId: ConfigurableNavId | null;
  onStartPressHold: (
    e: React.PointerEvent,
    itemId: ConfigurableNavId,
    source: 'sheet'
  ) => void;
  shouldSuppressClick: () => boolean;
  onNavigateItem: (to: string) => void;
  user: {
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
  } | null;
  theme: 'light' | 'dark' | 'system';
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
  onLogout: () => void;
  deferredPrompt: unknown;
  onInstallPWA: () => void;
  onToggleCalculator: () => void;
  isCalculatorMinimized: boolean;
  onOpenSearch: () => void;
}

export const MobileNavSheet: React.FC<MobileNavSheetProps> = ({
  isOpen,
  onClose,
  isEditMode,
  onToggleEditMode,
  slots,
  isDefaultSlots,
  onResetSlots,
  selectedForPlacementId,
  onSelectForPlacement,
  activeDragItemId,
  onStartPressHold,
  shouldSuppressClick,
  onNavigateItem,
  user,
  theme,
  setTheme,
  onLogout,
  deferredPrompt,
  onInstallPWA,
  onToggleCalculator,
  isCalculatorMinimized,
  onOpenSearch,
}) => {
  const location = useLocation();
  const isTrashActive = location.pathname === '/trash';
  const isProfileActive = location.pathname === '/profile';

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="mobile-sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none' }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            onClick={onClose}
            className="fixed inset-0 bg-black/30 dark:bg-black/55 backdrop-blur-[2px] z-[60] md:hidden no-print"
          />

          <motion.section
            id="mobile-nav-sheet"
            key="mobile-sheet-panel"
            role="dialog"
            aria-modal="true"
            aria-label={isEditMode ? 'Organizar barra inferior' : 'Menu de navegação'}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12, pointerEvents: 'none' }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] z-[65] max-w-md mx-auto md:hidden no-print max-h-[calc(100dvh-9.75rem-env(safe-area-inset-bottom,0px))] flex flex-col overflow-hidden bg-surface border border-border-subtle rounded-2xl shadow-[0_12px_32px_rgba(28,25,23,0.14)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.5)]"
          >
            {/* Header */}
            <div className="px-4 pt-2.5 pb-2.5 border-b border-border-subtle shrink-0">
              <div className="w-9 h-1 rounded-full bg-border-subtle mx-auto mb-2.5" />
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-text-primary">
                  {isEditMode ? 'Organizar barra' : 'Menu'}
                </h2>
                <div className="flex items-center gap-1.5">
                  {isEditMode ? (
                    <>
                      {!isDefaultSlots && (
                        <button
                          type="button"
                          onClick={onResetSlots}
                          className="h-8 px-2.5 rounded-lg text-xs text-text-secondary hover:text-text-primary hover:bg-surface-raised transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>Restaurar</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onToggleEditMode}
                        className="h-8 px-3 rounded-lg text-xs font-medium bg-accent/10 text-accent hover:bg-accent/15 transition-colors cursor-pointer"
                      >
                        Concluir
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={onToggleEditMode}
                      aria-label="Organizar barra"
                      title="Organizar barra"
                      className="h-7 px-2 rounded-lg text-[11px] font-normal text-text-muted hover:text-text-primary hover:bg-surface-raised transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" strokeWidth={1.5} />
                      <span>Organizar</span>
                    </button>
                  )}
                </div>
              </div>
              {isEditMode && (
                <p className="text-xs text-text-muted leading-snug mt-1">
                  Segure e arraste um módulo até os 3 espaços centrais da barra ou toque para escolher e fixar
                </p>
              )}
            </div>

            {/* Scrollable Content */}
            <div className="overflow-y-auto overscroll-contain p-3 space-y-4">
              {/* Section 1: Modules */}
              <div>
                <div className="flex items-center justify-between px-1 mb-2">
                  <span className="text-xs font-medium text-text-muted">Módulos</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {CONFIGURABLE_NAV_IDS.map((id) => {
                    const item: NavItemConfig = MOBILE_NAV_ITEMS[id];
                    const isPinned = slots.includes(id);
                    const isActive = isNavRouteActive(location.pathname, item);
                    const isSelectedForPlace =
                      isEditMode && selectedForPlacementId === id;
                    const isBeingDragged = activeDragItemId === id;

                    return (
                      <button
                        key={id}
                        type="button"
                        onPointerDown={
                          isEditMode
                            ? (e) => onStartPressHold(e, id, 'sheet')
                            : undefined
                        }
                        onContextMenu={
                          isEditMode ? (e) => e.preventDefault() : undefined
                        }
                        onClick={(e) => {
                          if (shouldSuppressClick()) {
                            e.preventDefault();
                            return;
                          }
                          if (isEditMode) {
                            onSelectForPlacement(isSelectedForPlace ? null : id);
                            return;
                          }
                          onNavigateItem(item.to);
                        }}
                        className={`min-h-[48px] px-3 py-2 rounded-xl border flex items-center gap-2.5 text-left select-none touch-pan-y transition-[color,background-color,border-color,opacity,transform] active:scale-[0.98] cursor-pointer ${
                          isSelectedForPlace
                            ? 'border-accent bg-accent/10 text-accent'
                            : isActive
                              ? 'border-accent/30 bg-accent/10 dark:bg-accent/15 text-accent font-medium'
                              : isPinned
                                ? 'border-accent/25 bg-accent/[0.04] text-text-primary hover:bg-surface-raised/60'
                                : 'border-border-subtle bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-raised/60'
                        } ${isBeingDragged ? 'opacity-35' : ''}`}
                      >
                        <item.icon
                          className={`w-[18px] h-[18px] shrink-0 ${
                            isSelectedForPlace || isActive || isPinned
                              ? 'text-accent'
                              : 'text-text-muted'
                          }`}
                          strokeWidth={1.5}
                        />
                        <div className="min-w-0 flex-1">
                          <span
                            className={`block text-[13px] leading-tight truncate ${
                              isSelectedForPlace || isActive
                                ? 'text-accent font-medium'
                                : 'text-text-primary'
                            }`}
                          >
                            {item.label}
                          </span>
                          {isPinned && (
                            <span className="block text-[11px] leading-tight text-accent mt-0.5">
                              Na barra
                            </span>
                          )}
                        </div>
                        {isEditMode && (
                          <GripVertical
                            className="w-3.5 h-3.5 text-text-muted shrink-0"
                            strokeWidth={1.5}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section 2: Tools */}
              <div>
                <div className="px-1 mb-2">
                  <span className="text-xs font-medium text-text-muted">
                    Ferramentas
                  </span>
                </div>
                <div
                  className={`grid gap-2 ${
                    deferredPrompt ? 'grid-cols-2' : 'grid-cols-3'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSearch();
                    }}
                    className="min-h-[48px] px-2.5 py-2 rounded-xl border border-border-subtle bg-surface hover:bg-surface-raised/60 text-text-secondary hover:text-text-primary flex items-center justify-center gap-2 text-xs font-medium transition-colors active:scale-[0.98] cursor-pointer"
                  >
                    <Search className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
                    <span>Buscar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onToggleCalculator();
                    }}
                    className={`min-h-[48px] px-2.5 py-2 rounded-xl border flex items-center justify-center gap-2 text-xs font-medium transition-colors active:scale-[0.98] cursor-pointer ${
                      isCalculatorMinimized
                        ? 'border-accent/35 bg-accent/10 text-accent'
                        : 'border-border-subtle bg-surface hover:bg-surface-raised/60 text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <Calculator
                      className={`w-4 h-4 shrink-0 ${
                        isCalculatorMinimized ? 'text-accent' : 'text-text-muted'
                      }`}
                      strokeWidth={1.5}
                    />
                    <span>Calculadora</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigateItem('/trash')}
                    aria-current={isTrashActive ? 'page' : undefined}
                    className={`min-h-[48px] px-2.5 py-2 rounded-xl border flex items-center justify-center gap-2 text-xs font-medium transition-colors active:scale-[0.98] cursor-pointer ${
                      isTrashActive
                        ? 'border-accent/35 bg-accent/10 text-accent'
                        : 'border-border-subtle bg-surface hover:bg-surface-raised/60 text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <Trash2
                      className={`w-4 h-4 shrink-0 ${
                        isTrashActive ? 'text-accent' : 'text-text-muted'
                      }`}
                      strokeWidth={1.5}
                    />
                    <span>Lixeira</span>
                  </button>

                  {Boolean(deferredPrompt) && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onInstallPWA();
                      }}
                      className="min-h-[48px] px-2.5 py-2 rounded-xl border border-accent/25 bg-accent/10 text-accent hover:bg-accent/15 flex items-center justify-center gap-2 text-xs font-medium transition-colors active:scale-[0.98] cursor-pointer"
                    >
                      <Download className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                      <span>Instalar</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Section 3: Appearance & Account */}
              <div className="space-y-2">
                <div className="px-1">
                  <span className="text-xs font-medium text-text-muted">
                    Aparência e conta
                  </span>
                </div>

                <div
                  className="bg-surface-raised p-1 rounded-xl border border-border-subtle grid grid-cols-3 gap-1"
                  role="group"
                  aria-label="Tema do aplicativo"
                >
                  <button
                    type="button"
                    onClick={() => setTheme('light')}
                    className={`h-9 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      theme === 'light'
                        ? 'bg-surface text-accent shadow-xs'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Claro</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('dark')}
                    className={`h-9 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      theme === 'dark'
                        ? 'bg-surface text-accent shadow-xs'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Escuro</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('system')}
                    className={`h-9 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      theme === 'system'
                        ? 'bg-surface text-accent shadow-xs'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Sistema</span>
                  </button>
                </div>

                <div className="p-2 rounded-xl border border-border-subtle bg-surface flex items-center gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {user?.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt=""
                        className="w-8 h-8 rounded-full border border-border-subtle shrink-0 object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="w-8 h-8 rounded-full bg-accent/12 border border-accent/20 text-xs font-medium text-accent flex items-center justify-center shrink-0">
                        {(user?.displayName || user?.email || 'D')
                          .charAt(0)
                          .toUpperCase()}
                      </span>
                    )}
                    <span className="text-xs font-medium text-text-primary truncate">
                      {user?.displayName || user?.email}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigateItem('/profile')}
                    aria-current={isProfileActive ? 'page' : undefined}
                    className={`h-10 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-medium transition-colors shrink-0 cursor-pointer ${
                      isProfileActive
                        ? 'bg-accent/10 text-accent'
                        : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised'
                    }`}
                    aria-label="Configurações"
                  >
                    <Settings className="w-4 h-4" strokeWidth={1.5} />
                    <span>Ajustes</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onLogout();
                    }}
                    className="h-10 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors shrink-0 cursor-pointer"
                    aria-label="Sair da conta"
                  >
                    <LogOut className="w-4 h-4" strokeWidth={1.5} />
                    <span>Sair</span>
                  </button>
                </div>
              </div>
            </div>
          </motion.section>
        </>
      )}
    </AnimatePresence>
  );
};
