import React from 'react';
import { NavLink, useNavigate, useLocation, useOutlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Logo } from './Logo';
import { GlobalSearchTrigger, GlobalSearchModal } from './GlobalSearch';
import { ErrorBoundary } from './ErrorBoundary';
import { LoadingScreen } from './LoadingScreen';
import { SyncIndicator } from './SyncIndicator';
import {
  BrainCircuit,
  LogOut,
  Sun,
  Moon,
  Monitor,
  Download,
  Trash2,
  Settings,
  Calculator,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { motion, AnimatePresence, LayoutGroup } from 'motion/react';
import { CalculatorPopup } from './CalculatorPopup';
import { MobileBottomNav } from './MobileBottomNav';
import { DESKTOP_SIDEBAR_ITEMS, NavItemConfig } from '../config/navigation';
import { usePWAInstall } from '../hooks/usePWAInstall';

const SidebarContent = ({
  user,
  theme,
  setTheme,
  handleLogout,
  navItems,
  deferredPrompt,
  handleInstallPWA,
  isCollapsed,
  toggleCalculator,
  isCalculatorMinimized,
  calculatorButtonRef,
  setIsSearchOpen,
  navGroupId,
  animateIndicator = true,
}: any) => {
  const [showSettings, setShowSettings] = React.useState(false);

  const renderActiveIndicator = () =>
    animateIndicator ? (
      <motion.span
        layoutId="sidebar-active-indicator"
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-accent"
      />
    ) : (
      <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-accent" />
    );

  const navContent = (
    <>
      {/* Primary AI Assistant entry */}
      <div className="px-3 pt-1 pb-2">
        <NavLink
          to="/ai-assistant"
          className={({ isActive }) =>
            `relative flex items-center h-9 rounded-lg text-sm transition-colors ${
              isActive
                ? 'bg-accent/10 dark:bg-accent/15 text-accent font-medium'
                : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised/70 font-normal'
            } ${isCollapsed ? 'w-9 justify-center mx-auto' : 'px-3 w-full gap-2.5'}`
          }
          title="Assistente IA"
        >
          {({ isActive }) => (
            <>
              {isActive && renderActiveIndicator()}
              <span className="w-5 h-5 flex items-center justify-center shrink-0">
                <BrainCircuit
                  className={`w-[18px] h-[18px] ${
                    isActive ? 'text-accent' : 'text-accent/80'
                  }`}
                  strokeWidth={1.5}
                />
              </span>
              {!isCollapsed && <span className="truncate">Assistente IA</span>}
            </>
          )}
        </NavLink>
      </div>

      {!isCollapsed && (
        <div className="px-6 pt-3 pb-1.5">
          <span className="text-xs font-medium text-text-muted">Clínica e gestão</span>
        </div>
      )}

      <nav className="flex-1 px-3 space-y-1 overflow-y-auto hide-scrollbar pb-3">
        {navItems.map((item: NavItemConfig) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? item.to === '/'}
            className={({ isActive }) =>
              `relative flex items-center h-9 rounded-lg text-sm transition-colors ${
                isActive
                  ? 'bg-accent/10 dark:bg-accent/15 text-accent font-medium'
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised/70 font-normal'
              } ${isCollapsed ? 'w-9 justify-center mx-auto' : 'px-3 w-full gap-2.5'}`
            }
            title={isCollapsed ? item.label : undefined}
          >
            {({ isActive }) => (
              <>
                {isActive && renderActiveIndicator()}
                <span className="w-5 h-5 flex items-center justify-center shrink-0">
                  <item.icon
                    className={`w-[18px] h-[18px] ${
                      isActive ? 'text-accent' : 'text-text-muted'
                    }`}
                    strokeWidth={1.5}
                  />
                </span>
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </>
  );

  return (
    <aside
      className={`flex flex-col h-full bg-surface border-r border-border-subtle overflow-hidden transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isCollapsed ? 'w-16' : 'w-64'
      }`}
    >
      <div
        className={`h-16 px-4 flex items-center justify-between gap-2 border-b border-border-subtle shrink-0 ${
          isCollapsed ? 'justify-center px-2' : ''
        }`}
      >
        <div className={isCollapsed ? '' : 'flex-1 min-w-0'}>
          {!isCollapsed ? <Logo /> : <Logo iconOnly />}
        </div>
      </div>

      {/* Sidebar Search */}
      <div className="px-3 pt-3 pb-2 hidden md:block">
        <GlobalSearchTrigger
          variant="sidebar"
          isCollapsed={isCollapsed}
          onClick={() => setIsSearchOpen(true)}
        />
      </div>

      {animateIndicator ? <LayoutGroup id={navGroupId}>{navContent}</LayoutGroup> : navContent}

      <div className="p-3 border-t border-border-subtle space-y-2.5 shrink-0">
        {/* Row 1: Theme & Utils */}
        <div className={`flex items-center gap-1.5 ${isCollapsed ? 'flex-col' : 'flex-row'}`}>
          <div
            className={`bg-surface-raised p-0.5 rounded-lg border border-border-subtle relative flex ${
              isCollapsed ? 'flex-col w-9' : 'flex-1 flex-row'
            }`}
          >
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-pressed={theme === 'light'}
              className={`${isCollapsed ? 'h-7 w-full' : 'flex-1 h-7'} flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                theme === 'light'
                  ? 'bg-surface text-accent shadow-xs'
                  : 'text-text-muted hover:text-text-primary'
              }`}
              title="Modo claro"
              aria-label="Ativar modo claro"
            >
              <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-pressed={theme === 'dark'}
              className={`${isCollapsed ? 'h-7 w-full' : 'flex-1 h-7'} flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'bg-surface text-accent shadow-xs'
                  : 'text-text-muted hover:text-text-primary'
              }`}
              title="Modo escuro"
              aria-label="Ativar modo escuro"
            >
              <Moon className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => setTheme('system')}
              aria-pressed={theme === 'system'}
              className={`${isCollapsed ? 'h-7 w-full' : 'flex-1 h-7'} flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                theme === 'system'
                  ? 'bg-surface text-accent shadow-xs'
                  : 'text-text-muted hover:text-text-primary'
              }`}
              title="Seguir o sistema"
              aria-label="Usar tema do dispositivo"
            >
              <Monitor className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          <button
            ref={calculatorButtonRef}
            type="button"
            onClick={toggleCalculator}
            className={`h-8 w-8 flex items-center justify-center rounded-lg border transition-colors shrink-0 cursor-pointer ${
              isCalculatorMinimized
                ? 'bg-accent/10 border-accent/40 text-accent'
                : 'bg-surface-raised border-border-subtle text-text-secondary hover:text-text-primary'
            }`}
            title="Calculadora"
            aria-label="Abrir calculadora"
          >
            <Calculator className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <NavLink
            to="/trash"
            className={({ isActive }) =>
              `h-8 w-8 flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
                isActive
                  ? 'bg-accent/10 border-accent/40 text-accent'
                  : 'bg-surface-raised border-border-subtle text-text-secondary hover:text-text-primary'
              }`
            }
            title="Lixeira"
            aria-label="Lixeira"
          >
            <Trash2 className="w-4 h-4" strokeWidth={1.5} />
          </NavLink>
        </div>

        {/* Row 2: Account & Settings */}
        <div className={`flex items-center gap-1.5 ${isCollapsed ? 'flex-col' : 'flex-row'}`}>
          <NavLink
            to="/profile"
            className={({ isActive }) =>
              `h-9 w-9 flex items-center justify-center rounded-lg transition-colors shrink-0 ${
                isActive
                  ? 'bg-accent/10 text-accent'
                  : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised'
              }`
            }
            title="Configurações"
            aria-label="Configurações"
          >
            <Settings className="w-[18px] h-[18px]" strokeWidth={1.5} />
          </NavLink>

          <div
            onClick={() => setShowSettings(!showSettings)}
            className={`flex items-center gap-2.5 h-9 rounded-lg hover:bg-surface-raised relative cursor-pointer transition-colors ${
              isCollapsed ? 'w-9 justify-center' : 'flex-1 px-2 min-w-0'
            }`}
            aria-label="Menu do usuário"
            aria-expanded={showSettings}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setShowSettings(!showSettings);
              }
            }}
          >
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt=""
                className="w-7 h-7 rounded-full border border-border-subtle shrink-0 object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="w-7 h-7 rounded-full bg-accent/12 border border-accent/20 text-xs font-medium text-accent flex items-center justify-center shrink-0">
                {(user?.displayName || user?.email || 'D').charAt(0).toUpperCase()}
              </span>
            )}
            {!isCollapsed && (
              <span className="text-xs font-medium text-text-primary truncate flex-1 text-left select-none">
                {user?.displayName || user?.email}
              </span>
            )}

            <AnimatePresence>
              {showSettings && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className={`absolute bottom-full mb-2 bg-surface border border-border-subtle rounded-xl shadow-lg overflow-hidden z-50 p-1 min-w-[160px] ${
                    isCollapsed ? 'left-full ml-3 bottom-0' : 'left-0 right-0'
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleLogout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors text-xs font-medium cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" strokeWidth={1.5} />
                    Sair da conta
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {deferredPrompt && (
            <button
              type="button"
              onClick={handleInstallPWA}
              className="h-9 w-9 rounded-lg bg-accent/10 text-accent hover:bg-accent/15 transition-colors border border-accent/20 flex items-center justify-center shrink-0 cursor-pointer"
              title="Instalar aplicativo"
              aria-label="Instalar aplicativo"
            >
              <Download className="w-4 h-4" strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};

export const Layout: React.FC = () => {
  const { user, logOut, firestoreError } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const outlet = useOutlet();
  const [isCollapsed, setIsCollapsed] = React.useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 && window.innerWidth < 1024 : false
  );
  const [isCalculatorOpen, setIsCalculatorOpen] = React.useState(false);
  const [isCalculatorMinimized, setIsCalculatorMinimized] = React.useState(false);
  const calculatorButtonRef = React.useRef<HTMLButtonElement>(null);
  const mainRef = React.useRef<HTMLElement>(null);
  const [isSearchOpen, setIsSearchOpen] = React.useState(false);
  const { deferredPrompt, install } = usePWAInstall();
  const isFullBleedPage = location.pathname.startsWith('/ai-assistant');

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqTablet = window.matchMedia('(min-width: 768px) and (max-width: 1023px)');
    const handleViewportChange = (e: MediaQueryListEvent) => {
      setIsCollapsed(e.matches);
    };
    mqTablet.addEventListener('change', handleViewportChange);
    return () => mqTablet.removeEventListener('change', handleViewportChange);
  }, []);

  const handleInstallPWA = async () => {
    await install();
  };

  const navItems = DESKTOP_SIDEBAR_ITEMS;

  const handleScrollToTop = React.useCallback(() => {
    mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleToggleCalculator = () => {
    if (!isCalculatorOpen) {
      setIsCalculatorOpen(true);
      setIsCalculatorMinimized(false);
    } else {
      setIsCalculatorMinimized((prev) => !prev);
    }
  };

  const handleLogout = async () => {
    await logOut();
    navigate('/');
  };

  return (
    <div className="flex h-[100dvh] bg-bg overflow-hidden font-sans">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex h-full shrink-0 relative no-print">
        <SidebarContent
          user={user}
          theme={theme}
          setTheme={setTheme}
          handleLogout={handleLogout}
          navItems={navItems}
          deferredPrompt={deferredPrompt}
          handleInstallPWA={handleInstallPWA}
          isCollapsed={isCollapsed}
          toggleCalculator={handleToggleCalculator}
          isCalculatorMinimized={isCalculatorMinimized}
          calculatorButtonRef={calculatorButtonRef}
          setIsSearchOpen={setIsSearchOpen}
          navGroupId="desktop-nav"
        />

        <button
          type="button"
          onClick={() => setIsCollapsed(!isCollapsed)}
          disabled={isSearchOpen}
          className={`absolute right-0 translate-x-1/2 top-5 z-50 w-6 h-8 rounded-lg bg-surface border border-border-subtle shadow-xs flex items-center justify-center text-text-secondary hover:text-text-primary transition-colors ${
            isSearchOpen ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
          }`}
          title={isCollapsed ? 'Expandir menu' : 'Recolher menu'}
          aria-label={isCollapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
        >
          {isCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          ) : (
            <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          )}
        </button>
      </div>

      <div className="flex-1 flex flex-col min-w-0 h-full relative">
        {/* Mobile Header (clean status + quick search; primary nav lives in bottom dock) */}
        <header className="md:hidden h-14 bg-surface border-b border-border-subtle z-40 flex items-center justify-between px-4 shrink-0 no-print">
          <NavLink to="/" aria-label="Ir para o início" className="shrink-0">
            <Logo />
          </NavLink>
          <div className="flex items-center gap-2">
            <SyncIndicator variant="header" />
            <GlobalSearchTrigger variant="header" onClick={() => setIsSearchOpen(true)} />
          </div>
        </header>

        {/* Main Content */}
        <GlobalSearchModal
          isOpen={isSearchOpen}
          onClose={() => setIsSearchOpen(false)}
          onToggle={() => setIsSearchOpen((prev) => !prev)}
          onOpenCalculator={() => {
            setIsCalculatorOpen(true);
            setIsCalculatorMinimized(false);
          }}
        />
        {isCalculatorOpen && (
          <CalculatorPopup
            isOpen={isCalculatorOpen}
            onClose={() => {
              setIsCalculatorOpen(false);
              setIsCalculatorMinimized(false);
            }}
            isMinimized={isCalculatorMinimized}
            onMinimize={() => setIsCalculatorMinimized(true)}
            triggerRef={calculatorButtonRef}
          />
        )}
        <main
          ref={mainRef}
          className={`flex-1 relative bg-bg ${
            isFullBleedPage
              ? 'overflow-hidden'
              : 'overflow-y-scroll overflow-x-hidden scroll-smooth'
          }`}
        >
          {!isFullBleedPage && (
            <div className="absolute top-4 right-4 z-[45] flex flex-col items-end gap-2">
              <SyncIndicator variant="floating" />
            </div>
          )}
          {firestoreError && (
            <div className="sticky top-0 z-30 bg-red-600 text-white px-4 py-2 text-xs text-center font-medium">
              {firestoreError}
            </div>
          )}
          <div
            className={
              isFullBleedPage
                ? 'p-0 w-full h-full flex flex-col overflow-hidden mobile-fullbleed-dock-pad'
                : 'p-3.5 sm:p-5 pt-4 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:p-6 lg:p-8 w-full max-w-[1520px] mx-auto min-h-full flex flex-col'
            }
          >
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className={`flex-1 flex flex-col ${
                isFullBleedPage ? 'min-h-0 overflow-hidden' : ''
              }`}
            >
              <ErrorBoundary>
                <React.Suspense fallback={<LoadingScreen />}>{outlet}</React.Suspense>
              </ErrorBoundary>
            </motion.div>
          </div>
        </main>

        {/* Mobile Floating Dock Navigation */}
        <MobileBottomNav
          user={user}
          theme={theme}
          setTheme={setTheme}
          onLogout={handleLogout}
          deferredPrompt={deferredPrompt}
          onInstallPWA={handleInstallPWA}
          onToggleCalculator={handleToggleCalculator}
          isCalculatorMinimized={isCalculatorMinimized}
          onOpenSearch={() => setIsSearchOpen(true)}
          onScrollToTop={handleScrollToTop}
        />
      </div>
    </div>
  );
};
